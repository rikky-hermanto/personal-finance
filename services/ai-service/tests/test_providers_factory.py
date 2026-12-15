"""PF-158 STEP 16: ProviderFactory picks the provider and model named in settings.

Settings is a plain namespace here so the factory is tested on the three attributes it reads,
whatever the local .env says. The SDK clients are patched so no network client is built.
"""
from types import SimpleNamespace
from unittest.mock import patch

import pytest

from app.providers.anthropic import AnthropicProvider
from app.providers.factory import ProviderFactory
from app.providers.gemini import GeminiProvider


def _settings(ai_provider: str, ai_model: str = "model-x") -> SimpleNamespace:
    return SimpleNamespace(
        ai_provider=ai_provider,
        ai_model=ai_model,
        gemini_api_key="gemini-test-key",
        anthropic_api_key="anthropic-test-key",
    )


def test_create_gemini_returns_a_gemini_provider_with_its_key_and_model():
    provider = ProviderFactory.create(_settings("gemini", "gemini-2.5-flash"))

    assert isinstance(provider, GeminiProvider)
    assert provider._api_key == "gemini-test-key"
    assert provider._model == "gemini-2.5-flash"


def test_create_anthropic_returns_an_anthropic_provider_with_its_key_and_model():
    with patch("app.providers.anthropic.AsyncAnthropic") as sdk:
        provider = ProviderFactory.create(_settings("anthropic", "claude-sonnet-4-6"))

    assert isinstance(provider, AnthropicProvider)
    assert provider._model == "claude-sonnet-4-6"
    sdk.assert_called_once_with(api_key="anthropic-test-key")


# Reason: "openai" is a registered vendor since PF-160.
@pytest.mark.parametrize("name", ["cohere", "", "GEMINI"])
def test_create_unknown_provider_fails_loudly_instead_of_defaulting(name):
    with pytest.raises(ValueError, match="Unsupported AI_PROVIDER"):
        ProviderFactory.create(_settings(name))
