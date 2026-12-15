"""Unit tests for the MCP server tool handlers — all external calls mocked."""
import uuid

import pytest
from unittest.mock import AsyncMock, MagicMock, patch


@pytest.fixture
def mock_pool():
    pool = MagicMock()
    conn = AsyncMock()
    pool.acquire.return_value.__aenter__ = AsyncMock(return_value=conn)
    pool.acquire.return_value.__aexit__ = AsyncMock(return_value=None)
    return pool, conn


@pytest.mark.asyncio
async def test_get_transactions_returns_list(mock_pool):
    pool, conn = mock_pool
    conn.fetch = AsyncMock(return_value=[
        {"date": "2026-03-01", "description": "GOPAY MERCHANT", "category": "Food & Dining",
         "amount_idr": 25000.0, "flow": "DB", "account": "BCA"},
    ])
    import app.mcp_server as srv
    srv.set_pool(pool)
    results = await srv.get_transactions(category="makan", limit=5)
    assert isinstance(results, list)
    assert results[0]["flow"] in ("DB", "CR")


@pytest.mark.asyncio
async def test_get_transactions_hard_caps_limit(mock_pool):
    pool, conn = mock_pool
    conn.fetch = AsyncMock(return_value=[])
    import app.mcp_server as srv
    srv.set_pool(pool)
    await srv.get_transactions(limit=9999)
    call_args = conn.fetch.call_args
    # 100 (the cap) must appear in the positional params
    assert 100 in call_args.args


@pytest.mark.asyncio
async def test_get_cashflow_summary_groups_by_category(mock_pool):
    pool, conn = mock_pool
    conn.fetch = AsyncMock(return_value=[
        {"category": "Food & Dining", "total_debit": 500000.0, "total_credit": 0.0, "count": 10},
        {"category": "Income", "total_debit": 0.0, "total_credit": 15000000.0, "count": 1},
    ])
    import app.mcp_server as srv
    srv.set_pool(pool)
    result = await srv.get_cashflow_summary("this_month")
    assert any(r["category"] == "Income" for r in result)


@pytest.mark.asyncio
async def test_get_cashflow_summary_unknown_period_defaults_gracefully(mock_pool):
    pool, conn = mock_pool
    conn.fetch = AsyncMock(return_value=[])
    import app.mcp_server as srv
    srv.set_pool(pool)
    # Unknown period falls back to this_month — should not raise
    await srv.get_cashflow_summary("decade")


@pytest.mark.asyncio
async def test_get_pyramid_scores_calls_net_api():
    with patch("app.mcp_server.httpx.AsyncClient") as mock_cls:
        mock_client = AsyncMock()
        mock_response = MagicMock()
        mock_response.json.return_value = [
            {"tier": "L1", "score": 0.95, "status": "achieved"},
            {"tier": "L2", "score": 0.72, "status": "in_progress"},
        ]
        mock_response.raise_for_status = MagicMock()
        mock_client.get = AsyncMock(return_value=mock_response)
        mock_cls.return_value.__aenter__ = AsyncMock(return_value=mock_client)
        mock_cls.return_value.__aexit__ = AsyncMock(return_value=None)

        import app.mcp_server as srv
        result = await srv.get_pyramid_scores()
        assert result[0]["tier"] == "L1"
        mock_client.get.assert_called_once_with("/api/journey/scores")


@pytest.mark.asyncio
async def test_search_transactions_semantic_delegates_to_retriever():
    from app.models import SearchResult
    owner = uuid.uuid4()
    mock_retriever = AsyncMock()
    mock_retriever.search = AsyncMock(return_value=[
        SearchResult(transaction_id=1, similarity=0.92, description="STARBUCKS",
                     date="2026-03-10", amount_idr=45000.0, flow="DB", wallet="BCA"),
    ])
    import app.mcp_server as srv
    srv.set_retriever(mock_retriever)
    srv.set_owner(owner)
    results = await srv.search_transactions_semantic("kopi", top_k=3)
    assert results[0]["description"] == "STARBUCKS"
    assert results[0]["similarity"] == 0.92
    # Reason: PF-S15 made RetrievalService.search owner-scoped — the stale plan
    # predates this, so the call now also carries owner_id.
    mock_retriever.search.assert_called_once_with(query="kopi", top_k=3, owner_id=owner)


@pytest.mark.asyncio
async def test_search_transactions_semantic_caps_top_k():
    owner = uuid.uuid4()
    mock_retriever = AsyncMock()
    mock_retriever.search = AsyncMock(return_value=[])
    import app.mcp_server as srv
    srv.set_retriever(mock_retriever)
    srv.set_owner(owner)
    await srv.search_transactions_semantic("test", top_k=999)
    mock_retriever.search.assert_called_once_with(query="test", top_k=20, owner_id=owner)


# ── PF-158 STEP 17: unset wiring and filters ────────────────────────────────

def test_get_pool_before_the_lifespan_sets_it_fails_with_a_clear_message(monkeypatch):
    import app.mcp_server as srv
    monkeypatch.setattr(srv, "_pool", None)

    with pytest.raises(RuntimeError, match="asyncpg pool not initialised"):
        srv._get_pool()


def test_require_owner_before_the_lifespan_resolves_it_fails_with_a_clear_message(monkeypatch):
    import app.mcp_server as srv
    monkeypatch.setattr(srv, "_owner_id", None)

    with pytest.raises(RuntimeError, match="owner not resolved"):
        srv._require_owner()


@pytest.mark.asyncio
async def test_search_transactions_semantic_without_a_retriever_fails_with_a_clear_message(monkeypatch):
    import app.mcp_server as srv
    monkeypatch.setattr(srv, "_retriever", None)

    with pytest.raises(RuntimeError, match="RetrievalService not initialised"):
        await srv.search_transactions_semantic("kopi")


@pytest.mark.asyncio
async def test_get_transactions_binds_every_filter_as_a_parameter(mock_pool):
    pool, conn = mock_pool
    conn.fetch = AsyncMock(return_value=[])
    import app.mcp_server as srv
    srv.set_pool(pool)

    await srv.get_transactions(
        date_from="2026-03-01", date_to="2026-03-31", category="makan", account="BCA", limit=5,
    )

    sql, *params = conn.fetch.call_args.args
    assert "t.date >= $1::date" in sql and "t.date <= $2::date" in sql
    assert "t.category ILIKE" in sql and "a.name ILIKE" in sql
    assert params == ["2026-03-01", "2026-03-31", "makan", "BCA", 5]
    # Values travel as parameters; none is interpolated into the SQL text.
    assert "2026-03-01" not in sql and "makan" not in sql and "BCA" not in sql
