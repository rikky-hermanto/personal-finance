"""PF-158 STEP 17: the HTTP error contract of app/main.py, one test per documented row.

The contract is the "Error Handling Contract" table in .claude/rules/ai-service.md. The .NET API
maps each `detail` code to a user-visible message, so a changed code shows up there as a generic
500. Every test also checks that the exception's own text never reaches the body (ERR-01): a
sentinel string is put in each failure and must not come back.

Providers, services and the database are replaced with mocks; nothing here touches a network.
"""
import json
import uuid
from decimal import Decimal
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from httpx import ASGITransport, AsyncClient

import app.main as main
from app.agents.categorizer_agent import AgentRateLimitedError
from app.config import settings
from app.main import app
from app.models import AskRequest, QueryPlan, SearchResult
from app.owner import require_owner, require_user_token
from app.services.aggregator import AggregateResult
from app.services.llm_parser import LlmParseError

OWNER = uuid.UUID("11111111-1111-1111-1111-111111111111")
INTERNAL_KEY = "test-internal-key"
SECRET_TEXT = "SECRET-INTERNAL-PATH /srv/ai/keys.json"   # must never appear in a response body
PNG = b"\x89PNG\r\n\x1a\n"


def _client(**headers) -> AsyncClient:
    return AsyncClient(transport=ASGITransport(app=app), base_url="http://test", headers=headers)


@pytest.fixture
def internal_route(monkeypatch):
    """The extraction and advice routes: pilot on, internal key required."""
    monkeypatch.setattr(settings, "cashflow_pilot_enabled", True)
    monkeypatch.setattr(settings, "internal_api_key", INTERNAL_KEY)
    return {"X-Internal-Api-Key": INTERNAL_KEY}


@pytest.fixture
def owner_route(monkeypatch):
    """The chat routes: AI_CHAT_ENABLED on, owner supplied by an override (token checks live in test_owner_scope)."""
    monkeypatch.setattr(settings, "ai_chat_enabled", True)
    monkeypatch.setattr(settings, "internal_api_key", INTERNAL_KEY)
    app.dependency_overrides[require_owner] = lambda: OWNER
    yield {"X-Internal-Api-Key": INTERNAL_KEY}
    app.dependency_overrides.pop(require_owner, None)


@pytest.fixture
def agent_route(monkeypatch):
    """The agent routes: AI_AGENTS_ENABLED on, owner and user token supplied by overrides."""
    monkeypatch.setattr(settings, "ai_agents_enabled", True)
    monkeypatch.setattr(settings, "internal_api_key", INTERNAL_KEY)
    app.dependency_overrides[require_owner] = lambda: OWNER
    app.dependency_overrides[require_user_token] = lambda: "user-token"
    yield {"X-Internal-Api-Key": INTERNAL_KEY}
    app.dependency_overrides.pop(require_owner, None)
    app.dependency_overrides.pop(require_user_token, None)


@pytest.fixture
def state():
    """Set app.state attributes for a test and put the previous values back afterwards."""
    saved: dict[str, object] = {}
    missing = object()

    def put(**attrs):
        for name, value in attrs.items():
            saved.setdefault(name, getattr(app.state, name, missing))
            setattr(app.state, name, value)

    yield put
    for name, value in saved.items():
        if value is missing:
            delattr(app.state, name)
        else:
            setattr(app.state, name, value)


# ── /parse-image ────────────────────────────────────────────────────────────

@pytest.mark.parametrize(
    "cause, code",
    [
        ("Response truncated — statement too long", "response_truncated"),
        ("503 UNAVAILABLE", "provider_unavailable"),
        ("429 rate limit exceeded", "llm_rate_limited"),
        (SECRET_TEXT, "llm_parse_error"),
    ],
)
async def test_parse_image_llm_failure_returns_502_with_the_documented_code(internal_route, state, cause, code):
    parser = MagicMock()
    parser.parse_image = AsyncMock(side_effect=LlmParseError(f"LLM extraction error: {cause}"))
    state(parser=parser)

    async with _client(**internal_route) as client:
        response = await client.post("/parse-image", files={"file": ("shot.png", PNG, "image/png")})

    assert response.status_code == 502
    assert response.json() == {"detail": code}
    assert SECRET_TEXT not in response.text


async def test_parse_image_unsupported_type_returns_422_and_never_reaches_the_parser(internal_route, state):
    parser = MagicMock()
    parser.parse_image = AsyncMock()
    state(parser=parser)

    async with _client(**internal_route) as client:
        response = await client.post("/parse-image", files={"file": ("anim.gif", b"GIF89a", "image/gif")})

    assert response.status_code == 422
    assert "Unsupported image type" in response.json()["detail"]
    parser.parse_image.assert_not_awaited()


async def test_parse_image_over_10_mb_returns_413_and_never_reaches_the_parser(internal_route, state):
    parser = MagicMock()
    parser.parse_image = AsyncMock()
    state(parser=parser)
    oversized = PNG + b"0" * (10 * 1024 * 1024)

    async with _client(**internal_route) as client:
        response = await client.post("/parse-image", files={"file": ("big.png", oversized, "image/png")})

    assert response.status_code == 413
    parser.parse_image.assert_not_awaited()


# ── /categorize-agent ───────────────────────────────────────────────────────

def _agent_state(state, categorize) -> None:
    vocabulary = MagicMock()
    vocabulary.for_owner = AsyncMock(return_value=["Food"])
    state(vocabulary=vocabulary, categorizer_agent=MagicMock(categorize=categorize), retriever=MagicMock())


async def test_categorize_agent_rate_limit_returns_502_llm_rate_limited(agent_route, state):
    def categorize(*args):
        raise AgentRateLimitedError(f"429 quota exhausted {SECRET_TEXT}")

    _agent_state(state, categorize)

    with patch("app.main.load_owner_rules", AsyncMock(return_value={})):
        async with _client(**agent_route) as client:
            response = await client.post("/categorize-agent", json={"description": "ZEBRA MART"})

    assert response.status_code == 502
    assert response.json() == {"detail": "llm_rate_limited"}
    assert SECRET_TEXT not in response.text


async def test_categorize_agent_unexpected_failure_returns_502_llm_parse_error(agent_route, state):
    def categorize(*args):
        raise RuntimeError(SECRET_TEXT)

    _agent_state(state, categorize)

    with patch("app.main.load_owner_rules", AsyncMock(return_value={})):
        async with _client(**agent_route) as client:
            response = await client.post("/categorize-agent", json={"description": "ZEBRA MART"})

    assert response.status_code == 502
    assert response.json() == {"detail": "llm_parse_error"}
    assert SECRET_TEXT not in response.text


# ── /advisor ────────────────────────────────────────────────────────────────

async def test_advisor_failure_returns_502_advisor_error_without_the_exception_text(agent_route, monkeypatch):
    monkeypatch.setattr(main._advisor, "ask", AsyncMock(side_effect=RuntimeError(SECRET_TEXT)))

    async with _client(**agent_route) as client:
        response = await client.post("/advisor", json={"query": "Apa langkah berikutnya?"})

    assert response.status_code == 502
    assert response.json() == {"detail": "advisor_error"}
    assert SECRET_TEXT not in response.text


# ── /portfolio-review ───────────────────────────────────────────────────────

_REVIEW_REQUEST = {
    "setup_name": "Core", "archetype": {}, "snapshot_label": "2026-03",
    "holdings": [{"name": "Bank Central Asia", "ticker": "BBCA", "asset_class": "equity"}],
}


async def test_portfolio_review_llm_failure_returns_502_with_a_fixed_message(internal_route, state):
    reviewer = MagicMock()
    reviewer.review = AsyncMock(side_effect=LlmParseError(SECRET_TEXT))
    state(portfolio_reviewer=reviewer)

    async with _client(**internal_route) as client:
        response = await client.post("/portfolio-review", json=_REVIEW_REQUEST)

    assert response.status_code == 502
    assert response.json() == {"detail": {
        "code": "llm_parse_error", "message": "The AI could not produce a valid review."}}
    assert SECRET_TEXT not in response.text


async def test_portfolio_review_unexpected_failure_returns_502_provider_unavailable(internal_route, state):
    reviewer = MagicMock()
    reviewer.review = AsyncMock(side_effect=RuntimeError(SECRET_TEXT))
    state(portfolio_reviewer=reviewer)

    async with _client(**internal_route) as client:
        response = await client.post("/portfolio-review", json=_REVIEW_REQUEST)

    assert response.status_code == 502
    assert response.json() == {"detail": {
        "code": "provider_unavailable", "message": "The AI provider is unavailable."}}
    assert SECRET_TEXT not in response.text


# ── /suggest-categories ─────────────────────────────────────────────────────

async def test_suggest_categories_drops_suggestions_with_no_confidence(internal_route, state):
    suggester = MagicMock()
    suggester.suggest_batch = AsyncMock(return_value=[
        {"merchant_pattern": "INDOMARET", "suggested_category": "Groceries", "suggested_keyword": "INDOMARET", "confidence": 0.9},
        {"merchant_pattern": "PT XYZ", "suggested_category": "Other", "suggested_keyword": "XYZ", "confidence": 0},
    ])
    state(suggester=suggester)

    async with _client(**internal_route) as client:
        response = await client.post(
            "/suggest-categories",
            json={"merchant_patterns": ["INDOMARET", "PT XYZ"], "available_categories": ["Groceries", "Other"]},
        )

    assert response.status_code == 200
    assert [s["merchant_pattern"] for s in response.json()["suggestions"]] == ["INDOMARET"]
    suggester.suggest_batch.assert_awaited_once_with(["INDOMARET", "PT XYZ"], ["Groceries", "Other"])


# ── /search ─────────────────────────────────────────────────────────────────

def _result(transaction_id: int) -> SearchResult:
    return SearchResult(
        transaction_id=transaction_id, similarity=0.9, description=f"TX{transaction_id}",
        date="2026-03-01", amount_idr=50000.0, flow="DB", wallet="BCA",
    )


async def test_search_with_rerank_fetches_a_wider_pool_then_trims_to_top_k(owner_route, state):
    retriever, reranker = MagicMock(), MagicMock()
    retriever.search = AsyncMock(return_value=[_result(i) for i in range(1, 11)])
    reranker.rerank = AsyncMock(return_value=[_result(3), _result(1)])
    state(retriever=retriever, reranker=reranker)

    async with _client(**owner_route) as client:
        response = await client.post("/search", json={"query": "kopi", "top_k": 2, "rerank": True})

    assert response.status_code == 200
    assert retriever.search.await_args.kwargs["top_k"] == 10          # max(top_k, 10): rerank needs a wider pool
    assert retriever.search.await_args.kwargs["owner_id"] == OWNER
    reranker.rerank.assert_awaited_once()
    assert reranker.rerank.await_args.kwargs["top_k"] == 2
    body = response.json()
    assert [r["transaction_id"] for r in body["results"]] == [3, 1]
    assert body["total_found"] == 2


# ── /ask ────────────────────────────────────────────────────────────────────

async def test_ask_failure_returns_502_llm_parse_error_without_the_exception_text(owner_route, state):
    vocabulary, answerer = MagicMock(), MagicMock()
    vocabulary.for_owner = AsyncMock(return_value=["Food"])
    answerer.ask = AsyncMock(side_effect=RuntimeError(SECRET_TEXT))
    state(vocabulary=vocabulary, answerer=answerer)

    async with _client(**owner_route) as client:
        response = await client.post("/ask", json={"query": "berapa makan bulan ini?"})

    assert response.status_code == 502
    assert response.json() == {"detail": "llm_parse_error"}
    assert SECRET_TEXT not in response.text


# ── /ask/stream: error events ───────────────────────────────────────────────

def _stream_state(state, *, plan: QueryPlan, stream, aggregate: AggregateResult | None = None) -> None:
    planner, vocabulary, retriever, reranker, aggregator, provider = (MagicMock() for _ in range(6))
    planner.plan = AsyncMock(return_value=plan)
    vocabulary.for_owner = AsyncMock(return_value=["Food"])
    retriever.search = AsyncMock(return_value=[_result(1)])
    reranker.rerank = AsyncMock(return_value=[_result(1)])
    aggregator.aggregate = AsyncMock(return_value=aggregate)
    provider.stream_generate = stream
    state(planner=planner, vocabulary=vocabulary, retriever=retriever, reranker=reranker,
          aggregator=aggregator, provider=provider)


async def _events(headers: dict) -> list[tuple[str, str]]:
    events: list[tuple[str, str]] = []
    current = None
    async with _client(**headers) as client:
        async with client.stream("POST", "/ask/stream", json={"query": "makan maret"}) as response:
            assert response.status_code == 200
            async for line in response.aiter_lines():
                if line.startswith("event:"):
                    current = line.split(":", 1)[1].strip()
                elif line.startswith("data:"):
                    events.append((current, line.split(":", 1)[1].strip()))
    return events


def _failing_stream(*tokens: str):
    async def stream(*args, **kwargs):
        for token in tokens:
            yield token
        raise RuntimeError(SECRET_TEXT)
    return stream


async def test_ask_stream_planner_failure_ends_with_planner_failed(owner_route, state):
    _stream_state(state, plan=QueryPlan(intent="lookup", categories=[]), stream=_failing_stream())
    app.state.planner.plan = AsyncMock(side_effect=RuntimeError(SECRET_TEXT))

    events = await _events(owner_route)

    assert events == [("error", json.dumps({"detail": "planner_failed"}))]


async def test_ask_stream_lookup_generation_failure_ends_with_generation_failed_after_the_tokens_sent(owner_route, state):
    _stream_state(state, plan=QueryPlan(intent="lookup", categories=[]), stream=_failing_stream("Total ", "Rp"))

    events = await _events(owner_route)

    assert [e for e, _ in events] == ["metadata", "token", "token", "error"]
    assert events[-1] == ("error", json.dumps({"detail": "generation_failed"}))
    assert SECRET_TEXT not in json.dumps(events)


async def test_ask_stream_aggregate_generation_failure_ends_with_generation_failed(owner_route, state):
    _stream_state(
        state, plan=QueryPlan(intent="aggregate", categories=["Food"], flow="DB"), stream=_failing_stream("Totalnya "),
        aggregate=AggregateResult(total_idr=Decimal("50000"), count=1, rows=[_result(1)]),
    )

    events = await _events(owner_route)

    assert [e for e, _ in events] == ["metadata", "token", "error"]
    assert events[-1] == ("error", json.dumps({"detail": "generation_failed"}))
    assert SECRET_TEXT not in json.dumps(events)


# ── /ask/stream: the client goes away ───────────────────────────────────────

async def _drive_stream(request: SimpleNamespace) -> list[dict]:
    """Call the route function directly so the request can report a disconnect."""
    response = await main.ask_stream(AskRequest(query="makan maret"), request, owner_id=OWNER)
    return [event async for event in response.body_iterator]


def _disconnected() -> SimpleNamespace:
    return SimpleNamespace(is_disconnected=AsyncMock(return_value=True))


async def _tokens(*args, **kwargs):
    for token in ("Total ", "Rp 50.000 [1]"):
        yield token


async def test_ask_stream_lookup_stops_forwarding_tokens_when_the_client_disconnects(state):
    _stream_state(state, plan=QueryPlan(intent="lookup", categories=[]), stream=_tokens)

    events = await _drive_stream(_disconnected())

    assert [e["event"] for e in events] == ["metadata", "done"]
    # Nothing was forwarded, so nothing was cited: the answer is unverified, never wrongly verified.
    assert json.loads(events[-1]["data"])["verified"] is False


async def test_ask_stream_aggregate_stops_forwarding_tokens_when_the_client_disconnects(state):
    _stream_state(
        state, plan=QueryPlan(intent="aggregate", categories=["Food"], flow="DB"), stream=_tokens,
        aggregate=AggregateResult(total_idr=Decimal("50000"), count=1, rows=[_result(1)]),
    )

    events = await _drive_stream(_disconnected())

    assert [e["event"] for e in events] == ["metadata", "done"]
    # The total came from SQL before any token, so the disconnect cannot change it.
    assert json.loads(events[-1]["data"])["total_idr"] == 50000.0
