# Plug and play an LLM vendor

How to change which AI vendor or model the AI service uses, for each use case.

> **Status (2026-12-15):** tested with mocks only. No new vendor has been called live, so run the
> checks in [Verify a switch](#verify-a-switch) before you rely on one.

## The one-minute version

```bash
# services/ai-service/.env
AI_PROVIDER=deepseek          # which vendor
AI_MODEL=<model id>           # which model of that vendor
DEEPSEEK_API_KEY=<key>        # that vendor's key
```

Restart the service. No code changes.

## Big picture

`AI_PROVIDER` picks **one** vendor for every chat feature. Embeddings have their own setting.

```text
 USE CASE                          PATH                  CHOSEN BY

 Statement extraction     ─┐
 Category suggestion       │
 /categorize               ├──►  LlmProvider        ──┐
 Portfolio review          │     (service calls)      │
 Chat: /ask, /ask/stream  ─┘                          │
                                                      ├──►  AI_PROVIDER + AI_MODEL
 Advisor (/advisor)       ────►  LangChain chat model │
                                                      │
 /categorize-agent        ────►  smolagents model   ──┘

 Semantic search, /ask    ─┐
 retrieval, embedding      ├──►  EmbeddingProvider  ─────►  EMBEDDING_PROVIDER + EMBEDDING_MODEL
 writes, MCP search       ─┘

 /categorize (optional)   ────►  Jev                ─────►  CATEGORIZATION_BACKEND=jev
```

All three chat paths look the vendor up in the same registry:

```text
   AI_PROVIDER=<name>
          │
          ▼
   registry.py ──► VendorSpec(name) ──┬──► llm(...)          ──► LlmProvider
          ▲                           ├──► litellm_model(...)──► smolagents model id
          │                           ├──► chat_model(...)   ──► LangChain chat model
   vendors/*.py                       └──► embedder(...)     ──► EmbeddingProvider
   (register() calls)

   AI_MODEL=<id> ──► models.toml ──► price, temperature?, JSON mode, vision?, max stream tokens
```

## What you can and cannot mix

| You want | Possible? | How |
|---|---|---|
| A different vendor for all chat features | Yes | `AI_PROVIDER`, `AI_MODEL` |
| A different vendor for embeddings | Yes | `EMBEDDING_PROVIDER` (`gemini` or `openai`) |
| A different backend for `/categorize` | Only Jev | `CATEGORIZATION_BACKEND=jev` |
| A cheap model for one feature and a strong one for another | **No** | Not built. One `AI_MODEL` serves all chat features. |
| Automatic fallback when a vendor runs out of quota | **No** | Change the settings and restart. |

## Use cases

| Use case | Endpoint | What the model must support |
|---|---|---|
| Extract a text or PDF statement | `/parse`, `/parse-pdf` | JSON output |
| Extract a screenshot | `/parse-image` | JSON output and **vision** |
| Categorize a transaction | `/categorize` | JSON output |
| Suggest categories | `/suggest-categories` | JSON output |
| Portfolio review | `/portfolio-review` | JSON output |
| Chat with your data | `/ask`, `/ask/stream`, `/ask/followups` | JSON output, streaming, plus embeddings |
| Financial advisor | `/advisor` | **tool calling** |
| Categorizer agent | `/categorize-agent` | **tool calling**, plus embeddings |
| Semantic search | `/search`, `/embed-transactions`, MCP | embeddings only |

PDF text extraction (PyMuPDF) and re-ranking (FlashRank) run locally and use no vendor.

## Built-in vendors

| `AI_PROVIDER` | Key variable | Default model | Embeddings | Adapter |
|---|---|---|---|---|
| `gemini` (default) | `GEMINI_API_KEY` | `gemini-3.5-flash-lite` | yes | native |
| `anthropic` | `ANTHROPIC_API_KEY` | `claude-sonnet-4-6` | no | native |
| `openai` | `OPENAI_API_KEY` | none | yes | LiteLLM |
| `deepseek` | `DEEPSEEK_API_KEY` | none | no | LiteLLM |
| `dashscope` (Qwen) | `DASHSCOPE_API_KEY` | none | no | LiteLLM |
| `groq` (Llama and others) | `GROQ_API_KEY` | none | no | LiteLLM |
| `openai_compatible` | `AI_API_KEY` | none | no | LiteLLM |
| `litellm` | `AI_API_KEY` | none | no | LiteLLM |

**Always set `AI_MODEL` when you set `AI_PROVIDER`.** `AI_MODEL` defaults to a Gemini id, so
leaving it unset sends a Gemini model name to the other vendor.

`AI_API_KEY` and `AI_BASE_URL` override the key and endpoint of the active vendor.

## Where to put the settings

```text
 uvicorn / npm start   ──reads──►  services/ai-service/.env
 docker compose        ──reads──►  .env (repo root)  ──►  only the variables listed under
                                                          ai-service.environment in docker-compose.yml
```

Docker does **not** currently pass `EMBEDDING_PROVIDER`, `EMBEDDING_MODEL` or the Jev settings
into the container. To change those under Docker, add the lines to `docker-compose.yml` first.

---

## Recipe 1: switch to a built-in vendor

```bash
AI_PROVIDER=anthropic
AI_MODEL=claude-haiku-5-5
ANTHROPIC_API_KEY=<key>
```

```text
 edit .env ──► restart ──► smoke test ──► try advisor + categorizer agent ──► done
```

## Recipe 2: a local or self-hosted model (OpenAI-compatible)

For any server that speaks the OpenAI API, such as Ollama or vLLM.

```bash
AI_PROVIDER=openai_compatible
AI_MODEL=<model name on the server>
AI_BASE_URL=http://localhost:11434/v1     # required; the service will not start without it
AI_API_KEY=local                          # any non-empty value if the server checks none
```

```text
 AI service ──► AI_BASE_URL ──► your server ──► your model
                (from Docker, use http://host.docker.internal:<port>/v1)
```

A model with no `models.toml` block is treated cautiously: plain JSON mode, **no vision** (so
`/parse-image` fails), and unknown cost. Add a block (recipe 5) to change that.

## Recipe 3: any other LiteLLM vendor, no code

```bash
AI_PROVIDER=litellm
AI_MODEL=mistral/<model>      # the LiteLLM prefix is part of the model name
AI_API_KEY=<key>
```

A `models.toml` block for this route must use the full name, prefix included
(`[models."mistral/<model>"]`). Claude through this route misses the `claude-*` blocks, so use
`AI_PROVIDER=anthropic` for Claude.

## Recipe 4: change the embedding vendor

```bash
EMBEDDING_PROVIDER=openai
OPENAI_API_KEY=<key>                      # AI_API_KEY does not apply to embeddings
EMBEDDING_MODEL=text-embedding-3-small    # optional; this is the default
```

> **Warning: do not do this on a database that already has embeddings.** Vectors from different
> models cannot be compared, and `scripts/backfill_embeddings.py` currently fails: it calls
> `embed_and_store` without the `owner_id` it now requires. Fix the script first.

```text
 change EMBEDDING_PROVIDER ──► old vectors (model A) + new queries (model B) = bad search results
                                        │
                                        └──► must re-embed every row first
```

The database column is `vector(1536)`, so the model must return 1536 dimensions.
`text-embedding-3-large` returns 3072 and does not fit.

## Recipe 5: add a model (price and behaviour)

One block in [models.toml](models.toml). No code.

```toml
[models."some-model-id"]          # exactly the value of AI_MODEL
source = "https://vendor.example/pricing"
verified = 2026-12-15             # the day you checked the page
temperature = false               # only if the model rejects temperature (default true)
structured = "json_schema"        # or "json_object" (default)
vision = true                     # default false
stream_max_tokens = 4096          # default 1024
tiers = [ { input = "0.00", output = "0.00" } ]   # USD per 1M tokens, as strings
```

```text
 block with tiers      ──► cost recorded
 block without tiers   ──► runs, cost "unknown"
 no block at all       ──► runs with safe defaults, cost "unknown", one warning
```

`tiers`, `source` and `verified` apply to every vendor. `structured` and `vision` are read only by
the LiteLLM vendors, because the native adapters have their own.

## Recipe 6: add a new vendor that LiteLLM supports

```text
 1. vendors/litellm_based.py   one line
 2. docker-compose.yml         pass the key variable through
 3. .env.example               document it
 4. models.toml                add the model (recipe 5)
 5. verify
```

```python
# vendors/litellm_based.py          name       LiteLLM prefix   key variable
_vendor(                           "mistral", "mistral",       "MISTRAL_API_KEY")
```

```yaml
# docker-compose.yml, ai-service.environment
      - MISTRAL_API_KEY=${MISTRAL_API_KEY:-}
```

Nothing else changes: no `config.py` field and no edit in any caller. Pass
`default_base_url=` or `requires_base_url=True` if the vendor needs it.

## Recipe 7: add a vendor with its own SDK

Do this only when LiteLLM cannot do what you need.

```text
 vendors/acme.py ── register(VendorSpec(...))
        │
        ├── llm         ──► providers/acme.py        AcmeProvider (the LlmProvider protocol)
        ├── chat_model  ──► agents/chat_model_factory.py   build_acme()
        ├── embedder    ──► providers/acme_embedding.py    (optional)
        └── litellm_prefix  ──► used by /categorize-agent
```

```python
# vendors/acme.py
from app.providers.registry import ModelContext, VendorSpec, register


def _llm(ctx: ModelContext):
    from app.providers.acme import AcmeProvider        # import inside: keep this file light
    return AcmeProvider(api_key=ctx.api_key, model=ctx.model)


def _chat(ctx: ModelContext):
    from app.agents.chat_model_factory import build_acme
    return build_acme(ctx)


register(VendorSpec(
    name="acme", litellm_prefix="acme", api_key_env="ACME_API_KEY",
    llm=_llm, chat_model=_chat, default_model="acme-1",
))
```

The adapter must:

- implement `extract_structured`, `generate_json` and `stream_generate` ([base.py](base.py))
- raise the types in [errors.py](errors.py) for rate limits, outages and truncation
- report cost with `estimate_cost_usd` and pass it through `cost_details`
- have a test with a mocked SDK; never call the real API in tests

`/categorize-agent` runs through LiteLLM, so `litellm_prefix` must be a provider LiteLLM knows.

**The one rule:** no code compares a vendor name to a literal. `tests/test_plug_and_play.py`
fails if `ai_provider` or `embedding_provider` is compared to one.

## Verify a switch

```text
 smoke test            covers: JSON calls, extraction, streaming
      │
      ▼
 one /advisor turn     covers: LangChain tool calling        (not in the smoke test)
      │
      ▼
 one /categorize-agent covers: smolagents tool calling       (not in the smoke test)
      │
      ▼
 extraction eval       covers: accuracy on the fixtures
```

```bash
cd services/ai-service
PYTHONPATH=. python scripts/smoke_provider.py                    # made-up data only
PYTHONPATH=. python evals/eval_extraction.py --provider <name>   # uses AI_MODEL for the active vendor
PYTHONPATH=. python evals/eval_numeric_accuracy.py
```

**Before real statement data goes to a new vendor, run `/compliance`.** Extraction sends the full
statement text. DeepSeek processes it in China, and the DashScope international endpoint is in
Singapore.

## When it does not work

| Symptom | Cause |
|---|---|
| Startup: `Unsupported AI_PROVIDER` | Misspelled name; the message lists the registered ones |
| Startup: `AI_BASE_URL is required` | `openai_compatible` without an endpoint |
| `WARNING: ... is not set` at startup | Missing key; the first call will fail |
| 400 mentioning `temperature` | Add `temperature = false` to the model's block |
| `has no vision entry in models.toml` | Add `vision = true`, if the model reads images |
| Model not found on the new vendor | `AI_MODEL` still holds the old vendor's id |
| Cost shows as unknown | No `tiers` for that exact model name |
| Search results turned poor | Embedding model changed without re-embedding |

## Known limits

- Gemini cost is recorded low when the model thinks: thinking tokens are not counted.
- The advisor cannot finish a tool round trip on Gemini 3 models, including the current default.
- `claude-sonnet-5-5` and `claude-opus-5-5` reject forced tool use, so the native Anthropic
  adapter cannot use them.
