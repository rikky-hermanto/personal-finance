import logging
from typing import Any

from langfuse import Langfuse
from app.config import Settings, settings
from app.providers.catalog import cost_usd

logger = logging.getLogger(__name__)


class _DisabledLangfuse:
    """Stands in for the Langfuse client when tracing is off (PF-149).

    Call sites keep calling start_observation(...).update(...).end() and using
    start_as_current_observation(...) as a context manager; every call returns this
    object and does nothing, so no client exists and nothing leaves the machine.
    """

    def __getattr__(self, name: str) -> "_DisabledLangfuse":
        return self

    def __call__(self, *args: Any, **kwargs: Any) -> "_DisabledLangfuse":
        return self

    def __enter__(self) -> "_DisabledLangfuse":
        return self

    def __exit__(self, *exc: object) -> bool:
        return False


def is_tracing_enabled(cfg: Settings) -> bool:
    """Tracing needs LANGFUSE_ENABLED on and both keys set."""
    return cfg.langfuse_enabled and bool(cfg.langfuse_public_key and cfg.langfuse_secret_key)


def build_langfuse_client(cfg: Settings) -> Langfuse | _DisabledLangfuse:
    if not is_tracing_enabled(cfg):
        logger.info("Langfuse tracing disabled")
        return _DisabledLangfuse()
    return Langfuse(
        public_key=cfg.langfuse_public_key,
        secret_key=cfg.langfuse_secret_key,
        host=cfg.langfuse_host,
        tracing_enabled=True,
    )


# Module-level singleton — created once at import time, reused across all requests.
tracing_enabled = is_tracing_enabled(settings)
langfuse = build_langfuse_client(settings)


def estimate_cost_usd(model: str, input_tokens: int, output_tokens: int) -> float | None:
    """List-price estimate. None means the model has no price: unknown, not free."""
    cost = cost_usd(model, input_tokens, output_tokens)
    return None if cost is None else float(cost)


def estimate_embed_cost_usd(model: str, total_tokens: int) -> float | None:
    return estimate_cost_usd(model, total_tokens, 0)


def cost_details(cost: float | None) -> dict | None:
    """Langfuse cost payload; None leaves the field unset."""
    return None if cost is None else {"usd": cost}
