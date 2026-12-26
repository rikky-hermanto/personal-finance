"""Rows an LLM can return that parse cleanly but mean something else. The provider is always mocked."""
from unittest.mock import AsyncMock, MagicMock

import fitz
import pytest
from httpx import ASGITransport, AsyncClient

from app.config import settings
from app.main import app
from app.models import ParseRequest
from app.services.llm_parser import EXTRACT_SCHEMA, SYSTEM_PROMPT, LlmParser
from app.services.pdf_extractor import PdfExtractor

GOOD = {"date": "2026-03-14", "description": "KOPI", "flow": "DB", "amount_idr": 85000.0}


async def _parse(*rows):
    provider = MagicMock()
    provider.extract_structured = AsyncMock(return_value={"transactions": list(rows)})
    return await LlmParser(provider=provider).parse(ParseRequest(text="statement"))


@pytest.mark.parametrize("change", [
    {"amount_idr": "105.000"},               # used to become 105.0
    {"amount_idr": True},
    {"amount_idr": float("nan")},
    {"amount_idr": float("inf")},
    {"statement_balance": "1.250.000"},
    {"flow": "CR", "amount_idr": -500.0},     # the sign and the flow disagree
    {"date": "03/04/2026"},                   # 3 April or 4 March
    {"date": "2026-02-30"},
    {"date": "0026-03-14"},
    {"date": "14 Mar"},
    {"currency": "USD", "amount_idr": 50.0},  # 50 dollars must not become 50 rupiah
], ids=str)
async def test_parse_unclear_value_skips_and_counts_only_that_row(change):
    response = await _parse(GOOD, {**GOOD, **change}, GOOD)

    assert (response.total_parsed, response.skipped_rows) == (2, 1)
    assert all(t.amount_idr == 85000.0 for t in response.transactions)


async def test_parse_debit_with_a_minus_is_stored_positive():
    response = await _parse({**GOOD, "amount_idr": -85000.0})

    assert response.transactions[0].amount_idr == 85000.0


@pytest.mark.parametrize("currency", ["Rp", "rp.", "", "idr"])
async def test_parse_rupiah_in_any_spelling_is_idr(currency):
    response = await _parse({**GOOD, "currency": currency})

    assert response.transactions[0].currency == "IDR"


async def test_parse_foreign_row_with_a_rate_is_kept():
    response = await _parse({**GOOD, "currency": "USD", "exchange_rate": 15800})

    assert (response.transactions[0].currency, response.transactions[0].exchange_rate) == ("USD", 15800.0)


async def test_parse_skipped_row_is_not_written_to_the_log(caplog):
    with caplog.at_level("WARNING"):
        await _parse({**GOOD, "description": "SECRET MERCHANT", "date": "bad"})

    assert "Skipping invalid row" in caplog.text
    assert "SECRET MERCHANT" not in caplog.text


def test_schema_asks_for_the_balance_that_tells_equal_purchases_apart():
    row = EXTRACT_SCHEMA["properties"]["transactions"]["items"]

    assert row["properties"]["statement_balance"]["type"] == "number"
    assert "statement_balance" not in row["required"]
    assert "never calculate it" in SYSTEM_PROMPT


async def test_parse_pdf_scan_without_text_never_reaches_the_model(monkeypatch):
    monkeypatch.setattr(settings, "cashflow_pilot_enabled", True)
    monkeypatch.setattr(settings, "internal_api_key", "test-internal-key")
    parser = AsyncMock(spec=LlmParser)
    monkeypatch.setattr(app.state, "parser", parser, raising=False)
    monkeypatch.setattr(app.state, "pdf_extractor", PdfExtractor(), raising=False)
    scan = fitz.open()
    scan.new_page()
    scan.new_page()

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test",
                           headers={"X-Internal-Api-Key": "test-internal-key"}) as client:
        response = await client.post("/parse-pdf", files={"file": ("scan.pdf", scan.tobytes(), "application/pdf")})

    assert (response.status_code, response.json()) == (422, {"detail": "pdf_unreadable"})
    parser.parse.assert_not_awaited()
