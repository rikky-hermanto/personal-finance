"""PF-158 STEP 17: LlmParser's error paths, and how a provider failure becomes a documented code.

The .NET API maps the `detail` code of a 502 to a user-visible message (ai-service.md, "Error
Handling Contract"), so the chain provider -> LlmParser -> `_llm_error_code` -> HTTP detail is
tested end to end with the real adapters over mocked SDKs. Never a real LLM call.
"""
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from httpx import ASGITransport, AsyncClient

from app.config import settings
from app.main import _llm_error_code, app
from app.models import ParseImageRequest, ParseRequest
from app.prompts.superbank_v1 import SYSTEM_PROMPT as SUPERBANK_PROMPT
from app.providers.anthropic import AnthropicProvider
from app.providers.gemini import GeminiProvider
from app.services.llm_parser import (
    EXTRACT_SCHEMA,
    SYSTEM_PROMPT,
    LlmParseError,
    LlmParser,
    _build_system_prompt,
)

GOOD_ROW = {"date": "2026-03-14", "description": "GOPAY MERCHANT", "flow": "DB", "amount_idr": 85000.0}
BAD_ROW = {"date": "not-a-date", "flow": "UNKNOWN", "amount_idr": "not-a-number"}


def _parser_over(extract: AsyncMock) -> LlmParser:
    provider = MagicMock()
    provider.extract_structured = extract
    return LlmParser(provider=provider)


# ── system prompt selection ─────────────────────────────────────────────────

def test_build_system_prompt_uses_the_bank_specific_prompt_for_superbank_in_any_case():
    assert _build_system_prompt("SUPERBANK") == SUPERBANK_PROMPT
    assert _build_system_prompt("superbank") == SUPERBANK_PROMPT


def test_build_system_prompt_names_the_bank_for_other_banks():
    assert _build_system_prompt("BCA") == SYSTEM_PROMPT + "Bank context: BCA."


def test_build_system_prompt_without_a_hint_says_the_bank_is_unknown():
    assert _build_system_prompt(None) == SYSTEM_PROMPT + "Bank context: unknown."


# ── parse ───────────────────────────────────────────────────────────────────

async def test_parse_sends_the_text_and_shared_schema_and_returns_every_valid_row():
    extract = AsyncMock(return_value={"transactions": [GOOD_ROW, GOOD_ROW]})

    response = await _parser_over(extract).parse(ParseRequest(text="14/03/2026 GOPAY 85000", bank_hint="BCA"))

    assert (response.total_parsed, response.skipped_rows) == (2, 0)
    kwargs = extract.await_args.kwargs
    assert kwargs["user_text"] == "14/03/2026 GOPAY 85000"
    assert kwargs["schema"] is EXTRACT_SCHEMA
    assert "Bank context: BCA." in kwargs["system_prompt"]
    assert "image" not in kwargs


async def test_parse_provider_failure_is_wrapped_and_keeps_the_original_as_the_cause():
    original = RuntimeError("503 UNAVAILABLE")
    parser = _parser_over(AsyncMock(side_effect=original))

    with pytest.raises(LlmParseError, match="LLM extraction error: 503 UNAVAILABLE") as caught:
        await parser.parse(ParseRequest(text="some text"))

    assert caught.value.__cause__ is original


async def test_parse_with_no_transactions_key_returns_an_empty_result():
    response = await _parser_over(AsyncMock(return_value={})).parse(ParseRequest(text="some text"))

    assert (response.transactions, response.total_parsed, response.skipped_rows) == ([], 0, 0)


# ── parse_image ─────────────────────────────────────────────────────────────

async def test_parse_image_sends_the_image_with_a_screenshot_prompt():
    extract = AsyncMock(return_value={"transactions": [GOOD_ROW]})

    response = await _parser_over(extract).parse_image(b"\x89PNG", "image/png", ParseImageRequest(bank_hint="Superbank"))

    assert (response.total_parsed, response.skipped_rows) == (1, 0)
    kwargs = extract.await_args.kwargs
    assert kwargs["image"] == (b"\x89PNG", "image/png")
    assert kwargs["user_text"] == "Extract all transactions from this bank statement screenshot."
    assert kwargs["system_prompt"] == SUPERBANK_PROMPT
    assert kwargs["schema"] is EXTRACT_SCHEMA


async def test_parse_image_skips_invalid_rows_and_counts_them():
    extract = AsyncMock(return_value={"transactions": [GOOD_ROW, BAD_ROW, GOOD_ROW]})

    response = await _parser_over(extract).parse_image(b"\x89PNG", "image/png", ParseImageRequest())

    assert (response.total_parsed, response.skipped_rows) == (2, 1)


async def test_parse_image_provider_failure_is_wrapped_and_keeps_the_original_as_the_cause():
    original = RuntimeError("529 overloaded")
    parser = _parser_over(AsyncMock(side_effect=original))

    with pytest.raises(LlmParseError, match="LLM extraction error: 529 overloaded") as caught:
        await parser.parse_image(b"\x89PNG", "image/png", ParseImageRequest())

    assert caught.value.__cause__ is original


# ── _llm_error_code ─────────────────────────────────────────────────────────

@pytest.mark.parametrize(
    "cause, code",
    [
        ("Response truncated — statement too long", "response_truncated"),
        ("stop_reason=max_tokens", "response_truncated"),
        ("429 RESOURCE_EXHAUSTED", "llm_rate_limited"),
        ("Rate limit reached for requests", "llm_rate_limited"),
        ("You exceeded your current quota", "llm_rate_limited"),
        ("503 UNAVAILABLE", "provider_unavailable"),
        ("The model is experiencing high demand", "provider_unavailable"),
        ("Overloaded", "provider_unavailable"),
        ("Request timed out", "provider_unavailable"),
        ("Expecting value: line 1 column 1 (char 0)", "llm_parse_error"),
        ("", "llm_parse_error"),
    ],
)
def test_llm_error_code_maps_the_provider_text_to_a_documented_code(cause, code):
    wrapped = LlmParseError(f"LLM extraction error: {cause}")
    wrapped.__cause__ = RuntimeError(cause)

    assert _llm_error_code(wrapped) == code


def test_llm_error_code_reads_the_wrapped_exception_not_the_wrapper():
    # The wrapper's own text says "extraction error"; only the cause decides the code.
    wrapped = LlmParseError("LLM extraction error: boom")
    wrapped.__cause__ = RuntimeError("429 too many requests")

    assert _llm_error_code(wrapped) == "llm_rate_limited"


def test_llm_error_code_with_no_cause_falls_back_to_the_exception_itself():
    assert _llm_error_code(LlmParseError("Response truncated")) == "response_truncated"


# ── provider -> code, with the real adapters over mocked SDKs ───────────────

def _anthropic_provider(create: AsyncMock) -> AnthropicProvider:
    with patch("app.providers.anthropic.AsyncAnthropic") as sdk:
        sdk.return_value.messages.create = create
        provider = AnthropicProvider(api_key="test-key")
    return provider


def _gemini_provider(generate_content: AsyncMock) -> GeminiProvider:
    provider = GeminiProvider(api_key="test-key")
    provider._client = MagicMock(**{"aio.models.generate_content": generate_content})
    return provider


def _anthropic_message(stop_reason: str, content: list) -> SimpleNamespace:
    return SimpleNamespace(
        stop_reason=stop_reason, content=content,
        usage=SimpleNamespace(input_tokens=1, output_tokens=1),
    )


def _failing_provider(case: str):
    """A real adapter whose SDK fails in the way named by `case`."""
    if case == "anthropic max_tokens":
        message = _anthropic_message("max_tokens", [SimpleNamespace(type="tool_use", input={"transactions": []})])
        return _anthropic_provider(AsyncMock(return_value=message))
    if case == "anthropic no tool block":
        message = _anthropic_message("end_turn", [SimpleNamespace(type="text", text="sorry")])
        return _anthropic_provider(AsyncMock(return_value=message))
    if case == "anthropic overloaded":
        return _anthropic_provider(AsyncMock(side_effect=RuntimeError("529 overloaded_error")))
    if case == "gemini rate limit":
        return _gemini_provider(AsyncMock(side_effect=RuntimeError("429 RESOURCE_EXHAUSTED: quota")))
    if case == "gemini unavailable":
        return _gemini_provider(AsyncMock(side_effect=RuntimeError("503 UNAVAILABLE: high demand")))
    if case == "gemini truncated json":
        truncated = SimpleNamespace(
            text='{"transactions": [{"date": "2026-03-14", "descr',
            usage_metadata=SimpleNamespace(prompt_token_count=1, candidates_token_count=1),
        )
        return _gemini_provider(AsyncMock(return_value=truncated))
    raise AssertionError(case)


_PROVIDER_CASES = {
    "anthropic max_tokens": "response_truncated",
    "anthropic no tool block": "llm_parse_error",
    "anthropic overloaded": "provider_unavailable",
    "gemini rate limit": "llm_rate_limited",
    "gemini unavailable": "provider_unavailable",
    # Pins today's behaviour: GeminiProvider never reads finish_reason, so a truncated reply
    # is only caught as unparseable JSON and the documented `response_truncated` code is
    # unreachable on the default provider (PF-158 Notes, "Phase 5 gaps"). A fix that makes
    # Gemini report truncation must change this expectation to "response_truncated".
    "gemini truncated json": "llm_parse_error",
}


@pytest.mark.parametrize("case", list(_PROVIDER_CASES))
async def test_provider_failure_reaches_the_caller_as_the_documented_code(case):
    parser = LlmParser(provider=_failing_provider(case))

    with pytest.raises(LlmParseError) as caught:
        await parser.parse(ParseRequest(text="a very long statement"))

    assert _llm_error_code(caught.value) == _PROVIDER_CASES[case]


@pytest.mark.parametrize("case", list(_PROVIDER_CASES))
async def test_parse_endpoint_returns_502_with_the_code_and_no_provider_text(case, monkeypatch):
    monkeypatch.setattr(settings, "cashflow_pilot_enabled", True)
    monkeypatch.setattr(settings, "internal_api_key", "test-internal-key")
    saved = getattr(app.state, "parser", None)
    app.state.parser = LlmParser(provider=_failing_provider(case))
    try:
        async with AsyncClient(
            transport=ASGITransport(app=app), base_url="http://test",
            headers={"X-Internal-Api-Key": "test-internal-key"},
        ) as client:
            response = await client.post("/parse", json={"text": "a very long statement"})
    finally:
        app.state.parser = saved

    assert response.status_code == 502
    # Exactly the code and nothing else: the provider's own text (ERR-01) never reaches the body.
    assert response.json() == {"detail": _PROVIDER_CASES[case]}
