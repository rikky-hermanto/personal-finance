import logging

from app.providers.base import LlmProvider
from app.models import ParseImageRequest, ParseRequest, ParseResponse, TransactionResult
from app.prompts.superbank_v1 import SYSTEM_PROMPT as _SUPERBANK_PROMPT

logger = logging.getLogger(__name__)


class LlmParseError(Exception):
    pass


# Shared extraction schema — both providers receive this exact dict.
# Gemini maps it to response_schema; Anthropic maps it to tool input_schema.
EXTRACT_SCHEMA = {
    "type": "object",
    "properties": {
        "transactions": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "date":          {"type": "string", "description": "ISO 8601: YYYY-MM-DD"},
                    "description":   {"type": "string"},
                    "remarks":       {"type": "string", "description": "Secondary description or memo"},
                    "flow":          {"type": "string", "enum": ["DB", "CR"]},
                    "type":          {"type": "string", "enum": ["Expense", "Income"]},
                    "amount_idr":    {"type": "number"},
                    "currency":      {"type": "string"},
                    "exchange_rate": {"type": "number"},
                    # Without the balance, two equal purchases on one day look like a duplicate, and
                    # the import drops the second. Example: 84688.24. Maps to TransactionDto.StatementBalance.
                    "statement_balance": {"type": "number", "description": "Running balance printed on this row; omit if there is none"},
                    "account_name":  {"type": "string"},
                    "raw_text":      {"type": "string"},
                },
                "required": ["date", "description", "flow", "amount_idr"],
            },
        }
    },
    "required": ["transactions"],
}

SYSTEM_PROMPT = (
    "You are a financial data extraction assistant. "
    "Extract ALL transactions from the bank statement text. "
    "Normalize dates to YYYY-MM-DD format. "
    "Use DB for debit/withdrawal, CR for credit/deposit. "
    "Set type to Expense for DB and Income for CR unless context clearly indicates otherwise. "
    "Populate remarks with any secondary description, reference number, or memo field present. "
    "Set statement_balance to the running balance printed on the same row. Omit it when none is printed; never calculate it. "
)

# Bank-specific prompt overrides keyed by bank_hint value (uppercase).
# Adding a new bank: one entry here + one new prompts/{bank}_v1.py file.
_BANK_PROMPTS: dict[str, str] = {
    "SUPERBANK": _SUPERBANK_PROMPT,
}


def _build_system_prompt(bank_hint: str | None) -> str:
    hint = (bank_hint or "").upper()
    if hint in _BANK_PROMPTS:
        return _BANK_PROMPTS[hint]
    return SYSTEM_PROMPT + f"Bank context: {bank_hint or 'unknown'}."


class LlmParser:
    def __init__(self, provider: LlmProvider) -> None:
        self._provider = provider

    async def parse(self, request: ParseRequest) -> ParseResponse:
        system = _build_system_prompt(request.bank_hint)

        try:
            result = await self._provider.extract_structured(
                system_prompt=system,
                user_text=request.text,
                schema=EXTRACT_SCHEMA,
            )
        except Exception as e:
            logger.error("LLM extraction failed: %s", e)
            raise LlmParseError(f"LLM extraction error: {e}") from e

        raw_rows = result.get("transactions", [])
        parsed, skipped = [], 0
        for row in raw_rows:
            try:
                parsed.append(TransactionResult(**row))
            except Exception as e:
                # Not the row: it is a line of someone's bank statement.
                logger.warning("Skipping invalid row | error=%s", type(e).__name__)
                skipped += 1

        logger.info("Parse complete | parsed=%d | skipped=%d", len(parsed), skipped)
        return ParseResponse(
            transactions=parsed,
            total_parsed=len(parsed),
            skipped_rows=skipped,
        )

    async def parse_image(self, image_bytes: bytes, media_type: str, request: ParseImageRequest) -> ParseResponse:
        system = _build_system_prompt(request.bank_hint)
        user_text = "Extract all transactions from this bank statement screenshot."

        try:
            result = await self._provider.extract_structured(
                system_prompt=system,
                user_text=user_text,
                schema=EXTRACT_SCHEMA,
                image=(image_bytes, media_type),
            )
        except Exception as e:
            logger.error("LLM image extraction failed: %s", e)
            raise LlmParseError(f"LLM extraction error: {e}") from e

        raw_rows = result.get("transactions", [])
        parsed, skipped = [], 0
        for row in raw_rows:
            try:
                parsed.append(TransactionResult(**row))
            except Exception as e:
                # Not the row: it is a line of someone's bank statement.
                logger.warning("Skipping invalid row | error=%s", type(e).__name__)
                skipped += 1

        logger.info("Image parse complete | parsed=%d | skipped=%d", len(parsed), skipped)
        return ParseResponse(
            transactions=parsed,
            total_parsed=len(parsed),
            skipped_rows=skipped,
        )
