"""PF-158 STEP 16: GeminiProvider against a mocked google.genai client.

No real call is ever made: the SDK client is replaced by a MagicMock whose
`aio.models.generate_content` is an AsyncMock, and the Langfuse singleton is replaced so each
test can see what was recorded on the generation.

Pinned from .claude/rules/ai-service.md: structured output is requested with a response schema,
temperature is 0.0, token usage is logged, and a failure is re-raised (never swallowed).
"""
import json
import logging
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from google.genai import types

from app.providers.base import LlmProvider
from app.providers.gemini import GeminiProvider

SCHEMA = {"type": "object", "properties": {"transactions": {"type": "array"}}}
SYSTEM = "You extract bank transactions."
EXTRACTION = {"transactions": [{"date": "2026-03-01", "description": "KOPI", "flow": "DB", "amount_idr": 25000}]}


def _response(payload, prompt_tokens: int = 100, output_tokens: int = 200) -> MagicMock:
    """A generate_content response: .text is the JSON string, .usage_metadata carries the counts."""
    response = MagicMock()
    response.text = payload if isinstance(payload, str) else json.dumps(payload)
    response.usage_metadata.prompt_token_count = prompt_tokens
    response.usage_metadata.candidates_token_count = output_tokens
    return response


@pytest.fixture
def generation():
    """The Langfuse generation every call records on; the module singleton is replaced."""
    generation = MagicMock()
    with patch("app.providers.gemini.langfuse") as langfuse:
        langfuse.start_observation.return_value = generation
        yield generation


@pytest.fixture
def client():
    return MagicMock(**{"aio.models.generate_content": AsyncMock()})


@pytest.fixture
def provider(generation, client) -> GeminiProvider:
    provider = GeminiProvider(api_key="test-key", model="gemini-2.5-flash")
    provider._client = client
    return provider


def _config(client: MagicMock) -> types.GenerateContentConfig:
    return client.aio.models.generate_content.await_args.kwargs["config"]


# ── client construction ─────────────────────────────────────────────────────

def test_get_client_without_an_api_key_raises_a_clear_error():
    with pytest.raises(ValueError, match="GEMINI_API_KEY is not set"):
        GeminiProvider(api_key="")._get_client()


def test_get_client_builds_the_sdk_client_once_and_reuses_it():
    with patch("app.providers.gemini.genai.Client") as sdk:
        provider = GeminiProvider(api_key="test-key")
        first, second = provider._get_client(), provider._get_client()

    assert first is second is sdk.return_value
    sdk.assert_called_once_with(api_key="test-key")


def test_provider_satisfies_the_llm_provider_contract():
    assert isinstance(GeminiProvider(api_key="test-key"), LlmProvider)


# ── extract_structured ──────────────────────────────────────────────────────

async def test_extract_structured_requests_json_schema_output_at_temperature_zero(provider, client):
    client.aio.models.generate_content.return_value = _response(EXTRACTION)

    result = await provider.extract_structured(SYSTEM, "statement text", SCHEMA)

    assert result == EXTRACTION
    kwargs = client.aio.models.generate_content.await_args.kwargs
    assert kwargs["model"] == "gemini-2.5-flash"
    assert kwargs["contents"] == "statement text"
    config = _config(client)
    assert config.response_mime_type == "application/json"   # structured output, never free text
    assert config.response_schema == SCHEMA
    assert config.temperature == 0.0                          # extraction is deterministic
    assert config.system_instruction == SYSTEM


async def test_extract_structured_with_an_image_sends_the_image_part_then_the_text_part(provider, client):
    client.aio.models.generate_content.return_value = _response(EXTRACTION)

    await provider.extract_structured(SYSTEM, "read this", SCHEMA, image=(b"\x89PNG", "image/png"))

    image_part, text_part = client.aio.models.generate_content.await_args.kwargs["contents"]
    assert image_part.inline_data.mime_type == "image/png"
    assert image_part.inline_data.data == b"\x89PNG"
    assert text_part.text == "read this"


async def test_extract_structured_records_and_logs_token_usage(provider, client, generation, caplog):
    client.aio.models.generate_content.return_value = _response(EXTRACTION, 100, 200)

    with caplog.at_level(logging.INFO, logger="app.providers.gemini"):
        await provider.extract_structured(SYSTEM, "statement text", SCHEMA)

    assert provider.last_usage == {"input": 100, "output": 200}
    assert "input_tokens=100" in caplog.text and "output_tokens=200" in caplog.text
    update = generation.update.call_args.kwargs
    assert update["usage_details"] == {"input": 100, "output": 200}
    # Reason: gemini-2.5-flash is retired and bills as gemini-3.5-flash-lite ($0.30/$2.50).
    assert update["cost_details"] == {"usd": pytest.approx(100 * 0.30 / 1e6 + 200 * 2.50 / 1e6)}
    generation.end.assert_called_once_with()


async def test_extract_structured_provider_failure_is_recorded_and_re_raised(provider, client, generation):
    client.aio.models.generate_content.side_effect = RuntimeError("503 UNAVAILABLE: model overloaded")

    with pytest.raises(RuntimeError, match="503 UNAVAILABLE"):
        await provider.extract_structured(SYSTEM, "statement text", SCHEMA)

    generation.update.assert_called_once_with(level="ERROR", status_message="503 UNAVAILABLE: model overloaded")
    generation.end.assert_called_once_with()
    assert provider.last_usage is None


async def test_extract_structured_malformed_json_raises_instead_of_returning_partial_rows(provider, client, generation):
    # A cut-off JSON document must fail loudly: partial data creates phantom duplicates.
    client.aio.models.generate_content.return_value = _response('{"transactions": [{"date": "2026-03-01", "descr')

    with pytest.raises(json.JSONDecodeError):
        await provider.extract_structured(SYSTEM, "statement text", SCHEMA)

    assert generation.update.call_args.kwargs["level"] == "ERROR"


# ── generate_json ───────────────────────────────────────────────────────────

async def test_generate_json_requests_json_schema_output_at_temperature_zero(provider, client):
    client.aio.models.generate_content.return_value = _response({"category": "Food"}, 12, 3)

    result = await provider.generate_json(SYSTEM, "classify KOPI", SCHEMA)

    assert result == {"category": "Food"}
    assert client.aio.models.generate_content.await_args.kwargs["contents"] == "classify KOPI"
    config = _config(client)
    assert config.response_mime_type == "application/json"
    assert config.response_schema == SCHEMA
    assert config.temperature == 0.0
    assert config.max_output_tokens is None                  # None: the SDK omits the cap
    assert provider.last_usage == {"input": 12, "output": 3}


async def test_generate_json_passes_the_output_cap_to_the_sdk(provider, client):
    client.aio.models.generate_content.return_value = _response({"category": "Food"})

    await provider.generate_json(SYSTEM, "classify KOPI", SCHEMA, max_output_tokens=512)

    assert _config(client).max_output_tokens == 512


async def test_generate_json_records_usage_on_the_generation(provider, client, generation):
    client.aio.models.generate_content.return_value = _response({"category": "Food"}, 40, 10)

    await provider.generate_json(SYSTEM, "classify KOPI", SCHEMA)

    assert generation.update.call_args.kwargs["usage_details"] == {"input": 40, "output": 10}
    generation.end.assert_called_once_with()


async def test_generate_json_failure_is_recorded_and_re_raised(provider, client, generation):
    client.aio.models.generate_content.side_effect = RuntimeError("429 RESOURCE_EXHAUSTED")

    with pytest.raises(RuntimeError, match="429"):
        await provider.generate_json(SYSTEM, "classify KOPI", SCHEMA)

    generation.update.assert_called_once_with(level="ERROR", status_message="429 RESOURCE_EXHAUSTED")
    generation.end.assert_called_once_with()


# ── stream_generate ─────────────────────────────────────────────────────────

def _chunk(text: str | None, usage=None, finish_reason=None) -> SimpleNamespace:
    candidates = [SimpleNamespace(finish_reason=finish_reason)] if finish_reason is not None else None
    return SimpleNamespace(text=text, usage_metadata=usage, candidates=candidates)


def _stream_returning(client: MagicMock, chunks: list, fail_with: Exception | None = None) -> None:
    """generate_content_stream is awaited, and the awaited value is the async iterator."""
    async def iterate():
        for chunk in chunks:
            yield chunk
        if fail_with is not None:
            raise fail_with

    client.aio.models.generate_content_stream = AsyncMock(return_value=iterate())


async def _drain(provider: GeminiProvider) -> list[str]:
    return [token async for token in provider.stream_generate(SYSTEM, "narrate")]


async def test_stream_generate_yields_text_chunks_and_skips_empty_ones(provider, client):
    usage = SimpleNamespace(prompt_token_count=30, candidates_token_count=8)
    _stream_returning(client, [_chunk("Total "), _chunk(None), _chunk(""), _chunk("Rp 50.000", usage, "STOP")])

    assert await _drain(provider) == ["Total ", "Rp 50.000"]

    kwargs = client.aio.models.generate_content_stream.await_args.kwargs
    assert kwargs["model"] == "gemini-2.5-flash" and kwargs["contents"] == "narrate"
    assert kwargs["config"].temperature == 0.0
    assert kwargs["config"].max_output_tokens == 1024
    assert kwargs["config"].system_instruction == SYSTEM


async def test_stream_generate_records_final_usage_and_finish_reason(provider, client, generation):
    usage = SimpleNamespace(prompt_token_count=30, candidates_token_count=8)
    _stream_returning(client, [_chunk("Hi"), _chunk("!", usage, "STOP")])

    await _drain(provider)

    update = generation.update.call_args.kwargs
    assert update["usage_details"] == {"input": 30, "output": 8}
    assert update["metadata"]["finish_reason"] == "STOP"
    # Reason: gemini-2.5-flash is retired and bills as gemini-3.5-flash-lite ($0.30/$2.50).
    assert update["cost_details"] == {"usd": pytest.approx(30 * 0.30 / 1e6 + 8 * 2.50 / 1e6)}
    generation.end.assert_called_once_with()


async def test_stream_generate_without_usage_metadata_records_no_usage(provider, client, generation):
    _stream_returning(client, [_chunk("Hi")])

    assert await _drain(provider) == ["Hi"]

    update = generation.update.call_args.kwargs
    assert update["usage_details"] is None
    assert update["cost_details"] == {"usd": 0.0}
    assert update["metadata"]["finish_reason"] is None


async def test_stream_generate_with_no_chunks_still_closes_the_generation(provider, client, generation):
    _stream_returning(client, [])

    assert await _drain(provider) == []

    generation.end.assert_called_once_with()


async def test_stream_generate_failure_midway_is_recorded_and_re_raised(provider, client, generation):
    _stream_returning(client, [_chunk("Hi")], fail_with=RuntimeError("stream dropped"))

    with pytest.raises(RuntimeError, match="stream dropped"):
        await _drain(provider)

    generation.update.assert_called_once_with(level="ERROR", status_message="stream dropped")
    generation.end.assert_called_once_with()
