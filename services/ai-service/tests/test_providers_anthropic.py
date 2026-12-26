"""PF-158 STEP 16: AnthropicProvider against a mocked anthropic.AsyncAnthropic.

No real call is ever made: the SDK class is replaced before the provider is built, and the
Langfuse singleton is replaced so each test can see what was recorded on the generation.

Pinned from .claude/rules/ai-service.md: extraction forces a named `tool_use`, temperature is 0.0,
`stop_reason == "max_tokens"` is a hard error, and token usage is logged.
"""
import base64
import logging
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from app.providers.anthropic import AnthropicProvider
from app.providers.base import LlmProvider

SCHEMA = {"type": "object", "properties": {"transactions": {"type": "array"}}}
SYSTEM = "You extract bank transactions."
EXTRACTION = {"transactions": [{"date": "2026-03-01", "description": "KOPI", "flow": "DB", "amount_idr": 25000}]}


def _message(content: list, stop_reason: str = "tool_use", input_tokens: int = 100, output_tokens: int = 200):
    return SimpleNamespace(
        content=content,
        stop_reason=stop_reason,
        usage=SimpleNamespace(input_tokens=input_tokens, output_tokens=output_tokens),
    )


def _tool_use(payload: dict) -> SimpleNamespace:
    return SimpleNamespace(type="tool_use", input=payload)


def _text(text: str = "no tool needed") -> SimpleNamespace:
    return SimpleNamespace(type="text", text=text)


@pytest.fixture
def generation():
    """The Langfuse generation every call records on; the module singleton is replaced."""
    generation = MagicMock()
    with patch("app.providers.anthropic.langfuse") as langfuse:
        langfuse.start_observation.return_value = generation
        yield generation


@pytest.fixture
def sdk():
    """The AsyncAnthropic instance the provider builds; `messages.create` is an AsyncMock."""
    with patch("app.providers.anthropic.AsyncAnthropic") as cls:
        instance = MagicMock()
        instance.messages.create = AsyncMock()
        cls.return_value = instance
        instance.cls = cls
        yield instance


@pytest.fixture
def provider(sdk, generation) -> AnthropicProvider:
    return AnthropicProvider(api_key="test-key", model="claude-sonnet-4-6")


def _create_kwargs(sdk: MagicMock) -> dict:
    return sdk.messages.create.await_args.kwargs


# ── construction ────────────────────────────────────────────────────────────

def test_provider_builds_the_sdk_client_with_its_api_key(provider, sdk):
    sdk.cls.assert_called_once_with(api_key="test-key")


def test_provider_satisfies_the_llm_provider_contract(provider):
    assert isinstance(provider, LlmProvider)


# ── extract_structured ──────────────────────────────────────────────────────

async def test_extract_structured_forces_the_named_tool_at_temperature_zero(provider, sdk):
    sdk.messages.create.return_value = _message([_tool_use(EXTRACTION)])

    result = await provider.extract_structured(SYSTEM, "statement text", SCHEMA)

    assert result == EXTRACTION
    kwargs = _create_kwargs(sdk)
    assert kwargs["model"] == "claude-sonnet-4-6"
    assert kwargs["temperature"] == 0.0
    assert kwargs["max_tokens"] == 4096
    assert kwargs["system"] == SYSTEM
    # Forced tool use: dropping tool_choice would let the model answer in free text.
    assert kwargs["tool_choice"] == {"type": "tool", "name": "extract_transactions"}
    [tool] = kwargs["tools"]
    assert tool["name"] == "extract_transactions"
    assert tool["input_schema"] == SCHEMA
    assert kwargs["messages"] == [{"role": "user", "content": "statement text"}]


async def test_extract_structured_with_an_image_sends_a_base64_image_block_then_the_text(provider, sdk):
    sdk.messages.create.return_value = _message([_tool_use(EXTRACTION)])

    await provider.extract_structured(SYSTEM, "read this", SCHEMA, image=(b"\x89PNG", "image/png"))

    [message] = _create_kwargs(sdk)["messages"]
    image_block, text_block = message["content"]
    assert image_block == {
        "type": "image",
        "source": {
            "type": "base64",
            "media_type": "image/png",
            "data": base64.standard_b64encode(b"\x89PNG").decode(),
        },
    }
    assert text_block == {"type": "text", "text": "read this"}


async def test_extract_structured_skips_a_leading_text_block_and_returns_the_tool_input(provider, sdk):
    sdk.messages.create.return_value = _message([_text("Here you go."), _tool_use(EXTRACTION)])

    assert await provider.extract_structured(SYSTEM, "statement text", SCHEMA) == EXTRACTION


async def test_extract_structured_records_and_logs_token_usage(provider, sdk, generation, caplog):
    sdk.messages.create.return_value = _message([_tool_use(EXTRACTION)], input_tokens=100, output_tokens=200)

    with caplog.at_level(logging.INFO, logger="app.providers.anthropic"):
        await provider.extract_structured(SYSTEM, "statement text", SCHEMA)

    assert provider.last_usage == {"input": 100, "output": 200}
    assert "input_tokens=100" in caplog.text and "output_tokens=200" in caplog.text
    update = generation.update.call_args.kwargs
    assert update["usage_details"] == {"input": 100, "output": 200}
    # 100 * 3.00 / 1e6 + 200 * 15.00 / 1e6 (claude-sonnet-4-6, app/providers/models.toml)
    assert update["cost_details"] == {"usd": pytest.approx(0.0033)}
    generation.end.assert_called_once_with()


async def test_extract_structured_max_tokens_is_a_hard_error_with_no_rows_returned(provider, sdk, generation):
    # A truncated extraction is worse than a failure: the rows it did return would be partial.
    sdk.messages.create.return_value = _message([_tool_use(EXTRACTION)], stop_reason="max_tokens")

    with pytest.raises(RuntimeError, match="truncated"):
        await provider.extract_structured(SYSTEM, "a very long statement", SCHEMA)

    generation.update.assert_called_once_with(level="ERROR", status_message="max_tokens truncation")
    generation.end.assert_called_once_with()          # closed once, not again by the outer handler
    assert provider.last_usage is None                 # no usage is booked for a rejected response


async def test_extract_structured_without_a_tool_block_raises_and_closes_the_generation_once(provider, sdk, generation):
    sdk.messages.create.return_value = _message([_text()])

    with pytest.raises(ValueError, match="tool_use"):
        await provider.extract_structured(SYSTEM, "statement text", SCHEMA)

    generation.update.assert_called_once_with(level="ERROR", status_message="no tool_use block returned")
    generation.end.assert_called_once_with()


async def test_extract_structured_api_failure_is_recorded_and_re_raised(provider, sdk, generation):
    sdk.messages.create.side_effect = RuntimeError("529 overloaded")

    with pytest.raises(RuntimeError, match="529"):
        await provider.extract_structured(SYSTEM, "statement text", SCHEMA)

    generation.update.assert_called_once_with(level="ERROR", status_message="529 overloaded")
    generation.end.assert_called_once_with()


# ── generate_json ───────────────────────────────────────────────────────────

async def test_generate_json_forces_tool_use_at_temperature_zero_with_the_classify_default_cap(provider, sdk):
    sdk.messages.create.return_value = _message([_tool_use({"category": "Food"})], input_tokens=12, output_tokens=3)

    result = await provider.generate_json(SYSTEM, "classify KOPI", SCHEMA)

    assert result == {"category": "Food"}
    kwargs = _create_kwargs(sdk)
    assert kwargs["temperature"] == 0.0
    assert kwargs["max_tokens"] == 256                # classify-sized default (base.py contract)
    assert kwargs["tool_choice"] == {"type": "any"}
    [tool] = kwargs["tools"]
    assert tool["name"] == "classify" and tool["input_schema"] == SCHEMA
    assert kwargs["messages"] == [{"role": "user", "content": "classify KOPI"}]
    assert provider.last_usage == {"input": 12, "output": 3}


async def test_generate_json_passes_the_output_cap_through(provider, sdk):
    sdk.messages.create.return_value = _message([_tool_use({"category": "Food"})])

    await provider.generate_json(SYSTEM, "classify KOPI", SCHEMA, max_output_tokens=1024)

    assert _create_kwargs(sdk)["max_tokens"] == 1024


async def test_generate_json_records_usage_on_the_generation(provider, sdk, generation):
    sdk.messages.create.return_value = _message([_tool_use({"category": "Food"})], input_tokens=40, output_tokens=10)

    await provider.generate_json(SYSTEM, "classify KOPI", SCHEMA)

    assert generation.update.call_args.kwargs["usage_details"] == {"input": 40, "output": 10}
    generation.end.assert_called_once_with()


async def test_generate_json_without_a_tool_block_raises_and_records_the_error(provider, sdk, generation):
    # `next(...)` over an empty generator raises StopIteration, which a coroutine turns into RuntimeError.
    sdk.messages.create.return_value = _message([_text()])

    with pytest.raises(RuntimeError):
        await provider.generate_json(SYSTEM, "classify KOPI", SCHEMA)

    assert generation.update.call_args.kwargs["level"] == "ERROR"
    generation.end.assert_called_once_with()


async def test_generate_json_api_failure_is_recorded_and_re_raised(provider, sdk, generation):
    sdk.messages.create.side_effect = RuntimeError("429 rate limit")

    with pytest.raises(RuntimeError, match="429"):
        await provider.generate_json(SYSTEM, "classify KOPI", SCHEMA)

    generation.update.assert_called_once_with(level="ERROR", status_message="429 rate limit")
    generation.end.assert_called_once_with()


# ── stream_generate ─────────────────────────────────────────────────────────

class _FakeStream:
    """What `client.messages.stream(...)` returns: an async context manager over a text stream."""

    def __init__(self, tokens: list[str], final=None, fail_with: Exception | None = None, fail_on_enter=False):
        self._tokens, self._final, self._fail_with, self._fail_on_enter = tokens, final, fail_with, fail_on_enter
        self.get_final_message = AsyncMock(return_value=final)

    async def __aenter__(self):
        if self._fail_on_enter:
            raise self._fail_with
        return self

    async def __aexit__(self, *exc_info):
        return False

    @property
    def text_stream(self):
        async def iterate():
            for token in self._tokens:
                yield token
            if self._fail_with is not None:
                raise self._fail_with
        return iterate()


def _final(stop_reason: str = "end_turn", input_tokens: int = 30, output_tokens: int = 8):
    return SimpleNamespace(
        stop_reason=stop_reason,
        usage=SimpleNamespace(input_tokens=input_tokens, output_tokens=output_tokens),
    )


async def _drain(provider: AnthropicProvider) -> list[str]:
    return [token async for token in provider.stream_generate(SYSTEM, "narrate")]


async def test_stream_generate_yields_text_and_requests_zero_temperature_with_the_stream_cap(provider, sdk):
    sdk.messages.stream = MagicMock(return_value=_FakeStream(["Total ", "Rp 50.000"], _final()))

    assert await _drain(provider) == ["Total ", "Rp 50.000"]

    kwargs = sdk.messages.stream.call_args.kwargs
    assert kwargs["model"] == "claude-sonnet-4-6"
    assert kwargs["temperature"] == 0.0
    assert kwargs["max_tokens"] == 1024
    assert kwargs["system"] == SYSTEM
    assert kwargs["messages"] == [{"role": "user", "content": "narrate"}]


async def test_stream_generate_records_final_usage_and_stop_reason(provider, sdk, generation):
    sdk.messages.stream = MagicMock(return_value=_FakeStream(["Hi"], _final("end_turn", 30, 8)))

    await _drain(provider)

    update = generation.update.call_args.kwargs
    assert update["usage_details"] == {"input": 30, "output": 8}
    assert update["metadata"]["stop_reason"] == "end_turn"
    # 30 * 3.00 / 1e6 + 8 * 15.00 / 1e6
    assert update["cost_details"] == {"usd": pytest.approx(0.00021)}
    generation.end.assert_called_once_with()


async def test_stream_generate_warns_when_the_answer_was_cut_off_at_max_tokens(provider, sdk, caplog):
    sdk.messages.stream = MagicMock(return_value=_FakeStream(["Half an ans"], _final("max_tokens")))

    with caplog.at_level(logging.WARNING, logger="app.providers.anthropic"):
        assert await _drain(provider) == ["Half an ans"]

    assert "truncated at max_tokens" in caplog.text


async def test_stream_generate_failure_midway_is_recorded_and_re_raised(provider, sdk, generation):
    sdk.messages.stream = MagicMock(return_value=_FakeStream(["Hi"], fail_with=RuntimeError("stream dropped")))

    with pytest.raises(RuntimeError, match="stream dropped"):
        await _drain(provider)

    generation.update.assert_called_once_with(level="ERROR", status_message="stream dropped")
    generation.end.assert_called_once_with()


async def test_stream_generate_failure_opening_the_stream_is_recorded_and_re_raised(provider, sdk, generation):
    sdk.messages.stream = MagicMock(
        return_value=_FakeStream([], fail_with=RuntimeError("401 invalid x-api-key"), fail_on_enter=True)
    )

    with pytest.raises(RuntimeError, match="401"):
        await _drain(provider)

    generation.update.assert_called_once_with(level="ERROR", status_message="401 invalid x-api-key")
    generation.end.assert_called_once_with()
