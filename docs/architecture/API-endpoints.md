# Personal Finance — HTTP Endpoint Reference

> **Code reviewed:** 2026-12-24. Inventory derived from controller attributes, Program.cs and FastAPI decorators. Contract source remains the DTO/request models. This reference does not claim the services were running today.

## Common behavior

- .NET local base: `http://localhost:7208`; FastAPI base: `http://localhost:8000`.
- **Sign-in:** every .NET route except `/health` and `/health/live` needs a Supabase access token (`Authorization: Bearer <token>`); without one the answer is 401. The API passes the token on to PostgREST, so row-level security limits every read and write to the caller's own rows.
- **Route allowlist** (`Program.cs`): with `CashflowPilot:Enabled` off, every `/api` route returns 404. With it on, only listed prefixes are served; `upload-preview-new` is refused with 404, and `/api/chat/*` also needs `AiChat:Enabled`. Some writes also need `CashflowPilot:CheckedMutationsEnabled`.
- .NET CORS allows the origins in `Cors:AllowedOrigins` (default: localhost ports 8080/8081/8082); Python's coded defaults allow localhost 7208/8080.
- JSON is camelCase on normal .NET DTO responses and snake_case on Python models. Uploaded files use multipart form data.
- `GET /health` on .NET checks configured dependencies, and shows their error text only in Development; `GET /health/live` runs no checks and only answers `Healthy`; `GET /api/transactions/health` and Python `GET /health` are simple liveness responses.
- .NET development OpenAPI is `GET /openapi/v1.json`; the AI service's `/openapi.json` and `/docs` return 404, because its route gate serves only listed paths.

## .NET route inventory

Route constraints below (`:guid` / `:int`) describe parameter types; omit the constraint suffix when constructing an actual URL.

| Method | Route template | Controller action |
|---|---|---|
| GET | `/api/accounts/institutions` | GetInstitutions |
| POST | `/api/accounts/institutions` | CreateInstitution |
| PUT | `/api/accounts/institutions/{id:guid}` | UpdateInstitution |
| DELETE | `/api/accounts/institutions/{id:guid}` | DeleteInstitution |
| GET | `/api/accounts` | GetAccounts |
| POST | `/api/accounts` | CreateAccount |
| PUT | `/api/accounts/{id:guid}` | UpdateAccount |
| DELETE | `/api/accounts/{id:guid}` | DeleteAccount |
| GET | `/api/accounts/balances` | GetAccountBalances |
| PATCH | `/api/accounts/{id:guid}/cashflow` | SetCashflowFlag |
| PATCH | `/api/accounts/{id:guid}/opening-balance` | SetOpeningBalance |
| GET | `/api/assets` | GetAssets |
| POST | `/api/assets` | CreateAsset |
| PUT | `/api/assets/{id:guid}` | UpdateAsset |
| DELETE | `/api/assets/{id:guid}` | DeleteAsset |
| GET | `/api/assets/holdings` | GetHoldings |
| POST | `/api/assets/holdings` | CreateHolding |
| PUT | `/api/assets/holdings/{id:guid}` | UpdateHolding |
| DELETE | `/api/assets/holdings/{id:guid}` | DeleteHolding |
| GET | `/api/assets/valuations/{subjectType}/{subjectId:guid}` | GetValuations |
| POST | `/api/assets/valuations` | CreateValuation |
| DELETE | `/api/assets/valuations/{id:guid}` | DeleteValuation |
| POST | `/api/chat/ask/stream` | AskStream (SSE; needs `AiChat:Enabled`) |
| POST | `/api/chat/followups` | FollowUps |
| POST | `/api/chat/advisor` | Advisor (also needs `AiChat:AgentsEnabled`; no UI calls it) |
| GET | `/api/buckets` | GetBuckets |
| GET | `/api/buckets/month-close` | GetMonthClose |
| POST | `/api/buckets/future-plan` | SetFuturePlan |
| POST | `/api/buckets/committed-items/demote` | DemoteCommittedItem |
| GET | `/api/categoryrules` | GetAll |
| POST | `/api/categoryrules` | Add |
| PUT | `/api/categoryrules/{id}` | Update |
| DELETE | `/api/categoryrules/{id}` | Delete |
| DELETE | `/api/categoryrules/reset` | ResetAllRules |
| GET | `/api/categoryrules/export` | ExportCsv |
| POST | `/api/categoryrules/import` | ImportCsv |
| GET | `/api/desk/state` | GetState |
| GET | `/api/desk/mandate/versions` | GetMandateVersions |
| GET | `/api/desk/mandate/presets` | GetMandatePresets |
| POST | `/api/desk/mandate/draft` | SaveMandateDraft |
| POST | `/api/desk/mandate/approve` | ApproveMandate |
| POST | `/api/desk/recon/{id:guid}/resolve` | ResolveReconIssue |
| PUT | `/api/desk/positions/{id:guid}/sleeve` | SetPositionSleeve |
| GET | `/api/insights` | GetInsights |
| GET | `/api/insights/daily-pulse` | GetDailyPulse |
| GET | `/api/investments/archetypes` | GetArchetypes |
| GET | `/api/investments/setups` | GetSetups |
| GET | `/api/investments/setups/{id:guid}` | GetSetup |
| POST | `/api/investments/setups` | CreateSetup |
| PUT | `/api/investments/setups/{id:guid}` | UpdateSetup |
| DELETE | `/api/investments/setups/{id:guid}` | DeleteSetup |
| PUT | `/api/investments/setups/{id:guid}/holdings` | UpsertHoldings |
| POST | `/api/investments/setups/{id:guid}/review` | RunReview |
| GET | `/api/investments/setups/{id:guid}/snapshots/{snapshotId:guid}` | GetSnapshot |
| GET | `/api/journey/state` | GetState (indicators carry `stars` 0-3 and stored `rawValue`) |
| POST | `/api/journey/recalculate` | Recalculate |
| GET | `/api/journey/quests` | GetQuests (quest board: focus, offers, `harvest` (Monthly Harvest block, null when nothing is unseen), `rhythm` (consecutive harvested months), level goal) |
| POST | `/api/journey/quests/{code}/focus` | SetFocus |
| POST | `/api/journey/quests/{code}/snooze` | Snooze (one month) |
| POST | `/api/journey/quests/seen` | MarkSeen (`{ ids }`, 204) |
| POST | `/api/journey/harvest/seen` | MarkHarvestSeen (`{ "ids": [41, 42], "month": "2026-09" }`, 204, idempotent — marks the listed completions and every ledger month up to `month` as seen) |
| GET | `/api/journey/no-debts` | GetNoDebts |
| PUT | `/api/journey/no-debts` | ConfirmNoDebts |
| DELETE | `/api/journey/no-debts` | ClearNoDebts |
| GET | `/api/goals?kind&status&page&pageSize` | List (status `open`, `closed` or one status; pageSize clamped 1–200; carries `foundation` and, for `open`, the `summary`) |
| POST | `/api/goals/preview` | Preview (read-only GoalMath on a draft; writes nothing) |
| GET | `/api/goals/{id:guid}` | Get |
| POST | `/api/goals` | Create (kind `big_purchase`; tier, owner and colour set server-side) |
| PUT | `/api/goals/{id:guid}` | Update (full body including `status`) |
| DELETE | `/api/goals/{id:guid}` | Delete (cascades contributions and cost items) |
| PUT | `/api/goals/{id:guid}/cost-items` | ReplaceCostItems (target becomes cash needed, loan principal excluded) |
| GET | `/api/goals/{id:guid}/contributions?page&pageSize` | Contributions (newest first) |
| POST | `/api/goals/{id:guid}/contributions` | AddContribution (negative = withdrawal; 400 when allocated would drop below zero) |
| DELETE | `/api/goals/{id:guid}/contributions/{contributionId:guid}` | DeleteContribution |
| GET | `/api/liabilities` | GetAll |
| POST | `/api/liabilities` | Create |
| PUT | `/api/liabilities/{id:guid}` | Update |
| DELETE | `/api/liabilities/{id:guid}` | Delete |
| GET | `/api/macro-scenarios` | GetAll |
| POST | `/api/macro-scenarios` | Create |
| DELETE | `/api/macro-scenarios/{id:guid}` | Delete |
| GET | `/api/networth/current` | GetCurrent |
| GET | `/api/networth/allocation` | GetAllocation |
| GET | `/api/networth/history` | GetHistory |
| GET | `/api/spending-analysis/safe-to-spend` | GetSafeToSpend |
| GET | `/api/spending-analysis/variance` | GetVariance |
| GET | `/api/transactions/health` | HealthCheck |
| POST | `/api/transactions/categorize-preview` | CategorizePreview |
| GET | `/api/transactions/supported-types` | GetSupportedTypes |
| POST | `/api/transactions/upload-preview` | UploadPreview |
| POST | `/api/transactions/upload-preview-new` | UploadPreviewNEW |
| POST | `/api/transactions/submit` | SubmitTransactions |
| GET | `/api/transactions` | GetTransactions |
| GET | `/api/transactions/{id:int}` | GetTransactionById |
| GET | `/api/transactions/aggregated` | GetDashboardData |
| GET | `/api/transactions/statement` | GetCashflowStatement |
| GET | `/api/transactions/account-summaries` | GetAccountSummaries |
| GET | `/api/transactions/resolve-alias` | ResolveAlias |
| GET | `/api/transactions/export` | ExportCsv |
| DELETE | `/api/transactions/reset` | ResetAllTransactions |

Controller sources: [directory](../../apps/api/src/PersonalFinance.Api/Controllers/). Desk Pre-Trade/Journal mutation routes are absent. Macro scenarios support list/create/delete, not an update route.

## Transaction contracts

`TransactionDto` includes int `id`, `date`, `description`, `remarks`, `flow` (DB/CR), `type`, `category`, transient `accountName`, nullable UUID `accountId`, decimal `amountIdr`/`balance`, nullable `exchangeRate`/`statementBalance`, `currency`, `isDuplicate` and optional `categoryRuleDto`. AccountName is resolved to account_id; it is not a persisted wallet column. Existing frontend adapters use different display names/types.

### Upload preview

`POST /api/transactions/upload-preview` accepts `file` plus optional `pdfPassword`, `bankHint` and `dateFormat`. Allowed MIME types: text/csv, application/pdf, image/png, image/jpeg, image/webp; request limit 10 MiB. Success returns `{transactions, hash, unreadRows}`, not a bare array; `unreadRows` counts PDF or screenshot rows that could not be read. A CSV value that could only be guessed returns 422 with the line number. File-hash conflict returns 409. Bad/unsupported input returns 400, extraction failure 422, transient extraction failure 503 with Retry-After:30, unexpected processing failure 500.

`bankHint` is forwarded on the image path; the PDF parser currently supplies null to Python even when Superbank is detected. Full TransactionPipelineService is not invoked by this standard endpoint. The file's magic bytes must match its type, and parsing stops after `Upload:ParseTimeoutSeconds` (60).

`POST /api/transactions/upload-preview-new` is experimental: CSV storage roundtrip + full pipeline; PDF/image returns 202 processing_id with no completing worker. The route allowlist answers it with 404, so it cannot be called today.

### Preview suggestions and submit

`categorize-preview` body: `{descriptions: string[], availableCategories?: string[]}`; returns `{results}` via merchant suggestions. This is separate from Python `/categorize` and its Jev switch.

`submit` body is an envelope, not an array:

```json
{
  "requestId": "3f2b8c1e-5d47-4a90-9c1b-7e6a2d5f8b10",
  "transactions": [
    {"date":"2026-10-01T00:00:00Z", "description":"Lunch", "flow":"DB", "type":"Expense", "category":"Food & Drinks", "accountName":"Example Account", "amountIdr":50000, "currency":"IDR"}
  ],
  "fileHash": "<hash-from-preview>",
  "fileName": "example.csv"
}
```

`requestId` must be a non-empty GUID and `transactions` must hold 1 to 5,000 rows, otherwise the answer is 400 `{"code":"invalid_import"}`. Sending the same `requestId` again returns the first result and inserts nothing. Returns the inserted IDs, the inserted count and the duplicate count. Other codes: 404 `account_unavailable`; 409 `idempotency_conflict`, `file_already_processed` or `import_constraint_conflict`; 503 `retry_import`. Background embeddings are optional and do not establish a durable job completion contract.

### Lists and summaries

- `GET /api/transactions`: `accountId`, `category`, `type`, `search`, `sortOrder=desc`, `page=1`, `pageSize=50` (clamped 1–200). Returns `{items,total,page,pageSize}`.
- `aggregated`: optional `accountId/year/month`, `months=6`. Returns DashboardDto; time selection follows DashboardService's baseline logic, not an unconditional current-month promise.
- `statement`: `months=6`, optional `accountId`, `groupBy=quarterly`.
- `account-summaries`: `months=12`; `resolve-alias`: required `aliasText`.
- `export`: optional `accountId/from/to`; CSV file response.
- `DELETE /api/transactions/reset` removes transactions; category-rule reset is a separate endpoint.
- `GET /api/networth/history`: optional `from/to`, defaults to trailing 12 months ending at UTC now.
- `GET /api/spending-analysis/safe-to-spend` and `variance` accept optional `accountId`.

## FastAPI route inventory

The AI service serves the .NET API, not the browser. Its gate returns 404 for unlisted paths and for features whose flag is off (`CASHFLOW_PILOT_ENABLED`, `AI_CHAT_ENABLED`, `AI_AGENTS_ENABLED`). Protected routes need the internal API key; chat, search, embedding and agent routes also need the signed owner token.

| Method | Route | Purpose |
|---|---|---|
| GET | `/health` | Liveness/version, not DB/provider readiness |
| POST | `/parse` | Text extraction; ParseRequest → ParseResponse |
| POST | `/parse-pdf` | Multipart file + optional bank_hint/password → PdfParseResponse |
| POST | `/parse-image` | Multipart PNG/JPEG/WebP + optional bank_hint, 10 MiB limit |
| POST | `/categorize` | Closed-vocabulary request, independent llm/jev backend; response category/confidence/rule_seed_allowed |
| POST | `/suggest-categories` | Merchant batch → suggestion list |
| POST | `/portfolio-review` | Seven-section analysis. Returns `provider` and `model` from the service's own settings; the request no longer takes them (PF-157) |
| POST | `/embed-transactions` | Item batch → embedded/skipped/model; asyncpg upsert |
| POST | `/search` | Vector/full-text/hybrid retrieval, metadata filters, optional rerank |
| POST | `/ask` | Routed aggregate/lookup answer + citations/timing/verification |
| POST | `/ask/stream` | Routed SSE answer |
| POST | `/ask/followups` | Optional contextual suggestion list; provider failure → empty list |
| POST | `/categorize-agent` | Separate smolagents tool-calling demo/debug path |
| POST | `/advisor` | Separate LangGraph stateful financial advisor |
| — | `/mcp` | MCP server over SSE with four read tools. 404 unless `MCP_ENABLED=true`; then it needs `X-Internal-Api-Key` (PF-156) |

Source: [main.py](../../services/ai-service/app/main.py), [models.py](../../services/ai-service/app/models.py). No webhook processing route exists.

### Retrieval and streaming contracts

`/search`: query 1–500 chars; top_k default 5 (1–50); min_similarity default 0 (0–1); optional category/account/date_from/date_to; rerank=false; search_mode=vector (vector/bm25/hybrid). Date fields validate YYYY-MM-DD shape. The bm25 mode uses PostgreSQL full-text ranking; hybrid fuses ranks with RRF.

`/ask` and `/ask/stream`: query 1–500 chars; top_k default 3 (1–10); optional category/account/date bounds. Planner chooses aggregate or lookup. Aggregate filtering is compiled from QueryPlan (categories, flow, dates); it does not apply the request's account field. Do not promise equivalent filtering across both branches.

SSE events:

| Event | Payload |
|---|---|
| metadata | contexts, intent, and aggregate total_idr/count when applicable |
| token | Plain answer chunk |
| done | confident, verified, intent, optional total_idr |
| error | JSON detail: `planner_failed`, `generation_failed`, or `output_flagged` (discard the streamed text) |

For aggregate answers the numeric value comes from SQL, but verified does not validate planner interpretation or prose claims. For lookup answers it checks citation-marker mapping, not entailment. JSON monetary payloads retain existing float/number serialization.

`/ask/followups` accepts question, answer, optional intent/total_idr and up to five context rows. Returns `{questions}`. Frontend aborts/times out optional suggestions and falls back to static chips.

`/advisor` accepts query, optional session_id/date_from/date_to and returns answer/session_id/steps_taken. Sessions are process-local threads in a bounded saver (at most 200, oldest dropped). `session_id` must match `^[A-Za-z0-9_-]+$` and be at most 100 characters (422 from the AI service, 400 from the .NET API). A query the injection scanner flags returns 400 `input_flagged`. Dates are prompt context rather than tool arguments. The transaction chat UI calls `/api/chat/ask/stream`, not advisor.

### Rate limits (PF-157)

`/api/chat/*` and `POST /api/investments/setups/{id}/review` are limited per signed-in user, in memory (each API instance counts alone). Over the limit the API answers **429** with a `Retry-After` header in seconds and the body `{"code":"rate_limited"}`. Other users and every other route are unaffected. Anonymous callers share one bucket per remote address.

| Setting | Default | Meaning |
|---------|---------|---------|
| `AiRateLimit:PerMinute` | 20 | Requests per user per minute (a chat turn is about two requests) |
| `AiRateLimit:PerDay` | 500 | Requests per user per day |
| `AiRateLimit:MaxConcurrent` | 3 | Open requests per user at once, so streams count while they run |

A user's limits are read when their bucket is first created, so a changed value applies to buckets created after the change.

## Errors and development examples

Errors vary by controller/client. FluentValidation/model validation handles invalid input; missing resources commonly return 404. Unhandled .NET errors return 500; DEBUG builds add the exception message. Upload errors return a fixed message with a correlation ID, never exception text. Python extraction/review/agent failures commonly map to 502, malformed requests to 422; suggestions may degrade to an empty list. Inspect the individual action before relying on a uniform error schema.

PowerShell examples (read-only requests). `$token` is the access token of a signed-in session:

```powershell
curl.exe -H "Authorization: Bearer $token" 'http://localhost:7208/api/transactions?page=1&pageSize=50'
curl.exe -H "Authorization: Bearer $token" 'http://localhost:7208/api/desk/state'
curl.exe 'http://localhost:8000/health'
```

See [setup](../SETUP.md) and [current status](../STATUS.md).
