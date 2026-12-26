from app.providers.embedding_base import EmbeddingProvider
from app.providers.registry import get_vendor


def create_embedding_provider(settings) -> EmbeddingProvider:
    """EMBEDDING_PROVIDER picks the vendor; EMBEDDING_MODEL overrides its default."""
    vendor = get_vendor(settings.embedding_provider, setting="EMBEDDING_PROVIDER")
    if vendor.embedder is None:
        raise ValueError(f"EMBEDDING_PROVIDER '{vendor.name}' has no embedding model")
    return vendor.embedder(vendor.vendor_key(settings),
                           settings.embedding_model or vendor.default_embedding_model)
