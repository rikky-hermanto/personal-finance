"""PF-158 STEP 17: Settings' start-up checks.

A missing key only warns (the service still starts, and the first call fails with a clear
error), so the warnings are what an operator reads in the log. An unset key must be named in
the warning and a set key must stay silent.
"""
import pytest

from app.config import Settings


def _settings(**overrides) -> Settings:
    base = {
        "ai_provider": "gemini",
        "gemini_api_key": "gemini-test-key",
        "anthropic_api_key": "anthropic-test-key",
        "openai_api_key": "openai-test-key",
        "embedding_provider": "gemini",
        "categorization_backend": "llm",
    }
    return Settings(**{**base, **overrides})


@pytest.mark.parametrize(
    "overrides, key_name",
    [
        ({"ai_provider": "gemini", "gemini_api_key": ""}, "GEMINI_API_KEY"),
        ({"ai_provider": "anthropic", "anthropic_api_key": ""}, "ANTHROPIC_API_KEY"),
    ],
)
def test_validate_provider_key_warns_and_names_the_missing_key(capsys, overrides, key_name):
    _settings(**overrides).validate_provider_key()

    assert key_name in capsys.readouterr().out


def test_validate_provider_key_is_silent_when_the_active_providers_key_is_set(capsys):
    # The other provider's key is irrelevant: only the active provider's key is checked.
    _settings(ai_provider="gemini", anthropic_api_key="").validate_provider_key()

    assert capsys.readouterr().out == ""


@pytest.mark.parametrize(
    "overrides, key_name",
    [
        ({"embedding_provider": "openai", "openai_api_key": ""}, "OPENAI_API_KEY"),
        ({"embedding_provider": "gemini", "gemini_api_key": ""}, "GEMINI_API_KEY"),
    ],
)
def test_validate_embedding_provider_key_warns_and_names_the_missing_key(capsys, overrides, key_name):
    _settings(**overrides).validate_embedding_provider_key()

    assert key_name in capsys.readouterr().out


def test_validate_embedding_provider_key_is_silent_when_the_key_is_set(capsys):
    _settings(embedding_provider="openai").validate_embedding_provider_key()

    assert capsys.readouterr().out == ""


def test_validate_categorization_backend_llm_needs_no_jev_settings():
    # The default backend must start with no Jev key, threshold or model configured.
    _settings(categorization_backend="llm", typesafe_api_key="", jev_acceptance_threshold=None) \
        .validate_categorization_backend()
