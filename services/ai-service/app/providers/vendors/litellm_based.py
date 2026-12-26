"""Vendors served by LiteLLM. Adding one is one register() call."""
from app.providers.registry import ModelContext, VendorSpec, register


def _llm(ctx: ModelContext):
    from app.providers.catalog import profile_for
    from app.providers.litellm_provider import LiteLLMProvider
    return LiteLLMProvider(
        model=ctx.model, litellm_model=ctx.vendor.litellm_model(ctx.model),
        api_key=ctx.api_key, base_url=ctx.base_url, profile=profile_for(ctx.model),
    )


def _chat(ctx: ModelContext):
    from app.agents.chat_model_factory import build_litellm
    return build_litellm(ctx)


def _openai_embedder(api_key: str, model: str):
    from app.providers.openai_embedding import OpenAIEmbeddingProvider
    return OpenAIEmbeddingProvider(api_key=api_key, model=model)


def _vendor(name: str, prefix: str, api_key_env: str, **extra) -> None:
    register(VendorSpec(name=name, litellm_prefix=prefix, api_key_env=api_key_env,
                        llm=_llm, chat_model=_chat, **extra))


_vendor("openai", "openai", "OPENAI_API_KEY",
        embedder=_openai_embedder, default_embedding_model="text-embedding-3-small")
_vendor("deepseek", "deepseek", "DEEPSEEK_API_KEY")
_vendor("dashscope", "dashscope", "DASHSCOPE_API_KEY",
        default_base_url="https://dashscope-intl.aliyuncs.com/compatible-mode/v1")
_vendor("groq", "groq", "GROQ_API_KEY")
_vendor("openai_compatible", "openai", "AI_API_KEY", requires_base_url=True)
_vendor("litellm", "", "AI_API_KEY")          # AI_MODEL=<prefix>/<model>
