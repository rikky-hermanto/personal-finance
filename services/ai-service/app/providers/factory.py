from app.providers.base import LlmProvider
from app.providers.registry import ModelContext, get_vendor


class ProviderFactory:
    @staticmethod
    def create(settings) -> LlmProvider:
        return ProviderFactory.build(settings, settings.ai_provider, settings.ai_model)

    @staticmethod
    def build(settings, vendor_name: str, model: str | None = None) -> LlmProvider:
        vendor = get_vendor(vendor_name)
        chosen = model or vendor.default_model
        if not chosen and vendor_name == settings.ai_provider:
            chosen = settings.ai_model
        if not chosen:
            raise ValueError(f"AI_MODEL or --model is required for vendor '{vendor_name}'")
        return vendor.llm(ModelContext(
            vendor, chosen, vendor.api_key(settings), vendor.base_url(settings),
        ))
