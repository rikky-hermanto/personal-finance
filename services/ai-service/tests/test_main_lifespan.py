"""PF-158 STEP 17: the startup and shutdown wiring in app/main.py's lifespan.

Nothing else starts the lifespan: every route test uses ASGITransport, which skips it and sets
`app.state` by hand. This drives the real function with every outside dependency replaced:
the provider factory, the embedding provider, the flashrank model, the asyncpg pool and the
MCP sub-app. No network, no database, no model download.
"""
import logging
import uuid
from contextlib import asynccontextmanager
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

import app.main as main
from app.main import app
from app.services.answerer import AnswerService
from app.services.llm_parser import LlmParser
from app.services.pdf_extractor import PdfExtractor

OWNER = uuid.UUID("11111111-1111-1111-1111-111111111111")


class _Wiring:
    """Handles on the mocks a lifespan run uses, so each test can see what happened to them."""

    def __init__(self, owner_row, jev_client) -> None:
        self.provider = MagicMock(name="llm-provider")
        self.embed_provider = MagicMock(model="embed-model-x")
        self.conn = AsyncMock()
        self.conn.fetchrow = AsyncMock(return_value=owner_row)
        self.pool = MagicMock()
        self.pool.close = AsyncMock()
        self.pool.acquire.return_value.__aenter__ = AsyncMock(return_value=self.conn)
        self.pool.acquire.return_value.__aexit__ = AsyncMock(return_value=None)
        self.categorizer = MagicMock(name="categorizer")
        self.jev_client = jev_client
        self.langfuse = MagicMock()
        self.mcp_events: list[str] = []
        self.set_pool, self.set_retriever, self.set_owner = MagicMock(), MagicMock(), MagicMock()

        @asynccontextmanager
        async def mcp_lifespan(_app):
            self.mcp_events.append("mcp started")
            try:
                yield
            finally:
                self.mcp_events.append("mcp stopped")

        self.mcp_app = MagicMock()
        self.mcp_app.lifespan = mcp_lifespan


@pytest.fixture
def wiring():
    """Run the lifespan against mocks. Yields a factory so a test can choose the owner row and jev client."""
    saved_state = dict(app.state._state)
    patches: list = []

    def build(owner_row=None, jev_client=None) -> _Wiring:
        w = _Wiring(owner_row, jev_client)
        for target, value in {
            "app.main.ProviderFactory.create": MagicMock(return_value=w.provider),
            "app.main.create_categorizer": MagicMock(return_value=(w.categorizer, w.jev_client)),
            "app.main.create_embedding_provider": MagicMock(return_value=w.embed_provider),
            "app.main.RerankerService": MagicMock(),           # would load the flashrank model
            "app.main.asyncpg.create_pool": AsyncMock(return_value=w.pool),
            "app.main._mcp_app": w.mcp_app,
            "app.main.mcp_set_pool": w.set_pool,
            "app.main.mcp_set_retriever": w.set_retriever,
            "app.main.mcp_set_owner": w.set_owner,
            "app.main.langfuse": w.langfuse,
        }.items():
            p = patch(target, value)
            p.start()
            patches.append(p)
        return w

    yield build
    for p in patches:
        p.stop()
    app.state._state.clear()
    app.state._state.update(saved_state)


async def test_startup_builds_every_service_on_the_one_provider_and_hands_the_owner_to_mcp(wiring):
    w = wiring(owner_row={"user_id": OWNER})

    async with main.lifespan(app):
        assert isinstance(app.state.parser, LlmParser) and app.state.parser._provider is w.provider
        assert isinstance(app.state.pdf_extractor, PdfExtractor)
        assert app.state.categorizer is w.categorizer
        assert app.state.suggester._provider is w.provider
        assert app.state.portfolio_reviewer._provider is w.provider
        assert app.state.planner._provider is w.provider
        assert app.state.followup_suggester._provider is w.provider
        assert app.state.embedder._provider is w.embed_provider
        assert app.state.retriever._provider is w.embed_provider
        assert app.state.provider is w.provider
        assert isinstance(app.state.answerer, AnswerService)
        assert app.state.categorizer_agent is not None
        assert w.mcp_events == ["mcp started"]
        w.set_pool.assert_called_once_with(w.pool)
        w.set_retriever.assert_called_once_with(app.state.retriever)
        w.set_owner.assert_called_once_with(OWNER)
        assert app.state.mcp_pool is w.pool


async def test_startup_resolves_the_local_owner_with_one_read_of_transactions(wiring):
    w = wiring(owner_row={"user_id": OWNER})

    async with main.lifespan(app):
        pass

    sql = w.conn.fetchrow.await_args.args[0]
    assert "FROM transactions" in sql and "user_id IS NOT NULL" in sql


async def test_startup_with_no_transactions_leaves_the_mcp_owner_unset_and_warns(wiring, caplog):
    w = wiring(owner_row=None)

    with caplog.at_level(logging.WARNING, logger="app.main"):
        async with main.lifespan(app):
            pass

    w.set_owner.assert_not_called()
    assert "no owner found" in caplog.text


async def test_shutdown_closes_the_pool_the_jev_client_and_flushes_traces(wiring):
    jev_client = MagicMock()
    jev_client.aclose = AsyncMock()
    w = wiring(owner_row={"user_id": OWNER}, jev_client=jev_client)

    async with main.lifespan(app):
        w.pool.close.assert_not_awaited()

    w.pool.close.assert_awaited_once()
    jev_client.aclose.assert_awaited_once()
    w.langfuse.flush.assert_called_once_with()
    assert w.mcp_events == ["mcp started", "mcp stopped"]


async def test_shutdown_without_a_jev_client_still_closes_the_pool_and_flushes(wiring):
    w = wiring(owner_row={"user_id": OWNER}, jev_client=None)

    async with main.lifespan(app):
        pass

    w.pool.close.assert_awaited_once()
    w.langfuse.flush.assert_called_once_with()


async def test_shutdown_still_runs_when_the_app_stops_with_an_error(wiring):
    w = wiring(owner_row={"user_id": OWNER})

    with pytest.raises(RuntimeError, match="worker crashed"):
        async with main.lifespan(app):
            raise RuntimeError("worker crashed")

    w.pool.close.assert_awaited_once()
    w.langfuse.flush.assert_called_once_with()
