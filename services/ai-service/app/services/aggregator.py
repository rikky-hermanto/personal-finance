"""AggregationService: exact totals over transactions via parametrized SQL.

Postgres computes the number. Decimal end-to-end — money never touches float.
Postgres also picks the extreme rows ("biggest", "last time") for the lookup path.
"""
from __future__ import annotations

import logging
import re
import uuid
from datetime import date
from decimal import Decimal

from app.models import QueryPlan, SearchResult
from app.owner import owner_connection

logger = logging.getLogger(__name__)


class AggregateResult:
    def __init__(self, total_idr: Decimal, count: int, rows: list[SearchResult]) -> None:
        self.total_idr = total_idr
        self.count = count
        self.rows = rows          # top rows by amount, for the sources panel


# Superlative → ORDER BY. Fixed strings chosen by a validated Literal, never model text.
_ORDER_BY = {
    "largest": "t.amount_idr DESC, t.date DESC, t.id DESC",
    "smallest": "t.amount_idr ASC, t.date DESC, t.id DESC",
    "latest": "t.date DESC, t.id DESC",
    "earliest": "t.date ASC, t.id ASC",
}


def _keyword_pattern(keyword: str) -> str | None:
    """A Postgres regex matching `keyword` at the start of a word, or None if it has no word character.

    Start-of-word finds "KOPIKENANGAN" for "kopi" but not "FOTOKOPI". Up to three letters the
    whole word must match, so "air" (water) does not total AIRASIA tickets.
    """
    word = re.sub(r"^\W+|\W+$", "", keyword)
    if not word:
        return None
    return rf"\m{re.escape(word)}" + (r"\M" if len(word) <= 3 else "")


def _where(plan: QueryPlan, owner_id: uuid.UUID, account: str | None = None) -> tuple[str, list]:
    """Compile the plan to a WHERE clause over `transactions t` and `accounts a`. Values are always bound."""
    # The owner filter is always first and always bound (PF-S15); RLS on the
    # owner connection backs it up.
    where = ["t.user_id = $1"]
    params: list = [owner_id]

    def add(clause: str, value) -> None:
        params.append(value)
        where.append(clause.format(n=len(params)))

    if plan.categories:
        add("t.category = ANY(${n})", plan.categories)
    if plan.keywords:
        # An unusable keyword binds an empty list, which matches nothing: dropping the filter
        # instead would silently widen the total to everything.
        patterns = [p for p in map(_keyword_pattern, plan.keywords) if p]
        add("(t.description ~* ANY(${n}) OR t.remarks ~* ANY(${n}))", patterns)
    if plan.flow:
        add("t.flow = ${n}", plan.flow)
    if account:
        add("a.name ILIKE ${n}", account)
    # asyncpg's ::date codec calls .toordinal() on the bound value — it needs a
    # datetime.date, not a str (the codec bug pinned in PF-AI004 STEP 10). The
    # Pydantic layer already validated the YYYY-MM-DD shape, so fromisoformat is safe.
    if plan.date_from:
        add("t.date >= ${n}::date", date.fromisoformat(plan.date_from))
    if plan.date_to:
        add("t.date <= ${n}::date", date.fromisoformat(plan.date_to))
    return " AND ".join(where), params


async def _fetch_rows(conn, clause: str, params: list, order: str, limit: int) -> list[SearchResult]:
    rows = await conn.fetch(
        f"""SELECT t.id AS transaction_id, t.description, t.date::text AS date,
                   t.amount_idr, t.flow, COALESCE(a.name, '') AS wallet
            FROM transactions t LEFT JOIN accounts a ON a.id = t.account_id
            WHERE {clause}
            ORDER BY {_ORDER_BY[order]} LIMIT {int(limit)}""",
        *params,
    )
    return [
        SearchResult(
            transaction_id=r["transaction_id"], similarity=1.0,
            description=r["description"], date=r["date"],
            amount_idr=float(r["amount_idr"]), flow=r["flow"], wallet=r["wallet"],
        )
        for r in rows
    ]


class AggregationService:
    def __init__(self, db_url: str) -> None:
        self._db_url = db_url

    async def aggregate(
        self, plan: QueryPlan, display_rows: int = 5, *, owner_id: uuid.UUID
    ) -> AggregateResult:
        clause, params = _where(plan, owner_id)
        async with owner_connection(self._db_url, owner_id) as conn:
            agg = await conn.fetchrow(
                f"SELECT COALESCE(SUM(t.amount_idr), 0) AS total, COUNT(*) AS n "
                f"FROM transactions t WHERE {clause}",
                *params,
            )
            rows = await _fetch_rows(conn, clause, params, "largest", display_rows)
        return AggregateResult(total_idr=Decimal(str(agg["total"])), count=agg["n"], rows=rows)

    async def top_rows(
        self, plan: QueryPlan, limit: int, account: str | None = None, *, owner_id: uuid.UUID
    ) -> list[SearchResult]:
        """The `plan.sort` extreme over every matching row, most extreme first."""
        clause, params = _where(plan, owner_id, account)
        async with owner_connection(self._db_url, owner_id) as conn:
            return await _fetch_rows(conn, clause, params, plan.sort, limit)
