# PF-160 — Plug-and-play LLM vendors with honest model facts

> **GitHub Issue:** not created yet
> **Status:** In Progress (merged on 2026-12-15 as `17772170`; every acceptance criterion is ticked, but STEPs 1, 4, 11 and 12 are still marked `[!]`; waits for the owner's review)
> **Started:** 2026-12-15
> **Planned from branch:** main
> **Sensitive:** security (new vendors receive bank statement text), money (cost figures)
> **Board objective:** Switch AI vendors from settings alone and see honest AI costs, so a retired model or a used-up quota no longer blocks you.

## Objective

Make the AI service take a new LLM vendor or model without editing the code that uses it. Today the vendor is chosen by `if`/`else` in five places, model prices are hardcoded, and three facts are already wrong:

- `gemini-2.5-flash`, the default model, was shut down on 2026-12-01. Google routes its requests to `gemini-3.5-flash-lite` ([deprecations](https://aistudio.google.com/docs/deprecations)), so traces record the wrong model and price.
- `claude-haiku-5-5` rejects `temperature=0.0` with a 400, and every Anthropic call sends it.
- `claude-haiku-4-5` is recorded at $0.80/$4; the list price is $1/$5 ([pricing](https://platform.claude.com/docs/en/about-claude/pricing)).

## Design rule (from the owner)

Every point where vendors or models differ is a **registry entry, a lookup table or a data block**. No code compares a vendor name to a literal.

| What varies | Where it lives | To extend |
|---|---|---|
| Which adapter, chat model and embedder a vendor uses | `VendorSpec` registry | one `register()` call |
| Price and accepted parameters, per model | `models.toml` | one TOML block |
| How a model is asked for JSON | `_STRUCTURED` table | one entry |
| How SDK errors map to our error codes | `_ERRORS` table and error classes | one row |

Patterns in use: **Strategy** (`LlmProvider`), **Adapter** (native and LiteLLM classes), **Abstract Factory** (`VendorSpec` builds a matching family), **Registry** (vendor lookup by name).

## Acceptance Criteria

- [x] A fake vendor registered inside a test serves the service calls, the LangGraph chat model, the categorizer agent and embeddings with no other code change
  > Verification note: `tests/test_plug_and_play.py` covers all four with a fake `acme` vendor
- [x] A guard test fails when code in `app/` or `evals/` compares `ai_provider` or `embedding_provider` to a literal
  > Verification note: added a temporary `ai_provider == "x"` file under `app/`; the guard failed on it, then passed once removed. It matches `ai_provider` and `embedding_provider` only, not a local variable holding a vendor name
- [x] `openai`, `deepseek`, `dashscope` (Qwen), `groq` (Llama), `openai_compatible` and `litellm` can be selected with environment variables only
  > Verification note: each of the six built both the service provider and the chat model from environment variables alone; no live call to any of them
- [x] A model with no price is logged with no cost and one warning, never as $0
  > Verification note: two calls for an unknown model gave `None`, `None`, no cost payload and one warning
- [x] `claude-haiku-5-5` passes `scripts/smoke_provider.py` live
  > Verification note (2026-12-19): all three lines printed (`generate_json`, `extract_structured`, `stream_generate`), with no 400 about temperature or `max_tokens`
- [x] The default model is not a retired id
  > Verification note: `gemini-3.5-flash-lite`, listed with no shutdown date on 2026-12-15
- [x] The whole `pytest` suite passes; every changed assertion carries a `# Reason:` comment
  > Verification note: 578 passed on the local venv and on a Python 3.12 environment with the locked versions; the four changed assertions carry `# Reason:` comments

## Approach

Keep the `LlmProvider` protocol and the two native adapters (Gemini response schema, Anthropic forced tool use). Add one `LiteLLMProvider` for every other vendor, so the same library, model string, key and base URL serve all three call paths (service, smolagents, LangGraph). Move prices and per-model parameter support into `models.toml`. Phase 1 fixes the model facts and unblocks Haiku 5.5; Phase 2 adds the registry and new vendors.

Not chosen: an OpenAI-SDK `openai_compatible` adapter. The LangGraph path would need `langchain-openai`, which requires `openai<2` and cannot resolve against the locked `openai==3.57.0`. `langchain-litellm` 0.2.x resolves without moving any pin (checked with `uv pip compile` on 2026-12-15).

## Affected Files

All paths are under `services/ai-service/` unless marked.

| File | Change |
|------|--------|
| `app/providers/models.toml`, `catalog.py` | Create: model facts and loader |
| `app/providers/registry.py`, `vendors/{__init__,gemini,anthropic,litellm_based}.py` | Create: vendor registry |
| `app/providers/litellm_provider.py`, `errors.py` | Create: shared adapter and error types |
| `app/providers/factory.py`, `embedding_factory.py` | Edit: registry lookup |
| `app/providers/anthropic.py`, `gemini.py` | Edit: catalog parameters, unknown cost |
| `app/agents/chat_model_factory.py`, `categorizer_agent.py` | Edit: registry lookup |
| `app/observability.py`, `app/services/embedder.py`, `app/config.py`, `app/main.py` | Edit |
| `evals/eval_categorize.py`, `evals/eval_extraction.py` | Edit: use the factory |
| `scripts/smoke_provider.py` | Create: live check with made-up data |
| `tests/test_catalog.py`, `test_model_capabilities.py`, `test_litellm_provider.py`, `test_plug_and_play.py` | Create |
| `tests/test_providers_gemini.py`, `test_providers_factory.py`, `test_chat_model_factory.py` | Edit: changed facts |
| `pyproject.toml`, `requirements.txt`, `.env.example` | Edit |
| `docker-compose.yml`, `.claude/rules/ai-service.md` (repo root) | Edit |

---

## TODO

## Phase 1 — Correct the model facts and unblock Haiku 5.5

### [!] STEP 1 — Confirm preconditions and record the baseline

> **Failure:** precondition not met: PF-156 is unmerged and PF-158's Phase 4/5 work was uncommitted in `services/ai-service`. The owner chose to run both phases in the main checkout anyway. The baseline did pass (551). `uv pip install -r requirements.txt` also fails locally: the lock targets Python 3.12 and the venv is 3.11.9.

```bash
cd c:/workspaces/personal-finance
git status --short -- services/ai-service        # expect nothing
git log --oneline main -15                        # PF-156 and PF-158 must be merged
cd services/ai-service
uv pip install --python .venv/Scripts/python.exe -r requirements.txt
uv pip install --python .venv/Scripts/python.exe -e ".[dev]"
.venv/Scripts/python.exe -m pytest -q
```

> **Why:** PF-158 adds the provider tests this refactor relies on as its safety net, and PF-156 edits `config.py` and `main.py`. On 2026-12-15 both were unmerged, and the local venv had older versions than the lock (`litellm` 1.95.0 against 1.110.2).
> **Check:** all tests pass. The baseline on 2026-12-15 was 551 passed, including PF-158's uncommitted tests.

---

### [x] STEP 2 — Create the model catalog

`app/providers/models.toml`:

```toml
# Per-model facts: list price and what the API accepts. Data, not code.
# Prices are USD per 1M tokens, written as strings so they load as Decimal (FIN-01).
# Every block names its source and when a person last checked it (FIN-02).
# A model with no block still runs with default settings, and its cost is logged as unknown.

[models."gemini-3.5-flash-lite"]
source = "https://aistudio.google.com/docs/pricing"
verified = 2026-12-15
structured = "json_schema"
vision = true
tiers = [ { input = "0.30", output = "2.50" } ]

[models."gemini-2.5-flash"]
# Shut down 2026-12-01; Google routes it to gemini-3.5-flash-lite, so it bills at that price.
source = "https://aistudio.google.com/docs/deprecations"
verified = 2026-12-15
structured = "json_schema"
vision = true
tiers = [ { input = "0.30", output = "2.50" } ]

[models."claude-haiku-5-5"]
source = "https://platform.claude.com/docs/en/about-claude/pricing"
verified = 2026-12-15
temperature = false          # non-default sampling parameters return 400
stream_max_tokens = 4096     # thinking is on by default and counts against max_tokens
structured = "json_schema"
vision = true
tiers = [
  { up_to_input_tokens = 100000, input = "0.10", output = "0.50" },
  { input = "0.50", output = "2.50" },
]

[models."claude-haiku-4-5"]
source = "https://platform.claude.com/docs/en/about-claude/pricing"
verified = 2026-12-15
structured = "json_schema"
vision = true
tiers = [ { input = "1.00", output = "5.00" } ]

[models."claude-sonnet-4-6"]
source = "https://platform.claude.com/docs/en/about-claude/pricing"
verified = 2026-12-15
structured = "json_schema"
vision = true
tiers = [ { input = "3.00", output = "15.00" } ]

[models."gemini-embedding-001"]
# List price. The Gemini embedding API reports no token count, so recorded cost stays 0.
source = "https://aistudio.google.com/docs/pricing"
verified = 2026-12-15
tiers = [ { input = "0.15", output = "0" } ]

[models."text-embedding-3-small"]
source = "https://openai.com/api/pricing"
verified = 2026-05-01
tiers = [ { input = "0.02", output = "0" } ]

[models."text-embedding-3-large"]
source = "https://openai.com/api/pricing"
verified = 2026-05-01
tiers = [ { input = "0.13", output = "0" } ]

[models."text-embedding-ada-002"]
source = "https://openai.com/api/pricing"
verified = 2026-05-01
tiers = [ { input = "0.10", output = "0" } ]
```

`app/providers/catalog.py`:

```python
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
```

`tests/test_catalog.py`:

```python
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
```

> **Why:** price and parameter support differ per **model**, not per vendor, so they cannot live on the provider class. `claude-haiku-5-5` also has two price tiers.
> **Check:** `pytest tests/test_catalog.py -q` passes. Open both pricing pages once more and correct any price that has changed.

---

### [x] STEP 3 — Report unknown cost as unknown

In `app/observability.py`, delete `GEMINI_COST`, `ANTHROPIC_COST`, `OPENAI_EMBED_COST`, `GEMINI_EMBED_COST`, `_EMBED_COST` and both estimate functions, then add:

```python
from app.providers.catalog import cost_usd


def estimate_cost_usd(model: str, input_tokens: int, output_tokens: int) -> float | None:
    """List-price estimate. None means the model has no price: unknown, not free."""
    cost = cost_usd(model, input_tokens, output_tokens)
    return None if cost is None else float(cost)


def estimate_embed_cost_usd(model: str, total_tokens: int) -> float | None:
    return estimate_cost_usd(model, total_tokens, 0)


def cost_details(cost: float | None) -> dict | None:
    """Langfuse cost payload; None leaves the field unset."""
    return None if cost is None else {"usd": cost}
```

At the seven call sites (`providers/gemini.py` ×3, `providers/anthropic.py` ×3, `services/embedder.py` ×1):

```python
cost_details=cost_details(cost),     # was cost_details={"usd": cost}
```

and in the three `logger.info` lines change `cost_usd=%.6f` to `cost_usd=%s`.

In `evals/eval_categorize.py`, replace the `if estimated == 0.0 and ...` workaround with `if estimated is None: return None`.

In `evals/eval_extraction.py`, add the helper below, use it for every printed cost, and make a total unknown when any item is unknown (`None if any(c is None for c in costs) else sum(costs)`); apply the same rule inside `_aggregate`.

```python
def _money(cost: float | None) -> str:
    return "unknown" if cost is None else f"${cost:.5f}"
```

Update the two Gemini cost assertions in `tests/test_providers_gemini.py`:

```python
# Reason: gemini-2.5-flash is retired and bills as gemini-3.5-flash-lite ($0.30/$2.50).
assert update["cost_details"] == {"usd": pytest.approx(100 * 0.30 / 1e6 + 200 * 2.50 / 1e6)}
# ... and in the streaming test:
assert update["cost_details"] == {"usd": pytest.approx(30 * 0.30 / 1e6 + 8 * 2.50 / 1e6)}
```

> **Why:** an unknown model currently returns `0.0`, which reads as free. LiteLLM's own price table has the same problem (it returned $0 for `claude-haiku-5-5`), so it is not used.
> **Check:** `pytest -q` passes.

---

### [!] STEP 4 — Send only the parameters each model accepts

> **Failure (partial):** code, unit test and the smoke test pass (2026-12-19). `/categorize-agent` answered all five test transactions on Haiku 5.5 with no API error, but only 2 matched their labels (see PF-AI007 STEP 7). `/advisor` was not run: the owner postponed it, so its tool round trip is still unproven.

In `app/providers/anthropic.py`:

```python
from app.providers.catalog import profile_for

# in __init__
self._profile = profile_for(model)

# in all three API calls, replace `temperature=0.0,` with
**self._profile.sampling(),

# in stream_generate, replace `max_tokens=1024,` with
max_tokens=self._profile.stream_max_tokens,

# in extract_structured, before the max_tokens check
if message.stop_reason == "refusal":
    raise RuntimeError("Anthropic refused the request")
```

In `app/agents/chat_model_factory.py`, replace `temperature=0.0` in `common` with `**profile_for(model).sampling()`.

`tests/test_model_capabilities.py`:

```python
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import pytest

from app.providers.anthropic import AnthropicProvider


def _message():
    return SimpleNamespace(
        stop_reason="tool_use",
        content=[SimpleNamespace(type="tool_use", input={"ok": True})],
        usage=SimpleNamespace(input_tokens=1, output_tokens=1),
    )


@pytest.mark.asyncio
@pytest.mark.parametrize("model,sends_temperature", [("claude-haiku-5-5", False), ("claude-haiku-4-5", True)])
async def test_generate_json_temperature_follows_the_catalog(model, sends_temperature):
    with patch("app.providers.anthropic.AsyncAnthropic") as sdk, patch("app.providers.anthropic.langfuse"):
        sdk.return_value.messages.create = AsyncMock(return_value=_message())
        await AnthropicProvider(api_key="k", model=model).generate_json("s", "u", {"type": "object"})
    assert ("temperature" in sdk.return_value.messages.create.call_args.kwargs) is sends_temperature
```

`scripts/smoke_provider.py`:

```python
"""One live call per service capability for the configured vendor. Costs well under a cent.

Usage: PYTHONPATH=. python scripts/smoke_provider.py
Made-up data only: never put real statement text here.
"""
import asyncio

from app.config import settings
from app.providers.factory import ProviderFactory

SCHEMA = {"type": "object", "properties": {"answer": {"type": "string"}}, "required": ["answer"]}


async def main() -> None:
    provider = ProviderFactory.create(settings)
    print("vendor:", settings.ai_provider, "| model:", settings.ai_model)
    print("generate_json:", await provider.generate_json("Answer briefly.", "What is 2+2?", SCHEMA))
    print("extract_structured:", await provider.extract_structured("Extract the value.", "answer: 4", SCHEMA))
    print("stream_generate:", "".join([t async for t in provider.stream_generate("Answer briefly.", "Say hello.")]))


asyncio.run(main())
```

Live check:

```bash
AI_PROVIDER=anthropic AI_MODEL=claude-haiku-5-5 PYTHONPATH=. .venv/Scripts/python.exe scripts/smoke_provider.py
```

> **Why:** which parameters a model takes is a catalog fact, so the next model with a different rule is a TOML edit.
> **Check:** all three lines print. Then run `/categorize-agent` once and one `/advisor` turn on Haiku 5.5: both use other libraries, and thinking blocks plus `max_tokens` 2048 are untested there.

---

### [x] STEP 5 — Move off the retired default model

Change `gemini-2.5-flash` to `gemini-3.5-flash-lite` in: `app/config.py` (`ai_model`), `app/providers/gemini.py` (constructor default), `docker-compose.yml`, `.env.example`, both eval scripts' default model lists, and `tests/test_chat_model_factory.py`:

```python
# Reason: gemini-2.5-flash was shut down on 2026-12-01.
assert (settings.ai_provider, settings.ai_model) == ("gemini", "gemini-3.5-flash-lite")
```

```bash
grep -rn "gemini-2.5-flash" ../../docker-compose.yml ../../.github app evals .env.example
```

Then tell the owner to update `AI_MODEL` in their own `.env` files.

> **Why:** requests already run on 3.5 Flash-Lite through Google's routing. This makes traces and prices say so.
> **Check:** the grep shows only `models.toml` and dated comments; `pytest -q` passes.

---

## Phase 2 — Registry and new vendors

### [x] STEP 6 — Add the shared adapter and error types

`app/providers/errors.py`:

```python
"""Vendor-neutral failures. `code` is one of the error codes in ai-service.md."""


class ProviderError(RuntimeError):
    code = "llm_parse_error"


class ProviderRateLimited(ProviderError):
    code = "llm_rate_limited"


class ProviderUnavailable(ProviderError):
    code = "provider_unavailable"


class ProviderTruncated(ProviderError):
    code = "response_truncated"
```

`app/providers/litellm_provider.py`:

```python
"""LlmProvider for every vendor without a native adapter, through LiteLLM."""
from __future__ import annotations

import base64
import json
from collections.abc import AsyncGenerator

import litellm

from app.observability import cost_details, estimate_cost_usd, langfuse
from app.providers.catalog import ModelProfile
from app.providers.errors import (
    ProviderError, ProviderRateLimited, ProviderTruncated, ProviderUnavailable,
)

TIMEOUT_SECONDS = 60
MAX_EXTRACT_TOKENS = 4096   # same cap as the Anthropic adapter
MAX_JSON_TOKENS = 1024

# How to ask for JSON, by ModelProfile.structured: (response_format, extra system text).
_STRUCTURED = {
    "json_schema": lambda schema: (
        {"type": "json_schema", "json_schema": {"name": "result", "schema": schema}}, ""),
    "json_object": lambda schema: (
        {"type": "json_object"},
        "\n\nReply with one JSON object that matches this JSON Schema:\n" + json.dumps(schema)),
}

# First match wins.
_ERRORS = (
    (litellm.RateLimitError, ProviderRateLimited),
    (litellm.Timeout, ProviderUnavailable),
    (litellm.APIConnectionError, ProviderUnavailable),
    (litellm.ServiceUnavailableError, ProviderUnavailable),
    (litellm.InternalServerError, ProviderUnavailable),
)


def _translate(exc: Exception) -> Exception:
    return next((target(str(exc)) for source, target in _ERRORS if isinstance(exc, source)), exc)


class LiteLLMProvider:
    def __init__(self, *, model: str, litellm_model: str, api_key: str, base_url: str,
                 profile: ModelProfile) -> None:
        self._model = model
        self._target = {"model": litellm_model, "api_key": api_key,
                        "api_base": base_url or None, "timeout": TIMEOUT_SECONDS}
        self._profile = profile
        self.last_usage: dict | None = None

    async def extract_structured(self, system_prompt: str, user_text: str, schema: dict,
                                 image: tuple[bytes, str] | None = None) -> dict:
        content: str | list = user_text
        if image is not None:
            if not self._profile.vision:
                raise ProviderError(f"model {self._model} has no vision entry in models.toml")
            data, media_type = image
            url = f"data:{media_type};base64,{base64.standard_b64encode(data).decode()}"
            content = [{"type": "image_url", "image_url": {"url": url}},
                       {"type": "text", "text": user_text}]
        return await self._json_call("litellm-extract-structured", system_prompt, content,
                                     user_text[:500], schema, MAX_EXTRACT_TOKENS)

    async def generate_json(self, system_prompt: str, user_prompt: str, schema: dict,
                            max_output_tokens: int | None = None) -> dict:
        return await self._json_call("litellm-generate-json", system_prompt, user_prompt,
                                     user_prompt[:500], schema, max_output_tokens or MAX_JSON_TOKENS)

    async def stream_generate(self, system_prompt: str, user_prompt: str) -> AsyncGenerator[str, None]:
        generation = langfuse.start_observation(
            as_type="generation", name="litellm-stream-generate", model=self._model,
            input={"system": system_prompt, "user": user_prompt},
        )
        try:
            stream = await litellm.acompletion(
                **self._target, **self._profile.sampling(),
                max_tokens=self._profile.stream_max_tokens,
                stream=True, stream_options={"include_usage": True},
                messages=self._messages(system_prompt, user_prompt),
            )
            async for chunk in stream:
                if chunk.choices and chunk.choices[0].delta.content:
                    yield chunk.choices[0].delta.content
                self._record(generation, getattr(chunk, "usage", None))
            generation.update(output="<streamed>")
        except Exception as exc:
            self._fail(generation, exc)
        finally:
            generation.end()

    async def _json_call(self, name: str, system_prompt: str, content: str | list,
                         log_input: str, schema: dict, max_tokens: int) -> dict:
        response_format, instruction = _STRUCTURED[self._profile.structured](schema)
        generation = langfuse.start_observation(
            as_type="generation", name=name, model=self._model, input=log_input)
        try:
            response = await litellm.acompletion(
                **self._target, **self._profile.sampling(), max_tokens=max_tokens,
                response_format=response_format,
                messages=self._messages(system_prompt + instruction, content),
            )
            choice = response.choices[0]
            self._record(generation, response.usage)
            if choice.finish_reason == "length":
                raise ProviderTruncated("response truncated at max_tokens")
            data = json.loads(choice.message.content)
            missing = [key for key in schema.get("required", []) if key not in data]
            if missing:
                raise ProviderError(f"reply is missing required keys: {missing}")
            generation.update(output=choice.message.content[:500])
            return data
        except Exception as exc:
            self._fail(generation, exc)
        finally:
            generation.end()

    @staticmethod
    def _messages(system_prompt: str, content: str | list) -> list[dict]:
        return [{"role": "system", "content": system_prompt}, {"role": "user", "content": content}]

    @staticmethod
    def _fail(generation, exc: Exception):
        generation.update(level="ERROR", status_message=str(exc))
        translated = _translate(exc)
        if translated is exc:
            raise exc
        raise translated from exc

    def _record(self, generation, usage) -> None:
        if usage is None:
            return
        self.last_usage = {"input": usage.prompt_tokens or 0, "output": usage.completion_tokens or 0}
        cost = estimate_cost_usd(self._model, self.last_usage["input"], self.last_usage["output"])
        generation.update(usage_details=self.last_usage, cost_details=cost_details(cost),
                          metadata={"cost_usd": cost})
```

In `app/main.py`, make `_llm_error_code` trust a typed error before reading message text:

```python
from app.providers.errors import ProviderError

# first lines of _llm_error_code
cause = exc.__cause__ or exc
if isinstance(cause, ProviderError):
    return cause.code
text = str(cause).lower()
```

`tests/test_litellm_provider.py`:

```python
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import litellm
import pytest

from app.providers.catalog import ModelProfile
from app.providers.errors import ProviderError, ProviderRateLimited, ProviderTruncated
from app.providers.litellm_provider import LiteLLMProvider

SCHEMA = {"type": "object", "properties": {"answer": {"type": "string"}}, "required": ["answer"]}


@pytest.fixture(autouse=True)
def no_tracing():
    with patch("app.providers.litellm_provider.langfuse"):
        yield


def _reply(content: str, finish: str = "stop"):
    choice = SimpleNamespace(message=SimpleNamespace(content=content), finish_reason=finish)
    return SimpleNamespace(choices=[choice], usage=SimpleNamespace(prompt_tokens=10, completion_tokens=5))


def _provider(**profile) -> LiteLLMProvider:
    return LiteLLMProvider(model="m", litellm_model="acme/m", api_key="k", base_url="",
                           profile=ModelProfile(**profile))


@pytest.mark.asyncio
@pytest.mark.parametrize("mode", ["json_schema", "json_object"])
async def test_generate_json_structured_mode_follows_the_profile(mode):
    with patch("litellm.acompletion", AsyncMock(return_value=_reply('{"answer": "4"}'))) as call:
        assert await _provider(structured=mode).generate_json("s", "u", SCHEMA) == {"answer": "4"}
    assert call.call_args.kwargs["response_format"]["type"] == mode


@pytest.mark.asyncio
@pytest.mark.parametrize("reply,error", [
    (_reply('{"answer": "4"}', finish="length"), ProviderTruncated),
    (_reply('{"other": 1}'), ProviderError),
])
async def test_generate_json_bad_reply_raises(reply, error):
    with patch("litellm.acompletion", AsyncMock(return_value=reply)), pytest.raises(error):
        await _provider().generate_json("s", "u", SCHEMA)


@pytest.mark.asyncio
async def test_generate_json_rate_limit_is_translated():
    error = litellm.RateLimitError(message="slow down", llm_provider="acme", model="m")
    with patch("litellm.acompletion", AsyncMock(side_effect=error)), pytest.raises(ProviderRateLimited):
        await _provider().generate_json("s", "u", SCHEMA)


@pytest.mark.asyncio
async def test_extract_structured_image_without_vision_raises():
    with pytest.raises(ProviderError, match="vision"):
        await _provider().extract_structured("s", "u", SCHEMA, image=(b"x", "image/png"))
```

> **Why:** OpenAI, DeepSeek, Qwen, Llama hosts and any OpenAI-compatible server differ only in model string, key and base URL, so one class covers them.
> **Check:** `pytest tests/test_litellm_provider.py -q` passes. Nothing uses the class yet.

---

### [x] STEP 7 — Add the vendor registry and point the factories at it

`app/providers/registry.py`:

```python
"""One VendorSpec per LLM vendor, found by name.

A vendor is a family that must agree with itself: the service's LlmProvider, the smolagents
model id, the LangChain chat model and the embedder. A new vendor is a register() call in
app/providers/vendors/; no caller changes.

This module and the vendor files import nothing from app.config and nothing heavy, because
app.config reads the registry while it is being imported.
"""
from __future__ import annotations

import importlib
import os
import pkgutil
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from dotenv import dotenv_values

ENV_FILE = Path(__file__).parent.parent.parent / ".env"


@dataclass(frozen=True)
class VendorSpec:
    name: str
    litellm_prefix: str                       # "" when AI_MODEL already carries one
    api_key_env: str
    llm: Callable[["ModelContext"], Any]
    chat_model: Callable[["ModelContext"], Any]
    default_model: str = ""
    default_base_url: str = ""
    requires_base_url: bool = False
    foreign_model_prefixes: tuple[str, ...] = ()
    embedder: Callable[[str, str], Any] | None = None
    default_embedding_model: str = ""

    def litellm_model(self, model: str) -> str:
        return f"{self.litellm_prefix}/{model}" if self.litellm_prefix else model

    def vendor_key(self, settings) -> str:
        """This vendor's own variable: a Settings field, else the environment or .env."""
        field = self.api_key_env.lower()
        if hasattr(settings, field):
            return getattr(settings, field) or ""
        return os.environ.get(self.api_key_env) or dotenv_values(ENV_FILE).get(self.api_key_env) or ""

    def _override(self, settings, field: str) -> str:
        """AI_API_KEY and AI_BASE_URL belong to the active vendor only."""
        active = getattr(settings, "ai_provider", None) == self.name
        return (getattr(settings, field, "") or "") if active else ""

    def api_key(self, settings) -> str:
        return (self._override(settings, "ai_api_key") or self.vendor_key(settings)).strip()

    def require_api_key(self, settings) -> str:
        key = self.api_key(settings)
        if not key:
            raise ValueError(f"{self.api_key_env} is required for AI_PROVIDER={self.name}")
        return key

    def base_url(self, settings) -> str:
        return self._override(settings, "ai_base_url") or self.default_base_url

    def check_model(self, model: str) -> None:
        if not model.strip():
            raise ValueError("AI_MODEL is required")
        family = model.strip().removeprefix("models/").lower()
        if family.startswith(self.foreign_model_prefixes):
            raise ValueError("AI_MODEL does not match AI_PROVIDER")


@dataclass(frozen=True)
class ModelContext:
    vendor: VendorSpec
    model: str
    api_key: str
    base_url: str


_VENDORS: dict[str, VendorSpec] = {}
_loaded = False


def register(spec: VendorSpec) -> VendorSpec:
    if spec.name in _VENDORS:
        raise ValueError(f"Vendor '{spec.name}' is already registered")
    _VENDORS[spec.name] = spec
    return spec


def unregister(name: str) -> None:
    _VENDORS.pop(name, None)


def _load() -> None:
    global _loaded
    if _loaded:
        return
    package = importlib.import_module("app.providers.vendors")
    for info in pkgutil.iter_modules(package.__path__):
        importlib.import_module(f"{package.__name__}.{info.name}")
    _loaded = True


def get_vendor(name: str, *, setting: str = "AI_PROVIDER") -> VendorSpec:
    _load()
    if name not in _VENDORS:
        raise ValueError(f"Unsupported {setting}: '{name}'. Registered: {', '.join(sorted(_VENDORS))}")
    return _VENDORS[name]


def vendor_names() -> list[str]:
    _load()
    return sorted(_VENDORS)
```

`app/providers/vendors/__init__.py`: one line, `"""Every module here is imported by the registry and registers its vendors."""`

`app/providers/vendors/gemini.py`:

```python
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
```

`app/providers/vendors/anthropic.py`:

```python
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
```

`app/providers/vendors/litellm_based.py`:

```python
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
```

`app/providers/factory.py` (whole file):

```python
from app.providers.base import LlmProvider
from app.providers.registry import ModelContext, get_vendor


class ProviderFactory:
    @staticmethod
    def create(settings) -> LlmProvider:
        return ProviderFactory.build(settings, settings.ai_provider, settings.ai_model)

    @staticmethod
    def build(settings, vendor_name: str, model: str | None = None) -> LlmProvider:
        vendor = get_vendor(vendor_name)
        return vendor.llm(ModelContext(
            vendor, model or vendor.default_model,
            vendor.api_key(settings), vendor.base_url(settings),
        ))
```

`app/providers/embedding_factory.py` (whole file):

```python
from app.providers.embedding_base import EmbeddingProvider
from app.providers.registry import get_vendor


def create_embedding_provider(settings) -> EmbeddingProvider:
    """EMBEDDING_PROVIDER picks the vendor; EMBEDDING_MODEL overrides its default."""
    vendor = get_vendor(settings.embedding_provider, setting="EMBEDDING_PROVIDER")
    if vendor.embedder is None:
        raise ValueError(f"EMBEDDING_PROVIDER '{vendor.name}' has no embedding model")
    return vendor.embedder(vendor.vendor_key(settings),
                           settings.embedding_model or vendor.default_embedding_model)
```

`app/config.py` changes:

```python
from app.providers.registry import get_vendor

    ai_provider: str = "gemini"        # any name registered in app/providers/vendors
    ai_api_key: str = ""               # wins over the active vendor's own key variable
    ai_base_url: str = ""              # openai_compatible, proxies, regional endpoints
    embedding_provider: str = "gemini"

    def validate_provider_key(self) -> None:
        vendor = get_vendor(self.ai_provider)      # an unknown name stops startup
        if not vendor.api_key(self):
            print(f"WARNING: {vendor.api_key_env} is not set. AI features will fail.")
        if vendor.requires_base_url and not vendor.base_url(self):
            raise ValueError(f"AI_BASE_URL is required for AI_PROVIDER={vendor.name}")

    def validate_embedding_provider_key(self) -> None:
        vendor = get_vendor(self.embedding_provider, setting="EMBEDDING_PROVIDER")
        if not vendor.vendor_key(self):
            print(f"WARNING: EMBEDDING_PROVIDER={vendor.name} but {vendor.api_key_env} "
                  "is not set. Embedding features will fail.")
```

Move `python-dotenv>=1.0.0` from the `dev` extra into `dependencies` in `pyproject.toml` (it is already in the lock).

In `tests/test_providers_factory.py`:

```python
# Reason: "openai" is a registered vendor since PF-160.
@pytest.mark.parametrize("name", ["cohere", "", "GEMINI"])
```

> **Why:** callers ask the registry by name, so a vendor file is the only thing a new vendor touches.
> **Check:** `pytest -q` passes.

---

### [x] STEP 8 — Point both agent paths at the registry

```bash
# pyproject.toml, dependencies: add  "langchain-litellm>=0.2,<0.3",
uv pip compile pyproject.toml --python-version 3.12 --python-platform linux --generate-hashes -o requirements.txt
git diff --stat requirements.txt     # only langchain-litellm should be new; no other version moves
uv pip install --python .venv/Scripts/python.exe -e ".[dev]"
```

`app/agents/categorizer_agent.py`:

```python
from app.providers.registry import get_vendor

class CategorizerAgent:
    def __init__(self) -> None:
        vendor = get_vendor(settings.ai_provider)
        # timeout bounds wall-clock per LLM call — max_steps bounds iteration count, not time.
        options = {"model_id": vendor.litellm_model(settings.ai_model),
                   "api_key": vendor.api_key(settings), "timeout": 30}
        if base_url := vendor.base_url(settings):
            options["api_base"] = base_url
        self._model = LiteLLMModel(**options)
```

and add `"ratelimit"` to the markers in `_is_rate_limit_error` (LiteLLM spells it `RateLimitError`).

In `app/agents/chat_model_factory.py`, replace `create_chat_model` with:

```python
from app.providers.catalog import profile_for
from app.providers.registry import ModelContext, get_vendor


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
        api_base=ctx.base_url or None, request_timeout=MODEL_TIMEOUT_SECONDS, **_limits(ctx))


def create_chat_model(config: Settings) -> BaseChatModel:
    """Build only the configured vendor's model. No discovery or provider fallback."""
    vendor = get_vendor(config.ai_provider)
    model = config.ai_model.strip()
    vendor.check_model(model)
    return vendor.chat_model(ModelContext(
        vendor, model, vendor.require_api_key(config), vendor.base_url(config)))
```

> **Why:** these two files hold the last vendor branches. Retry and call limits stay as they were.
> **Check:** `pytest -q` passes, including the existing `test_chat_model_factory.py` without edits beyond STEP 5.

---

### [x] STEP 9 — Let the evals use any registered vendor

In `evals/eval_categorize.py` and `evals/eval_extraction.py`:

```python
from app.providers.factory import ProviderFactory
from app.providers.registry import vendor_names

def _make_legacy_provider(name: str, model: str | None):     # _make_provider in eval_extraction
    return ProviderFactory.build(settings, name, model)

parser.add_argument("--provider", choices=[*vendor_names(), "jev"])     # no "jev" in eval_extraction
parser.add_argument("--baseline-provider", choices=vendor_names(), default=None)
```

Delete the now unused `GeminiProvider` and `AnthropicProvider` imports.

> **Why:** an eval is how a new vendor earns its place, so it must be able to run one.
> **Check:** `python evals/eval_extraction.py --help` lists every registered vendor; `pytest -q` passes.

---

### [x] STEP 10 — Prove that a new vendor needs no core edit

`tests/test_plug_and_play.py`:

```python
"""PF-160: a new vendor is one registration, and no code branches on a vendor name."""
import re
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import pytest

from app.agents import chat_model_factory
from app.providers import registry
from app.providers.embedding_factory import create_embedding_provider
from app.providers.factory import ProviderFactory
from app.providers.registry import VendorSpec

_LITERAL_BRANCH = re.compile(
    r"""(ai_provider|embedding_provider)\s*(==|!=|not\s+in|in)\s*[\(\[{]?\s*["']""")


@pytest.fixture
def acme():
    registry.vendor_names()     # load the built-ins first
    spec = registry.register(VendorSpec(
        name="acme", litellm_prefix="acme", api_key_env="AI_API_KEY",
        llm=MagicMock(), chat_model=MagicMock(), embedder=MagicMock(),
        default_embedding_model="acme-embed"))
    yield spec
    registry.unregister("acme")


def test_new_vendor_serves_llm_chat_and_embeddings(acme):
    settings = SimpleNamespace(ai_provider="acme", ai_model="acme-1", ai_api_key="key",
                               ai_base_url="", embedding_provider="acme", embedding_model="")
    assert ProviderFactory.create(settings) is acme.llm.return_value
    assert chat_model_factory.create_chat_model(settings) is acme.chat_model.return_value
    assert create_embedding_provider(settings) is acme.embedder.return_value


def test_new_vendor_reaches_the_categorizer_agent(acme, monkeypatch):
    from app.agents.categorizer_agent import CategorizerAgent
    from app.config import settings

    for field, value in {"ai_provider": "acme", "ai_model": "acme-1",
                         "ai_api_key": "key", "ai_base_url": ""}.items():
        monkeypatch.setattr(settings, field, value)
    with patch("app.agents.categorizer_agent.LiteLLMModel") as model_cls:
        CategorizerAgent()
    model_cls.assert_called_once_with(model_id="acme/acme-1", api_key="key", timeout=30)


@pytest.mark.parametrize("name", ["openai", "deepseek", "dashscope", "groq", "openai_compatible", "litellm"])
def test_litellm_vendor_builds_both_models_from_settings_alone(name):
    settings = SimpleNamespace(ai_provider=name, ai_model="some-model", ai_api_key="key",
                               ai_base_url="http://localhost:1/v1")
    assert ProviderFactory.create(settings).generate_json
    assert chat_model_factory.create_chat_model(settings)


def test_no_code_branches_on_a_vendor_name():
    root = Path(__file__).parent.parent
    offenders = [
        f"{path.relative_to(root)}:{number}"
        for folder in ("app", "evals")
        for path in (root / folder).rglob("*.py")
        for number, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1)
        if _LITERAL_BRANCH.search(line)
    ]
    assert offenders == []
```

> **Why:** the owner's rule is only kept if a test breaks when someone adds the next `if`.
> **Check:** `pytest tests/test_plug_and_play.py -q` passes. Temporarily add `if settings.ai_provider == "x": pass` to any app file and see the guard fail.

---

### [!] STEP 11 — Wire configuration and docs

> **Failure:** configuration and docs are done; `docker compose build` and the health check were not run because the Docker daemon was not running.

`docker-compose.yml`, under `ai-service.environment`:

```yaml
      - AI_API_KEY=${AI_API_KEY:-}
      - AI_BASE_URL=${AI_BASE_URL:-}
      - OPENAI_API_KEY=${OPENAI_API_KEY:-}
      - DEEPSEEK_API_KEY=${DEEPSEEK_API_KEY:-}
      - DASHSCOPE_API_KEY=${DASHSCOPE_API_KEY:-}
      - GROQ_API_KEY=${GROQ_API_KEY:-}
```

`.env.example`, replace the provider block:

```bash
# AI_PROVIDER: gemini | anthropic | openai | deepseek | dashscope | groq | openai_compatible | litellm
# A vendor reads its own key variable (GEMINI_API_KEY, DEEPSEEK_API_KEY, ...).
# AI_API_KEY overrides it for the active vendor. AI_BASE_URL is required for openai_compatible.
# For litellm, AI_MODEL carries the prefix, e.g. mistral/<model>.
# A model without a block in app/providers/models.toml runs, but its cost shows as unknown.
# Before sending real statements to a new vendor, run /compliance.
AI_PROVIDER=gemini
AI_MODEL=gemini-3.5-flash-lite
```

`.claude/rules/ai-service.md`, replace the **Providers** bullet:

```markdown
- **Providers:** `ProviderFactory.create(settings)` looks `AI_PROVIDER` up in `app/providers/registry.py`. A new vendor is one `register()` call in `app/providers/vendors/`; a new model is one block in `app/providers/models.toml` (price, source, verified date, accepted parameters). Never branch on a vendor name (`tests/test_plug_and_play.py`).
```

> **Why:** the registry is only plug and play if the settings reach the container and the next session knows where to add things.
> **Check:** `docker compose build ai-service`, then `docker compose up -d ai-service` and `curl http://localhost:8000/health` returns healthy.

---

### [!] STEP 12 — Live check for each vendor the owner turns on

> **Failure:** not run: no key for a new vendor is configured.

For each vendor with a key:

```bash
AI_PROVIDER=<name> AI_MODEL=<id> PYTHONPATH=. .venv/Scripts/python.exe scripts/smoke_provider.py
```

Then add the model's block to `models.toml` from the vendor's own pricing page (with `structured` and `vision`), and run `evals/eval_extraction.py --provider <name>` and `evals/eval_numeric_accuracy.py`. Record results in `docs/operations/ai-observability-metrics.md`.

> **Why:** a unit test cannot tell whether a vendor accepts a JSON schema, streams usage or keeps extraction accuracy.
> **Check:** three smoke lines print, and the eval scores are written down before real data is sent.

---

## Notes

- **Data leaves to new processors.** Extraction sends full statement text. DeepSeek processes in China, DashScope international in Singapore. Run `/compliance` before real data goes to a new vendor.
- **Not converted:** the `llm` / `jev` switch in `app/services/categorization_factory.py`. It chooses between two categorization algorithms, not between LLM vendors.
- **Gemini-only probes removed (2026-12-20):** the two advisor probes were replaced by `scripts/pf_ai008_advisor_live.py`, which follows `AI_PROVIDER`.
- `claude-sonnet-5-5` and `claude-opus-5-5` reject forced `tool_choice`, so the native Anthropic adapter cannot use them. Moving it to structured outputs is a separate ticket.
- `ChatLiteLLM` also sets the key on the `litellm` module. This is safe with one active vendor per process.
- Changing `EMBEDDING_PROVIDER` or `EMBEDDING_MODEL` needs `scripts/backfill_embeddings.py`: vectors from different models are not comparable.
- Found while planning, not fixed here: `text-embedding-3-large` returns 3072 dimensions but the column is `vector(1536)`; `/embed-transactions` returns an empty `model` when `EMBEDDING_MODEL` is unset.
- Immediate unblock for PF-AI005 and PF-AI007 without any code: `AI_PROVIDER=anthropic`, `AI_MODEL=claude-haiku-4-5` (it accepts `temperature`). Its recorded cost stays 20% low until Phase 1.

## Execution Notes

### Phase 1 — model facts and Haiku 5.5 (STEP 1–5)

Model: **Opus 5.5** · Effort: **high**. A wrong price or parameter fails silently or with a 400 only at run time.
Before you start: PF-156 and PF-158 are merged, and an `ANTHROPIC_API_KEY` with credit is set.

```
/execute plans/in-progress/PF-160-llm-vendor-plug-and-play-todo.md phase 1
```

### Phase 2 — registry and new vendors (STEP 6–12)

Model: **Opus 5.5** · Effort: **high**. The refactor touches every LLM call path.

```
/execute plans/in-progress/PF-160-llm-vendor-plug-and-play-todo.md phase 2
```

### Stop and ask if

- `uv pip compile` in STEP 8 moves any existing pin.
- Real statement or transaction data would go to a vendor that has not passed `/compliance`.

---

## ✅ Owner Review Checklist (G3)

**State (2026-12-15):** STEPs 2, 3 and 5 to 10 are done. STEPs 1, 4, 11 and 12 are marked `[!]`. `pytest`: 578 passed (551 before). The work is uncommitted on `main`, mixed with PF-158's uncommitted files, and was a hand run with no independent verifier. No LLM, database or container was exercised.

**Changes beyond the plan's code blocks**, each because the plan's version was wrong or incomplete:
- `app/agents/chat_model_factory.py`: `model_kwargs={"timeout": 30}`. `langchain-litellm` 0.2.3 sends `request_timeout` only as LiteLLM's deprecated `force_timeout`, so the advisor's 30 s limit did not apply.
- `app/main.py`: `_llm_error_code` checks the error itself and its cause. The plan checked only the cause, which misses the adapter's own typed errors.
- `app/providers/factory.py`: a vendor with no default model uses `AI_MODEL` when it is the active one, and otherwise raises a clear error, so `evals/... --provider deepseek` does not send an empty model.
- `app/providers/litellm_provider.py`: logs token counts and cost, as `ai-service.md` requires.
- `README.md` (ai-service): the provider table.

**Known defects to confirm** (none fixed unless marked):
- `app/providers/gemini.py` counts `candidates_token_count` only. Google bills thinking tokens as output, so Gemini cost is recorded low whenever the model thinks. The mocks set no thinking count, so no test can catch it.
- `app/providers/catalog.py` looks models up by exact name. With `AI_PROVIDER=litellm`, `AI_MODEL=anthropic/claude-haiku-5-5` misses the `claude-haiku-5-5` block: it sends `temperature` (400) and records no cost.
- The advisor cannot finish a tool round trip on Gemini 3 models (open since PF-S15). The default now names a Gemini 3 model; requests were already routed there.
- `.claude/rules/ai-service.md` still says "Always set temperature=0.0 for extraction", which Haiku 5.5 rejects.
- Found live 2026-12-19: `query_planner.PLAN_SCHEMA` uses `"nullable": True`, which Anthropic ignores. Haiku 5.5 then sends the string `"null"` for `flow` and `/ask` and `/ask/stream` fail for that question. **Fixed 2026-12-19** (optional fields are left out, and `QueryPlan` reads `"null"` as none).

### A. Before you start
- ☐ `git status --short -- services/ai-service` — expect PF-160's files plus PF-158's test files. Commit PF-158 first if you want separate commits; `eval_categorize.py` and `test_providers_gemini.py` contain changes from both.
- ☐ In `services/ai-service/.env`, change `AI_MODEL=gemini-2.5-flash` to `AI_MODEL=gemini-3.5-flash-lite` (your `.env` still overrides the new default).

### B. Read the code
- ☐ `app/providers/models.toml` — each price matches the linked pricing page.
- ☐ `app/providers/registry.py` and `app/providers/vendors/` — one `register()` call per vendor, no vendor `if` elsewhere.
- ☐ `app/providers/litellm_provider.py` and `app/agents/chat_model_factory.py` — limits are 60 s for service calls, 30 s and no retries for the advisor.

### C. Run the tests
- ☐ From `services/ai-service`: `.venv/Scripts/python.exe -m pytest -q` — 578 passed.

### D. Start the stack and check it
- ☐ Start Docker Desktop, then `docker compose build ai-service`, `docker compose up -d ai-service`, `curl http://localhost:8000/health` — `"status":"healthy"` (STEP 11).

### E. Live checks (each needs a key)
- ☐ Current vendor: `PYTHONPATH=. .venv/Scripts/python.exe scripts/smoke_provider.py` — all three lines print.
- ☑ Haiku 5.5: the same command with `AI_PROVIDER=anthropic AI_MODEL=claude-haiku-5-5` — all three lines print. **2026-12-19: passed.**
- ☐ Haiku 5.5: one `POST /categorize-agent` and one `/advisor` turn that calls a tool — both return an answer. Both use other libraries with thinking on, untested. **2026-12-19: `/categorize-agent` returns answers (2/5 matched their labels). `/advisor` postponed by the owner.**
- ☐ For each new vendor you turn on: `/compliance` first, then STEP 12 (smoke test, `models.toml` block, evals, results in `docs/operations/ai-observability-metrics.md`).

### F. Optional
- ☐ Fix the Gemini thinking-token undercount and the prefixed-model lookup as a small follow-up ticket.

### G. Decide and close
- ☐ Accepted means C, D and the Haiku checks in E pass. Then ask Claude to move the plan to `done/` and regenerate the board. No branch or worktree exists, so do not run `/loop-accept`.
