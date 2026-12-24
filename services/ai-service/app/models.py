import re
from datetime import date as calendar_date
from enum import Enum
from typing import Literal
from decimal import Decimal
from pydantic import BaseModel, Field, ConfigDict, field_validator, model_validator


class FlowType(str, Enum):
    DB = "DB"   # Debit / withdrawal
    CR = "CR"   # Credit / deposit


_ISO_DATE = re.compile(r"((?:19|20)\d{2}-\d{2}-\d{2})(?:T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})?)?")


class TransactionResult(BaseModel):
    """One extracted row. A value that could be misread fails validation, and the parser counts the
    row as skipped, because a wrong amount or date in the preview looks like a normal one."""

    date: str                                          # ISO 8601: YYYY-MM-DD
    description: str
    remarks: str = ""                                  # secondary bank description
    flow: FlowType
    type: Literal["Expense", "Income"] = "Expense"    # categorization hint
    amount_idr: float = Field(allow_inf_nan=False)     # positive: flow carries the direction
    currency: str = "IDR"
    exchange_rate: float | None = Field(default=None, allow_inf_nan=False)      # Wise FX only, null for IDR banks
    statement_balance: float | None = Field(default=None, allow_inf_nan=False)  # balance from bank statement
    account_name: str = ""
    category: str = "Uncategorized"                    # .NET ICategoryRuleService re-categorizes
    raw_text: str = ""                                 # original bank line (audit trail)

    @field_validator("date")
    @classmethod
    def _date_is_iso(cls, value: str) -> str:
        match = _ISO_DATE.fullmatch(value)
        if match is None:
            raise ValueError("date is not ISO 8601")
        calendar_date.fromisoformat(match.group(1))  # raises for 2025-02-30
        return value

    @field_validator("amount_idr", "exchange_rate", "statement_balance", mode="before")
    @classmethod
    def _number_is_not_text(cls, value: object) -> object:
        """Pydantic would turn the text "105.000" (105 thousand rupiah) into 105.0."""
        if isinstance(value, (str, bool)):
            raise ValueError("expected a JSON number")
        return value

    @model_validator(mode="after")
    def _amount_has_one_reading(self) -> "TransactionResult":
        if self.amount_idr < 0:
            # A minus on a debit repeats what flow says. On a credit, one of the two is wrong.
            if self.flow is not FlowType.DB:
                raise ValueError("credit with a negative amount")
            self.amount_idr = -self.amount_idr
        self.currency = self.currency.strip().upper() or "IDR"
        if self.currency.rstrip(".") == "RP":
            self.currency = "IDR"
        if self.currency != "IDR" and self.exchange_rate is None:
            raise ValueError("foreign amount without an exchange rate may not be in rupiah")
        return self


class ParseRequest(BaseModel):
    text: str = Field(..., min_length=1)
    bank_hint: str | None = None   # e.g. "bca", "neobank" — used in system prompt


class ParseResponse(BaseModel):
    transactions: list[TransactionResult]
    total_parsed: int
    skipped_rows: int = 0          # rows that failed Pydantic validation


class PdfParseResponse(ParseResponse):
    pages_processed: int


class ParseImageRequest(BaseModel):
    bank_hint: str | None = None   # e.g. "jago", "superbank"


class HealthResponse(BaseModel):
    status: str
    version: str

class CategorizeRequest(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    description: str
    remarks: str = ""
    flow: Literal["DB", "CR"]
    amount_idr: Decimal
    account_name: str = ""
    available_categories: list[str]

class CategorizeResponse(BaseModel):
    category: str
    confidence: float = Field(ge=0.0, le=1.0)
    # Consumers must opt in before persisting a reusable rule. Missing metadata
    # therefore remains conservative across mixed-version deployments.
    rule_seed_allowed: bool = False

class SuggestCategoriesRequest(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    merchant_patterns: list[str]
    available_categories: list[str]

class MerchantSuggestion(BaseModel):
    merchant_pattern: str
    suggested_category: str
    suggested_keyword: str
    confidence: float

class SuggestCategoriesResponse(BaseModel):
    suggestions: list[MerchantSuggestion]


# ── Portfolio Review ──────────────────────────────────────────────────────────

class PortfolioHolding(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    ticker: str | None = None
    name: str
    asset_class: Literal["equity", "bond", "crypto", "forex", "commodity", "property", "cash", "other"]
    sector: str | None = None
    allocation_pct: Decimal | None = None
    quantity: Decimal | None = None
    avg_buy_price: Decimal | None = None


class PortfolioReviewRequest(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    setup_name: str
    archetype: dict   # full archetype context block sent to AI
    snapshot_label: str
    total_value: Decimal | None = None
    currency: str = "IDR"
    holdings: list[PortfolioHolding]


# 7-section analysis response — each section is a flexible dict so the schema
# can evolve without breaking the .NET DTO (raw JsonObject on the .NET side).

class PortfolioReviewResponse(BaseModel):
    diagnostics: dict
    holdings_evaluation: dict
    macro_map: dict
    scenarios: dict
    resilience_test: dict
    decision_tree: dict
    recommended_portfolio: dict
    provider: str = ""    # which provider and model produced this review (set by the service, PF-157)
    model: str = ""


# ── RAG: Embeddings + Search ──────────────────────────────────────────────────

class EmbedItem(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    transaction_id: int
    description: str
    remarks: str = ""
    category: str = ""
    wallet: str = ""


class EmbedTransactionsRequest(BaseModel):
    items: list[EmbedItem]


class EmbedTransactionsResponse(BaseModel):
    embedded: int
    skipped: int
    model: str


class SearchRequest(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    query: str = Field(..., min_length=1, max_length=500)
    top_k: int = Field(default=5, ge=1, le=50)
    min_similarity: float = Field(default=0.0, ge=0.0, le=1.0)
    # PF-AI004: optional metadata filters + rerank toggle
    category: str | None = None
    account: str | None = None
    date_from: str | None = Field(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$")
    date_to: str | None = Field(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$")
    rerank: bool = False
    # PF-AI006: hybrid search mode. Default stays "vector" — the live Ch6 eval
    # (2026-07-24, eval_retrieval.py --all) measured hybrid UNDER pure vector
    # on this corpus (MRR@5 0.750 vs 0.771, P@5 0.467 vs 0.533): RRF pulls
    # bm25's noisier keyword matches into the merged top-5, displacing vector
    # hits that were already perfect. See docs/mentor/topics/advanced-rag-notes.md.
    search_mode: Literal["vector", "bm25", "hybrid"] = "vector"


class SearchResult(BaseModel):
    transaction_id: int
    similarity: float          # 1 - cosine_distance (0..1, higher = more similar)
    description: str
    date: str                  # ISO 8601
    amount_idr: float
    flow: str
    wallet: str
    category: str | None = None   # PF-AI007: historical category — agent evidence


class SearchResponse(BaseModel):
    results: list[SearchResult]
    query: str
    total_found: int


# ── RAG Phase 2: Grounded Q&A ────────────────────────────────────────────────

class QueryPlan(BaseModel):
    """Typed plan produced by QueryPlanner from a raw chat question.

    The model chooses WHAT to query (aggregate vs lookup, dates, categories from
    a closed list); trusted code compiles it to parametrized SQL. It never writes
    SQL and never sees the data.
    """
    model_config = ConfigDict(str_strip_whitespace=True)

    intent: Literal["aggregate", "lookup"]
    date_from: str | None = Field(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$")
    date_to: str | None = Field(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$")
    categories: list[str] = []          # must be ⊆ the known category list
    flow: Literal["DB", "CR"] | None = None
    # A merchant or item narrower than any category ("kopi"): matched against the
    # transaction text, so the question is never answered with a whole category.
    keywords: list[str] = []
    # Superlatives on the lookup path: SQL orders every matching row. Text similarity
    # cannot tell which row is the biggest or the most recent.
    sort: Literal["largest", "smallest", "latest", "earliest"] | None = None

    @field_validator("date_from", "date_to", "flow", "sort", mode="before")
    @classmethod
    def _null_word_is_none(cls, value: object) -> object:
        """Some models write the word "null" in an optional string field instead of omitting it."""
        if isinstance(value, str) and value.strip().lower() in {"", "null", "none"}:
            return None
        return value


class AskRequest(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    query: str = Field(..., min_length=1, max_length=500)
    top_k: int = Field(default=3, ge=1, le=10)        # contexts handed to the LLM
    category: str | None = None
    account: str | None = None
    date_from: str | None = Field(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$")
    date_to: str | None = Field(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$")


class Citation(BaseModel):
    marker: int                # [1], [2] — position referenced in the answer text
    transaction_id: int
    date: str
    description: str
    amount_idr: float
    flow: str
    wallet: str


class AskResponse(BaseModel):
    answer: str
    confident: bool
    citations: list[Citation]
    model: str
    retrieval_ms: float
    generation_ms: float
    intent: str = "lookup"              # "aggregate" | "lookup" — which path served this
    verified: bool = True               # citations/markers validated against real context
    total_idr: float | None = None      # aggregate path only — SQL total, the source of truth


# ── PF-139: Contextual follow-up suggestions ─────────────────────────────────

class FollowUpContext(BaseModel):
    """One citation row, trimmed to what the suggester needs.

    Accepts the frontend's full ContextItem — Pydantic drops transaction_id and
    wallet, which add tokens without steering the suggestions.
    """
    model_config = ConfigDict(str_strip_whitespace=True)

    date: str = ""
    description: str = ""
    amount_idr: float = 0.0
    flow: str = ""


class FollowUpRequest(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    question: str = Field(..., min_length=1, max_length=500)
    answer: str = Field(..., min_length=1, max_length=4000)
    intent: str = "lookup"                  # "aggregate" | "lookup"
    total_idr: float | None = None          # aggregate path — the SQL total
    contexts: list[FollowUpContext] = Field(default_factory=list, max_length=5)


class FollowUpResponse(BaseModel):
    questions: list[str]


# ── Chapter 7: Agent Categorization ────────────────────────────────────────────

class CategorizeAgentRequest(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    description: str = Field(..., min_length=1, max_length=500)
    wallet: str = Field(default="Unknown")
    amount_idr: float = Field(default=0.0, ge=0.0)


class CategorizeAgentResponse(BaseModel):
    category: str
    confidence: float
    reasoning: str
    tool_calls_count: int       # tools the agent called, final_answer excluded
    hit_step_limit: bool = False  # the answer was forced at the step limit


# ── Chapter 8: LangGraph Financial Advisor ────────────────────────────────────

class AdvisorRequest(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    query: str = Field(..., min_length=1, max_length=1000)
    session_id: str | None = Field(default=None, max_length=100, pattern=r"^[A-Za-z0-9_-]+$")  # None = new session
    date_from: str | None = Field(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$")
    date_to:   str | None = Field(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$")


class AdvisorResponse(BaseModel):
    answer: str
    session_id: str                         # echo back so frontend can continue the conversation
    steps_taken: int = 0                    # number of tool-call hops in this turn
