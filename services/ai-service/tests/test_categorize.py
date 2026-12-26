import pytest
from decimal import Decimal
from unittest.mock import AsyncMock, MagicMock, patch
from httpx import AsyncClient, ASGITransport

from app.main import app
from app.services.categorizer import Categorizer
from app.models import CategorizeRequest, CategorizeResponse
from app.config import settings


@pytest.fixture(autouse=True)
def internal_pilot(monkeypatch):
    monkeypatch.setattr(settings, "cashflow_pilot_enabled", True)
    monkeypatch.setattr(settings, "internal_api_key", "test-internal-key")


def _mock_categorizer(category: str = "Food", confidence: float = 0.95) -> Categorizer:
    mock = AsyncMock(spec=Categorizer)
    mock.categorize = AsyncMock(return_value=CategorizeResponse(
        category=category, confidence=confidence))
    return mock


@pytest.mark.anyio
async def test_categorize_happy_path():
    app.state.categorizer = _mock_categorizer("Food", 0.95)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test", headers={"X-Internal-Api-Key": "test-internal-key"}) as client:
        response = await client.post("/categorize", json={
            "description": "Go Mie Go",
            "remarks": "QRIS (PAYMENT)",
            "flow": "DB",
            "amount_idr": 37500,
            "account_name":"NeoBank",
            "available_categories": ["Food", "Bill", "Groceries"],
        })
    assert response.status_code == 200
    data = response.json()
    assert data["category"] == "Food"
    assert data["confidence"] == pytest.approx(0.95)
    assert data["rule_seed_allowed"] is False


@pytest.mark.anyio
async def test_categorize_empty_categories_returns_422():
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test", headers={"X-Internal-Api-Key": "test-internal-key"}) as client:
        response = await client.post("/categorize", json={
            "description": "Netflix",
            "flow": "DB",
            "amount_idr": 46500,
            "account_name":"SeaBank",
            "available_categories": [],
        })
    assert response.status_code == 422


@pytest.mark.anyio
async def test_categorize_low_confidence_still_returns_response():
    app.state.categorizer = _mock_categorizer("Groceries", 0.40)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test", headers={"X-Internal-Api-Key": "test-internal-key"}) as client:
        response = await client.post("/categorize", json={
            "description": "Sunset Vet Ubud",
            "flow": "DB",
            "amount_idr": 172000,
            "account_name":"SeaBank",
            "available_categories": ["Food", "Vet and Dog Supply", "Groceries"],
        })
    assert response.status_code == 200
    assert response.json()["confidence"] == pytest.approx(0.40)


@pytest.mark.anyio
async def test_categorize_malformed_llm_response():
    """Malformed legacy output abstains instead of fabricating the first category."""
    from app.providers.base import LlmProvider

    mock_provider = AsyncMock(spec=LlmProvider)
    mock_provider.generate_json = AsyncMock(return_value={"wrong_key": "not a category"})

    categorizer = Categorizer(provider=mock_provider)
    result = await categorizer.categorize(
        CategorizeRequest(
            description="Mystery Merchant",
            flow="DB",
            amount_idr=Decimal("50000"),
            available_categories=["Food", "Bill"],
        )
    )

    assert result.confidence == pytest.approx(0.0)
    assert result.category == "Uncategorized"
    assert result.rule_seed_allowed is False


@pytest.mark.anyio
async def test_categorize_valid_legacy_result_explicitly_allows_rule_seed():
    from app.providers.base import LlmProvider

    mock_provider = AsyncMock(spec=LlmProvider)
    mock_provider.generate_json = AsyncMock(
        return_value={"category": "food", "confidence": 0.95}
    )
    categorizer = Categorizer(provider=mock_provider)

    result = await categorizer.categorize(
        CategorizeRequest(
            description="Restaurant",
            flow="DB",
            amount_idr=Decimal("50000"),
            available_categories=["Food", "Bill"],
        )
    )

    assert result.category == "Food"
    assert result.confidence == pytest.approx(0.95)
    assert result.rule_seed_allowed is True


@pytest.mark.anyio
async def test_categorize_legacy_out_of_vocabulary_result_abstains():
    from app.providers.base import LlmProvider

    mock_provider = AsyncMock(spec=LlmProvider)
    mock_provider.generate_json = AsyncMock(
        return_value={"category": "Invented", "confidence": 1.0}
    )
    categorizer = Categorizer(provider=mock_provider)

    result = await categorizer.categorize(
        CategorizeRequest(
            description="Mystery",
            flow="DB",
            amount_idr=Decimal("50000"),
            available_categories=["Food", "Bill"],
        )
    )

    assert result.category == "Uncategorized"
    assert result.rule_seed_allowed is False


# ── PF-158 STEP 17: a malformed decision never becomes a category ───────────

@pytest.mark.anyio
@pytest.mark.parametrize(
    "decision",
    [
        {"category": 42, "confidence": 0.9},                  # category is not a string
        {"category": "Food", "confidence": True},             # a bool is not a confidence
        {"category": "Food", "confidence": float("nan")},     # not finite
        {"category": "Food", "confidence": 1.5},              # above one
        {"category": "Food", "confidence": -0.1},             # below zero
        {"category": "Gambling", "confidence": 0.9},          # outside the offered vocabulary
        {"confidence": 0.9},                                  # no category at all
    ],
)
async def test_categorizer_rejects_a_malformed_decision_as_uncategorized_and_never_seeds_a_rule(decision):
    provider = MagicMock()
    provider.generate_json = AsyncMock(return_value=decision)

    result = await Categorizer(provider=provider).categorize(CategorizeRequest(
        description="Go Mie Go", flow="DB", amount_idr=37500, account_name="NeoBank",
        available_categories=["Food", "Bill"],
    ))

    assert (result.category, result.confidence, result.rule_seed_allowed) == ("Uncategorized", 0.0, False)
