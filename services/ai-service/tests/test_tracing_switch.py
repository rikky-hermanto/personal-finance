"""PF-149: LANGFUSE_ENABLED=false (or empty keys) means no Langfuse client is built or called."""
import ast
import uuid
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from app import observability
from app.config import Settings


def _settings(enabled: bool) -> Settings:
    return Settings(
        _env_file=None,
        langfuse_enabled=enabled,
        langfuse_public_key="pk-test",
        langfuse_secret_key="sk-test",
    )


def _gemini_response() -> MagicMock:
    response = MagicMock()
    response.text = '{"transactions": []}'
    response.usage_metadata.prompt_token_count = 10
    response.usage_metadata.candidates_token_count = 5
    return response


def _anthropic_message() -> MagicMock:
    block = MagicMock()
    block.type = "tool_use"
    block.input = {"transactions": []}
    message = MagicMock()
    message.stop_reason = "tool_use"
    message.content = [block]
    message.usage.input_tokens = 10
    message.usage.output_tokens = 5
    return message


def test_build_langfuse_client_flagOff_neverConstructsClient():
    # Arrange
    with patch("app.observability.Langfuse") as langfuse_cls:
        # Act
        client = observability.build_langfuse_client(_settings(enabled=False))

    # Assert
    langfuse_cls.assert_not_called()
    assert not observability.is_tracing_enabled(_settings(enabled=False))
    # Call sites keep working against the stand-in.
    with client.start_as_current_observation(name="x", as_type="tool") as obs:
        obs.update(output="ok")
    client.start_observation(as_type="generation", name="x").end()
    client.flush()


def test_build_langfuse_client_emptyKeys_neverConstructsClient():
    # Arrange
    cfg = Settings(_env_file=None, langfuse_enabled=True, langfuse_public_key="", langfuse_secret_key="")

    with patch("app.observability.Langfuse") as langfuse_cls:
        # Act
        observability.build_langfuse_client(cfg)

    # Assert
    langfuse_cls.assert_not_called()


def test_build_langfuse_client_flagOnWithKeys_constructsClient():
    # Arrange
    with patch("app.observability.Langfuse") as langfuse_cls:
        # Act
        client = observability.build_langfuse_client(_settings(enabled=True))

    # Assert
    langfuse_cls.assert_called_once()
    assert langfuse_cls.call_args.kwargs["tracing_enabled"] is True
    assert client is langfuse_cls.return_value


async def test_gemini_extract_tracingOff_langfuseNeverCalled(monkeypatch):
    # Arrange
    from app.providers import gemini

    with patch("app.observability.Langfuse") as langfuse_cls:
        monkeypatch.setattr(gemini, "langfuse", observability.build_langfuse_client(_settings(enabled=False)))
    provider = gemini.GeminiProvider(api_key="test-key")
    client = MagicMock()
    client.aio.models.generate_content = AsyncMock(return_value=_gemini_response())
    monkeypatch.setattr(provider, "_get_client", lambda: client)

    # Act
    result = await provider.extract_structured("system", "synthetic text", {"type": "object"})

    # Assert
    assert result == {"transactions": []}
    langfuse_cls.assert_not_called()
    langfuse_cls.return_value.start_observation.assert_not_called()


async def test_gemini_extract_tracingOn_startsGeneration(monkeypatch):
    # Arrange
    from app.providers import gemini

    tracer = MagicMock()
    monkeypatch.setattr(gemini, "langfuse", tracer)
    provider = gemini.GeminiProvider(api_key="test-key")
    client = MagicMock()
    client.aio.models.generate_content = AsyncMock(return_value=_gemini_response())
    monkeypatch.setattr(provider, "_get_client", lambda: client)

    # Act
    await provider.extract_structured("system", "synthetic text", {"type": "object"})

    # Assert
    tracer.start_observation.assert_called_once()
    tracer.start_observation.return_value.end.assert_called_once()


@pytest.mark.parametrize("enabled", [False, True])
async def test_anthropic_extract_honoursTracingSwitch(monkeypatch, enabled):
    # Arrange
    from app.providers import anthropic as anthropic_provider

    with patch("app.observability.Langfuse") as langfuse_cls:
        monkeypatch.setattr(
            anthropic_provider, "langfuse", observability.build_langfuse_client(_settings(enabled=enabled))
        )
    provider = anthropic_provider.AnthropicProvider(api_key="test-key")
    monkeypatch.setattr(provider._client.messages, "create", AsyncMock(return_value=_anthropic_message()))

    # Act
    result = await provider.extract_structured("system", "synthetic text", {"type": "object"})

    # Assert
    assert result == {"transactions": []}
    if enabled:
        langfuse_cls.assert_called_once()
        langfuse_cls.return_value.start_observation.assert_called_once()
    else:
        langfuse_cls.assert_not_called()
        langfuse_cls.return_value.start_observation.assert_not_called()


@pytest.mark.parametrize("enabled", [False, True])
async def test_litellm_generate_honoursTracingSwitch(monkeypatch, enabled):
    # Arrange
    from app.providers import litellm_provider
    from app.providers.catalog import ModelProfile

    with patch("app.observability.Langfuse") as langfuse_cls:
        monkeypatch.setattr(
            litellm_provider, "langfuse", observability.build_langfuse_client(_settings(enabled=enabled))
        )
    reply = SimpleNamespace(
        choices=[SimpleNamespace(message=SimpleNamespace(content="{}"), finish_reason="stop")],
        usage=SimpleNamespace(prompt_tokens=10, completion_tokens=5),
    )
    provider = litellm_provider.LiteLLMProvider(
        model="m", litellm_model="acme/m", api_key="k", base_url="", profile=ModelProfile()
    )

    # Act
    with patch("litellm.acompletion", AsyncMock(return_value=reply)):
        result = await provider.generate_json("system", "synthetic text", {"type": "object"})

    # Assert
    assert result == {}
    assert langfuse_cls.called is enabled
    assert langfuse_cls.return_value.start_observation.called is enabled


@pytest.mark.parametrize("enabled", [False, True])
async def test_advisor_ask_attachesCallbackOnlyWhenTracingOn(monkeypatch, enabled):
    # Arrange
    from langchain_core.messages import AIMessage

    from app.models import AdvisorRequest
    from app.services import advisor

    graph = MagicMock()
    graph.ainvoke = AsyncMock(return_value={"messages": [AIMessage(content="ok")]})
    handler = MagicMock()
    monkeypatch.setattr(advisor, "advisor_graph", graph)
    monkeypatch.setattr(advisor, "CallbackHandler", handler)
    monkeypatch.setattr(advisor, "tracing_enabled", enabled)

    # Act
    await advisor.AdvisorService().ask(
        AdvisorRequest(query="Synthetic question"), owner_id=uuid.uuid4(), user_token="token"
    )

    # Assert
    config = graph.ainvoke.await_args.kwargs["config"]
    assert config["callbacks"] == ([handler.return_value] if enabled else [])
    assert handler.called is enabled


def test_record_flag_tracingOff_isSilent(monkeypatch, caplog):
    # Arrange
    from app.services import guardrails

    monkeypatch.setattr(guardrails, "langfuse", observability.build_langfuse_client(_settings(enabled=False)))

    # Act
    guardrails.record_flag("context_guard", "security.context_flagged", ["role_pivot"])

    # Assert: record_flag swallows errors with a warning, so a stand-in that breaks shows up here.
    assert "could not record" not in caplog.text


def test_app_modules_importLangfuseOnlyThroughObservability():
    """A module that imports the SDK directly bypasses the switch.

    advisor.py needs the LangChain handler; the test above covers it.
    """
    # Arrange
    app_dir = Path(observability.__file__).parent
    allowed = {"observability.py", "services/advisor.py"}

    # Act
    direct = set()
    for path in app_dir.rglob("*.py"):
        for node in ast.walk(ast.parse(path.read_text(encoding="utf-8"))):
            names = (
                [alias.name for alias in node.names] if isinstance(node, ast.Import)
                else [node.module or ""] if isinstance(node, ast.ImportFrom) else []
            )
            if any(name.split(".")[0] == "langfuse" for name in names):
                direct.add(path.relative_to(app_dir).as_posix())

    # Assert
    assert direct == allowed
