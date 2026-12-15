import tomllib
from decimal import Decimal
from pathlib import Path

from app.providers import catalog


def test_cost_usd_haiku_5_5_short_prompt_uses_first_tier():
    assert catalog.cost_usd("claude-haiku-5-5", 100_000, 1_000) == Decimal("0.0105")


def test_cost_usd_haiku_5_5_long_prompt_uses_second_tier():
    assert catalog.cost_usd("claude-haiku-5-5", 100_001, 1_000) == Decimal("0.0525005")


def test_cost_usd_unknown_model_returns_none_not_zero():
    assert catalog.cost_usd("no-such-model", 10, 10) is None


def test_cost_usd_no_tokens_is_zero_for_any_model():
    assert catalog.cost_usd("no-such-model", 0, 0) == Decimal(0)


def test_profile_for_unknown_model_keeps_temperature_zero():
    assert catalog.profile_for("no-such-model").sampling() == {"temperature": 0.0}


def test_models_toml_every_block_names_source_and_verified_date():
    path = Path(catalog.__file__).with_name("models.toml")
    for name, block in tomllib.loads(path.read_text(encoding="utf-8"))["models"].items():
        assert block.get("source") and block.get("verified"), name
