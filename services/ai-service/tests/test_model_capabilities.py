from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import pytest

from app.providers.anthropic import AnthropicProvider


def _message():
    return SimpleNamespace(
        stop_reason="tool_use",
        content=[SimpleNamespace(type="tool_use", input={"ok": True})],
        usage=SimpleNamespace(input_tokens=1, output_tokens=1),
    )


@pytest.mark.asyncio
@pytest.mark.parametrize("model,sends_temperature", [("claude-haiku-5-5", False), ("claude-haiku-4-5", True)])
async def test_generate_json_temperature_follows_the_catalog(model, sends_temperature):
    with patch("app.providers.anthropic.AsyncAnthropic") as sdk, patch("app.providers.anthropic.langfuse"):
        sdk.return_value.messages.create = AsyncMock(return_value=_message())
        await AnthropicProvider(api_key="k", model=model).generate_json("s", "u", {"type": "object"})
    assert ("temperature" in sdk.return_value.messages.create.call_args.kwargs) is sends_temperature
