"""The owner a local eval or script runs as (PF-S15: every chat call is owner-scoped)."""
import os
import uuid

import asyncpg


async def resolve_owner_id(db_url: str) -> uuid.UUID:
    """PF_OWNER_ID if set, else the single user_id found in `transactions`."""
    if os.environ.get("PF_OWNER_ID"):
        return uuid.UUID(os.environ["PF_OWNER_ID"])
    conn = await asyncpg.connect(db_url)
    try:
        rows = await conn.fetch("SELECT DISTINCT user_id FROM transactions")
    finally:
        await conn.close()
    if len(rows) != 1:
        raise SystemExit(f"Found {len(rows)} owners in transactions; set PF_OWNER_ID.")
    return rows[0]["user_id"]


async def load_categories(db_url: str, owner_id: uuid.UUID) -> list[str]:
    conn = await asyncpg.connect(db_url)
    try:
        rows = await conn.fetch(
            "SELECT DISTINCT category FROM transactions "
            "WHERE user_id = $1 AND category <> '' ORDER BY category", owner_id)
    finally:
        await conn.close()
    return [r["category"] for r in rows]
