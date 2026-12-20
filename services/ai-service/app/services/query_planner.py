"""QueryPlanner: classify intent and extract typed filters from a chat question.

One cheap structured-extraction call. The model chooses WHAT to query
(dates, categories from a closed list, aggregate vs lookup); it never
writes SQL and never sees the data.
"""
from __future__ import annotations

import datetime
import logging

from app.models import QueryPlan
from app.providers.base import LlmProvider

logger = logging.getLogger(__name__)

PLAN_SCHEMA = {
    "type": "object",
    "properties": {
        "intent": {"type": "string", "enum": ["aggregate", "lookup"]},
        # Optional fields are left out, never null: `nullable` is a Gemini/OpenAPI keyword that
        # other vendors ignore, and a union type is rejected by the google-genai client.
        "date_from": {"type": "string"},
        "date_to": {"type": "string"},
        "categories": {"type": "array", "items": {"type": "string"}},
        "keywords": {"type": "array", "items": {"type": "string"}},
        "flow": {"type": "string", "enum": ["DB", "CR"]},
        "sort": {"type": "string", "enum": ["largest", "smallest", "latest", "earliest"]},
    },
    "required": ["intent", "categories"],
}

SYSTEM_PROMPT = """You classify a personal-finance question and extract filters. Rules:
- intent=aggregate when the user asks for a total, sum, count, or average \
("berapa", "total", "how much"). intent=lookup when they ask about specific \
transactions ("kapan", "transaksi apa", "yang terbesar").
- Resolve relative dates ("bulan lalu", "this week") against the reference date. \
If the user names a month without a year, use the reference date's year.
- categories MUST be chosen from the provided list verbatim — never invent one. \
Map colloquial terms ("makan" → "Food", "listrik" → "Electricity", "belanja \
minimarket" → "Groceries"). Empty list if nothing maps.
- keywords: ONLY when the question names something narrower than every category, such as \
a merchant or a product ("kopi", "Netflix"). Give the word as it would appear in a bank \
description, in Indonesian and English ("kopi" → ["kopi", "coffee"]), and leave categories \
empty: a whole category is the wrong answer to a narrower question. When a category already \
covers the question, leave keywords empty ("makan" → categories ["Food"], no keywords; \
"listrik PLN" → categories ["Electricity"], no keywords).
- sort: only for lookup questions about an extreme. "largest" or "smallest" by amount \
("terbesar", "biggest"), "latest" or "earliest" by date ("terakhir", "last time", "pertama").
- flow is the direction of the money. "DB" when it leaves the user: spent, paid, \
transferred, set aside ("pengeluaran", "bayar", "setor"). "CR" when it reaches the user: \
income or anything received ("gaji", "terima", "masuk"), whatever the category. Leave it \
out when the question just says transactions ("transaksi terbesar").
- Dates are YYYY-MM-DD. Do not guess filters the question doesn't imply.
- Leave an optional field out when it does not apply. Never write the word "null"."""


class QueryPlanner:
    def __init__(self, provider: LlmProvider) -> None:
        self._provider = provider

    async def plan(
        self, query: str, today: datetime.date, categories: list[str]
    ) -> QueryPlan:
        user_prompt = (
            f"Reference date: {today.isoformat()}\n"
            f"Known categories: {', '.join(categories)}\n\n"
            f"Question: {query}"
        )
        raw = await self._provider.generate_json(SYSTEM_PROMPT, user_prompt, PLAN_SCHEMA)
        plan = QueryPlan(**raw)

        # Closed-vocabulary guard: drop anything the model invented.
        known = set(categories)
        invented = [c for c in plan.categories if c not in known]
        if invented:
            logger.warning("planner invented categories %s — dropped", invented)
            plan.categories = [c for c in plan.categories if c in known]
            if not plan.categories and not plan.keywords:
                # Without this the filter would vanish and the total would cover everything.
                plan.keywords = invented
        return plan
