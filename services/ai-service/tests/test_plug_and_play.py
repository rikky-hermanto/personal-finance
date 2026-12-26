"""PF-160: a new vendor is one registration, and no code branches on a vendor name."""
import re
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import litellm
import pytest

from app.agents import chat_model_factory
from app.providers import registry
from app.providers.embedding_factory import create_embedding_provider
from app.providers.factory import ProviderFactory
from app.providers.registry import VendorSpec

_LITERAL_BRANCH = re.compile(
    r"""(ai_provider|embedding_provider)\s*(==|!=|not\s+in|in)\s*[\(\[{]?\s*["']""")


@pytest.fixture
def acme():
    registry.vendor_names()     # load the built-ins first
    spec = registry.register(VendorSpec(
        name="acme", litellm_prefix="acme", api_key_env="AI_API_KEY",
        llm=MagicMock(), chat_model=MagicMock(), embedder=MagicMock(),
        default_embedding_model="acme-embed"))
    yield spec
    registry.unregister("acme")


def test_new_vendor_serves_llm_chat_and_embeddings(acme):
    settings = SimpleNamespace(ai_provider="acme", ai_model="acme-1", ai_api_key="key",
                               ai_base_url="", embedding_provider="acme", embedding_model="")
    assert ProviderFactory.create(settings) is acme.llm.return_value
    assert chat_model_factory.create_chat_model(settings) is acme.chat_model.return_value
    assert create_embedding_provider(settings) is acme.embedder.return_value


def test_new_vendor_reaches_the_categorizer_agent(acme, monkeypatch):
    from app.agents.categorizer_agent import CategorizerAgent
    from app.config import settings

    for field, value in {"ai_provider": "acme", "ai_model": "acme-1",
                         "ai_api_key": "key", "ai_base_url": ""}.items():
        monkeypatch.setattr(settings, field, value)
    with patch("app.agents.categorizer_agent.LiteLLMModel") as model_cls:
        CategorizerAgent()
    model_cls.assert_called_once_with(model_id="acme/acme-1", api_key="key", timeout=30)


@pytest.mark.parametrize("name", ["openai", "deepseek", "dashscope", "groq", "openai_compatible", "litellm"])
def test_litellm_vendor_builds_both_models_from_settings_alone(name):
    settings = SimpleNamespace(ai_provider=name, ai_model="some-model", ai_api_key="key",
                               ai_base_url="http://localhost:1/v1")
    assert ProviderFactory.create(settings).generate_json
    assert chat_model_factory.create_chat_model(settings)


async def test_litellm_chat_model_bounds_the_call_and_does_not_retry():
    # What reaches the transport, not what the constructor was given.
    settings = SimpleNamespace(ai_provider="deepseek", ai_model="some-model", ai_api_key="key",
                               ai_base_url="")
    chat = chat_model_factory.create_chat_model(settings)
    error = litellm.RateLimitError(message="slow down", llm_provider="deepseek", model="some-model")
    with patch("litellm.acompletion", AsyncMock(side_effect=error)) as call:
        with pytest.raises(litellm.RateLimitError):
            await chat.ainvoke("hi")
    call.assert_awaited_once()
    kwargs = call.await_args.kwargs
    assert (kwargs["timeout"], kwargs["max_tokens"], kwargs["temperature"]) == (30, 2048, 0.0)


def test_build_without_any_model_says_which_setting_is_missing():
    # An eval comparing a second vendor has no default to fall back on.
    settings = SimpleNamespace(ai_provider="gemini", ai_model="gemini-x", ai_api_key="",
                               ai_base_url="", gemini_api_key="")
    with pytest.raises(ValueError, match="AI_MODEL or --model"):
        ProviderFactory.build(settings, "deepseek")


def test_no_code_branches_on_a_vendor_name():
    root = Path(__file__).parent.parent
    offenders = [
        f"{path.relative_to(root)}:{number}"
        for folder in ("app", "evals")
        for path in (root / folder).rglob("*.py")
        for number, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1)
        if _LITERAL_BRANCH.search(line)
    ]
    assert offenders == []
