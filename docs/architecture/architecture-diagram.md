# Current Architecture

> **Code reviewed:** 2026-12-24. Solid paths below are implemented source wiring. Runtime health was not rechecked. Planned webhook paths are listed separately.

## System map

```text
React 18 / Vite :8080
  ├─ Supabase Auth sign-in (email/password), token sent on every call
  ├─ REST fetch + SSE chat ────────► .NET 10 API :7208
  │                                  ├─ Controllers / MediatR / services
  │                                  ├─ Bank signatures + CSV/PDF parsers
  │                                  ├─ Supabase/PostgREST ────────────┐
  │                                  ├─ HTTP extraction/review ────────┼─► FastAPI :8000
  │                                  ├─ Chat proxy + owner token ──────┼─► FastAPI
  │                                  └─ Post-submit background embed ──┼─► FastAPI
  │                                                                    │
  │                                        FastAPI                     │
  │                                          ├─ Generation (Gemini default; vendor registry)
  │                                          ├─ Gemini / OpenAI embeddings
  │                                          ├─ FlashRank reranking (local)
  │                                          ├─ asyncpg / pgvector ────┐
  │                                          └─ LangGraph tools ─► .NET API
  └─ Supabase Realtime (transaction INSERT) ───────────────────────────┤
                                                                     ▼
                                            Supabase CLI platform
                                            API :54321 / Postgres 17 :54322
                                            Studio :54323 / Storage

.NET + FastAPI ── OTLP ──► Alloy ──► Prometheus / Loki / Tempo ──► Grafana
FastAPI generation/embedding/agent observations ──► Langfuse (configured)

Compose Postgres 16 :5432 remains separate from Supabase Postgres.
```

## Application modules

| UI | Backend / calculation owner |
|---|---|
| Journey / achievements | JourneyScoringService + QuestEngine + Monthly Harvest ledger, all deterministic; unavailable indicators retained |
| Cashflow / upload / transactions / statements | TransactionsController, parsers, TransactionService, DashboardService |
| Cashflow Analysis / Buckets | SpendingAnalysisService, BucketsService + pure BucketCalculator |
| Assets / liabilities / net worth | CQRS handlers, ValuationService, NetWorthService, FX service |
| Investment / review snapshots | Investment commands, PortfolioReviewClient → Python reviewer |
| Big Purchases | GoalService, GoalMath, FoundationCheckService |
| Trading Desk foundation | DeskService / DeskMandateService / pure DeskCalculator + TS mirror |
| Macro Scenario Lab | Browser pure solver/personalization + .NET scenario CRUD |
| Chat + global AI panel | ChatController (`/api/chat/*`) → Python routed SSE Q&A + optional contextual suggestions |

## Standard upload path

1. Browser posts multipart `file` to `/api/transactions/upload-preview`.
2. CSV/PDF bank probing selects registered parsers. Images go directly to the AI extraction client. NeoBank PDF is deterministic; unrecognized readable PDFs use generic LLM extraction.
3. BCA/standard/LLM PDF parsers call CategoryRuleService; the controller resolves account names and tags duplicates. Full TransactionPipelineService is not called by this endpoint.
4. User reviews/edits and may request bulk Suggest through `categorize-preview` → `/suggest-categories`.
5. `submit` calls the `submit_cashflow_import` SQL function, which validates the rows and stores nonduplicates, file hash, aliases and chosen rules in one transaction. The API then recalculates the Journey and starts background embedding if chat is on. Failed embeddings do not fail import and are not durably queued.
6. A transaction INSERT realtime event invalidates the transaction query and shows a notification.

Superbank prompt dispatch exists in Python, but the .NET LLM PDF parser passes no bank hint. Source-supplied AccountName is transient; persisted transactions use nullable account_id. Retrieval contracts retain wallet as a display field.

## Query and agent paths

- `/ask` and `/ask/stream` use a planner: aggregates → parameterized SQL SUM/COUNT → narration; lookups → model-filtered vector candidates → local rerank → cited answer. Vector is default; `/search` can explicitly select full-text or hybrid mode.
- Indexed unit is one transaction composed from description, remarks, category and account display text. Fixed-size/sentence-window helper functions are not a statement-level production retriever.
- `/ask/followups` generates self-contained optional chips from the last answer/context. UI message history is local, not stateful backend conversation memory.
- `/categorize-agent` runs smolagents with category-rule, similar-transaction and vocabulary tools; it is a separate debug/demo path.
- `/advisor` runs LangGraph with four HTTP tools back to .NET, bounded model calls/timeouts and a bounded in-memory saver keyed by user plus session_id. Memory is lost on process restart. The transaction chat UI does not route here.
- `/mcp` serves four read tools over SSE. It is closed (404) unless `MCP_ENABLED=true`, and then needs the internal API key. Two of its tools do not filter by owner, so it is for local use only.
- `/categorize` can opt into Jev independently of extraction/embedding providers. Default is llm; Jev abstains and prohibits rule seeding. Its runtime switch does not wire the residual pipeline into standard upload.

## Persistence

SQL migrations define transactions/rules/presets/uploaded_files; accounts/institutions/assets/holdings/valuations/liabilities/FX/quotes; investment setups/holdings/review snapshots; Journey state/indicator snapshots/achievements, quest completions and harvest months; goals, contributions and cost items; import receipts and account aliases; transaction_embeddings + full-text index; desk portfolios/positions/mandates/recon/journal/open trades; bucket settings/overrides; saved macro scenarios.

Presence of desk journal/open-trade tables does not mean Journal/Pre-Trade screens or mutation routes exist. No statement_uploads table is defined. Tables with personal data have owner RLS policies on `user_id`, and the API connects as the signed-in user.

## Planned paths

| Capability | Missing wiring |
|---|---|
| Event-driven extraction | statement_uploads table, webhook handler/worker, extraction writeback |
| Upload-status realtime | Job status source and subscription; transaction INSERT realtime already exists |
| Durable advisor sessions | Persistent checkpointer |
| Public/container deployment | PF-156, Phase 1 (code changes) merged, cloud setup not started; current Compose lacks complete Supabase/AI/frontend settings injection |

The experimental `upload-preview-new` stores PDFs/images and returns 202 without a completing worker. Its CSV branch alone invokes the full normalization/categorization pipeline. The route allowlist answers the endpoint with 404.

See [status](../STATUS.md), [endpoints](API-endpoints.md), [migration scope](supabase-migration.md), [setup](../SETUP.md) and [C4 view](c4-container-diagram.md). Older interactive diagrams may be teaching/target snapshots; their labels are not evidence of deployed behavior.
