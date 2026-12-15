import logging
from langfuse import Langfuse
from app.config import settings
from app.providers.catalog import cost_usd

logger = logging.getLogger(__name__)

# Module-level singleton — created once at import time, reused across all requests.
# If keys are empty, Langfuse client is still created but operates in disabled mode.
langfuse = Langfuse(
    public_key=settings.langfuse_public_key,
    secret_key=settings.langfuse_secret_key,
    host=settings.langfuse_host,
    tracing_enabled=bool(settings.langfuse_public_key and settings.langfuse_secret_key),
)


def estimate_cost_usd(model: str, input_tokens: int, output_tokens: int) -> float | None:
    """List-price estimate. None means the model has no price: unknown, not free."""
    cost = cost_usd(model, input_tokens, output_tokens)
    return None if cost is None else float(cost)


def estimate_embed_cost_usd(model: str, total_tokens: int) -> float | None:
    return estimate_cost_usd(model, total_tokens, 0)


def cost_details(cost: float | None) -> dict | None:
    """Langfuse cost payload; None leaves the field unset."""
    return None if cost is None else {"usd": cost}
