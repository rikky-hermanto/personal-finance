from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import litellm
import pytest

from app.main import _llm_error_code
from app.providers.catalog import ModelProfile
from app.providers.errors import ProviderError, ProviderRateLimited, ProviderTruncated
from app.providers.litellm_provider import LiteLLMProvider

SCHEMA = {"type": "object", "properties": {"answer": {"type": "string"}}, "required": ["answer"]}


@pytest.fixture(autouse=True)
def no_tracing():
    with patch("app.providers.litellm_provider.langfuse"):
        yield


def _reply(content: str, finish: str = "stop"):
    choice = SimpleNamespace(message=SimpleNamespace(content=content), finish_reason=finish)
    return SimpleNamespace(choices=[choice], usage=SimpleNamespace(prompt_tokens=10, completion_tokens=5))


def _provider(**profile) -> LiteLLMProvider:
    return LiteLLMProvider(model="m", litellm_model="acme/m", api_key="k", base_url="",
                           profile=ModelProfile(**profile))


@pytest.mark.asyncio
@pytest.mark.parametrize("mode", ["json_schema", "json_object"])
async def test_generate_json_structured_mode_follows_the_profile(mode):
    with patch("litellm.acompletion", AsyncMock(return_value=_reply('{"answer": "4"}'))) as call:
        assert await _provider(structured=mode).generate_json("s", "u", SCHEMA) == {"answer": "4"}
    assert call.call_args.kwargs["response_format"]["type"] == mode


@pytest.mark.asyncio
@pytest.mark.parametrize("reply,error", [
    (_reply('{"answer": "4"}', finish="length"), ProviderTruncated),
    (_reply('{"other": 1}'), ProviderError),
])
async def test_generate_json_bad_reply_raises(reply, error):
    with patch("litellm.acompletion", AsyncMock(return_value=reply)), pytest.raises(error):
        await _provider().generate_json("s", "u", SCHEMA)


@pytest.mark.asyncio
async def test_generate_json_rate_limit_is_translated():
    error = litellm.RateLimitError(message="slow down", llm_provider="acme", model="m")
    with patch("litellm.acompletion", AsyncMock(side_effect=error)), pytest.raises(ProviderRateLimited):
        await _provider().generate_json("s", "u", SCHEMA)


@pytest.mark.asyncio
async def test_extract_structured_image_without_vision_raises():
    with pytest.raises(ProviderError, match="vision"):
        await _provider().extract_structured("s", "u", SCHEMA, image=(b"x", "image/png"))


def _raised(error: Exception, cause: Exception) -> Exception:
    error.__cause__ = cause
    return error


@pytest.mark.parametrize("exc", [
    # as the adapter raises it: the typed error carries the SDK error as its cause
    _raised(ProviderRateLimited("slow down"), RuntimeError("boom")),
    # as a parser re-raises it: the typed error is itself the cause
    _raised(RuntimeError("LLM extraction error"), ProviderRateLimited("slow down")),
])
def test_llm_error_code_trusts_a_typed_error_raised_or_wrapped(exc):
    assert _llm_error_code(exc) == "llm_rate_limited"
