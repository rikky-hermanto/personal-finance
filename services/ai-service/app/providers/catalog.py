"""What each model costs and what its API accepts, loaded from models.toml."""
from __future__ import annotations

import logging
import tomllib
from dataclasses import dataclass
from decimal import Decimal
from functools import lru_cache
from pathlib import Path

logger = logging.getLogger(__name__)

_FILE = Path(__file__).with_name("models.toml")
_MILLION = Decimal(1_000_000)
_SETTINGS = ("temperature", "structured", "vision", "stream_max_tokens")


@dataclass(frozen=True)
class PriceTier:
    input: Decimal
    output: Decimal
    up_to_input_tokens: int | None = None


@dataclass(frozen=True)
class ModelProfile:
    temperature: bool = True          # True: send temperature=0. A model that rejects it fails loudly.
    structured: str = "json_object"   # the most portable JSON mode
    vision: bool = False
    stream_max_tokens: int = 1024
    tiers: tuple[PriceTier, ...] = ()

    def sampling(self) -> dict:
        return {"temperature": 0.0} if self.temperature else {}

    def cost_usd(self, input_tokens: int, output_tokens: int) -> Decimal | None:
        for tier in self.tiers:
            if tier.up_to_input_tokens is None or input_tokens <= tier.up_to_input_tokens:
                return (input_tokens * tier.input + output_tokens * tier.output) / _MILLION
        return None


def _parse(block: dict) -> ModelProfile:
    tiers = tuple(
        PriceTier(Decimal(t["input"]), Decimal(t["output"]), t.get("up_to_input_tokens"))
        for t in block.get("tiers", [])
    )
    return ModelProfile(tiers=tiers, **{k: block[k] for k in _SETTINGS if k in block})


@lru_cache(maxsize=1)
def _profiles() -> dict[str, ModelProfile]:
    data = tomllib.loads(_FILE.read_text(encoding="utf-8"))
    return {name: _parse(block) for name, block in data["models"].items()}


def profile_for(model: str) -> ModelProfile:
    return _profiles().get(model.removeprefix("models/"), ModelProfile())


@lru_cache(maxsize=None)
def _warn_unpriced(model: str) -> None:
    logger.warning("no price for model=%s: cost is unknown until models.toml has one", model)


def cost_usd(model: str, input_tokens: int, output_tokens: int) -> Decimal | None:
    if not (input_tokens or output_tokens):
        return Decimal(0)          # nothing used, nothing owed, whatever the model
    cost = profile_for(model).cost_usd(input_tokens, output_tokens)
    if cost is None:
        _warn_unpriced(model)
    return cost
