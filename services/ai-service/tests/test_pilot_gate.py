"""Cashflow pilot route gate; no provider or database calls are made."""

import pytest
from httpx import ASGITransport, AsyncClient
from starlette.responses import JSONResponse

from app.config import settings
from app.main import app


@pytest.mark.asyncio
async def test_pilot_gate_denies_unscoped_routes(monkeypatch):
    monkeypatch.setattr(settings, "cashflow_pilot_enabled", True)
    monkeypatch.setattr(settings, "internal_api_key", "test-internal-key")
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        for path in ("/ask", "/ask/stream", "/search", "/categorize-agent", "/advisor"):
            response = await client.post(path, json={}, headers={"X-Internal-Api-Key": "test-internal-key"})
            assert response.status_code == 404, path


@pytest.mark.asyncio
async def test_pilot_gate_requires_internal_key_for_extraction(monkeypatch):
    monkeypatch.setattr(settings, "cashflow_pilot_enabled", True)
    monkeypatch.setattr(settings, "internal_api_key", "test-internal-key")
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        assert (await client.post("/parse", json={})).status_code == 401
        # Authenticated malformed input reaches FastAPI validation, not the provider.
        assert (await client.post(
            "/parse", json={}, headers={"X-Internal-Api-Key": "test-internal-key"}
        )).status_code == 422


@pytest.mark.asyncio
async def test_pilot_gate_stays_closed_when_disabled(monkeypatch):
    monkeypatch.setattr(settings, "cashflow_pilot_enabled", False)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        assert (await client.post("/parse", json={})).status_code == 404
        assert (await client.get("/health")).status_code == 200


@pytest.mark.asyncio
async def test_pilot_gate_allows_payload_only_advice_routes_with_internal_key(monkeypatch):
    monkeypatch.setattr(settings, "cashflow_pilot_enabled", True)
    monkeypatch.setattr(settings, "internal_api_key", "test-internal-key")
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        for path in ("/portfolio-review",):
            assert (await client.post(path, json={})).status_code == 401, path
            # Authenticated malformed input reaches validation, not the provider.
            response = await client.post(path, json={}, headers={"X-Internal-Api-Key": "test-internal-key"})
            assert response.status_code == 422, path


@pytest.mark.asyncio
async def test_mcp_closed_by_default(monkeypatch):
    """PF-156: /mcp reads owner transactions, so it must not answer on a public URL."""
    monkeypatch.setattr(settings, "mcp_enabled", False)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        assert (await client.get("/mcp/")).status_code == 404
        assert (await client.get("/mcp")).status_code == 404
        assert (await client.get("/mcp/messages/")).status_code == 404


@pytest.mark.asyncio
async def test_mcp_enabled_requires_internal_key(monkeypatch):
    monkeypatch.setattr(settings, "mcp_enabled", True)
    monkeypatch.setattr(settings, "internal_api_key", "test-internal-key")
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        assert (await client.get("/mcp/")).status_code == 401
        assert (await client.get("/mcp/", headers={"X-Internal-Api-Key": "wrong"})).status_code == 401


@pytest.mark.asyncio
async def test_mcp_enabled_without_configured_key_stays_closed(monkeypatch):
    monkeypatch.setattr(settings, "mcp_enabled", True)
    monkeypatch.setattr(settings, "internal_api_key", "")
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        assert (await client.get("/mcp/", headers={"X-Internal-Api-Key": ""})).status_code == 401


@pytest.mark.asyncio
async def test_mcp_enabled_with_internal_key_reaches_the_sub_app(monkeypatch):
    """The gate must open for the right key; without this, a gate that refuses everyone would pass."""
    async def reached(scope, receive, send):
        await JSONResponse({"reached": scope["path"]})(scope, receive, send)

    mount = next(route for route in app.router.routes if getattr(route, "path", None) == "/mcp")
    # The real sub-app answers with an endless SSE stream, so a stand-in shows that the request got through.
    monkeypatch.setattr(mount, "app", reached)
    monkeypatch.setattr(settings, "mcp_enabled", True)
    monkeypatch.setattr(settings, "internal_api_key", "test-internal-key")
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        for path in ("/mcp/", "/mcp/messages/"):
            response = await client.get(path, headers={"X-Internal-Api-Key": "test-internal-key"})
            assert (response.status_code, response.json()) == (200, {"reached": path})
