# Project Status

> **Code reviewed:** 2026-12-24 (Asia/Makassar), at commit `b8c7bb36`
> Current implementation reference. “Implemented” means source and wiring exist; it does not mean deployed, live-tested today, or production-ready. Historical results retain their original dates.

## Current phase

The app runs locally for one signed-in owner; nothing is deployed. It includes Journey, Cashflow, Assets, Investment, Big Purchases, transaction Q&A, Buckets budgeting, Trading Desk foundations, and Macro Scenario Lab. The API targets **net10.0**, React is **18**, and FastAPI requires **Python >=3.11.9** (Docker uses 3.12). Persistence is Supabase/PostgREST plus direct asyncpg/pgvector queries for retrieval. EF Core/Persistence is removed.

**Recent work, newest first.** Items marked "waits for the owner" are merged but not accepted.

- **PF-163 (2026-12-24, waits for the owner):** Liabilities is the first feature slice (`Application/Features/Liabilities`), debt edits are validated like new debts, and migration `20261224000000` closes over-wide default grants on `quest_completions` and the goals tables. That migration ran only on the disposable test database; the owner still applies it locally.
- **Cashflow v2 (PF-161, PRs #161 to #167, 2026-12-23, waits for the owner):** the Cashflow tabs share one palette, spending compares the same days of earlier months, foreign balances stay out of rupiah totals, and an "Up next" panel replaces Recent.
- **PF-162 (2026-12-23):** mocked Playwright suite on every push, live journeys nightly. Both have passed on GitHub. It lists nine app bugs, each held by a `test.fixme`.
- **PF-160 (2026-12-15, waits for the owner):** LLM vendors and models are registry entries; the default model is `gemini-3.5-flash-lite`.
- **PF-158 (from 2026-11-27, in progress):** unit-test coverage per module. The last recorded run (2026-12-06) is .NET 96.1%, AI service 99.7%, frontend 10.0% ([coverage](records/coverage/README.md)).
- **PF-157 (2026-11-23, waits for the owner):** per-user AI rate limits, more advisor and agent guards, an advice disclosure on portfolio reviews, and hashed Python dependencies.
- **PF-154 (Big Purchases) and PF-155 (pixel garden):** done 2026-11-21.
- **PF-156 (deployment):** Phase 1, the code changes that make the API and AI service safe outside a laptop, is merged (PR #130). The cloud setup (Phase 2) and auto deploy (Phase 3) have not started.

**2026-10-31 — PF-153 (Monthly Harvest):** each recalculation writes the month's ledger to `harvest_months` (green, red or neutral, "N of M accounts"); `GET /api/journey/quests` returns `harvest` and `rhythm` instead of `unseen`, and Journey reveals that month's new completions card by card in place of the PF-152 toast. Adds the "Honest Harvest" quest for a red month that still grew, and a monthly rhythm with one free skip per quarter and no loss message. Accepted by the owner on 2026-10-31.

**2026-10-26 — PF-152 (Quest Engine v1):** uploads and asset writes now trigger recalculation; `quest_completions` stores one permanent row per completed rung; `GET /api/journey/quests` is a stored-state board with focus, snooze and seen; the LLM quest path (`/journey/advise`) is removed. Accepted by the owner on 2026-10-26.

**PF-141 — opt-in Jev residual categorization** (plan dated 2026-09-27) is ready to review. Implementation and evaluator exist; live evaluation and promotion remain pending. The coded default is `CATEGORIZATION_BACKEND=llm`. No Jev cost/latency improvement is established.

## Implemented product surface

| Area | Coded behavior | Evidence / boundary |
|---|---|---|
| Journey | Home at `/journey`; five-tier presentation, scored indicators, stored snapshots/achievements, deterministic quest board (PF-152: catalog in code, rules engine inside recalculation, stars, no LLM), a hero that switches between a pyramid and a growing plant, Monthly Harvest reveal after each upload (PF-153: month ledger with N of M accounts and green/red, monthly rhythm with one free skip per quarter) | `JourneyScoringService`, `JourneyController`, Journey pages. Four data-derived indicators: spending/income, liquid savings coverage, DTI, savings rate. Other indicators are unavailable; five tiers do not imply five complete finance products. Scored per signed-in owner since PF-S08. |
| Cashflow | Upload/review/submit, account linking and alias learning, file-hash/in-memory/database deduplication, server-paged transactions, CSV export, statements, balances, analysis | `TransactionsController`, `TransactionService`, cashflow pages. See ingestion limitations below. |
| Categorization | User rules, presets, history lookup, bulk preview Suggest; separate normalization/categorization service with merchant batch and residual fallback | `CategoryRuleService`, `TransactionPipelineService`, `CategorizePreviewCommand`. Standard upload does not invoke the full pipeline. |
| Spending / Buckets | Safe-to-Spend with historical savings outflows, variance, Committed/Future/Free budgeting, persisted Future plan and commitment demotions, month-close and variable-income views | `BucketsService` + pure `BucketCalculator`, `BucketsController`, `BucketsCard` in `/cashflow/analysis`; migration `20260804000001_buckets.sql`. Not every envelope/zero-based/50-30-20 method is implemented. |
| Assets | Institutions/accounts, assets, holdings, valuations, liabilities, FX service, net-worth/allocation/history | Accounts/Assets/Liabilities/NetWorth controllers and services; `/assets/*`. |
| Investment | Archetype setups, holdings, AI portfolio review and saved review snapshots | `InvestmentsController`, review command/client, `/investment/*`; no claim of broker execution or audited TWR/XIRR reporting. **The Overview tab is sample data:** total value, return, holdings count, allocation, market indices and insights are constants in `InvestmentHome.tsx`, shown even with no portfolio. A small "illustrative" note appears only once a portfolio exists. |
| Transaction chat | `/chat` and shared AI panel; SSE answers, per-answer sources, SQL totals, verification/error states, contextual follow-up suggestions | `chatApi.ts`, `useChatSession.ts`, `ChatController` (`/api/chat/*`), Python `/ask/stream` and `/ask/followups`. Since PF-S15 the browser calls only the .NET API with its Supabase token; the API signs a 60-second owner token and the AI service reads as that user under RLS. Gated by `AiChat:Enabled`, `AI_CHAT_ENABLED` and `VITE_AI_CHAT_ENABLED`. UI history is not sent as conversational memory to `/ask`. Chat totals still travel as JSON numbers (FIN-01 follow-up). |
| Trading Desk | Command, Portfolio, Mandate and Reconcile; mandate versioning/presets, multi-portfolio positions and symbol aggregation, NAV/risk/sizing/gate engine | `/desk/*`, `DeskService`, `DeskCalculator`, TS mirror. Pre-Trade and Journal tabs are disabled; state evaluates without a trade plan. Deferred rules remain unresolved. |
| Big Purchases | `/big-purchases` Plans and Achieved tabs on the shared Goal model (PF-154): contribution ledger, cost breakdown, monthly plan, advisory foundation check against L1/L2 that subtracts goal earmarks from cover | `GoalsController`, `GoalMath`, `FoundationGate`, `src/components/goals/`; migration `20261109000000_pf_154_goals.sql`. Money crosses the API as strings. Goal writes do not trigger a Journey recalculation. |
| Macro Scenario Lab | Deterministic solver, presets, personal portfolio/spending/liability/runway estimates, comparisons, saved scenarios | `/lab`, `src/lib/macroScenario/`, `useMacroLab`, `MacroScenariosController`; migration `20260902000001_macro_scenarios.sql`. Estimates are assumptions, not validated forecasts. |
| Settings / platform | Appearance/Zen, categories, regional formatting, accounts, data controls; health/status page; OTel/LGTM and Langfuse instrumentation | `App.tsx`, `Program.cs`, `observability.py`, Compose/monitoring. Runtime health was not checked in this review. |

## AI capabilities and actual wiring

- **Extraction:** the vendor set by `AI_PROVIDER` (Gemini by default, Anthropic natively, others through LiteLLM; PF-160); PDF text via PyMuPDF, image vision, structured extraction. BCA CSV, NeoBank PDF and standard CSV have deterministic parsers. Unmatched readable PDFs fall back to LLM extraction. No dedicated Wise+FX parser or YAML bank-profile loader exists.
- **Superbank:** Python prompt/dispatch exist, but .NET `LlmPdfParser` sends `bankHint: null`. The specialized prompt requires a direct Python caller supplying `bank_hint`; normal bank detection does not select it.
- **RAG (PF-AI003/003b/004):** embeddings, backfill, model-aware retrieval, local FlashRank reranking and grounded `/ask` exist. Embeddings default to Gemini; OpenAI is selectable independently of generation. Each transaction is the indexed unit. Chunking helpers exist; statement-level sentence-window retrieval and auto-merging are deferred.
- **Streaming / routing (PF-AI005 + PART2):** `/ask/stream` routes aggregates to parameterized SQL SUM/COUNT and lookups to vector retrieval/reranking. Arithmetic uses Decimal; existing responses still convert money to JSON numbers. Citation-marker checks do not prove every sentence true. Measured 2026-12-20 on `claude-haiku-5-5` and real data: numeric 10/10, faithfulness 0.943, `/ask/stream` verified 9/10. PART2 is done.
- **Hybrid retrieval (PF-AI006):** vector, PostgreSQL full-text (`bm25` mode name), and RRF hybrid modes exist. Recorded July 24 benchmark favored vector (MRR@5 0.771 vs hybrid 0.750); coded default remains vector. This is corpus-specific historical evidence.
- **Categorizer agent (PF-AI007):** separate `/categorize-agent` endpoint with smolagents rules/history/vocabulary tools. Does not replace upload categorization. Since PF-S15 each request binds the caller's own rules (private rules over shared presets), categories and owner-scoped similarity search, and gets a fresh agent. Gated by `AI_AGENTS_ENABLED`; internal only, with no .NET or UI caller. PF-AI007 is done: on 2026-12-20 the smoke test on `claude-haiku-5-5` passed 5/5 on real data. The step limit is 4, and the response says when a run hit it (`hit_step_limit`). `category_rules` was empty, so rule matching was not exercised.
- **Financial advisor (PF-AI008):** separate `/advisor` LangGraph endpoint, four .NET-backed tools, process-memory sessions, bounded calls/timeouts and fallback. Since PF-S15 it is reached through `POST /api/chat/advisor` (gated by `AiChat:AgentsEnabled` and `AI_AGENTS_ENABLED`); its tools call the API with the caller's own token and its memory is keyed by user plus session. No UI calls it yet. On Gemini 3 models it returns its fallback reply, because the installed `langchain-google-genai` drops thought signatures. Closed by user acceptance September 15; the deferred checks ran on December 20 on Claude Haiku 5.5: the second turn passed and 4 of 5 scenarios passed; the visual dashboard check passed the same day. Requested dates enter prompts rather than structured tool filters.
- **Categorization evaluator (PF-AI008b):** implemented with recorded August 5 baseline in `services/ai-service/evals/results/20260805-categorize-eval.md`; its plan says Done despite the old board's To Do entry.
- **AI security (PF-AI009, PF-157):** input scanner, spotlighting of retrieved data, output guard and PII masking on the chat paths, with an injection eval and a [threat model](operations/ai-threat-model.md). `/api/chat/*` and portfolio reviews are rate-limited per user (20 a minute, 500 a day, 3 at once).
- **MCP server (PF-AI010):** mounted on the AI service at `/mcp` with four tools; not yet tested from a real MCP client. It returns 404 unless `MCP_ENABLED=true`, and then needs the internal API key (PF-156). Its first two tools still read without owner filtering, so keep it off on any shared deployment.
- **Jev (PF-141):** independent opt-in `/categorize` backend, closed vocabulary, explicit threshold, abstention, bounded timeout and .NET rule-seeding guard. Never allows automatic Jev rule creation. A versioned evaluator with 100 held-out cases plus 20 tuning cases exists; live evaluation, calibrated threshold, rollout and savings evidence remain pending. Bulk preview Suggest and agent endpoint are unaffected.

## Ingestion boundaries

The frontend uses `POST /api/transactions/upload-preview`: parse → resolve accounts → tag duplicates → review → `submit`. BCA/standard/LLM PDF parsers call history/rule/preset categorization; the image path calls extraction directly. Preview Suggest calls its own MediatR command and `/suggest-categories`.

The full `TransactionPipelineService.ProcessAsync` (normalization, batch suggestions, residual categorization, deduplication after parser-level categorization) is called only by the CSV branch of **experimental `upload-preview-new`**, and the route allowlist answers that endpoint with 404. So nothing runs the full pipeline today. The endpoint's PDF/image branch stores a file and returns 202 with no worker/webhook completion.

Submit calls the `submit_cashflow_import` SQL function, which validates the rows, leaves out duplicates and answers a repeated request ID with the first result. With `AiChat:Enabled` on, it then starts embeddings through background `Task.Run`; failure is logged without failing import. There is no durable enrichment queue/retry guarantee. Realtime INSERT subscriptions invalidate the transaction query and notify the user; they are not upload processing-status subscriptions.

## Supabase migration status

| Task / capability | Actual code status |
|---|---|
| PF-S01–S07 — schema + SDK + EF removal | Implemented; timestamped SQL migrations are the schema source |
| PF-S08/S09 — backend/frontend Auth | Done 2026-10-16; live on the local stack since 2026-10-14. Supabase email/password sign-in (no public signup), JWKS-validated API, per-request user clients and owner RLS on Cashflow, Journey, Assets, Investment, Desk and Macro Lab. All legacy rows belong to the single owner account. Deferred: broader accessibility checks, public signup, Supabase Cloud rollout |
| PF-S10 — Storage | Bucket migration and StorageService implemented; used by experimental endpoint, not standard wizard |
| PF-S11 — event-driven extraction | Not implemented: no `statement_uploads` migration or `/webhooks/process` endpoint |
| PF-S12 — Realtime | Transaction INSERT updates implemented under PF-AI005; original upload-status scope remains pending |
| PF-S13 — RAG | Capability implemented under PF-AI003–006; GitHub issue/project closure not verified |
| PF-S15 — owner-scoped AI | Done 2026-10-16. Chat, search, import embeddings, advisor and categorizer agent read only the signed-in user's data (migration `20261015000000`, live two-user check `scripts/pf_s15_ai_isolation.py`). Open follow-ups are listed in the plan |

Development uses Supabase CLI (Postgres 17, API 54321, DB 54322, Studio 54323). Compose still contains standalone Postgres 16 at 5432, also started by `npm start`; it is not the Supabase database. Docker-only configuration is incomplete for current Supabase/AI/realtime requirements. See [SETUP.md](SETUP.md).

## Remaining scope

- Deployment is not live: PF-156 (Cloud Run, Supabase Cloud, Vercel) waits on the owner's cloud accounts, PF-159 is a hosting trial and PF-AI012 the learning-track part. `deploy.yml` does nothing until `DEPLOY_ENABLED` is set. Authentication and per-user isolation are done locally (PF-S08/S09, PF-S15); public signup and the cloud rollout are not.
- PF-S15 follow-ups: decimal chat totals end to end (FIN-01), the advisor on Gemini 3, the API-to-AI keep-alive race, agent stdout logging, and checking the agent's category against the caller's vocabulary.
- Durable webhook extraction and upload-status realtime completion (PF-S11/S12).
- Trading Desk Pre-Trade/Journal and gated trade-plan persistence (PF-134), deferred risk rules (PF-135).
- Jev evaluation/promotion, and a categorizer-agent check with real rules (`category_rules` was empty in the 2026-12-20 run).
- Advisor follow-ups from the 2026-12-20 live run (PF-AI008): scenario S2 fails, the tools don't expose account balances, a truncated answer isn't detected, and emergency-fund cover ignores a savings account's opening balance.
- Dedicated Wise+FX parser, YAML bank profiles, statement-level sentence-window/auto-merging retrieval.
- Full bills/subscription management, savings goals other than Big Purchases, debt repayment management, general reporting, standalone FIRE/passive-income/estate/succession/tax planning. Existing liabilities, insights and Journey indicators cover only parts of these domains.
- MCP follow-ups (PF-AI010): the manual Claude Desktop test, and `get_pyramid_scores`, which calls `/api/journey/scores` although the API serves no such route, and `get_transactions`, which fails with date filters.
- The nine app bugs listed in [PF-162](../plans/in-progress/PF-162-frontend-e2e-testing-todo.md). The worst one: editing a category rule erases its money direction.
- Remaining security audit items (PF-148 to PF-150, epic E-001).

## Current debt and verification limits

- Investment Overview shows made-up figures as if they were the user's (see the Investment row above). It breaks FIN-03 and FIN-04 and has no plan yet.
- The activity heatmap asks `GET /api/transactions` for `from`, `to` and 1,000 rows, but the endpoint has no date filter and returns at most 200, so older days can look empty.
- TypeScript strictness is disabled. The build is `vite build`; CI type-checks separately with the three tsconfig projects. Frontend `Transaction.id` is string while the .NET DTO is int; adapters must be considered before contract changes.
- Backend/AI tests and frontend unit tests exist. Since PF-162, Playwright has two suites: `e2e/mocked/` (the real UI on a fake API, in CI) and `e2e/live/` (full stack on a throwaway Supabase, nightly). Broad frontend component coverage remains absent (PF-038). “No frontend tests” is obsolete.
- Several older services and parsers have no namespace or a block-scoped one.
- Upload errors return fixed messages with a correlation ID (PF-144). The exception middleware still adds the exception message in DEBUG builds only.
- `BucketsService` and the Journey snapshot dates use the host's date while scoring uses Asia/Jakarta (found in PF-162).
- Some PostgREST consumers request large ranges without paging while local `max_rows=1000`; Dashboard/Spending/Buckets page separately. Requested ranges alone do not establish complete large-dataset coverage.
- Durable advisor memory and complete container environment wiring are unfinished.
- Historical PF-AI008 record: 41 advisor checks passed; full AI suite 193 passed / 1 pre-existing merchant-suggester PII failure; dependency conflicts recorded. PF-141 has a separate offline verification record. These are previous runs. On 2026-12-20 the deferred advisor checks ran live: 4 of 5 scenarios passed and the full AI suite had 600 passing tests.
- CI: `.github/workflows/ci.yml` (PF-142) runs the local gates and the mocked e2e suite (PF-162) on every push and PR to `main`. `e2e-live.yml` runs the SQL access tests (PF-163) and the live journeys nightly and on demand; it does not block merges or deploys.
- The 2026-12-24 review read source, migrations, workflows, plans and GitHub run results. CI on `main` was green at `b8c7bb36`, and the first nightly live run passed on 2026-12-23. No test suite, app or paid AI call was run for it.

## Product Decisions

- **2026-10-24 — Cash reconciliation (ATM withdrawal breakdown via Telegram photos):** No-Go for now (11/25, pain severity 2/5 fails the gate). The withdrawal is already counted once; only attribution is missing, and the per-purchase capture habit is the cost. Revisit when `Withdrawing` is at least 15% of monthly expense in 3 of 6 months and a 30-day cash diary reaches 20 of 30 days. If built, scope is Cash wallet + manual quick-add (shares `is_transfer` with money-tracing), not parent/child or Telegram. Analysis: [pm-cash-reconciliation-analysis.md](ideas/brainstorms/pm-cash-reconciliation-analysis.md).
- **2026-10-25 — Journey quests, level by level:** Go, phased (21/25); CIO: build with guardrails. MVP = deterministic L1/L2 quests that complete themselves at recalculation, stay completed, and show stars at rubric scores 50/70/100; quest points never touch the health score. Prerequisites: count investing as saving, not spending, in `spend_lt_income` (G3) and score DTI "not evaluated" without debt data (G4). L3 quests wait for G3. Analysis: [pm-journey-quests-analysis.md](ideas/brainstorms/pm-journey-quests-analysis.md).
- **2026-10-25 — Journey score fixes before quests (PF-151):** Accepted and merged into main 2026-10-25; migration `20261025000000` applied locally. Investing no longer counts as spending; DTI is "not evaluated" without debt data or while a liability has no monthly payment, and a "no debts" confirmation (`/api/journey/no-debts`) makes it computable; insurance moved to L2; rubric version 2. Live recalculation on the owner's data: `debt_free` and `graduated_l2` stay locked, cover is live for the first time (0.34 months). Also fixed: snapshot and achievement writes all landed on one row (id 0), so achievements overwrote each other. Plan: [PF-151](../plans/done/PF-151-journey-score-fixes-before-quests-todo.md).

## References

- [Architecture](architecture/architecture-diagram.md), [REST/AI routes](architecture/API-endpoints.md), [backend](architecture/API-backend.md), [frontend](architecture/Front-End.md)
- [Migration scope](architecture/supabase-migration.md), [sprint implementation map](records/sprint-plan.md), [documentation audit](../_archive/2026-10-13/docs/codex/documentation-status-audit.md) (archived)
- [Task board](../plans/BOARD.md), [learning progress](mentor/progress.md), [PF-141 plan](../plans/ready-to-review/PF-141-jev-categorizer-todo.md), [PF-S08 plan](../plans/done/PF-S08-auth-foundation-cashflow-ownership-todo.md), [PF-S15 plan](../plans/done/PF-S15-resume-ai-chat-owner-scoped-todo.md), [pilot runbook](operations/runbooks/pf-s08-cashflow-pilot.md)
