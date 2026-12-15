from app.providers.registry import ModelContext, VendorSpec, register


def _llm(ctx: ModelContext):
    from app.providers.anthropic import AnthropicProvider
    return AnthropicProvider(api_key=ctx.api_key, model=ctx.model)


def _chat(ctx: ModelContext):
    from app.agents.chat_model_factory import build_anthropic
    return build_anthropic(ctx)


register(VendorSpec(
    name="anthropic", litellm_prefix="anthropic", api_key_env="ANTHROPIC_API_KEY",
    llm=_llm, chat_model=_chat, default_model="claude-sonnet-4-6",
    foreign_model_prefixes=("gemini",),
))
