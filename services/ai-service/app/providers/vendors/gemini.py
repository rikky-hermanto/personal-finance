from app.providers.registry import ModelContext, VendorSpec, register


def _llm(ctx: ModelContext):
    from app.providers.gemini import GeminiProvider
    return GeminiProvider(api_key=ctx.api_key, model=ctx.model)


def _chat(ctx: ModelContext):
    from app.agents.chat_model_factory import build_google
    return build_google(ctx)


def _embedder(api_key: str, model: str):
    from app.providers.gemini_embedding import GeminiEmbeddingProvider
    return GeminiEmbeddingProvider(api_key=api_key, model=model)


register(VendorSpec(
    name="gemini", litellm_prefix="gemini", api_key_env="GEMINI_API_KEY",
    llm=_llm, chat_model=_chat, default_model="gemini-3.5-flash-lite",
    foreign_model_prefixes=("claude",),
    embedder=_embedder, default_embedding_model="gemini-embedding-001",
))
