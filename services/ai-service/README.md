# Personal Finance — AI Service

The Python (FastAPI) service that does the AI work for the app. It reads bank statements, suggests
categories, answers questions about your transactions, reviews portfolios and gives advice.

The browser does not send these requests itself (it only checks `/health`). The .NET API calls this
service, and this service calls the AI vendor and Postgres.

```text
 Browser ──► .NET API ──► AI service ──┬──► AI vendor (text, vision, embeddings)
                              ▲        ├──► Postgres + pgvector (chat, search)
                              │        └──► .NET API (advisor tools only)
                        MCP clients (/mcp)
```

> **Source reviewed:** 2026-12-20, against the code. A route listed here exists, which does not mean
> it is switched on or deployed. See [project status](../../docs/STATUS.md) and the
> [endpoint reference](../../docs/architecture/API-endpoints.md).

## Use cases at a glance

"Used by" is what calls the route today. "Switch" is the flag that opens it, explained under
[Access and flags](#access-and-flags). **All switches are off by default.**

| Use case | Endpoint | Used by | Switch |
|----------|----------|---------|--------|
| [Read a PDF statement](#read-a-pdf-statement) | `POST /parse-pdf` | Statement upload | Cashflow |
| [Read a screenshot](#read-a-screenshot) | `POST /parse-image` | Statement upload | Cashflow |
| [Read statement text](#read-statement-text) | `POST /parse` | Nothing in the app | Cashflow |
| [Suggest categories in bulk](#suggest-categories-in-bulk) | `POST /suggest-categories` | Review screen, on demand | Cashflow |
| [Categorize one transaction](#categorize-one-transaction) | `POST /categorize` | Nothing in the app | Cashflow |
| [Categorize with an agent](#categorize-with-an-agent) | `POST /categorize-agent` | Nothing | Agents |
| [Ask about your money](#ask-about-your-money) | `POST /ask/stream`, `/ask` | Chat panel (`/ask/stream` only) | Chat |
| [Suggest follow-up questions](#suggest-follow-up-questions) | `POST /ask/followups` | Chat panel | Chat |
| [Index transactions for search](#index-transactions-for-search) | `POST /embed-transactions` | After an import is saved | Chat |
| [Search by meaning](#search-by-meaning) | `POST /search` | Nothing | Chat |
| [Review a portfolio](#review-a-portfolio) | `POST /portfolio-review` | Investment pages | Cashflow |
| [Advise on the pyramid](#advise-on-the-pyramid) | `POST /advisor` | API proxy, no screen yet | Agents |
| [Serve tools to AI clients](#serve-tools-to-ai-clients) | `/mcp` (SSE) | External MCP clients | MCP |

`GET /health` only says the process is running. It does not check the database or the AI vendor.

## Statement import

### Read a PDF statement

Turns a bank PDF into transaction rows (date, description, debit or credit, amount). The app sends
Superbank PDFs and PDFs it does not recognize.

1. PyMuPDF reads the text on this machine, including password-protected files.
2. The AI model returns the rows in a fixed JSON schema.
3. Rows that fail validation are skipped and counted in `skipped_rows`.

Files are capped at 10 MB and text extraction at 60 seconds. There is a bank-specific prompt for
Superbank, but the .NET API sends no `bank_hint` for PDFs, so the app always uses the generic one.

### Read a screenshot

The same result from a PNG, JPEG or WebP image of up to 10 MB, using the model's vision. This is for
banks that offer no usable export. The model must support vision.

### Read statement text

The same extraction for text you already have. The app does not call it.

BCA and standard CSV files and NeoBank PDFs never reach this service. The .NET API parses them
itself, with no AI.

## Categorization

CSV and PDF imports apply your category rules with no AI. Nothing is categorized by AI automatically:
you ask for suggestions on the review screen.

### Suggest categories in bulk

Takes a list of transaction descriptions and returns a category, a keyword and a confidence for each.
Keywords that look like account numbers or phone numbers are blanked. The review screen applies only
the category, and you check it before submitting.

### Categorize one transaction

Picks one category from the list the caller offers. An answer outside the list becomes
`Uncategorized` with zero confidence.

The .NET import pipeline would call it for rows that rules and bulk suggestions leave over, saving
answers with confidence of 0.85 or more as category rules. Only the experimental `upload-preview-new`
route runs that pipeline, and no screen uses it.

By default it uses the same model as everything else (`CATEGORIZATION_BACKEND=llm`). An opt-in
[Jev backend](#optional-jev-backend) can replace it for this route only.

### Categorize with an agent

A step-by-step version that shows its reasoning. It may look up your rules, find similar past
transactions and list your categories, in at most four steps. It is slower and costs more than
`/categorize`, and exists for debugging hard cases and for demos.

## Chat with your data

### Ask about your money

Answers questions such as "how much did I spend on coffee last month?" in Indonesian or English.

A first model call reads the question and picks a path. It never writes SQL.

| Kind of question | How it is answered |
|------------------|--------------------|
| Totals and counts | SQL computes the number. The model only puts it into a sentence. |
| Biggest, smallest, latest, first | SQL sorts every matching row. The model describes the top ones. |
| Anything else | Vector search finds 10 candidates, a local re-ranker keeps the best (3 by default), and the model answers from those. |

The answer cites rows as `[1]`, `[2]` and is marked unverified if a citation is missing or wrong.
`/ask/stream` sends it token by token over server-sent events. `/ask` returns it in one response.

Each question stands alone: no conversation history is sent.

### Suggest follow-up questions

Proposes three next questions after an answer. A failure returns an empty list, never an error.

### Index transactions for search

Creates one embedding per transaction and stores it in `transaction_embeddings`. Only rows the caller
owns are written. The API does this in the background after an import, when AI chat is enabled. For
rows that predate that, run `scripts/backfill_embeddings.py`.

### Search by meaning

Finds transactions related to a phrase even when the words differ. It supports `vector` (default),
`bm25` (keyword) and `hybrid` modes, filters, and optional re-ranking. The .NET API has a client for
it, but no screen uses it.

## Advice and reviews

### Review a portfolio

Produces a seven-part review of one investment setup against its chosen archetype: diagnostics,
holding-by-holding evaluation, macro factors, scenarios, stress tests, a decision tree and a target
allocation.

It sees only what the request contains. It queries no database and has no live market data, so the
macro and scenario parts come from the model's training knowledge. The output is educational, not
licensed advice.

### Advise on the pyramid

A LangGraph agent that answers "where do I stand and what next?". It has four tools that read your
data from the .NET API with your own token: pyramid scores, this month's cashflow, top spending
categories and net worth.

- Conversations are remembered in memory only, up to 200 sessions, and are lost on restart.
- One request is limited to four model calls.
- It cannot finish a tool round trip on Gemini 3 models, **including the current default**. Use
  another `AI_MODEL` or vendor to try it.

## Serve tools to AI clients

`/mcp` lets an MCP client such as Claude Code query your data with four tools:
`get_transactions`, `get_cashflow_summary`, `get_pyramid_scores` and `search_transactions_semantic`.

**For single-user local use only.** It is off by default. When it is on, the client must send the
internal API key in the `X-Internal-Api-Key` header, on every request. The first two tools read the
database without owner filtering. Two tools are currently broken, see
[Known gaps](#known-gaps).

## Access and flags

With default settings only `/health` answers. Other routes return 404 until switched on,
and then return 401 without valid credentials.

| Switch | AI service setting | Caller must send | Matching app settings |
|--------|--------------------|------------------|-----------------------|
| Cashflow | `CASHFLOW_PILOT_ENABLED=true` | Internal API key | API: `AiService:InternalApiKey` |
| Chat | `AI_CHAT_ENABLED=true` | Internal key and signed owner token | API: `AiChat:Enabled`. Frontend: `VITE_AI_CHAT_ENABLED` |
| MCP | `MCP_ENABLED=true` | Internal API key | None; the client connects to this service directly |
| Agents | `AI_AGENTS_ENABLED=true` | Internal key and signed owner token; `/advisor` also needs the user's Supabase token | API: `AiChat:Enabled` and `AiChat:AgentsEnabled` |

`INTERNAL_API_KEY` is the shared key. `OWNER_SIGNING_SECRET` signs the 60-second owner token and must
be a different value that matches the API's `AiChat__OwnerSigningSecret`. Database reads for a user
run under row-level security.

## Safety and privacy

- **Prompt injection:** `/ask`, `/ask/stream` and `/advisor` reject suspicious questions with
  `400 input_flagged`. Chat passes transaction text to the model as quoted data, not instructions.
- **Masking:** chat, follow-ups and the categorizer agent hide ID numbers (NIK), phone numbers,
  account numbers and emails in transaction descriptions.
- **Not masked:** extraction sends the whole statement to the AI vendor, and indexing sends
  transaction text to the embedding vendor. Run a compliance check before adding a vendor.
- Details: [AI threat model](../../docs/operations/ai-threat-model.md).

## Models and providers

| `AI_PROVIDER` | Key needed | Default model |
|---------------|------------|---------------|
| `gemini` (default) | `GEMINI_API_KEY` | `gemini-3.5-flash-lite` |
| `anthropic` | `ANTHROPIC_API_KEY` | `claude-sonnet-4-6` |
| `openai`, `deepseek`, `dashscope`, `groq` | That vendor's own key | None, set `AI_MODEL` |
| `openai_compatible` (needs `AI_BASE_URL`), `litellm` | `AI_API_KEY` | None, set `AI_MODEL` |

One `AI_PROVIDER` and `AI_MODEL` serve every use case above. Set them together and restart.
Embeddings are separate: `EMBEDDING_PROVIDER` is `gemini` (default) or `openai`, and vectors must have
1536 dimensions. Changing the embedding model means re-indexing.

On Anthropic, `claude-haiku-5-5` is the choice for extraction: it matched the accuracy bar on all 20
fixtures at a fraction of the cost ([results](evals/results/20261219-eval-results.md)).

How to switch or add a vendor: [app/providers/README.md](app/providers/README.md).

### Optional Jev backend

Jev can replace the model for `POST /categorize` only, so it does not affect imports in the app
today. Before enabling it, deploy the updated .NET
consumer guard, run the held-out evaluator and pass the promotion gates in the PF-141 plan. Then set:

```text
CATEGORIZATION_BACKEND=jev
TYPESAFE_API_KEY=...
JEV_MODEL=jev-1.13.0
JEV_ACCEPTANCE_THRESHOLD=<held-out calibrated value>
JEV_TIMEOUT_SECONDS=5
```

Startup fails without a key, a threshold and a pinned model version. Jev abstains when unsure or on
failure, and never creates category rules. To roll back, set `CATEGORIZATION_BACKEND=llm` and restart;
no rules or categories are changed. Docker Compose does not pass these variables through.

## Run locally

The easiest way is `npm start` from the repository root, which starts the whole app. To set up and run
only this service, from `services/ai-service` in PowerShell (Python 3.11.9 or newer):

```powershell
py -m venv .venv
.venv/Scripts/python.exe -m pip install -e '.[dev]'
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
.venv/Scripts/python.exe -m uvicorn app.main:app --reload --port 8000
```

- Set your keys and switches in `services/ai-service/.env`. A local run does not read the root `.env`.
- The service connects to Postgres at startup (`DATABASE_URL`), so start Supabase first.
- Health check: http://localhost:8000/health
- The Docker Compose `ai-service` entry does not pass `DATABASE_URL`, the switches or the secrets, so
  use a local run.

Full instructions: [setup guide](../../docs/SETUP.md).

## Tests and evaluation

```powershell
.venv/Scripts/python.exe -m pytest
```

The tests mock the AI vendor, so they cost nothing (598 passed on 2026-12-20). The scripts in
`evals/` call real models and can cost money or use up a quota: see [evals/README.md](evals/README.md).
Calls are traced with OpenTelemetry and Langfuse. `LANGFUSE_ENABLED=false` turns Langfuse off; see
[what leaves the machine](../../docs/SETUP.md#what-leaves-the-machine-pf-149).

## Where the code is

| Path | Contents |
|------|----------|
| `app/main.py` | All routes and the access gate |
| `app/services/` | One module per use case (parsing, answering, retrieval, review) |
| `app/agents/` | The advisor and the categorizer agent |
| `app/providers/` | AI vendor adapters and the model price list |
| `app/mcp_server.py` | The MCP tools |
| `app/owner.py` | Caller identity and row-level security |
| `docs/` | How-to notes and diagrams |

## Known gaps

- MCP `get_pyramid_scores` calls `/api/journey/scores`, which the .NET API does not have.
- MCP `get_transactions` fails when `date_from` or `date_to` is given, because the dates are passed to
  Postgres as text.
- The advisor does not work on the default model.
- The access gate returns 404 for FastAPI's `/docs` and `/openapi.json`, whatever the switches. The
  app's status page still links to `/docs`.
- Money is computed exactly in SQL but travels as JSON numbers, not decimals.
- The unused import pipeline would likely fail on a confident suggestion with an empty keyword,
  because the .NET rule validator rejects it. Fix this before wiring the pipeline in.
- There is no webhook or background ingestion worker; the .NET API calls this service directly.
- Chunking helpers exist in `app/services/chunker.py`, but retrieval indexes one transaction per unit.
