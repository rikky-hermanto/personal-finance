"""Small, unbound chat-model factory; extraction has a separate contract.

Learning limits are ceilings, not a monetary budget. Disable retries (0 <= 1)
so quota exhaustion stops the turn instead of spending more attempts.
"""
from functools import partial

from google.api_core.exceptions import ResourceExhausted
from langchain_anthropic import ChatAnthropic
from langchain_core.language_models import BaseChatModel
from langchain_google_genai import ChatGoogleGenerativeAI

from app.config import Settings
from app.providers.catalog import profile_for
from app.providers.registry import ModelContext, get_vendor

MAX_MODEL_CALLS = 4
MAX_OUTPUT_TOKENS = 2048
MODEL_TIMEOUT_SECONDS = 30
MAX_RETRIES = 0
# Agent/tool steps plus room for a controlled fallback, not an LLM call count.
GRAPH_RECURSION_LIMIT = 2 * MAX_MODEL_CALLS + 3


class AdvisorQuotaError(RuntimeError):
    """Stop immediately; no retry-after sleep or alternate provider."""


async def _google_async_call(method, **kwargs):
    try:
        return await method(**kwargs, retry=None)
    except ResourceExhausted:
        # The 2.x adapter can use blocking time.sleep(retry_after) even when
        # max_retries=0. Translate before it sees the exception so asyncio's
        # per-invocation deadline remains effective and quota errors stop now.
        raise AdvisorQuotaError("Advisor provider quota exhausted") from None


def _disable_google_rpc_retry(client):
    """2.x filters out invocation-level `retry`; disable it on this client only."""
    method = client.generate_content
    if not isinstance(method, partial) or "retry" not in method.keywords or method.keywords["retry"] is not None:
        client.generate_content = partial(method, retry=None)
    return client


class _BoundedChatGoogleGenerativeAI(ChatGoogleGenerativeAI):
    """Keep the 2.x adapter's lazy async client, with GAPIC retries disabled."""

    @property
    def async_client(self):
        client = super().async_client
        if client is not None:
            method = client.generate_content
            if not isinstance(method, partial) or method.func is not _google_async_call:
                client.generate_content = partial(_google_async_call, method)
        return client


def _limits(ctx: ModelContext) -> dict:
    return {"max_tokens": MAX_OUTPUT_TOKENS, "max_retries": MAX_RETRIES,
            **profile_for(ctx.model).sampling()}


def build_google(ctx: ModelContext) -> BaseChatModel:
    chat = _BoundedChatGoogleGenerativeAI(
        model=ctx.model, api_key=ctx.api_key, timeout=MODEL_TIMEOUT_SECONDS, **_limits(ctx))
    _disable_google_rpc_retry(chat.client)
    return chat


def build_anthropic(ctx: ModelContext) -> BaseChatModel:
    return ChatAnthropic(
        model=ctx.model, api_key=ctx.api_key, timeout=MODEL_TIMEOUT_SECONDS, **_limits(ctx))


def build_litellm(ctx: ModelContext) -> BaseChatModel:
    from langchain_litellm import ChatLiteLLM   # only this path needs it

    return ChatLiteLLM(
        model=ctx.vendor.litellm_model(ctx.model), api_key=ctx.api_key,
        api_base=ctx.base_url or None, request_timeout=MODEL_TIMEOUT_SECONDS,
        # langchain-litellm 0.2 sends request_timeout only as LiteLLM's deprecated
        # force_timeout, which does not bound the call; `timeout` does.
        model_kwargs={"timeout": MODEL_TIMEOUT_SECONDS}, **_limits(ctx))


def create_chat_model(config: Settings) -> BaseChatModel:
    """Build only the configured vendor's model. No discovery or provider fallback."""
    vendor = get_vendor(config.ai_provider)
    model = config.ai_model.strip()
    vendor.check_model(model)
    return vendor.chat_model(ModelContext(
        vendor, model, vendor.require_api_key(config), vendor.base_url(config)))
