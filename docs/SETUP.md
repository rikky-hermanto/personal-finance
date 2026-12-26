# Personal Finance — Setup Guide

> Reviewed against package scripts, Dockerfiles, Compose and Supabase configuration on 2026-12-24. Commands below describe the configured development path; startup was not run for this review.

## Prerequisites

- Windows PowerShell, Docker Desktop running, Node.js 20+ and npm.
- .NET 10 SDK for the API.
- Python >=3.11.9 (the AI Dockerfile uses 3.12).
- Supabase CLI provided by the root npm dependency; use `npx supabase` from the repository root.
- A key for the configured AI vendor (Gemini by default); embedding configuration is independent.

## Install and configure

From the repository root:

```powershell
npm install
npm --prefix apps/frontend install
py -m venv services/ai-service/.venv
services/ai-service/.venv/Scripts/python.exe -m pip install -e './services/ai-service[dev]'
```

Use an existing virtual environment when available. The AI package deliberately bounds parts of the LangGraph/LangChain/evaluation dependency stack; do not remove those bounds to resolve installation failures without checking compatibility.

`services/ai-service/requirements.txt` is the hashed production lock (runtime dependencies only). The Docker image and CI install from it. Regenerate it from `services/ai-service` with `uv pip compile pyproject.toml --python-version 3.12 --python-platform linux --generate-hashes -o requirements.txt`. Local development still uses `pip install -e ".[dev]"` as above. See PF-157. The lock leaves out `orjson` on purpose, so install it with `pip install --no-deps --require-hashes -r requirements.txt`, or with uv.

Copy example files only when the destination does not already exist; preserve your local settings:

```powershell
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
if (-not (Test-Path apps/frontend/.env)) { Copy-Item apps/frontend/.env.example apps/frontend/.env }
if (-not (Test-Path services/ai-service/.env)) { Copy-Item services/ai-service/.env.example services/ai-service/.env }
if (-not (Test-Path apps/api/src/PersonalFinance.Api/appsettings.Development.json)) {
    Copy-Item apps/api/src/PersonalFinance.Api/appsettings.Development.example.json apps/api/src/PersonalFinance.Api/appsettings.Development.json
}
```

Configure the following locally without copying credentials into documentation or tracked files:

| Consumer | Settings |
|---|---|
| .NET API | `Supabase:Url`, `Supabase:AnonKey`, `Supabase:ServiceRoleKey`; `CashflowPilot:Enabled` and `CashflowPilot:CheckedMutationsEnabled` (with the first off, every `/api` route returns 404); `AiService:BaseUrl` and `AiService:InternalApiKey`; `ConnectionStrings:Default` for the health probe |
| AI service access | `CASHFLOW_PILOT_ENABLED`, `INTERNAL_API_KEY` (same value as the API's) |
| AI chat and agents (off by default) | `AiChat:Enabled`, `AiChat:AgentsEnabled`, `AiChat:OwnerSigningSecret`; `AI_CHAT_ENABLED`, `AI_AGENTS_ENABLED`, `OWNER_SIGNING_SECRET`; `VITE_AI_CHAT_ENABLED`. Order and rules: [runbook](operations/runbooks/pf-s08-cashflow-pilot.md#pf-s15-ai-chat-with-owner-scoped-data) |
| Frontend | `VITE_API_URL`, `VITE_AI_SERVICE_URL`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` |
| AI generation | `AI_PROVIDER` (`gemini`, `anthropic`, `openai`, `deepseek`, `dashscope`, `groq`, `openai_compatible` or `litellm`), matching API key, matching `AI_MODEL` |
| AI embeddings | `EMBEDDING_PROVIDER=gemini|openai` (default Gemini), matching key, optional `EMBEDDING_MODEL`, `DATABASE_URL` |
| LangGraph tools | `NET_API_BASE_URL` (default `http://localhost:7208`) |
| Tracing | OTEL endpoint/service name; `OTEL_ENABLED` (API and AI service, default `true`; `false` where no collector runs); optional Langfuse host/public/secret keys; `LANGFUSE_ENABLED=false` turns Langfuse off |
| Health | API `/health` checks Database and AI Service, plus Grafana in Development or when `Monitoring:GrafanaHealthUrl` is set. Error text of a failed check is shown only in Development. `/health/live` runs no checks |
| AI MCP server | `MCP_ENABLED` (default `false`). When `true`, `/mcp` requires the `X-Internal-Api-Key` header |
| Residual categorization | `CATEGORIZATION_BACKEND=llm` by default; Jev requires separate key, pinned model and calibrated threshold after evaluation |

### What leaves the machine (PF-149)

What the app sends to third parties, checked against the code on 2026-12-26:

| Data | Goes to | When | Controlled by |
|---|---|---|---|
| Statement text and screenshots | The active AI vendor (Gemini by default) | Upload of a PDF or image that needs LLM extraction. CSV files and NeoBank PDFs are parsed locally | `AI_PROVIDER` and that vendor's key |
| Transaction descriptions, amounts, account names and category names | The active AI vendor | Categorization and category suggestions | `AI_PROVIDER` and that vendor's key |
| Portfolio holdings, quantities, average cost and total value | The active AI vendor | Portfolio review | `AI_PROVIDER` and that vendor's key |
| Chat questions, matching transactions, totals and scores | The active AI vendor | AI chat, the advisor and the categorizer agent (off by default) | `AI_CHAT_ENABLED`, `AI_AGENTS_ENABLED`, `AI_PROVIDER` |
| Transaction text with category and account name, and search questions | Gemini (default) or OpenAI | Saving transactions and searching, only with AI chat on | `AiChat:Enabled`, `AI_CHAT_ENABLED`, `EMBEDDING_PROVIDER` |
| Sanitized transaction text and category labels | TypeSafe (Jev) | Categorization, only with `CATEGORIZATION_BACKEND=jev` | `CATEGORIZATION_BACKEND`, `TYPESAFE_API_KEY` |
| Traces of the calls above (details below) | Langfuse cloud | Every AI call while tracing is on | `LANGFUSE_ENABLED`, `LANGFUSE_PUBLIC_KEY`, `LANGFUSE_SECRET_KEY`, `LANGFUSE_HOST` |
| A currency code and a date | Bank Indonesia | Exchange-rate lookup | Not configurable |
| No financial data; the browser's IP address and user agent | Google Fonts | Opening the app | Not configurable |

"The active AI vendor" is one of the `AI_PROVIDER` values above. Changing it sends the same data to that vendor instead, and `openai_compatible` and `litellm` can point anywhere.

A Langfuse trace holds token counts, cost and call text. Extraction, categorization, suggestion and portfolio calls store the first 500 characters of the prompt and of the reply. Streamed chat answers store the full prompt but not the reply. The advisor and the categorizer agent store their full messages, tool inputs and tool results. Embedding calls store only the number of texts, and images are not stored. While Langfuse is on, its client also receives the service's request spans (route, status and timing).

Chat and the categorizer agent mask ID, phone and account numbers and emails in transaction descriptions before a call, so the vendor and the trace get the masked text. Everything else, including the question you type, is sent as it is. See the [threat model](operations/ai-threat-model.md).

The AI service can also serve MCP tools at `/mcp` (off by default, `MCP_ENABLED`). An MCP client that you connect receives the transactions and scores it asks for, and usually passes them to its own AI vendor.

Langfuse tracing is off when `LANGFUSE_ENABLED=false` or either key is empty. No client is created in that state. Restart the AI service after changing it. Decisions and dates: [references/accepted-risks.md](references/accepted-risks.md#third-party-data-pf-149).

Obtain local Supabase keys from `npx supabase status` after startup; keep service-role/secret keys server-side. The frontend Supabase module throws when its URL or anon key is missing. Keep `VITE_API_URL` at `http://localhost:7208`: `npm start` serves no HTTPS port.

The app needs a signed-in user and has no signup screen. Create the first user in Supabase Studio (Authentication, then Users) with a password of at least 12 characters.

## Start local development

The root script starts Supabase, Compose database/monitoring containers, and host API/UI/AI processes:

```powershell
npm start
```

Its `prestart` hook starts Docker Desktop if necessary and stops conflicting processes on 8080, 8000 and the API port, plus leftover PersonalFinance.Api processes. To preserve independently running processes, start the components explicitly instead.

From the repository root, start infrastructure:

```powershell
npx supabase start
docker compose up -d db alloy prometheus loki tempo grafana
```

Then run each application in its own terminal:

```powershell
# Repository root — .NET API
dotnet run --project apps/api/src/PersonalFinance.Api
```

```powershell
# Repository root — frontend
npm --prefix apps/frontend run dev
```

```powershell
# Repository root — AI service (config resolves its own .env)
services/ai-service/.venv/Scripts/python.exe -m uvicorn app.main:app --reload --port 8000 --app-dir services/ai-service
```

| Service | Local URL / port |
|---|---|
| Frontend | http://localhost:8080 |
| API | http://localhost:7208; launch profiles also configure HTTPS 7209 |
| API health | http://localhost:7208/health |
| Development OpenAPI | http://localhost:7208/openapi/v1.json |
| FastAPI health | http://localhost:8000/health (`/docs` returns 404) |
| Supabase API / PostgREST | http://127.0.0.1:54321 |
| Supabase database | 127.0.0.1:54322, database postgres |
| Supabase Studio | http://127.0.0.1:54323 |
| Grafana | http://localhost:3000 (log in as `admin` / `GRAFANA_ADMIN_PASSWORD`) |
| Compose standalone database | localhost:5432; separate from Supabase |

All Compose supporting services (`db`, `ai-service`, and the monitoring stack `alloy`, `prometheus`, `loki`, `tempo`, `grafana`) publish their ports on `127.0.0.1` only, so they are reachable from this machine but not from other devices on the network. `api` (7208) and `frontend` (8080) are left on all interfaces. Grafana no longer allows anonymous access: set `GRAFANA_ADMIN_PASSWORD` in `.env` and log in as `admin`. Compose also requires `POSTGRES_PASSWORD` to be set (there is no default fallback) and stops with a clear error if either variable is missing.

The standalone `db` service remains in Compose and the root startup script. Application entities use Supabase/PostgREST; AI retrieval uses Supabase's direct Postgres URL. The .NET health probe uses its separately configured connection string, so a green standalone database probe alone does not prove application persistence works.

## Database migrations

Schema changes are timestamped SQL files in `supabase/migrations/`. The API does not run EF migrations or automatically apply these files.

For an already-running local database, inspect pending migrations and apply them explicitly:

```powershell
npx supabase migration list --local
npx supabase db push --local
```

Applying migrations is a separate operation from writing a migration or running a build. Do not substitute an unqualified remote push for local setup. Seed configuration is in `supabase/config.toml` and `supabase/seed.sql`. Database reset removes local data and is not a routine upgrade step.

Embedding storage is `vector(1536)`. Changing embedding provider/model requires compatible vectors and a backfill for the selected model; retrieval filters by model. See the [embedding guide](../services/ai-service/docs/semantic-search/rag-embeddings-howto.md).

## Docker-only boundary

Dockerfiles exist for all three applications, but `docker compose up --build` is not a verified complete Supabase deployment. Current Compose does not inject the API Supabase settings, AI `DATABASE_URL`/`NET_API_BASE_URL`/embedding/Langfuse/Jev settings, or frontend Supabase/AI build variables. Inside a container, localhost points to that container. Frontend Vite values must be set at build time.

Use the host development path above. Cloud deployment (Vercel, Cloud Run and Supabase Cloud, with auto deploy on merge to `main`) is separate work in PF-156; nothing is deployed yet. Steps: [deployment-runbook.md](deployment/deployment-runbook.md).

## Stop and verify

Stop application terminals with Ctrl+C. Stop the Compose containers without removing volumes:

```powershell
docker compose stop
npx supabase stop
```

For a smoke check, open Journey, import a sanitized supported statement through Cashflow → Upload, review and submit, then check Transactions. Transaction chat requires the chat flags, embeddings and a working generative provider; FastAPI `/health` only returns liveness and does not verify those dependencies.

## Local checks

```powershell
# Repository root
npm run lint
npm run build
npm --prefix apps/frontend run test:coverage
dotnet test apps/api/PersonalFinance.slnx
# Run from services/ai-service, with external provider calls mocked
.venv/Scripts/python.exe -m pytest
```

Frontend build is Vite bundling, not a TypeScript check; from `apps/frontend`, run `npx tsc --noEmit -p tsconfig.app.json` and `-p tsconfig.node.json`. `npm run e2e` from root runs the mocked Playwright suite and needs no services. `node scripts/e2e-live.mjs run` builds a disposable stack (Docker, ports 554xx), runs the live journeys and removes it. Check the evaluation budgets before running live LLM evaluations.

See [current status](STATUS.md), [architecture](architecture/architecture-diagram.md) and [AI service configuration](../services/ai-service/README.md).
