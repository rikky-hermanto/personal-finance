"""LlmProvider for every vendor without a native adapter, through LiteLLM."""
from __future__ import annotations

import base64
import json
import logging
from collections.abc import AsyncGenerator

import litellm

from app.observability import cost_details, estimate_cost_usd, langfuse
from app.providers.catalog import ModelProfile
from app.providers.errors import (
    ProviderError, ProviderRateLimited, ProviderTruncated, ProviderUnavailable,
)

logger = logging.getLogger(__name__)

TIMEOUT_SECONDS = 60
MAX_EXTRACT_TOKENS = 4096   # same cap as the Anthropic adapter
MAX_JSON_TOKENS = 1024

# How to ask for JSON, by ModelProfile.structured: (response_format, extra system text).
_STRUCTURED = {
    "json_schema": lambda schema: (
        {"type": "json_schema", "json_schema": {"name": "result", "schema": schema}}, ""),
    "json_object": lambda schema: (
        {"type": "json_object"},
        "\n\nReply with one JSON object that matches this JSON Schema:\n" + json.dumps(schema)),
}

# First match wins.
_ERRORS = (
    (litellm.RateLimitError, ProviderRateLimited),
    (litellm.Timeout, ProviderUnavailable),
    (litellm.APIConnectionError, ProviderUnavailable),
    (litellm.ServiceUnavailableError, ProviderUnavailable),
    (litellm.InternalServerError, ProviderUnavailable),
)


def _translate(exc: Exception) -> Exception:
    return next((target(str(exc)) for source, target in _ERRORS if isinstance(exc, source)), exc)


class LiteLLMProvider:
    def __init__(self, *, model: str, litellm_model: str, api_key: str, base_url: str,
                 profile: ModelProfile) -> None:
        self._model = model
        self._target = {"model": litellm_model, "api_key": api_key,
                        "api_base": base_url or None, "timeout": TIMEOUT_SECONDS}
        self._profile = profile
        self.last_usage: dict | None = None

    async def extract_structured(self, system_prompt: str, user_text: str, schema: dict,
                                 image: tuple[bytes, str] | None = None) -> dict:
        content: str | list = user_text
        if image is not None:
            if not self._profile.vision:
                raise ProviderError(f"model {self._model} has no vision entry in models.toml")
            data, media_type = image
            url = f"data:{media_type};base64,{base64.standard_b64encode(data).decode()}"
            content = [{"type": "image_url", "image_url": {"url": url}},
                       {"type": "text", "text": user_text}]
        return await self._json_call("litellm-extract-structured", system_prompt, content,
                                     user_text[:500], schema, MAX_EXTRACT_TOKENS)

    async def generate_json(self, system_prompt: str, user_prompt: str, schema: dict,
                            max_output_tokens: int | None = None) -> dict:
        return await self._json_call("litellm-generate-json", system_prompt, user_prompt,
                                     user_prompt[:500], schema, max_output_tokens or MAX_JSON_TOKENS)

    async def stream_generate(self, system_prompt: str, user_prompt: str) -> AsyncGenerator[str, None]:
        generation = langfuse.start_observation(
            as_type="generation", name="litellm-stream-generate", model=self._model,
            input={"system": system_prompt, "user": user_prompt},
        )
        try:
            stream = await litellm.acompletion(
                **self._target, **self._profile.sampling(),
                max_tokens=self._profile.stream_max_tokens,
                stream=True, stream_options={"include_usage": True},
                messages=self._messages(system_prompt, user_prompt),
            )
            async for chunk in stream:
                if chunk.choices and chunk.choices[0].delta.content:
                    yield chunk.choices[0].delta.content
                self._record(generation, getattr(chunk, "usage", None))
            generation.update(output="<streamed>")
        except Exception as exc:
            self._fail(generation, exc)
        finally:
            generation.end()

    async def _json_call(self, name: str, system_prompt: str, content: str | list,
                         log_input: str, schema: dict, max_tokens: int) -> dict:
        response_format, instruction = _STRUCTURED[self._profile.structured](schema)
        generation = langfuse.start_observation(
            as_type="generation", name=name, model=self._model, input=log_input)
        try:
            response = await litellm.acompletion(
                **self._target, **self._profile.sampling(), max_tokens=max_tokens,
                response_format=response_format,
                messages=self._messages(system_prompt + instruction, content),
            )
            choice = response.choices[0]
            self._record(generation, response.usage)
            if choice.finish_reason == "length":
                raise ProviderTruncated("response truncated at max_tokens")
            data = json.loads(choice.message.content)
            missing = [key for key in schema.get("required", []) if key not in data]
            if missing:
                raise ProviderError(f"reply is missing required keys: {missing}")
            generation.update(output=choice.message.content[:500])
            return data
        except Exception as exc:
            self._fail(generation, exc)
        finally:
            generation.end()

    @staticmethod
    def _messages(system_prompt: str, content: str | list) -> list[dict]:
        return [{"role": "system", "content": system_prompt}, {"role": "user", "content": content}]

    @staticmethod
    def _fail(generation, exc: Exception):
        generation.update(level="ERROR", status_message=str(exc))
        translated = _translate(exc)
        if translated is exc:
            raise exc
        raise translated from exc

    def _record(self, generation, usage) -> None:
        if usage is None:
            return
        self.last_usage = {"input": usage.prompt_tokens or 0, "output": usage.completion_tokens or 0}
        cost = estimate_cost_usd(self._model, self.last_usage["input"], self.last_usage["output"])
        logger.info(
            "LiteLLM call complete | model=%s | input_tokens=%d | output_tokens=%d | cost_usd=%s",
            self._model, self.last_usage["input"], self.last_usage["output"], cost,
        )
        generation.update(usage_details=self.last_usage, cost_details=cost_details(cost),
                          metadata={"cost_usd": cost})
