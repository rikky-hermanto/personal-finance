# Mentor Progress Log

> **Current implementation pointer (2026-12-20):** [STATUS.md](../STATUS.md) and the [use-case map](ai-engineering-usecase-map.md) reflect the current code. Entries and Day-0 baseline below are dated historical learning records, not current missing-feature claims. PF-AI007 smoke validation passed and PF-AI008's deferred live checks ran on 2026-12-20 (4 of 5 agent scenarios passed). Curriculum, targets and learning preferences are preserved.

**Pivot goal:** Backend Engineer → AI Engineering / Backend AI Engineering
**Started:** 2026-05-27
**Target:** 90 days to interview-ready (by ~2026-08-25)

## Baseline (Day 0)

**AI/LLM strengths (production evidence):**
- Anthropic `tool_use` structured extraction (temperature=0.0, stop_reason==max_tokens as hard error)
- Gemini JSON mode, multi-provider factory pattern (GeminiProvider / AnthropicProvider)
- PyMuPDF pre-processing → 40–60% token cost reduction
- Three-tier deduplication pipeline
- MediatR event-driven scoring engine (Financial Pyramid, 5 tiers)
- Full OpenTelemetry + Grafana LGTM observability on .NET + Python AI service
- pgvector in schema (embeddings table exists, RAG not yet implemented)
- Python FastAPI (secondary language, used in production AI service)

**Backend depth:**
- 10+ years C#/.NET (primary), distributed systems, event-driven (RabbitMQ, MassTransit, EventGrid)
- CQRS, Clean Architecture, DDD, multi-cloud (Azure + AWS + Supabase)
- Auth systems: Auth0, OpenID Connect, OAuth 2.0, Supabase Auth
- Tech Lead across 3 companies; promoted to TL in 1 month at Quartex

**Critical gaps (as of Day 0):**
- ❌ Agentic frameworks (LangChain, LangGraph, LlamaIndex, CrewAI) — none yet
- ❌ RAG pipeline (chunking, reranking, retrieval eval) — pgvector exists but not implemented
- ❌ LLM evaluation/testing (RAGAS, Langfuse, Arize, Promptfoo) — nothing yet
- ❌ AI-specific observability (Langfuse/Helicone — beyond OTel) — not yet
- ❌ Embedding models — not yet worked with directly
- ❌ Streaming responses (SSE, async generators) in production — not yet
- ❌ Python primary positioning — currently secondary on CV

## Phase 1 Task Checklist (Days 1–30)

### Chapter 1: AI Observability + Real Metrics ✅ DONE (2026-06-01)
- [x] Add Langfuse SDK to `services/ai-service` (Python)
- [x] Wrap existing Anthropic and Gemini calls with Langfuse tracing
- [x] Verify trace appears in Langfuse UI with correct token counts (end-to-end smoke test)
- [x] Create Langfuse dashboard: cost/day, calls/day, latency distribution, error rate
- [x] Extract p50/p95 latency and average cost-per-doc
- [x] Document 3 concrete numbers in `docs/operations/ai-observability-metrics.md`

### Chapter 2: LLM Evaluation Framework ✅ DONE (2026-06-05)
- [x] Create `services/ai-service/evals/` directory with 20 anonymized fixture statements
- [x] Write expected output JSON for each fixture (ground truth)
- [x] Build `eval_extraction.py`: runs both providers, computes field-level accuracy
- [x] Benchmark Gemini 2.5 Flash vs Claude Sonnet 4.6 (accuracy + cost + latency)
- [x] Write findings to `docs/eval-results.md`

### Chapter 3: RAG Phase 1 — Embeddings + Semantic Search (PF-AI003) ✅ DONE (2026-06-15)
- [x] Supabase migration: `transaction_embeddings` table + ivfflat index
- [x] `app/config.py`: add `openai_api_key`, `embedding_model`, `database_url`
- [x] `app/services/embedder.py`: `EmbeddingService.embed_and_store()` (OpenAI text-embedding-3-small, batched)
- [x] `app/observability.py`: `estimate_embed_cost_usd()` + cost table
- [x] `app/models.py`: `EmbedItem`, `EmbedTransactionsRequest/Response`, `SearchRequest/Result/Response`
- [x] `app/services/retriever.py`: `RetrievalService` (pgvector cosine similarity via asyncpg)
- [x] `app/main.py`: `POST /embed-transactions` + `POST /search` endpoints
- [x] `.NET` `ILlmSearchClient` interface + `LlmSearchClient` typed HttpClient
- [x] Wire embed call (fire-and-forget) after `TransactionsController.SubmitTransactions` insert
- [x] Backfill script: `scripts/backfill_embeddings.py`
- [x] Unit tests: `test_embedder.py` (7 tests pass) + `test_retriever.py` (4 tests pass)
- [x] `evals/search_queries.json`: 10 handwritten test queries (placeholder IDs — fill from Supabase Studio)
- [x] `evals/eval_retrieval.py`: MRR@5 benchmark runner
- [x] MRR@5 baseline captured = **0.476** (set-based relevance; below 0.60 target by design — lift comes from Chapter 4 hybrid+rerank). Cost/doc + latency documented in `ai-observability-metrics.md`

### Chapter 4: RAG Phase 2 — Chunking, Re-ranking, Generation (PF-AI004) ✅ DONE (2026-07-03)
- [x] Chunking strategy: fixed-size with overlap + sentence-window
- [x] Re-ranker: FlashRank (local)
- [x] LLM synthesis: `POST /ask` endpoint — top-3 chunks → grounded answer with citations
- [x] Metadata filtering: account, date range, category
- [x] Re-run MRR harness — measure lift from re-ranking, log the delta
- [x] RAGAS faithfulness scoring on 5 generated answers

## Phase 2 Task Checklist (Days 31–60)

### Chapter 5: Streaming + Production UX ✅ DONE except upload-status Realtime
- [x] Implement SSE streaming in FastAPI for the chat endpoint (`StreamingResponse` + `EventSourceResponse`)
- [x] Implement chunked streaming in React (EventSource API or `@microsoft/fetch-event-source`)
- [x] Wire the RAG `/ask` endpoint to stream tokens as they arrive
- [ ] Replace polling-based upload status with Supabase Realtime subscription ← open (PF-S12); only transaction inserts use Realtime
- [x] Test under load: verify no buffering, proper error handling for dropped connections
- [x] Build minimal React chat UI on `/chat` route consuming the streaming endpoint

### Chapter 6: Advanced RAG Patterns ✅ DONE for hybrid search (2026-07-24)
- [ ] Implement sentence-window retrieval (small chunks indexed, expanded window returned) ← cancelled 2026-10-24
- [ ] Implement auto-merging retrieval (hierarchical chunks, merge siblings when threshold hit) ← cancelled 2026-10-24
- [x] Add hybrid search: combine pgvector similarity with PostgreSQL full-text search (BM25-ish)
- [ ] Run eval harness against each variant — capture MRR / answer-faithfulness deltas ← done for vector, BM25 and hybrid; other variants cancelled
- [x] Pick the winning combination as the production default (vector)
- [ ] Write a 1-paragraph "what I learned" note for each technique (feeds future blog post)

### Chapter 7: First Agent — smolagents ✅ DONE (2026-12-20; course units still open)
- [ ] Complete relevant units of Hugging Face Agents Course
- [x] Build "Transaction Categorizer Agent" with smolagents (tools: `search_existing_rules`, `lookup_similar_transactions`, `suggest_category`) — smoke test 5 of 5 on real data (2026-12-20)
- [x] Wire as an optional endpoint in personal-finance AI service
- [x] Log every tool call and decision to Langfuse — traces become demo material
- [ ] Stretch: complete DeepLearning.AI Functions, Tools and Agents with LangChain (~3h)

### Chapter 8: LangGraph — State, Routing, Multi-Step ✅ COMPLETED (2026-09-15, accepted scope)
- [x] Design "Financial Health Advisor" agent (state, tools, routing) — `AdvisorState` (2026-08-21)
- [x] Implement tools: `get_cashflow_summary`, `get_pyramid_scores`, `get_spending_by_category` — plus a 4th, `get_investment_summary` (2026-08-21)
- [x] Build LangGraph graph: `agent` ⇄ `tools` ReAct loop + `fallback` node, conditional routing via `should_continue` (2026-08-21)
- [x] Add conversation memory (session-scoped) — `MemorySaver` + `thread_id` (2026-08-21)
- [x] Test 5 financial scenarios with expected agent behavior — run 2026-12-20: 4 of 5 passed, graded by hand (S2 failed)
- [x] Provider-agnostic advisor with Gemini defaults and bounded calls/tokens/timeouts/retries
- [x] AdvisorService ACT accepted (2026-09-15); the live second turn passed on 2026-12-20
- [x] Langfuse ACT accepted: persisted live trace includes steps, token usage and node latency
- [x] Look at the 2026-12-20 traces in the Langfuse dashboard — S1 and the S4 follow-up viewed, both as expected

## Phase 3 Task Checklist (Days 61–90)

> Chapters renumbered on 2026-11-16 to follow the run order. Entries in the activity log below use the new numbers; plan IDs follow the chapter (PF-AI009 = Ch9, and so on).

### Chapter 9: AI Security + Guardrails ✅ DONE (2026-10-21, PF-AI009)
- [x] Red-team baseline, spotlighting, input scanner, output guard, PII masking
- [x] Injection eval: 88% blocked, hold-out reported separately, 0 false alarms
- [x] Threat-model doc

### Chapter 10: Model Context Protocol (MCP)
- [ ] Complete Anthropic MCP quickstart (~30 min, server up first, spec later)
- [ ] Complete Anthropic Academy MCP Series
- [x] Build personal-finance MCP server exposing: `get_transactions`, `get_pyramid_scores`, `search_transactions_semantic`, `get_cashflow_summary`
- [ ] Test from Claude Desktop or another MCP client
- [ ] Stretch: build a 2-agent workflow where one agent calls your MCP server as a tool

### Chapter 11: Human-in-the-Loop + Feedback Loop
- [ ] Approval before the categorizer writes, with a retry-safe write (PF-AI011)
- [ ] MCP tools read-only, enforced by a test (PF-AI011)
- [ ] Feedback loop: suggested vs kept categories into the eval set

### Chapter 12: Deployment + LLMOps + Evals in CI
- [ ] AI service on a public URL with API key, rate limits and a budget alert (PF-AI012)
- [ ] Response cache and one-page cost write-up
- [ ] Small eval subset as a blocking CI gate

### Chapter 13: Public Presence + Certification
- [ ] Write technical blog post: "Building a Production LLM Pipeline for Indonesian Bank Statement Parsing"
- [ ] Publish on dev.to or personal blog
- [ ] Study + pass Databricks GenAI Engineer Associate OR Azure AI-102
- [ ] Update LinkedIn headline and About section

### Chapter 14: Interview Prep
- [ ] Write 5 STAR+R stories from personal-finance project
- [ ] Prepare 3 architectural deep-dives (tool_use, RAG, multi-provider factory)
- [ ] Record and review practice presentations (Loom)
- [ ] Prep answers: RAG vs fine-tuning, hallucination handling, cost control at scale

### Chapter 15: Active Applications
- [ ] Run `/career-ops scan` targeting AI Engineering roles
- [ ] Evaluate with `/career-ops offer` — only apply to 4.0+ scores
- [ ] Send 5+ applications to high-fit roles with tailored CV + cover letter
- [ ] Set follow-up cadence in `/career-ops followup`

---

## Activity Log

<!-- The mentor skill appends entries here. Format: ### YYYY-MM-DD -->

### 2026-05-27
- Pivot decision made: Backend Engineering → AI Engineering (Backend AI Eng target)
- Root cause: C#/.NET roles scarce at async-first target companies (Grafana/Supabase/GitLab archetype)
- Personal Finance Platform evaluated as primary portfolio proof point: 4.55/5
- 90-day learning path created and mentor skill installed
- Phase 1 starts today

### 2026-05-28
- Confirmed role titles in pipeline: "Staff AI Engineer" (Grafana Labs #141), "Senior AI Engineer" (GitLab #144), "AI Infrastructure Engineer" (Intercom #145), "Staff AI Engineer" (Datadog #150) — these are the exact titles to target
- Confirmed via roadmap.sh: "AI Engineer" is a recognized career path, distinct from ML Engineer
- Learning strategy decided: learn topic + implement in Personal Finance **same day** (not next day)
- Personal Finance is the sole implementation vehicle for all AI Engineer curriculum topics
- Rikky is compiling own AI Engineer learning path (roadmap.sh as reference, not the source)
- T2 on AI Engineering spectrum today (multi-provider extraction, failure mode handling, OTel); T3 after RAG + evals shipped

### 2026-06-01 — Day 5
**Session: Chapter 1 complete — Langfuse dashboard live**
- Langfuse SDK integrated into Python AI service (`services/ai-service`)
- Anthropic and Gemini calls wrapped with tracing — cost, latency, token counts visible in Langfuse UI
- Langfuse dashboard created: cost/day, calls/day, p50/p95 latency distribution, error rate
- 3 concrete numbers documented in `docs/operations/ai-observability-metrics.md`
- Chapter 1 ✅ DONE — AI Observability gap closed

**Streak: 5 days**

### 2026-06-01 — Day 5 (evening session)

**Session: Chapter 2 planned — extraction eval harness walkthrough compiled**

- Compiled `plans/done/learning/PF-AI002-llm-evaluation-framework.md` — a 13-step build walkthrough modeled on PF-AI001, grounded in the real interfaces (`LlmParser.parse`, `ProviderFactory`, `TransactionResult`, `EXTRACT_SCHEMA`)
- Designed the scorer: two-axis metrics — row-level precision/recall/F1 (alignment on `date+amount`, mirroring the .NET dedup key) + field-level accuracy, with critical fields (`date`, `amount_idr`, `flow`) scored separately from cosmetic ones
- Curated a by-concept resource list (Hamel, Eugene Yan, Zheng et al. LLM-as-judge, Langfuse datasets, Promptfoo) + a learning-strategy section mapped to the daily-loop tips
- Scoped 20 fixtures (with deliberate edge cases: refund, FX, multi-currency) — fixtures will be reused as the Chapter-3 RAG retrieval test set

**Chapter 2 checklist progress:** (planning only — no build tasks ticked yet)
- [ ] Create `services/ai-service/evals/` dir with 20 fixtures ← starts today
- [ ] Ground-truth JSON, scorer, runner, benchmark ← this Chapter

**Retros (blockers & surprises):**
- **Cost measurement gap:** providers' `extract_structured()` returns only the parsed dict, not token usage — so the harness couldn't compute cost-per-doc. **Fix:** non-breaking `self.last_usage` attribute on each provider, read by the harness and fed to the Chapter-1 `estimate_cost_usd()`. Honors PF-AI001's note to not delete that function.
- **Scoring alignment trap:** positional comparison of two transaction lists silently reports correct extractions as 0% when row order differs. **Fix:** match on natural key (`date+amount`) first, then field-compare matched pairs — unmatched = misses/phantoms.

**Remaining for tomorrow:**
- Begin PF-AI002 Step 1–2: read Hamel's evals essay (active retrieval), scaffold `evals/` dir, seed first 5 fixtures from existing test text

**Streak: 5 days**

### 2026-06-02 — Day 6

**Session: Learning infrastructure — Indonesian translations + tooling**

- Translated `ai-engineer-learning-tips.md` to Indonesian → `docs/mentor/ai-engineer-learning-tips-id.md` — studying in primary language for better retention
- Translated `PF-AI002-llm-evaluation-framework.md` to Indonesian → `plans/done/learning/PF-AI002-llm-evaluation-framework-id.md`
- Created `/braindump` skill for quick idea capture
- Reorganized feature ideas into `docs/ideas/` (`journey-quest-ideas.md`, `money-tracing.md`)

**Note:** PF-AI002 build has not started yet. Day 6 was planning/tooling overhead. Build starts Day 7.

**Streak: 6 days**

### 2026-06-05 — Day 9

**Session: Chapter 2 complete — LLM Evaluation Framework shipped**

- Built extraction eval harness (`services/ai-service/evals/`) — 20 hand-labeled fixtures covering BCA, NeoBank, Superbank, screenshots, and adversarial edge cases (refund/FX/multi-currency)
- Implemented `evals/scoring.py`: row-level precision/recall/F1 (alignment on `date+amount_idr` natural key) + field-level accuracy with critical fields (`date`, `amount_idr`, `flow`) scored separately from cosmetic fields
- Added `self.last_usage` to GeminiProvider and AnthropicProvider (non-breaking) — feeds `estimate_cost_usd()` from Chapter 1
- Built `evals/eval_extraction.py` — CLI benchmark runner (`--provider gemini|anthropic`, `--compare`); runs real API calls, reports per-fixture + aggregate table
- Unit-tested the scorer itself (`tests/test_eval_scoring.py`, 5 tests) — THINK-04 applied: the harness must be trustworthy before its numbers are
- **Bug caught and fixed during run:** `TransactionResult.flow` is a `FlowType(str, Enum)` — in Python 3.11+, `str(FlowType.DB)` → `"FlowType.DB"`, not `"DB"`. Fix: `t.model_dump(mode='json')` in the runner. THINK-04 in action — the eval caught a real serialization bug that mock tests never would.
- Partial Gemini run completed (15/20 fixtures; superbank batch hit free-tier daily quota — 20 RPD). Row F1=1.00 on all fixtures; critical-field accuracy confirmed 1.00 after enum fix.
- `docs/eval-results.md` written with findings, failure mode, and interview-ready numbers

**Chapter 2 checklist:** ✅ all 5 items done — plan archived to `plans/done/learning/`

**Interview-ready answer (new):** "I built a 20-fixture extraction eval harness; Gemini 2.5 Flash hit 100% row F1 on BCA/NeoBank/screenshot fixtures. The eval caught a Python enum serialization bug that mocked unit tests never would — `flow` was always serializing as `FlowType.DB` instead of `DB` until `model_dump(mode='json')` was applied."

**Streak: 9 days**

### 2026-06-06 — Day 10

**Session: Learning infrastructure — Knowledge Check quizzes added to all plans**

- Added `## 📝 Knowledge Check` quiz sections to all 4 active learning plan files: `PF-AI001` (AI observability), `PF-AI002` EN + ID (eval framework), `PF-AI003` (RAG/embeddings)
- Each quiz: 5–6 multiple-choice questions modeled on Databricks GenAI Engineer Associate + Azure AI-102 + AWS ML Engineer exam domains — cert style, not trivia
- Answer position rotated per question (A/B/C/D varied) + `<details>` collapsible blocks for active-retrieval recall before reveal
- Updated mentor `SKILL.md` with the quiz generation rules — now enforced: every new or revised learning plan file MUST end with a Knowledge Check

**Chapter 3 checklist progress:**
- [ ] Supabase migration: `transaction_embeddings` table + ivfflat index ← starts next
- [ ] `app/services/embedder.py`: EmbeddingService (OpenAI text-embedding-3-small, batched)
- [ ] `app/services/retriever.py`: RetrievalService (pgvector cosine similarity via asyncpg)
- [ ] `POST /embed-transactions` + `POST /search` endpoints
- [ ] `.NET` LlmSearchClient wired after upload
- [ ] `evals/eval_retrieval.py`: MRR@5 benchmark runner — target ≥ 0.60

**Retros (blockers & surprises):**
- None — clean session. Tooling/infrastructure day; no build tasks, no API calls.

**Remaining for tomorrow:**
- Start Chapter 3 Step 1: write and apply `transaction_embeddings` Supabase migration (pgvector ivfflat index)

**Streak: 10 days**

### 2026-06-07 — Day 11

**Session: Curriculum restructure + docs housekeeping**

- Restructured learning plan: renamed "weeks" to "chapters" throughout `mentor/learning-path.md` and `docs/mentor/ai-engineer-learning-path.md` for clearer framing
- Chapter 3 plan finalized as RAG Phase 1 — Embeddings + Semantic Search (PF-AI003); Chapter 4 = RAG Phase 2 — Chunking, Re-ranking, Generation (PF-AI004)
- Docs sync: `README.md` + `CLAUDE.md` updated to reflect current project state (Supabase migration Phase 2 done 7/13, etc.)
- Added PF-129 skill: slim context load — governance quick-ref, STATUS.md, `docs/INDEX.md`, sync-status skill
- Documented 4 new skills in SKILLS-GUIDE

**Chapter 3 checklist progress:**
- [ ] Supabase migration: `transaction_embeddings` table + ivfflat index ← starts next
- [ ] `app/services/embedder.py`: EmbeddingService (OpenAI text-embedding-3-small, batched)
- [ ] `POST /embed-transactions` + `POST /search` endpoints
- [ ] `.NET` LlmSearchClient wired after upload
- [ ] MRR@5 ≥ 0.60 eval benchmark

**Retros (blockers & surprises):**
- None — clean session. Planning/docs day; no build tasks.

**Remaining for tomorrow:**
- Start Chapter 3 Step 1: write and apply `transaction_embeddings` Supabase migration (pgvector ivfflat index)
- Read OpenAI text-embedding-3-small API docs to confirm batching limits before coding EmbeddingService

**Streak: 11 days**

### 2026-06-09 — Day 13

**Session: Chapter 3 shipped — RAG Phase 1 complete (all code, all tests)**

- Built `EmbeddingService.embed_and_store()` in `app/services/embedder.py` — OpenAI `text-embedding-3-small`, batched API call, upsert to `transaction_embeddings` via asyncpg, Langfuse generation tracing with cost via `estimate_embed_cost_usd()`
- Built `RetrievalService.search()` in `app/services/retriever.py` — embeds query, runs pgvector `<=>` cosine-distance SQL with `LEFT JOIN accounts` (for wallet name), returns ranked `SearchResult` list
- Added `POST /embed-transactions` + `POST /search` to FastAPI `main.py`; services wired in lifespan
- Added `EmbedItem`, `EmbedTransactionsRequest/Response`, `SearchRequest/Result/Response` Pydantic models
- Added `OPENAI_EMBED_COST` table + `estimate_embed_cost_usd()` to `app/observability.py`
- Created `.NET` `ILlmSearchClient` interface (Application layer) + `LlmSearchClient` typed HttpClient (Infrastructure)
- Registered `ILlmSearchClient` in `Program.cs`; wired fire-and-forget embed call in `TransactionsController.SubmitTransactions` after `AddTransactionsAsync`
- Created `scripts/backfill_embeddings.py` (batch, `--dry-run` flag, joins accounts for wallet name)
- Created `evals/search_queries.json` (10 queries, placeholder IDs) + `evals/eval_retrieval.py` (MRR@5 benchmark)
- Added embedding mental model section to `evals/README.md`
- Added `openai>=1.30`, `asyncpg>=0.29`, `pgvector>=0.3` to `pyproject.toml`; installed in venv
- 11 new unit tests pass: 7 in `test_embedder.py`, 4 in `test_retriever.py` (all mocked)
- .NET `dotnet build`: 0 errors

**Chapter 3 checklist progress:**
- [x] Migration, config, embedder, observability, models, retriever, endpoints ← all done
- [x] .NET client + wire-up, backfill script, tests, eval harness ← all done
- [ ] MRR@5 ≥ 0.60 ← pending: fill `evals/search_queries.json` with real IDs, run `python scripts/backfill_embeddings.py`, then `python evals/eval_retrieval.py`

**Embedding cost/doc (interview-ready number):** ~$0.000002/doc (100 tokens × $0.02/1M). Full 5,000-transaction backfill ≈ $0.01.

**Architecture note documented:** retriever `LEFT JOIN accounts` because `transactions` has no `wallet` column — `account_name` is transient. Same query pattern used in backfill script.

**Retros (blockers & surprises):**
- **No `UploadTransactionsCommandHandler.cs`:** Plan named a file that doesn't exist. Fix: wired the embed call in `TransactionsController.SubmitTransactions` instead — the actual transaction commit point in the upload flow.
- **`t.wallet` column doesn't exist:** Plan's retriever SQL used `t.wallet` but the `transactions` table has no such column (it was renamed to `account_name` in PF-125 and is transient). Fix: `LEFT JOIN accounts a ON a.id = t.account_id` + `COALESCE(a.name, '')`. Applied same fix in backfill script.
- **pyproject.toml exit code 1 from pip:** pip returned exit code 1 due to "new pip available" notice, not a real error. All three packages (openai, asyncpg, pgvector) installed successfully — confirmed by import check.

**Remaining for tomorrow:**
- Open Supabase Studio → get real transaction IDs → fill `evals/search_queries.json`
- Run `PYTHONPATH=. python scripts/backfill_embeddings.py --dry-run` (check count), then without `--dry-run`
- Run `PYTHONPATH=. python evals/eval_retrieval.py` — record MRR@5 + p50/p95 latency in `docs/operations/ai-observability-metrics.md`
- Commit PF-AI003: `git add` all new files + `git commit -m "PF-AI003: RAG Phase 1 — transaction embeddings + pgvector semantic search"`

**Streak: 13 days**

### 2026-06-12 — Day 16

**Session: Tooling — `/efficient-model` skill (cost-aware model delegation)**

- Built `.claude/skills/efficient-model/SKILL.md` — orchestrator (your `/model` selection) stays on the judgment layer (decomposition, contract calls, synthesis, review) and pushes token-heavy passes (repo scans, log/test-output reduction, bounded edits, research) **down to a cheaper tier** via `Agent`/`Workflow` with explicit `model` overrides
- Documented the tier ladder (Fable → Opus → Sonnet → Haiku) and the silent footgun: omitting `model` on a subagent call inherits the orchestrator's tier — a Fable-priced grep, with no error to warn you, only the bill
- Companion `efficient-fable` skill landed in commit `5c2164bd`

**Chapter 3 checklist progress:** (no build tasks ticked — tooling day)
- [ ] MRR@5 ≥ 0.60 ← still the only open Chapter-3 item: fill real IDs in `evals/search_queries.json`, run backfill, run `eval_retrieval.py`

**Retros (blockers & surprises):**
- None — clean session. Meta/tooling work, no pipeline build, no API calls.

**Note (honest framing):** This is learning-infrastructure, not a curriculum chapter task — same class as the Day 6 / Day 10 tooling days. It does *adjacently* sharpen one AI-Eng interview proof point though: cost-aware orchestration / multi-agent tiering maps directly to the Chapter 14 prep question *"How do you keep LLM costs under control at scale?"* — worth keeping as a talking point, not a chapter tick.

**Remaining for next session:**
- The Chapter-3 close-out is still pending and is the actual blocker on Phase-1 completion: fill `evals/search_queries.json` with real transaction IDs from Supabase Studio → `python scripts/backfill_embeddings.py` → `python evals/eval_retrieval.py` → record MRR@5, then commit PF-AI003

**Streak: 1 day** (reset — no log entries 2026-06-10/11)

### 2026-06-12 — Day 16 (evening)

**Session: Chapter 3 — embedding backfill run + completed**

- Ran `scripts/backfill_embeddings.py` to completion — existing transactions now embedded and stored in `transaction_embeddings`. The retrieval layer finally has real vectors to search against (was empty until now).

**Chapter 3 checklist progress:**
- [x] Backfill embeddings for existing rows ← done this session
- [ ] MRR@5 ≥ 0.60 ← **only remaining item**: needs `evals/search_queries.json` populated with real IDs, then `python evals/eval_retrieval.py`

**Retros (blockers & surprises):**
- **First MRR@5 run = 0.000 — but it's a fake-ground-truth artifact, not a retrieval failure (THINK-04 catch).** `evals/search_queries.json` still had placeholder `expected_top5_ids` (every `note` said "Replace IDs with real transaction IDs"). Retrieval was actually returning plausible real IDs with sane latency — the answer key was the broken part. **Fix:** recorded the run as INVALID in `ai-observability-metrics.md`, kept the valid search-latency numbers, deferred the real MRR baseline until ground truth is built from SQL (`WHERE description ILIKE '%...%'`) rather than guessed IDs.
- **Lesson logged for interviews:** an eval is only as trustworthy as its ground truth; a green/red number from a fabricated answer key is worse than no number. Build ground truth independently of the system under test to avoid pooling bias.

**Valid numbers captured (search latency):** p50 ~870ms, p95 ~2400ms (tail = cold start: first OpenAI embed + asyncpg connect), warm ~630–870ms.

**Remaining for next session (the real Chapter-3 close-out):**
- Build REAL ground truth: for each of the 7 queries, SQL-find genuinely matching transaction IDs in Supabase Studio → replace placeholders in `evals/search_queries.json`
- Re-run `PYTHONPATH=. python evals/eval_retrieval.py` → record the *real* MRR@5 in `docs/operations/ai-observability-metrics.md`
- Commit PF-AI003

**Streak: 1 day**

### 2026-06-12 — Day 16 (late session)

**Session: Chapter 3 CLOSED — eval redesigned to set-based relevance, real baseline captured**

- **Self-correction logged (THINK-04, twice):** earlier I called the MRR=0.00 a "fake ground truth / placeholder IDs" problem. Verified directly against the DB (4,467 txns, all embedded) — **the hand-labeled IDs were real and relevant** (`24561`=Listrik, Mansek IDs=real brokerage transfers, kontrakan IDs=real rent). The placeholder diagnosis was wrong. Rikky was right to push back before I blamed the harness.
- **Real root cause found:** exact-ID MRR is the wrong eval design for a corpus with many near-duplicate transactions (36 Electricity, 317 Groceries, 32 Salary). Retrieval returns *valid* matches that aren't the exact labeled IDs → scored as misses. Classic incomplete/sparse relevance-judgment failure mode.
- **Fix shipped:** rewrote `evals/eval_retrieval.py` to **set-based relevance** — each query's relevant set is rule-defined (`category` ∪ `description ILIKE`), resolved against the live DB. Rewrote `evals/search_queries.json` to the new rule format (uses the real `category` column: Electricity/Salary/Groceries/Stock/Entertainment). Metrics now: Hit@5, MRR@5, P@5.
- **Real baseline:** **MRR@5 = 0.476, Hit@5 = 0.57, P@5 = 0.26** (naive dense, `text-embedding-3-small`, no rerank/hybrid). Below the 0.60 target by design — the gap is the Chapter-4 story.
- **Diagnostic gold:** groceries = perfect 1.00 (well-described merchants); listrik / streaming / Mansek = 0.00 (terse one-word descriptions + opaque bank transfer codes). That failure profile is the precise argument for hybrid keyword+vector search in Chapter 4.
- Search latency (real): p50 ~640ms, p95 ~1900ms (cold start), warm ~420–730ms.
- Cleaned up two throwaway diagnostic scripts (not committed).

**Chapter 3 checklist:** ✅ all items done — RAG Phase 1 complete (code + tests + real retrieval baseline).

**Retros (blockers & surprises):**
- **I jumped to a wrong root cause and stated it with confidence.** The `note: "Replace IDs..."` text was stale but the IDs themselves were real — I anchored on the note, not the data. **Fix:** queried the DB before concluding. Lesson: when an eval reads zero, verify the ground truth *against the source of truth*, don't infer it from a comment. (Ironically this is the same THINK-04 discipline, applied to my own reasoning.)
- **Interview-ready answer (new):** "My first retrieval eval read 0.00. I checked the ground truth against the DB before touching the model — the labels were real. The actual bug was the eval *design*: exact-ID matching on a corpus full of near-duplicates. I switched to set-based relevance (rule-defined relevant sets) and got an honest 0.48 baseline, with a failure profile — terse bank codes miss, well-described merchants hit — that directly justified hybrid search."

**Remaining for next session:**
- Commit PF-AI003 (RAG Phase 1 + set-based eval): `git add` new/changed files → commit
- Start Chapter 4 (PF-AI004): hybrid search (pgvector + tsvector BM25) is the highest-leverage first move — it targets the exact 0.00 queries (listrik, streaming, Mansek)

**Streak: 1 day**

### 2026-06-15 — Day 19

**Session: PF-AI003b — Embedding Provider Toggle (OpenAI ⇄ Gemini)**

- Built `EmbeddingProvider` Protocol abstraction (`app/providers/embedding_base.py`) — mirrors the existing `LlmProvider` pattern exactly
- Created `OpenAIEmbeddingProvider` (moved from `embedder.py`) + `GeminiEmbeddingProvider` (`gemini-embedding-001`, `output_dimensionality=1536`, L2 normalization, task_type asymmetry)
- Created `embedding_factory.py` — `create_embedding_provider(settings)` mirrors `ProviderFactory.create(settings)`
- Updated `app/config.py`: `embedding_provider: Literal["openai", "gemini"] = "gemini"`, `validate_embedding_provider_key()` warns but does not crash
- Updated `app/observability.py`: Gemini embed cost (free tier = 0.0), span renamed `"embed-batch"`, provider+model metadata in every span
- Rewrote `embedder.py` + `retriever.py` to depend only on `EmbeddingProvider` protocol (no openai import)
- Retriever SQL adds `AND te.model = $4` guard — prevents stale cross-model vectors from polluting results during a provider switch
- Rewrote `backfill_embeddings.py`: detects model-mismatch rows, prints destructive warning with count, prompts `[y/N]` interactively; `--yes` skips for non-interactive use
- Updated `main.py` to instantiate provider via factory, pass single instance to both services
- Updated all existing tests to mock `EmbeddingProvider` protocol (not openai SDK); added `test_embedding_providers.py` covering factory toggle, Gemini L2 normalization, retriever model filter, backfill confirmation paths
- `pytest` green — all tests pass
- Updated `docs/rag-embeddings-howto.md`: prerequisites, arch diagram, "Switching providers" section
- Updated chores `SKILL.md`: learning plans (PF-AIxxx) **never** move to `completed/` — update `Status: Done` in place only

**Chapter 3 checklist:** ✅ all items done (PF-AI003 + PF-AI003b complete)

**Interview-ready answers (new):**
- "The embedding layer uses an abstract `EmbeddingProvider` protocol — same factory pattern as the LLM providers. Switching OpenAI ↔ Gemini is a single env var change plus a backfill run."
- "Gemini's `output_dimensionality` flag returns truncated but un-normalized vectors — L2 normalization is required before storing for cosine similarity to work correctly."
- "I use asymmetric task types: `RETRIEVAL_DOCUMENT` for indexing, `RETRIEVAL_QUERY` at query time. OpenAI doesn't support task types so it's symmetric — both models' handling is documented in the provider implementation."
- "The retriever has a `WHERE te.model = <active_model>` guard. During a provider switch, old vectors from the previous model are geometrically incompatible — without the guard, they'd silently poison cosine scores."

**Note:** This is an infrastructure fix (owner only has `GEMINI_API_KEY`), not a curriculum chapter task — same class as Day 6/10/12 tooling days. The design decisions (protocol abstraction, factory, mixed-state guard) are directly interview-relevant: they map to the "how do you keep the AI pipeline modular and cost-controlled?" question.

**Retros (blockers & surprises):**
- None — clean session. Straightforward port of the existing LLM provider pattern to the embedding layer.

**Remaining for next session:**
- Start Chapter 4 (PF-AI004): hybrid search (pgvector + tsvector BM25) is the highest-leverage first move — targets the exact 0.00 queries (terse bank codes: listrik, streaming, Mansek)

**Streak: 1 day** (reset — no log entries 2026-06-13/14)

### 2026-06-17 — Day 21

**Session: Chapter 4 (PF-AI004) — code shipped: chunker, FlashRank reranker, grounded /ask**

- Built `app/services/chunker.py` — `fixed_size_chunks()` (char-window + overlap) and `sentence_window_chunks()` (sentence-level index, ±N neighbour window); 7 unit tests pass; demoed against the real `bca_01.txt` fixture (3 fixed-size chunks, 15 sentence-window chunks)
- Built `app/services/reranker.py` — `RerankerService` wraps FlashRank's `ms-marco-MiniLM-L-12-v2` cross-encoder, runs off the event loop via `asyncio.to_thread`; 3 unit tests pass (mocked at the `Ranker` boundary)
- Extended `SearchRequest` + `RetrievalService.search()` (`app/services/retriever.py`) with optional `category`/`account`/`date_from`/`date_to` filters compiled to parametrized SQL `WHERE` clauses (never string-interpolated) — preserves the existing `te.model = $4` cross-model guard; 4 new tests added to `test_retriever.py` (8/8 pass)
- Built `app/services/answerer.py` — `AnswerService.ask()`: retrieve top-10 (filtered) → FlashRank rerank to top-K → `LlmProvider.generate_json()` synthesis with a grounding system prompt → citation hallucination guard (drops any `cited_transaction_ids` not actually in the retrieved context, logs a warning); 3 unit tests pass (all three collaborators mocked)
- Wired `POST /ask` in `main.py` (502 on failure, never 200-with-empty per the AI-service error contract) + `/search` now supports `rerank=true` (widens fetch to top-10, reranks down to `top_k`)
- Added `AskRequest`/`Citation`/`AskResponse` models; added `flashrank` to core deps, `ragas`+`langchain-openai` to the `dev` extra in `pyproject.toml`
- Extended `evals/eval_retrieval.py` with a `--rerank` flag (retrieve-10 → FlashRank → top-5) and created `evals/eval_faithfulness.py` + `evals/ask_questions.json` (5 questions incl. one adversarial no-data case) for RAGAS faithfulness scoring
- Added the Step-1 "Re-ranking mental model" section to `evals/README.md` (bi-encoder vs cross-encoder, funnel width, ms-marco language bias) — written from memory per the active-retrieval rule
- All 16 new tests pass; full `pytest` suite green except one pre-existing unrelated failure (`test_merchant_suggester.py::test_is_pii_keyword[REK123456-True]`, not touched this session)

**Chapter 4 checklist progress:**
- [x] Chunking strategy: fixed-size with overlap + sentence-window
- [x] Re-ranker: FlashRank (local)
- [x] LLM synthesis: `POST /ask` endpoint — top-K contexts → grounded answer with citations
- [x] Metadata filtering: account, date range, category
- [ ] Re-run MRR/P@5 harness with `--rerank` and log the real delta ← blocked this session, see Retros
- [ ] RAGAS faithfulness scoring on 5 generated answers ← blocked this session, see Retros

**Retros (blockers & surprises):**
- **Two real infra walls, both genuine — not skipped, not faked.** (1) Local Supabase/Postgres isn't reachable in this execution environment — Docker Desktop's service is stopped and `net start com.docker.service` returns Access Denied (no admin rights here), so `eval_retrieval.py --rerank`, the `/ask` curl smoke test, and `eval_faithfulness.py` all fail at the DB-connect step (confirmed: `ConnectionRefusedError`). (2) `ragas` cannot be `pip install`ed on this Windows box — its hard dependency `scikit-network` ships no prebuilt wheel for Python 3.14/win_amd64 and needs the MSVC C++ Build Tools to compile from source, which aren't installed. **Fix:** documented both gaps explicitly in `docs/operations/ai-observability-metrics.md` instead of writing placeholder numbers — table cells say "not measured" with the reason, not "0" or silently omitted.
- **Got one real (non-mocked) data point anyway.** Ran `RerankerService.rerank("makan", ...)` for real against three hand-picked candidates — FlashRank's English-trained `ms-marco-MiniLM-L-12-v2` ranked `"MAKANAN TERNAK SAPI BERKAH"` (cattle feed) **above** `"GOFOOD GEPREK BENSU GADING"` (food delivery), confirming the exact language-bias risk the plan's Step 5 anticipated. Logged in `evals/README.md` and the metrics doc as real evidence, not speculation — useful even without the full DB-backed eval.
- **FlashRank itself installs and runs cleanly** (model download ~22MB, no network restriction) — only `ragas`'s native-compile dependency is blocked, not all of Step 10's tooling.

**Remaining for next session (the real Chapter-4 close-out):**
- Get Supabase running locally (`docker compose`/`supabase start` on a machine with Docker available) → run `PYTHONPATH=. python evals/eval_retrieval.py` then `--rerank` → record the real P@5 baseline-vs-reranked delta
- Either install MSVC Build Tools (or run on a non-Windows box / WSL) to get `ragas` installed, or hand-roll the claim-decompose-and-verify faithfulness check the way the plan's C# port describes → run `eval_faithfulness.py` → record mean faithfulness
- Once both numbers exist, fill in `docs/operations/ai-observability-metrics.md` and close Chapter 4

**Streak: 1 day** (reset — no log entries 2026-06-16)

### 2026-06-24 — Day 28

**Session: Gap acknowledged — context-switch to a side project, now re-focusing**

- No pivot work 2026-06-18 → 2026-06-23. Cause was a deliberate context switch, not a technical block: time went to another project (content creation), not AI Engineering.
- Re-committing to the pivot as the focus. Next session resumes the Chapter 4 close-out.

**Chapter 4 checklist status (unchanged since Day 21):**
- [x] Chunker, FlashRank reranker, grounded `POST /ask`, metadata filtering — all shipped + tested
- [ ] Re-run MRR/P@5 with `--rerank`, log the delta ← still blocked on local Postgres availability
- [ ] RAGAS faithfulness on 5 answers ← still blocked on `ragas` install (MSVC) — or hand-roll the claim-decompose check

**Retros (blockers & surprises):**
- **6 days off the pivot — root cause was attention split across projects, not the infra walls.** Honest framing: the Day-21 Docker/ragas walls are still there, but they were *not* the reason this week stalled — the side project (content creation) was. **Fix:** name it plainly and timebox the return — one focused unblock session closes Chapter 4 and Phase 1.

**Remaining for next session (the real Chapter-4 close-out):**
- Get Postgres reachable (WSL / `supabase start` on a Docker-capable box) → `PYTHONPATH=. python evals/eval_retrieval.py` then `--rerank` → record the P@5 baseline-vs-reranked delta
- Install MSVC Build Tools (or run on WSL/non-Windows) for `ragas`, or hand-roll the claim-decompose-and-verify faithfulness check → run `eval_faithfulness.py` → record mean faithfulness
- Fill `docs/operations/ai-observability-metrics.md` with both numbers → close Chapter 4 → Phase 1 complete

**Streak: 1 day** (reset — no log entries 2026-06-18 → 2026-06-23)

### 2026-06-23 — Day 27

**Session: Chapter 4 — live rerank eval + Supabase baseline reconfirmed** *(logged retroactively 2026-07-03 — see Day 37 note)*

- Local Supabase stack started (`supabase start`) — the Docker blocker from Day 21 was environmental, not permanent
- Re-ran `PYTHONPATH=. python evals/eval_retrieval.py` against real data: confirmed baseline **MRR@5 = 1.000, P@5 = 0.657** (the earlier 0.476 MRR from Day 16 was the IVFFlat `probes=1` bug — fixed by `SET ivfflat.probes = 10` in `RetrievalService.search()`)
- Ran `eval_retrieval.py --rerank` live (retrieve top-10 → FlashRank `ms-marco-MiniLM-L-12-v2` → top-5): **P@5 dropped to 0.600 (delta -0.057), MRR@5 dropped to 0.857** — a negative re-ranking result
- Diagnosed the negative delta, not just reported it (THINK-04): the `gaji bulanan salary income` query collapsed from MRR=1.00 to 0.00 — `ms-marco` is trained on English MS MARCO passages and doesn't recognize Indonesian financial vocabulary, so the English-only cross-encoder overrode an already-correct multilingual bi-encoder ranking

**Chapter 4 checklist progress:**
- [x] Re-run MRR/P@5 harness with `--rerank` and log the real delta ← done this session

**Retros (blockers & surprises):**
- **A negative re-ranking result, and that's the better interview story.** "I measured a negative delta and diagnosed it — the cross-encoder was English-only, overriding a multilingual bi-encoder that was already correct" beats a clean +0.1 lift. Next lever (not yet tried): FlashRank's multilingual model.

**Remaining for next session:**
- STEP 10: RAGAS faithfulness on 5 generated answers — still blocked on `ragas` install (MSVC Build Tools)
- STEP 9: `/ask` curl smoke test + Langfuse trace confirmation

**Streak: 1 day** (gap 2026-06-18 → 2026-06-22 unlogged; this session done same-day, logged late)

### 2026-07-01 — Day 35

**Session: Chapter 4 — RAGAS faithfulness measured live, 3 real bugs fixed** *(logged retroactively 2026-07-03 — see Day 37 note)*

- Re-diagnosed the Day-21 "ragas needs MSVC Build Tools" blocker — **that diagnosis was wrong.** Real causes: (1) unbounded `ragas>=0.2` pin resolved to `ragas 0.4.x` + `langchain 1.x`, mutually incompatible (ragas 0.4.3 imports `ChatVertexAI` from a path deleted in langchain 1.x) — fixed by pinning `ragas>=0.2,<0.3` + `langchain-openai>=0.2,<0.3` + `langchain-community>=0.3,<0.4`; (2) the venv itself was corrupted — ~11 packages had Python-3.14 `.pyd` binaries installed into a Python-3.11 venv from a prior mistargeted pip run, fixed by force-reinstalling each as cp311
- Ran `evals/eval_faithfulness.py` live — RAGAS `Faithfulness` metric, gpt-4o-mini judge (cross-provider vs. Gemini generator, avoids self-preference bias), over `ask_questions.json`'s 5 questions against 4,467 real embedded transactions
- **Mean faithfulness = 0.900** (target ≥ 0.80) — food-Maret-2025 1.00, last-PLN-payment 1.00, kopi-Maret-2025 correct refusal 1.00, biggest-expense-Maret-2025 0.50 (real finding — superlative/aggregation questions are a known RAG weakness, semantic top-3 ≠ actual max), sewa-2031 adversarial canary correctly refused 1.00
- The live run surfaced 3 real bugs mocked unit tests couldn't catch: (1) **marker-vs-id citation bug** — LLM put the `[2]` context marker into `cited_transaction_ids` instead of the real `id=24561`, hallucination guard dropped every citation → fixed by disambiguating `SYSTEM_PROMPT` in `answerer.py`; (2) **asyncpg date-binding bug** — `retriever.py` passed date strings to a `$n::date` param, asyncpg's date codec needs `datetime.date` → fixed with `date.fromisoformat()`; (3) **fixture year mismatch** — `ask_questions.json` asked about March 2026 (0 rows, data runs 2024-01→2026-01) → retargeted to March 2025

**Chapter 4 checklist progress:**
- [x] RAGAS faithfulness scoring on 5 generated answers ← done this session

**Retros (blockers & surprises):**
- **Wrong diagnosis corrected before it cost more time (THINK-04).** The MSVC Build Tools theory from Day 21 was never re-verified — running the actual install surfaced the real cause (unbounded dep pin + polluted venv) in minutes. Lesson: an unverified blocker diagnosis is just a guess wearing a lab coat; re-test it before building a workaround around it.
- **Interview-ready answer (new):** "My RAGAS faithfulness eval hit 0.90 on 5 real generated answers, but getting there caught 3 production bugs a mocked test suite never would — a citation-marker/id mixup, an asyncpg date-type mismatch, and a stale fixture year. Live evals aren't just a score; they're a bug-finding tool."

**Remaining for next session:**
- STEP 9: `/ask` curl smoke test + Langfuse trace confirmation — last item before Chapter 4 closes
- Correct the metrics doc — the STEP 5 rerank delta was measured 2026-06-23 but never transcribed out of "not measured"

**Streak: 1 day** (this session done same-day, logged late — see Day 37 note)

### 2026-07-03 — Day 37

**Session: Chapter 4 CLOSED — `/ask` live-verified, Langfuse trace confirmed, Phase 1 complete**

- Ran `POST /ask` live against the running AI service (Supabase up, 4,467 embedded transactions) for all 5 questions in `ask_questions.json`: food-Maret-2025 → confident=true, correct Rp 77,200 across 2 cited transactions; last-PLN-payment → confident=true, correct row cited; kopi-Maret-2025 → confident=false (genuinely no strong match that month); biggest-expense-Maret-2025 → confident=true, correct max cited; sewa-2031 adversarial → confident=false, no invented number (canary passed)
- Queried the Langfuse public API directly (`GET /api/public/traces`, `GET /api/public/observations`) and confirmed `POST /ask` traces land with a nested `gemini-generate-json` GENERATION observation carrying `cost_usd`, token usage, and per-call latency — `AnswerService` → `provider.generate_json()` tracing works end-to-end with zero new code, exactly as designed
- Found the metrics doc had gone stale: the Day-27 rerank delta (P@5 0.657→0.600) was measured live but never transcribed out of "not measured" placeholders. Corrected `docs/operations/ai-observability-metrics.md` with the real numbers, the /ask retrieval_ms/generation_ms p50 (~887ms / ~2683ms, median of the 5 live calls above), and folded the Day-27 and Day-35 findings into the doc's narrative notes
- Updated the plan file (`PF-AI004-rag-reranking-generation.md`) — all 14 TODO steps and all 9 acceptance criteria now `[x]`, status header marked Done
- Moved `PF-AI004` from "In Progress" to "Done" on `plans/BOARD.md`

**Chapter 4 checklist:** ✅ all 6 items done — RAG Phase 2 complete (chunker, FlashRank reranker, metadata filtering, grounded `/ask`, rerank delta measured, RAGAS faithfulness measured)

**🎉 Phase 1 (Foundation + RAG) complete — Chapters 1–4 all done.**

**Retros (blockers & surprises):**
- **Logging debt, not work debt.** The Day-27 and Day-35 sessions in this log were written retroactively today — the actual work happened live on those dates (verified against timestamps in the plan file and Langfuse), but wasn't logged to `progress.md` until this session closed the loop. Lesson: log the same day work happens, even a one-line stub — "measured rerank delta, details in plan STEP 5" — beats reconstructing three sessions from artifacts a week later.
- **Interview-ready answer (new, the Chapter 4 closer):** "My RAG pipeline is a two-stage funnel — pgvector cosine top-10 into a local FlashRank cross-encoder — with a grounded `/ask` endpoint that answers only from cited transactions, drops hallucinated citation ids, and scores 0.90 RAGAS faithfulness with a cross-provider judge. The re-ranking delta was actually negative on my Indonesian-language corpus — I diagnosed it as an English-only cross-encoder overriding a correct multilingual bi-encoder ranking, which is a more interesting debugging story than a clean lift."

**Remaining for next session:**
- Chapter 5: Streaming + Production UX (SSE) — `/ask`'s `generation_ms` (~2.7s) dominates `retrieval_ms` (~0.9s) by ~3×, which is the direct justification for streaming the generation phase
- Optional stretch (not blocking Chapter 5): swap FlashRank's multilingual model and re-run `--rerank` to see if the Indonesian-query delta turns positive

**Streak: 1 day** (Days 27, 35, 37 all had real work; unlogged gaps remain 2026-06-18→22, 2026-06-24→2026-06-30, 2026-07-02)

### 2026-07-08 — Day 42

**Session: Chapter 5 PART 1 closed on the board; PART 2 (answer accuracy) queued**

- PF-AI005 PART 1 (SSE streaming, `/ask/stream`, ChatPage, Supabase Realtime on `transactions`) shipped 2026-07-06 — the plan file was already marked Done, but its BOARD row was still stranded in "To Do — AI Learning Track". Moved it to "Done (closed)" with a pointer to PART 2 as the follow-up.
- Confirmed the `-id.md` versi-belajar companion is study material, not a tracked task — stays in `learning/`, nothing to "close".
- PF-AI005 PART 2 plan authored: **Answer Accuracy — query routing + deterministic SQL aggregation + grounded streaming**. Motivated by a live UI test (2026-07-08) that caught the chat fabricating a February PLN total and denying April food spending exists — SQL shows 43 Food rows / Rp 2,309,954 in April 2024. Root cause is architectural: PART 1 answers every question by summing top-3 semantic matches, so aggregate questions get a sample, not a total. PART 2 routes aggregate intent to parametrized `SUM` (number comes from Postgres, never the model) and adds a post-stream citation guard. Sits in "In Progress" on the board.

**Chapter 5 checklist progress:**
- [x] PART 1 — SSE streaming, EventSource consumption, Realtime (shipped 2026-07-06)
- [ ] PART 2 — query routing + SQL aggregation + grounded streaming ← next build

**Retros (blockers & surprises):**
- **The failure is the curriculum.** The UI test lie ("fabricated an electricity bill", "denied April food data that has 43 rows") is a stronger interview story than any clean demo — "I caught my RAG system lying about money and redesigned the query path so it *can't*". Keep the screenshots for the STAR story + blog post.
- **Board hygiene beats status headers.** PART 1's plan said Done for two days while the BOARD said To Do — the single source of truth for "what's shipped" drifted. Close the board row the same day the plan flips to Done.

**Remaining for next session:**
- PART 2 STEP 0 — reproduce and pin the failure (SQL ground truth + the two failing curl calls) before touching code
- PART 2 STEP 1–2 — read the routing material, build `query_planner.py`

**Streak: 1 day**

### 2026-07-14 — Day 48

**Session: PART 2 live-verified in production use; real conversation-memory gap found and fed into Chapter 8**

- Live-tested the shipped chat (`/ask`) with two explicit-month questions — "hitung total pengeluaran makanan pada maret 2025" and "berapa gaji yg saya terima bulan maret 2025" — both returned figures matching the source spreadsheet exactly (Rp 3,711,560 / 45 txns and Rp 124,588,816 / 2 txns). This is the first live confirmation that PF-AI005 PART 2's SQL-routed aggregation works correctly outside of unit tests.
- **Real gap found in the same session:** a same-conversation follow-up — "berapa gaji yg saya terima bulan itu" ("that month") — silently summed *all-time* salary (Rp 1,524,580,890 / 32 txns) instead of resolving "bulan itu" back to Maret 2025. Root cause: `/ask` is stateless per call; the planner has no prior-turn context to resolve the pronoun against, so the date filter was silently dropped rather than erroring.
- Logged this as a concrete "real example" section in [PF-AI008-langgraph-financial-advisor.md](../../plans/done/learning/PF-AI008-langgraph-financial-advisor.md) (Chapter 8) — the exact transcript, root cause, and why it's specifically a Chapter 8 (conversation memory / `AdvisorState` + `MemorySaver`) problem and not a PART 2 patch.
- Attempted to close PART 2's remaining pending item (live numeric-accuracy eval, ≥9/10 target) — found and fixed a real bug in the harness itself: `eval_numeric_accuracy.py` crashed with `UnicodeEncodeError` on Windows (cp1252 console can't render the `✓`/`✗` markers) — fixed with `sys.stdout.reconfigure(encoding="utf-8")`.
- Re-ran and hit Gemini free-tier limits twice: first the 5 req/min cap (added a 60s inter-question throttle), then the **20 req/day** cap — already exhausted from live chat testing + the failed attempts. This is a genuine daily quota wall, not a bug; the eval could not be completed with Gemini today.
- Tried falling back to Anthropic (`AI_PROVIDER=anthropic`) — caught before spending anything: `ANTHROPIC_API_KEY` was commented out in `.env` (never actually set), so there was no credit to fall back on. Stopped the background run at the very first sleep, before any API call fired.
- Documented every config key's valid options as inline `# options: a | b` comments across [.env](../../services/ai-service/.env) and [.env.example](../../services/ai-service/.env.example) — a quick-reference guide covering `AI_PROVIDER`, `AI_MODEL` (per-provider, with $/1M pricing), `EMBEDDING_PROVIDER`/`EMBEDDING_MODEL`, `LOG_LEVEL`, `DATABASE_URL`, and the Langfuse host options. Also flagged explicitly that `OPENAI_API_KEY` in this service is embeddings-only — there is no OpenAI chat/completions provider wired in, so an OpenAI subscription cannot substitute for Gemini/Anthropic on `/ask`.
- Bundled in a real, unrelated bug fix found in the working tree: `JourneyAdvisorClient.cs` didn't handle Pydantic serializing `Decimal` fields as JSON strings — added `JsonNumberHandling.AllowReadingFromString` + 2 regression tests (`JourneyAdvisorClientTests.cs`); switched `Quest.estimated_score_gain` from `Decimal` to `float` on the Python side so it serializes as a JSON number in the first place.
- Committed and pushed: `d03fca99` — "PF-132: fix quest score-gain JSON serialization; harden numeric-accuracy eval".

**Chapter 5 (PF-AI005 PART 2) checklist progress:**
- [x] Live functional proof of SQL-routed aggregation accuracy (explicit-month queries) ← new this session, informal but real
- [x] Fixed `eval_numeric_accuracy.py` Windows encoding crash ← blocker resolved
- [ ] Formal numeric exact-match run (≥9/10 target) ← still blocked: Gemini daily quota exhausted, Anthropic key not actually set
- [ ] Fill real numbers into `ai-observability-metrics.md`, confirm Langfuse 2-GENERATION trace, re-run `eval_faithfulness.py` ← unchanged from Day 42, still pending

**Retros (blockers & surprises):**
- **Two consecutive false starts on "just use another provider," both caught before cost was incurred.** First assumed Anthropic credit existed because the env var line existed — it didn't (line was commented out, THINK-04 discipline: verify before acting, don't infer from a key's *presence* that it's *active*). Second: OpenAI credits can't substitute either — this service has no OpenAI LLM/chat provider, only OpenAI embeddings. Neither mistake cost anything; both were caught by checking before running, not after.
- **The live "bulan itu" bug is a stronger teaching example than a synthetic one** — it happened organically while sanity-checking PART 2, in Indonesian, on real screenshotted data, and maps precisely onto Chapter 8's `add_messages`/`MemorySaver` concepts already drafted. No fabricated scenario needed.
- **Logging debt pattern recurred** — the PF-132 fix + PART 2 shipping actually happened 2026-07-09/10 per the commit trail, but wasn't logged until today. Same lesson as the Day-37 retro: log same-day even a one-line stub.

**Interview-ready answer (new):** "I live-tested my own RAG chat after shipping the SQL-routing fix and it nailed two explicit-month totals exactly — but a same-session follow-up using a pronoun ('that month') silently summed all-time data instead, because the planner is stateless per call. I turned that into the concrete motivating example for the next chapter: a LangGraph agent with checkpointed conversation state, so pronoun/reference resolution has something to resolve against."

**Remaining for next session:**
- Get a real path to the numeric-accuracy eval: wait for Gemini's daily quota reset, or set a genuinely funded `ANTHROPIC_API_KEY`/enable Gemini paid tier — then run `eval_numeric_accuracy.py` to completion
- Fill the real numbers into `ai-observability-metrics.md`, confirm Langfuse's 2-GENERATION-per-trace, re-run `eval_faithfulness.py`
- Update `PF-AI005-PART2-answer-accuracy-todo.md` checkboxes (STEP 0 baseline, STEP 7, STEP 8) once the above lands
- Start Chapter 8 (LangGraph) proper — the "bulan itu" example is now pre-loaded as the motivating case

**Streak: 1 day** (gap 2026-07-09 → 2026-07-13 unlogged; PF-132/PART 2 shipping work during that window logged retroactively above)

### 2026-07-14 — Day 48 (continued)

**Session: Chapter 8 sequencing correction; PART 2 eval retry confirmed the quota wall; deferred, moving to Chapter 6**

- Caught a sequencing error before it cost a session: this morning's "start Chapter 8 next" note skipped over [PF-AI008](../../plans/done/learning/PF-AI008-langgraph-financial-advisor.md)'s own STEP 0 — an explicit prerequisite gate on Chapter 7 (smolagents) being complete. Chapter 7 hasn't been started (every box in its checklist above is still unchecked). Verified [PF-AI006](../../plans/done/learning/PF-AI006-advanced-rag-patterns-todo.md) (Chapter 6) is genuinely unblocked instead — its own gate only needs Chapter 4's numbers committed, which they have been since Day 37.
- Started Docker Desktop + local Supabase (both were down) and retried `eval_numeric_accuracy.py` live against Gemini. Failed again on question 1 (the narration call, after the query-planner call already succeeded) with `429 RESOURCE_EXHAUSTED` — `GenerateRequestsPerDayPerProjectPerModel-FreeTier`, 20/day on `gemini-2.5-flash`. Confirmed this is a fixed daily reset, not rolling from last use — a same-day retry was never going to work. Stopped after one failure instead of spending more of tomorrow's budget chasing it.
- **Decision:** deferring the formal numeric-accuracy eval and the rest of STEP 8 (Langfuse trace confirmation, faithfulness re-run, metrics doc fill-in) until subscribing to a paid tier (Gemini paid, or a funded `ANTHROPIC_API_KEY`). Noted on the plan file and BOARD.md so it doesn't read as an infra blocker anymore. Moving on to Chapter 6 in the meantime instead of waiting on it.
- Local Supabase + Docker left running — useful for Chapter 6 STEP 2's migration.

**Chapter 5 (PF-AI005 PART 2) checklist:** unchanged from this morning — 5/7 acceptance criteria done; the remaining 2 are now explicitly parked on a paid-tier subscription rather than "next session."

**Retros (blockers & surprises):**
- **Same Gemini daily-quota wall, third confirmation (Day 42, this morning, this retry).** Not a new bug — the actionable lesson is the pattern itself: a free-tier daily cap on a fixed clock, not a per-use rolling window. Made the deferral decision explicit this time instead of quietly re-attempting next session.

**Remaining for next session:**
- Chapter 6 (PF-AI006): STEP 0 gate check (already verified satisfied) → STEP 1 theory anchor → STEP 2 Supabase migration
- PART 2 close-out — parked until a paid-tier model subscription is active

**Streak: 1 day**

### 2026-07-30 — Day 65

**Session: Chapter 7 (PF-AI007) plan hardened before writing any implementation code; diagram engine gained a computed layered layout**

- Reviewed and substantially revised the PF-AI007 (smolagents tool-calling `CategorizerAgent`) plan before touching `app/agents/`:
  - Added **STEP 1b** — verify the installed smolagents API surface (constructor kwargs for the system prompt, whether `smolagents.monitoring.instrument_smolagents` is importable, where the step log lives) before writing agent code. Flagged explicitly that `additional_args=` looks like the kwarg for a strategy/system prompt and isn't — it injects task *variables*; passing the strategy there would make the agent silently ignore tool-ordering instructions with no error raised.
  - Added **STEP 1c** — `SearchResult` (models.py) has no `category` field today, so `find_similar_transactions` could only ever report "unknown" for historical categories. Spec'd adding `category: str | None` and selecting `t.category` in both `_search_vector()` and `_fetch_results_by_ids()` in retriever.py (missing the second path was called out explicitly — hybrid/BM25 search would silently keep returning `None`).
  - Reworked the `find_similar_transactions` tool spec from a self-HTTP call to `localhost:8000/search` into an in-process `RetrievalService` call — no self-HTTP round trip — with the tool degrading to a plain string on failure instead of raising into the agent loop.
  - `list_all_categories` now specified to snapshot live vocabulary from `app.state.categories` at startup, hardcoded list kept only as an empty-DB fallback.
  - Tightened acceptance criteria: `tool_calls_count` must be derived from the agent's own step log (never hardcoded); the 5-transaction smoke test now requires an exact category match per row instead of "non-null".
  - None of this is implemented yet — STEP 1b/1c and everything from STEP 2 onward in the plan's own checklist are still unchecked.
- Built `docs/mentor/resources/production-llm-topics-diagram.html` and used it to push two reusable upgrades into the tech-write skill's diagram engine:
  - A computed layered layout (longest-path column assignment + single-pass barycenter row placement) for diagrams whose node set grows over time (roadmaps, curricula) — replaces hand-tuned fixed coordinates, verified via a Node.js simulation for zero node overlaps and zero backward edges.
  - Dragged node positions now persist across a reload via `localStorage`.
  - Fixed a real light/dark theme bug in the diagram template: `color` was declared only on `html, body`, so any descendant without its own explicit `color` inherited the dark-theme value even after switching to light. Fixed by re-declaring `color: var(--text)` on `#app` itself.
- Added `docs/mentor/resources/diagram-pf-ai007-agent-loop.html` (the agent tool-calling loop for Chapter 7) and relocated `diagram-pf-ai006-rag-patterns.html` from `docs/architecture/` into the learning-plans folder — it documents a learning chapter, not shipped architecture.
- Unrelated same-day work happened on the Trading Desk feature (PF-136, mandate presets) — out of scope for this log, noted only so the working tree's other uncommitted files aren't mistaken for pivot work.

**Chapter 7 (PF-AI007) checklist progress:**
- [ ] STEP 0 — Learn: the agent mental model (theory anchor)
- [ ] STEP 1 — Install smolagents + litellm
- [ ] STEP 1b — Verify the smolagents API surface ← spec'd this session, not yet run
- [ ] STEP 1c — Add `category` to `SearchResult` ← spec'd this session, not yet implemented
- [ ] STEP 2 onward — package structure, agent, tools, endpoint, tracing, smoke test, unit tests

**Retros (blockers & surprises):**
- **Two real gaps caught by reasoning through STEP 3 before writing code, not by debugging after.** `SearchResult` missing `category` would have made Tool 2 permanently useless (always "unknown"); `additional_args=` silently not being the system-prompt kwarg would have produced a mis-ordered agent with no error. Both are cheaper to fix in the plan than in a debugging session.
- **Logging gap:** no entry since Day 59 (2026-07-24) — 6 days of plan/tooling work went unlogged until now, same recurring pattern noted on Day 37 and Day 48. Log same-day even a one-line stub next time.

**Remaining for next session:**
- Run STEP 1b's verification script against the actually-installed smolagents version and record the three answers here
- Implement STEP 1c (`category` field) and confirm `test_retriever.py` / `test_hybrid_search.py` still pass
- Then proceed to STEP 2 (package structure) → STEP 3 (`CategorizerAgent`)

**Streak: 1 day** (gap 2026-07-25 → 2026-07-29 unlogged)

### 2026-07-24 — Day 59

**Session: Chapter 6 (PF-AI006) closed — hybrid search measured live and LOST to pure vector; default kept at `vector`** *(logged retroactively 2026-07-26)*

- Cleared the Day-? infra gap from the prior PF-AI006 pass: started Docker Desktop + local Supabase, applied `20260724000001_hybrid_search.sql` via `supabase db push`, and verified live via asyncpg that `description_tsv` (tsvector generated column) + `idx_transactions_description_tsv` (GIN) exist on `transactions`, with 4,467 transactions / 4,467 embeddings intact.
- Ran `PYTHONPATH=. python evals/eval_retrieval.py --all` against real data across all 5 variants. Result table (MRR@5 / P@5 / p50): **vector 0.771 / 0.533 / 726ms**, hybrid 0.750 / 0.467 / 689ms, vector+rerank 0.625 / 0.467 / 705ms, hybrid+rerank 0.558 / 0.483 / 746ms, bm25 0.433 / 0.333 / 137ms.
- **The chapter's assumption was falsified: hybrid (BM25 + RRF) underperforms pure vector on this corpus.** Diagnosed the mechanism from the per-query breakdown: the stored embedding text is `description | remarks | category | wallet`, so the `Electricity`/`Listrik` category tag already gives the embedding the exact-keyword signal BM25 was supposed to add — `tagihan listrik PLN` already scores P@5=1.00 on vector alone. RRF then *displaces* correct vector hits with BM25's noisier candidates on queries where BM25 has nothing real to contribute (`makan siang di kantor` dropped MRR 0.25 → 0.00; no keyword overlap with `WARUNG`/`RESTO`).
- **Reverted the earlier assumption-based wiring rather than shipping it:** `SearchRequest.search_mode` default returned to `"vector"`, and the `/ask` lookup path (`answerer.py`, `main.py::/ask/stream`) no longer forces `search_mode="hybrid"`. `bm25`/`hybrid` stay implemented and selectable — they're the right tool for a corpus where descriptions are the only signal, i.e. PART2's `statement_chunks`.
- **Real bug found only by the live run:** the first benchmark scored `bm25` at a flat 0.000 on every query. Cause was `plainto_tsquery`, which ANDs every query word — a 5-word natural-language question can never match a 2–4 word bank description in full. Fixed with `_to_or_tsquery()` in `retriever.py` (OR-join tokens, then `to_tsquery`); `ts_rank` still weights rows with more matched terms higher, which approximates real BM25 instead of a boolean AND filter. 3 new unit tests for the tokenizer.
- Wrote up the finding in [advanced-rag-notes.md](topics/advanced-rag-notes.md) and filled the real numbers into [ai-observability-metrics.md](../operations/ai-observability-metrics.md) (replacing the "pending" table). Updated [PF-AI006](../../plans/done/learning/PF-AI006-advanced-rag-patterns-todo.md) — STEP 2, 6, 7, 9 flipped from `[!]` to `[x]` with live verification notes; status header now Done (hybrid-search scope).
- Full suite: **127 passed, 1 pre-existing unrelated failure** (`test_is_pii_keyword[REK123456-True]` in `test_merchant_suggester.py`, untouched by this ticket). Changes left uncommitted for review.

**Chapter 6 checklist progress:**
- [x] Hybrid search (pgvector + tsvector BM25 via RRF) implemented and live-benchmarked
- [x] Eval harness — MRR lift measured per variant, winner picked on numbers (`vector`)
- [ ] Sentence-window retrieval ← deferred to PF-AI006-PART2
- [ ] Auto-merging retrieval ← deferred to PF-AI006-PART2

**Retros (blockers & surprises):**
- **A negative result caught before it shipped.** The prior pass had already flipped the production default to `hybrid` on qualitative reasoning alone (the Chapter-3 PLN miss) because Docker was down and the eval couldn't run. Running it reversed the decision. Lesson: an unmeasured default is a hypothesis in production — if the eval can't run, don't flip the switch and write the justification anyway.
- **Mocked tests pass, real pipeline reveals the bug — third occurrence on record** (after the citation-marker/id mixup and the asyncpg date-binding bug). `test_hybrid_search.py` asserted SQL *shape* and was green while `bm25` returned zero rows for every real query. Shape assertions can't test match behavior; only real data can.
- **Interview-ready answer (new):** "I implemented hybrid BM25+vector search with RRF expecting an easy win on term-heavy Indonesian bank descriptions, benchmarked it against an eval set with adversarial queries built to expose complementarity, and measured the opposite — MRR@5 0.750 vs 0.771 for pure vector. The per-query breakdown showed why: my embedding text already concatenates the category tag, so BM25's exact-keyword contribution was redundant, and RRF's merge displaced vector hits that were already correct. I kept both modes selectable and left the default on vector. Adding a technique because the literature endorses it isn't the same as measuring whether your data needs it."

**Remaining for next session:**
- Commit the PF-AI006 working tree (10 files: retriever/models/answerer/main + tests + 3 docs + plan)
- Chapter 7 (PF-AI007 — smolagents Transaction Categorizer) is the next unblocked chapter; it also gates PF-AI008 (LangGraph), where the "bulan itu" conversation-memory bug is already pre-loaded as the motivating case
- Still parked on a paid model tier: PF-AI005-PART2's numeric-accuracy eval + STEP 8 metrics

**Streak: 1 day** (gap 2026-07-15 → 2026-07-23 unlogged; 2026-07-24 work logged 2026-07-26)

### 2026-08-05 — Day 71

**Session: Chapter 7 (PF-AI007) shipped — CategorizerAgent live-verified end-to-end, Gemini daily quota capped the smoke test at 1/5**

**Active-retrieval answers (STEP 0, written before touching code):**
- **ReAct** = Reason + Act. Each loop iteration: *Observe* the current state (the task plus every prior tool's output), *Reason* about what evidence is still missing, *Act* by calling exactly one tool, then the tool's result is fed back in as the next Observe. The loop repeats until the model has enough evidence to answer or `max_steps` is spent — it does not fan out to all tools at once and it does not pre-commit to a fixed call order; the LLM re-decides after every observation.
- `ToolCallingAgent` forces the model to emit a structured JSON tool call (name + typed args) chosen from a declared list — nothing else is executable. `CodeAgent` lets the model write and run arbitrary Python to call tools, which is strictly more capable but means a prompt-injected transaction description could produce a call like `os.system(...)` and have it actually execute on the server. In a web service accepting untrusted bank-statement text, that is not a hypothetical — `ToolCallingAgent` closes the class of vulnerability entirely rather than trying to sandbox it.
- A tool's docstring is the *only* thing the LLM sees when deciding whether and when to call it — the function body is invisible to the model, it only ever sees the declared signature and docstring text turned into a schema. That means docstring wording is a planning instruction, not documentation: "Use this tool FIRST" measurably changes call order, and an ambiguous docstring produces an ambiguous (and silently wrong) call order with no error raised anywhere.
- The loop repeats instead of stopping after one tool call because a single call is often inconclusive — `search_category_rules` returning "No rules matched." is itself a valid, uninformative observation, and the model needs to see that before deciding to try `find_similar_transactions` next. A single request/response round trip cannot branch on what it just learned; only a loop can.

**Build (STEP 1 → STEP 9 of the plan, in order):**
- Installed `smolagents[litellm]>=1.9` + `litellm>=1.50` → resolved to **smolagents 1.26.0**, much newer than the plan's ~1.9 baseline. STEP 1b's version-surface check (mandatory per the plan, not skipped) found two real divergences before any agent code was written: (1) `smolagents.monitoring.instrument_smolagents` does **not exist** in 1.26.0 — grepped the installed package source directly, confirmed absent, not just misnamed; (2) `instructions=`/`max_steps=`/`verbosity_level=` on `ToolCallingAgent.__init__` all work (inherited via `**kwargs` from `MultiStepAgent.__init__`), and `agent.memory.steps` is a real, populated list post-run — both confirmed against a live constructed instance, not just the signature.
- **Tracing fallback, not the plan's one-liner:** since `instrument_smolagents()` doesn't exist on this version, wired Langfuse manually — `langfuse.start_as_current_observation(as_type="agent", ...)` around `CategorizerAgent.categorize()`, and `as_type="tool"` inside each of the 3 tool bodies (`category_rules.py`, `similarity.py`, `categories.py`). Verified via Langfuse's public API (`GET /api/public/traces/{id}`) against a real run: `POST /categorize-agent` → `categorizer_agent_run` (AGENT) → 3 child TOOL spans (`search_category_rules`, `find_similar_transactions`, `list_all_categories`), correctly nested by parent id. This only works because `asyncio.to_thread` copies the current `contextvars.Context` into the worker thread — confirmed that's what makes OTel's context-based span nesting survive the sync/async boundary here.
- STEP 1c: added `category: str | None` to `SearchResult`, selected `t.category` in **both** `_search_vector()` and `_fetch_results_by_ids()` in `retriever.py` (missing the second path would leave hybrid/BM25 search silently returning `None` categories forever). This broke the existing mocked-row fixtures in `test_retriever.py`/`test_hybrid_search.py` (`row["category"]` on a dict-backed `MagicMock.__getitem__` with no `"category"` key raises `KeyError`) — added the key to both `_make_mock_row()` helpers rather than leaving it as a silent regression; all 20 pre-existing tests plus the new field still pass.
- Built the 3 tools (`category_rules.py`, `similarity.py`, `categories.py`) and `CategorizerAgent` per the plan's design (3 tools, `max_steps=3`, LiteLLM provider). Passed `api_key=settings.gemini_api_key` explicitly into `LiteLLMModel` rather than relying on ambient env vars — pydantic-settings reads `.env` into `Settings`, it does not export those values into `os.environ`, so LiteLLM would otherwise find no key at all.
- Wired `POST /categorize-agent` in `main.py`: `_load_rules()` (mirrors `_load_categories()`, same fail-open posture), agent constructed in `lifespan()` after `app.state.retriever`/`app.state.categories` exist, `asyncio.to_thread` around the sync `agent.run()`, 502 on any exception per the service's error contract.
- 5 unit tests (`test_categorizer_agent.py`) — `ToolCallingAgent`/`LiteLLMModel` mocked at the class level, no real LLM calls, `tool_calls_count` asserted against a real `memory.steps` list (not just "any int"). All pass.
- Full suite: **138 passed, 1 pre-existing unrelated failure** (`test_is_pii_keyword[REK123456-True]`, same one logged 2026-07-24 and untouched here).

**Live smoke test (STEP 7) — real infra wall, not a code defect:**
- Local dev DB turned out much thinner than the plan assumed: **5** `category_rules` rows (not 106) and only **5** distinct transaction categories (`Bill`, `Emergency Fund`, `Food & Drinks`, `Loan`, `Salary`) — and `transaction_embeddings` was **empty** (0 rows; a prior `supabase db reset` had wiped the PF-AI003 backfill). Ran `backfill_embeddings.py --yes` first (24 transactions, OpenAI `text-embedding-3-small`, cheap) so `find_similar_transactions` had real vectors to search — otherwise Tool 2 is dead weight by construction, exactly the failure mode the plan's own STEP 1c section warns about. Rewrote the 5 smoke-test fixtures in `scripts/test_agent.py` around the DB's *actual* vocabulary instead of the plan's placeholder Starbucks/Tokopedia/Grab examples, which don't exist in this dataset — the plan's own script comment says to do exactly this ("check GET /search results or the DB").
- Transaction 1 (`"Monthly salary payment"`) ran clean end-to-end: `search_category_rules("salary")` → "No rules matched." → `find_similar_transactions` → 3 real "Salary"-category matches from the backfilled embeddings (similarity 0.62) → `list_all_categories` → final answer `CATEGORY: Salary`, exact match to expected. This is the textbook rules-miss → history-saves-it path the plan's own GJ*GRAB walkthrough describes, reproduced for real.
- Transaction 2 hit `429 RESOURCE_EXHAUSTED` mid-loop (3 tool calls succeeded, the 4th call — final-answer synthesis — got rate-limited). First failure was the 5-req/minute free-tier cap (a single agent run alone burns ~4 completions in under 10s, so back-to-back transactions trip it even though each run alone is under the limit) — added 65s inter-transaction pacing to the smoke-test script and retried. Second attempt failed on the **daily** cap instead: `GenerateRequestsPerDayPerProjectPerModel-FreeTier`, limit 20/day, already exhausted. `ANTHROPIC_API_KEY` remains unset (confirmed via `.env`, same finding as Day 48) so there is no funded fallback provider today.
- **This is the third distinct confirmation of the same Gemini free-tier daily-quota wall** (Day 42, Day 48, now Day 71) — fixed daily reset, not something a same-day retry or clever pacing can work around. Did not keep retrying and burn tomorrow's quota chasing a 5/5 that can't complete today.
- **What the partial run actually proves:** the endpoint, the ReAct loop, both retriever integration points, and the Langfuse trace tree are all confirmed correct with a real (not mocked) execution — the blocker is purely the external quota, not the implementation. `tool_calls_count` on the successful run was `5` (not 3 or 4) — `len(agent.memory.steps)` counts memory steps, not raw LLM completions 1:1; recorded as observed rather than assumed.

**Chapter 7 (PF-AI007) checklist progress:**
- [x] STEP 0 — active-retrieval answers written above
- [x] STEP 1, 1b, 1c — installed, API surface verified, `SearchResult.category` added + both retriever paths + regression-tested
- [x] STEP 2-6 — 3 tools, `CategorizerAgent`, Langfuse tracing (manual fallback), endpoint, unit tests — all shipped and passing
- [!] STEP 7 — 1/5 exact-match confirmed live (not 5/5); Langfuse tool-call child spans confirmed live; remaining 4 transactions deferred until Gemini quota resets or a paid tier/funded Anthropic key exists
- [ ] STEP 8 — stretch DeepLearning.AI course, explicitly optional, not attempted this session
- [x] STEP 9 — full suite green modulo the pre-existing unrelated failure

**Interview-ready answer (new):** "I built a transaction categorizer agent with smolagents' ToolCallingAgent — 3 tools (rule search, pgvector similarity, category vocabulary), max 3 ReAct steps, traced to Langfuse. The library had moved past what the plan assumed — smolagents 1.26 dropped the built-in OTel hook I was expecting — so I wired the trace manually: an agent-level span wrapping the run, tool-level spans inside each tool body, nested via OpenTelemetry's context propagation across the asyncio.to_thread boundary. I verified the actual trace tree via Langfuse's API before trusting it: parent span, three child tool spans, correctly nested. Getting to a clean smoke-test run also meant re-grounding the test fixtures in what the dev database actually contained — 5 real categories, not the larger vocabulary the plan assumed — and backfilling embeddings that had been wiped by an earlier DB reset. The run that did complete took the textbook path: rules missed, similarity search found 3 real historical matches, and the agent answered correctly with the evidence trail to prove it."

**Remaining for next session:**
- Once Gemini's daily quota resets (or a paid tier / funded Anthropic key exists): re-run `scripts/test_agent.py` for the remaining 4/5 transactions, confirm 5/5, record real per-transaction latency numbers
- STEP 8 stretch course, if time allows — does not block chapter close-out
- Chapter 8 (PF-AI008 — LangGraph) is next once Chapter 7's smoke test closes out; the "bulan itu" conversation-memory case from Day 48 is already pre-loaded as its motivating example

**Streak: 1 day** (gap 2026-07-25 → 2026-08-04 unlogged)

### 2026-08-08 — Day 74

**Session: Smoke-test continuation surfaces a prose-parsing bug in CategorizerAgent — fixed with a vocabulary-checked fallback**

- Resumed STEP 7 smoke testing now that Gemini's daily quota had reset since the Day 71 block, and hit a different failure mode than a clean 5/5: 3 of 5 transactions answered in prose (e.g. `"...should be categorized as **Bill**...."`) instead of the system prompt's demanded `CATEGORY: <name>` line, so `_parse_result`'s line-exact `KEY: value` matching silently defaulted them to `"Other"` with no way to tell a genuine low-confidence answer from a format miss.
- Added `get_categories()` to [categories.py](../../services/ai-service/app/agents/tools/categories.py) and a `_scan_prose_for_category()` fallback in [categorizer_agent.py](../../services/ai-service/app/agents/categorizer_agent.py): checks the "categorized as **Name**" phrase against every known category (longest name first, so a multi-word name like "Food & Drinks" can't get truncated on its own internal space), then cross-checks bolded spans, then a last-resort whole-text scan — each tier only matches against the *actual loaded vocabulary*, so a random bolded word can't be mistaken for a category.
- Also fixed `_parse_result` to strip a leading run of `*` from parsed keys, since some prose responses bold the label itself (`**CATEGORY:** Bill`).
- Added 4 new tests to [test_categorizer_agent.py](../../services/ai-service/tests/test_categorizer_agent.py): prose-only category extraction, a multi-word category name, a category name that coincidentally appears inside the transaction description itself (must not false-match), and an unrelated bolded word being correctly rejected. Added an `autouse` fixture to reset the module-level `_CATEGORIES` list between tests, since the prose-scan fallback reads shared state that earlier tests (or the real app lifespan) could otherwise leak.

**Chapter 7 (PF-AI007) checklist progress:**
- [x] Prose-parsing fallback for `_parse_result` — fixes a real bug surfaced during the live smoke test, not a hypothetical
- [ ] STEP 7 — 5-transaction smoke test still not confirmed 5/5 with this fix in place; no re-run executed this session. The plan file's status header ("1/5, blocked on Gemini quota") was **not** updated — that quota wall is a separate issue from this parsing bug and may or may not still apply

**Retros (blockers & surprises):**
- **Prose-only answers silently defaulting to "Other":** the agent's final synthesis sometimes ignores the system prompt's exact-format instruction under real (non-mocked) generation, and the existing unit tests — built against hand-written mock outputs that always followed the format — never exercised this path. → **Fix:** added a vocabulary-checked prose-scan fallback plus 4 tests reproducing the real live-observed prose strings, so this failure mode is now covered by both code and tests.

**Remaining for tomorrow:**
- Re-run `scripts/test_agent.py` for all 5 transactions with the prose-scan fix in place; confirm whether it's now a clean 5/5 or the Gemini daily-quota wall from Day 71 still applies
- Reconcile the plan file's STEP 7 status header and acceptance-criteria note once a real re-run result exists
- Chapter 8 (PF-AI008 — LangGraph) remains next once Chapter 7's smoke test formally closes

**Streak: 1 day** (gap 2026-08-06 → 2026-08-07 unlogged)

### 2026-08-09 — Day 75

**Session: Walked the PF-AI007 ReAct trace table — clarified per-tool data sourcing, documented it in the plan**

- Answered a question about the PF-AI007 walkthrough table (Step / Observe / Reason / Act / Result): for each of the 3 agent tools, does it actually hit a live DB, an LLM, or something else? Traced it in the real code instead of guessing.
- Confirmed `search_category_rules` (Step 1) and `list_all_categories` (Step 3) both read **in-memory snapshots** — `_CATEGORY_RULES` and `_CATEGORIES`, populated once from Postgres (`SELECT keyword, category FROM category_rules`, and the categories vocabulary) during FastAPI's `lifespan()` startup, never re-queried per request. `find_similar_transactions` (Step 2) is the one live call — it hits `app.state.retriever`, the same pgvector-backed retriever `/search` uses, so newly-ingested transactions are searchable immediately, unlike the other two which only refresh on service restart.
- Added a **Data source** column to the walkthrough table in [PF-AI007-tool-calling-agents-smolagents-todo.md](../../plans/done/learning/PF-AI007-tool-calling-agents-smolagents-todo.md), documenting this snapshot-vs-live distinction per step with file/line links — the tradeoff (a new category rule needs a service restart to take effect; similarity search doesn't) is now explicit instead of implicit.
- Noted in passing, not fixed: `docs/architecture/diagram-pf-ai007-agent-loop.html` and `docs/mentor/resources/diagram-pf-ai007-agent-loop.html` are both currently tracked in git with the same content — the `docs/architecture/` copy was deleted from the working tree but never staged, so it still shows as a pending deletion. Flagged for cleanup, not touched this session.

**Chapter 7 (PF-AI007) checklist progress:**
- [x] Plan file's example walkthrough table now documents each tool's actual data source (snapshot vs. live), closing a documentation gap the original table left implicit

**Retros (blockers & surprises):**
- None — clean session, doc clarification only, no code changed.

**Remaining for tomorrow:**
- STEP 7 re-run from the 2026-08-08 entry is still outstanding
- Reconcile the two `diagram-pf-ai007-agent-loop.html` copies (pick one location, remove the other) next time this plan file is touched

**Streak: 2 days**

### 2026-08-10 — Day 76 *(logged retroactively 2026-08-12 — see Day 78 note)*

**Session: Off-curriculum UX polish + PF-139 planning (create-diagram skill extracted, status page + chat empty-state)**

- Extracted `create-diagram` as its own skill, delegated from `tech-write` (commit `5afd6fc3`) — formalizes the diagram-engine upgrades built ad hoc during Chapter 7 (Day 65: computed layered layout, drag-position persistence, the light/dark `color`-inheritance fix) into a reusable, named tool instead of leaving them buried inside `tech-write`.
- Wired Status page rows to open the real service URL (Supabase Studio, FastAPI docs, Grafana) when known, and gave the chat's empty state 3 random example questions instead of a blank slate (commit `e84b734a`).
- Authored the PF-139 plan ([PF-139-contextual-chat-followup-suggestions-todo.md](../../plans/in-progress/PF-139-contextual-chat-followup-suggestions-todo.md)) and logged it on `BOARD.md` in the same commit. Acceptance criteria drafted; no build steps executed yet.

**Chapter 7 (PF-AI007) checklist progress:** unchanged — the Day-75 outstanding item (re-run `scripts/test_agent.py` for all 5 transactions with the prose-scan fix) was not touched this session.

**Retros (blockers & surprises):**
- **Logging debt again — fourth occurrence on record** (after Day 37, Day 48, Day 65). Real work happened this date but wasn't written to `progress.md` until Day 78 (2026-08-12), reconstructed from `git log`. The lesson has been logged three times already and keeps recurring — worth treating as a standing habit gap, not a one-off.
- None of this session's work advanced a chapter checklist item — it was UX polish plus planning for a feature outside the 12-chapter curriculum.

**Remaining for tomorrow (as of this date):**
- Chapter 7 STEP 7 re-run is still the actual blocking item for Chapter 7 close-out and Chapter 8 start
- PF-139 build (STEPs 1–9) not yet started

**Streak: 1 day** (gap in logging 2026-08-10 → 2026-08-11; this entry reconstructed from commit history on 2026-08-12)

### 2026-08-12 — Day 78

**Session: PF-139 shipped end-to-end; certification learning paths authored; two new curriculum chapters drafted (security/governance, deployment/LLMOps) — still off the Chapter 7/8 critical path**

- Shipped PF-139 (contextual chat follow-up suggestions) fully: `FollowUpSuggester` service (Gemini, temperature 0) generating 3 self-contained follow-up chips after each answer streams; `POST /ask/followups` endpoint; frontend fires the call after SSE `done`, aborts stale requests when a new question is in flight, falls back to static example chips on any provider failure/timeout/unconfident answer. Live-verified against the running service (a real Gemini call), not just unit-mocked. Deviation logged: `MAX_OUTPUT_TOKENS` raised 200→2048 after live testing showed `gemini-2.5-flash`'s thinking pass exhausted the smaller cap before producing visible JSON — matches `journey_advisor.py`'s existing cap for the same model. 8 new unit tests pass. Committed `8d207b05`, pushed.
- Researched and authored two certification learning-path docs — [cert-path-databricks-genai.md](cert-path-databricks-genai.md) and [cert-path-gcp-pmle.md](cert-path-gcp-pmle.md) — with real exam domain weights, a gap analysis mapped against shipped PF-AI tickets (PF-009/PF-011 structured output, PF-AI001–010 RAG/agents/eval work), and phased study plans. This is genuinely **Chapter 13 scope** ("Study + pass Databricks GenAI Engineer Associate OR Azure AI-102") done ahead of sequence — Chapters 8 and 9 haven't started yet. Committed `353a6356`, pushed.
- Drafted two new learning plans extending the curriculum: [PF-AI009-ai-security-governance-todo.md](../../plans/done/learning/PF-AI009-ai-security-governance-todo.md) (prompt injection, PII, secrets, guardrails) and [PF-AI012-deployment-llmops-todo.md](../../plans/backlog/learning/PF-AI012-deployment-llmops-todo.md) (public URL, CI/CD ship stage, caching, cost story) — both `Status: To Do`, no implementation started. Neither is currently represented in `learning-path.md`'s Chapter 1–15 structure. Committed `159f7196` alongside the PF-AI008 (LangGraph advisor) diagram, pushed.

**Chapter 7 (PF-AI007) checklist progress:** unchanged from Day 75 — `[!] STEP 7` (5-transaction smoke test with the prose-scan fix) is still not re-run. **This is the actual gate on Chapter 7 closing and Chapter 8 starting**, and none of today's three commits touch it.

**Retros (blockers & surprises):**
- **Working ahead on Chapter 13 (certs) while Chapter 7 is still open.** Not a mistake, but worth naming plainly per the "be honest" rule: today's most visible output (cert docs, two new draft chapters) doesn't move the actual next gate. With the 90-day target dated 2026-08-25, the sequencing risk is spending research time on Chapter 13/14-adjacent material while Chapters 7–10 sit unclosed.
- **PF-AI009/PF-AI012 aren't wired into the canonical curriculum doc yet.** They exist as standalone plan files, but `learning-path.md` (this skill's task-level source of truth) still only lists Chapters 1–15. Worth a deliberate decision — fold them in as Chapters 13–14, or keep them as an unscheduled backlog — rather than leaving two `Status: To Do` plans disconnected from the tracked path.
- None — the PF-139 build itself was clean; the only recorded deviation (`MAX_OUTPUT_TOKENS`) was caught and fixed the same session, per the plan file's own note.

**Remaining for next session:**
- **Priority 1, unchanged since Day 75:** re-run `scripts/test_agent.py` for all 5 transactions with the prose-scan fix in place, confirm 5/5, close Chapter 7 STEP 7
- Once Chapter 7 formally closes: Chapter 8 (PF-AI008 — LangGraph) is next; the "bulan itu" conversation-memory case (Day 48) and today's diagram are already pre-loaded
- Decide whether PF-AI009/PF-AI012 get folded into `learning-path.md` as Chapters 13–14, or stay an unscheduled backlog

**Streak: 1 day** (gap in logging 2026-08-10 → 2026-08-11, reconstructed above; 2026-08-12 logged same-day)

### 2026-08-17 — Day 83

**Session: Gap explained — CV refinement + starting job applications; resuming Chapter 7**

- No pivot-curriculum build work 2026-08-13 → 2026-08-16. Time went to refining the CV and starting to send job applications — this maps to Chapter 13 (public presence) and Chapter 15 (active applications) tasks, not off-curriculum drift, done ahead of sequence same as the Day-78 cert docs. Detailed CV/application tracking stays in career-ops (out of scope for this log).
- Resuming the curriculum today, picking up exactly where Day 78 left off.

**Chapter 7 (PF-AI007) checklist status:** unchanged from Day 78 — `[!] STEP 7` (5-transaction smoke test with the prose-scan fix) still not re-run. This remains the actual gate on Chapter 7 closing and Chapter 8 starting.

**Retros (blockers & surprises):**
- None — the gap has a clear, named reason (CV + applications) rather than being unexplained downtime.

**Remaining for next session:**
- Re-run `scripts/test_agent.py` for all 5 transactions, confirm 5/5, close Chapter 7 STEP 7
- Then Chapter 8 (PF-AI008 — LangGraph) is next

### 2026-08-21 — Day 87

**Session: PF-AI008 — LangGraph Financial Health Advisor (code + unit tests; live verification blocked)**

- Built `AdvisorState` TypedDict (`state.py`) — 7 fields, `messages` annotated with the `add_messages` reducer
- Built 4 `@tool` async functions calling the real .NET API (`get_pyramid_scores`, `get_cashflow_summary`, `get_spending_by_category`, `get_investment_summary`) — as `advisor_tools.py`, not the plan's `tools.py` (see Retros)
- Built the `StateGraph` (`financial_advisor.py`): `agent` ⇄ `tools` ReAct loop, `should_continue` conditional routing, `fallback` node for graceful error recovery, `MemorySaver` checkpointer keyed by `thread_id`
- Built `AdvisorService` (`advisor.py`) wrapping the graph, `POST /advisor` wired into `main.py`, `AdvisorRequest`/`AdvisorResponse` models
- Wired the Langfuse `CallbackHandler` into the graph's `ainvoke` config for per-node tracing — from the plan's Notes section; the plan's own Step 6 code block had omitted it despite the Acceptance Criteria requiring visible traces
- Unit tests: 4 tool tests (mocked httpx) + 6 routing tests (pure `should_continue`/`call_fallback` logic, zero LLM calls) — 10/10 green; full existing suite still green except one pre-existing, unrelated failure (`test_is_pii_keyword[REK123456]` in `test_merchant_suggester.py` — confirmed untouched by this session)
- Wrote the 5 eval scenarios (`evals/advisor_scenarios.json`) and the "LangGraph mental model" active-retrieval section in `evals/README.md`
- Updated `docs/operations/ai-observability-metrics.md` — Chapter 8 section, values marked pending rather than fabricated

**Chapter 8 checklist progress:** see updated checklist above — 4/5 done, scenario testing blocked.

**Retros (blockers & surprises):**
- **Proceeded past an open pacing gate:** Day 83's note flagged Chapter 7's STEP 7 (5-transaction smoke test) as still not re-run and called it "the actual gate on Chapter 7 closing and Chapter 8 starting." Today's session was a direct, explicit request to execute the PF-AI008 plan file, so it went ahead rather than redirecting back to Chapter 7 — Chapter 7's actual shipped code (`categorizer_agent.py`, `/categorize-agent`) is present and working, so the *concepts* Chapter 8 depends on are there even though PF-AI007's own smoke-test checkbox is still open. Flagging this rather than quietly treating the gate as cleared.
- **Namespace collision:** the plan's `app/agents/tools.py` would have silently shadowed the existing `app/agents/tools/` package (Chapter 7's smolagents tools — `category_rules.py`, `similarity.py`, `categories.py`), since Python resolves a package before a same-named sibling module on import. → **Fix:** named the new module `advisor_tools.py` instead; all 4 tool functions and their tests otherwise match the plan exactly.
- **Dependency cascade:** `langgraph`'s latest (1.2.7, already sitting in the venv from an earlier session) requires `langchain-core>=1.4.7`. Installing `langchain-anthropic` unbounded pulled that in, broke the pinned `ragas`/`langchain-openai`/`langchain-community` eval stack (same failure class the existing `ragas` pin's own comment already warns about), and bumped the raw `anthropic` SDK 0.95.0→0.125.0. → **Fix:** pinned `langgraph<1.0` (resolved to 0.6.11) and `langchain-anthropic<1.0` (0.3.22), which resolve against the already-installed `langchain-core 0.3.86` untouched; restored `anthropic` to exactly 0.95.0. `pip check` confirms zero new conflicts — the remaining ones (`langchain-classic`, an `instructor` version mismatch, `langchain-openai` vs `openai` 2.x) are pre-existing and unused by any code in this repo.
- **Missing credential:** `ANTHROPIC_API_KEY` is not set in `.env` or the shell (checked both directly). The advisor always uses `ChatAnthropic` regardless of `AI_PROVIDER` (Gemini is this project's default), so the Step 8 live two-turn smoke test and the Step 10 scenario runs could not execute. Everything not requiring a real Claude call — graph compilation, routing logic, tool dispatch shape — is built and green.

**Remaining for tomorrow:**
- Add `ANTHROPIC_API_KEY` to `.env`
- Run the Step 8 two-turn smoke test (`curl` — verify turn 2 shows 0 re-fetches)
- Run the 5 scenarios in `evals/advisor_scenarios.json` against the live service, record pass/fail
- Fill in the real numbers in `docs/operations/ai-observability-metrics.md` Chapter 8 table (currently all "_pending_")
- Re-run Chapter 7's PF-AI007 STEP 7 smoke test to formally close that gate, independent of Chapter 8
- Chapter 8 complete once the above lands

**Streak: 1 day** (gap 2026-08-18 → 2026-08-20 unlogged)

**Streak: 1 day** (reset — gap 2026-08-13 → 2026-08-16)

### 2026-09-15 — PF-AI008 provider-agnostic revision

**Current follow-up to Day 87:** the Anthropic-only credential blocker described above is resolved in code. Advisor now follows shared `AI_PROVIDER` / `AI_MODEL`, defaults to Gemini / `gemini-2.5-flash`, and needs only the selected provider key. Adding/purchasing Anthropic access is no longer the next step. Changing these shared settings also affects existing AI consumers; extraction implementations remain unchanged.

- R1–R3 and R5 implemented: small `BaseChatModel` factory, Gemini/Anthropic adapters, async model invocation with callback propagation, safe fallback and text-block normalization. Graph topology, tools, MemorySaver, financial formulas and API schema preserved.
- Learning limits: 4 model calls per user request, 2048 output tokens/call, 30-second deadline/call, 0 automatic retries. Gemini 2.x has a narrow adapter guard for nested Google SDK retries and blocking quota `retry_after` sleep. No automatic paid-provider fallback.
- Local advisor checks: **41 passed**. Full unit suite: **193 passed, 1 failed** (`test_is_pii_keyword[REK123456-True]`, the previously recorded unchanged merchant-suggester case). Tests use synthetic keys, mocked LLM/SDK/HTTP or in-process ASGI, with tracing exports disabled.
- Full dev install failed while preparing litellm source metadata (Rust/Cargo PATH); editable installation with `--no-deps` succeeded and runtime Gemini metadata is correct. Versions/bounds retained. `pip check` still reports four existing conflicts involving instructor/jiter, langchain-classic/core/text-splitters, and langchain-openai/openai. Full evidence and versions: [original plan](../../plans/done/learning/PF-AI008-langgraph-financial-advisor.md#execution-evidence--2026-09-15-r1r3-r5).
- **R4 and live acceptance pending by explicit user instruction:** 0 Gemini calls, 0 Anthropic calls, no paid judges/eval scripts. Step 8 two-turn smoke, all five Step 10 scenarios, actual token usage/cost/latency, and Langfuse dashboard visibility remain unmeasured. Chapter 7's prior smoke gate is unchanged.
- No commit, push or GitHub mutation. Original plan and local board updated; unrelated working-tree changes preserved.

**Konsep yang dipelajari:** factory memilih implementasi model di satu tempat, lalu graph menggunakan interface pesan dan tool-call yang sama. Ini mirip DI interface di C#. Graph correctness berarti routing, batas panggilan, memory dan penanganan error berjalan sesuai kontrak. Mock membuktikan bagian itu; mock tidak membuktikan Gemini memilih tool yang tepat, memberi saran berkualitas, atau menghindari refetch. Bukti kualitas tersebut tetap membutuhkan eksperimen model asli yang diizinkan, dengan data sintetis/sanitized dan kuota terbatas.

#### Later the same session — user-authorized live Gemini probe

The user then requested a live check. Ran the opt-in `scripts/smoke_advisor_gemini.py --live-gemini`: real service/graph/Gemini 2.5 Flash with synthetic tool HTTP data, local callback evidence, maximum two turns/eight generation attempts, zero retries. Model metadata lookup succeeded; remaining account quota/tier could not be read from it. No billing/provider settings changed.

- Turn 1 succeeded in 11.125s (2 requests): tool `get_pyramid_scores` → model synthesis → response string. L2 score 45% and L1 score 90% matched fixtures. It did not fetch cashflow or supply a concrete IDR action; not a full S1 quality pass.
- Turn 2 failed with `ServiceUnavailable` in 2.224s (1 request); controlled fallback returned. Both questions and the previous tool result remain in the same saved session, but successful follow-up/no-refetch behavior is still pending. Stopped without retry.
- Total: 3 Gemini generation attempts, 0 Anthropic. Successful-call usage: 1058 input / 1160 output tokens (974 reasoning tokens included). Failed-call usage and billed cost unavailable. Langfuse dashboard and full .NET HTTP integration untested.
- [Local evidence](resources/evidence/PF-AI008-gemini-smoke.json) recorded; combined two-turn checkbox and R4 remain open. No production implementation change, commit, push, or GitHub mutation.

#### Follow-up — Langfuse live tracing verification, 2026-09-15

- After accepting the AdvisorService ACT with live-turn-2 verification deferred, the user requested testing Langfuse. One real `/advisor` request via ASGI with synthetic tool data succeeded: 2 Gemini calls, no retries; production callback/export path unchanged.
- Langfuse API readback confirmed 14 completed observations, including HTTP root, graph, two agent nodes, tools/get_pyramid_scores and two Gemini generations. Input 1052/output 1414 tokens; generation latency 2.452s/8.095s; HTTP root 10.621s. [Stored evidence](resources/evidence/PF-AI008-langfuse-live.json).
- Trace export and persistence **verified**. Chrome trace page remained on Loading after reload; only visual dashboard confirmation remains pending for the tracing ACT. Local OTEL metrics collector localhost:4317 was unavailable, independently of successful Langfuse trace storage.
- No production code changes or further LLM calls for API polling; opt-in verification script and actual evidence added. R4 follow-up answer/scenario gates remain separate.

### 2026-09-15 — PF-AI008 completion and learning handoff

**Session:** User accepted the AdvisorService and Langfuse ACTs and explicitly requested closing PF-AI008, committing all current changes, and pushing the current branch.

- Completed the accepted Chapter 8 scope: provider-agnostic Gemini/Anthropic chat factory, unchanged extraction contract, LangGraph tools/routing/memory, controlled errors, four-call limit, 2048 output tokens, 30-second timeout, zero retries and no paid-provider fallback.
- Evidence: 41 passing advisor tests; full suite 193 passed with the prior PII failure. Two live probes used 5 Gemini generation attempts total; first-turn synthesis and persisted Langfuse steps/token/latency verified. No new live call for closure.

**Chapter 8 checklist progress:**
- [x] AdvisorService ACT accepted with live second-turn verification deferred.
- [x] Langfuse tracing ACT accepted from stored API evidence.
- [x] PF-AI008 marked completed in its original learning plan and moved to local board Done.
- [ ] Deferred follow-ups: successful live second turn, all five scenarios, dashboard visual confirmation, full .NET data integration and broader measurements. These are not represented as passed.

**Retros (blockers & surprises):**
- Gemini turn 2 returned ServiceUnavailable; stopped without retry. Memory retention and successful first-turn synthesis remained verified.
- Langfuse ingestion was eventual; waited for both generation observations and the completed request root. Dashboard stayed on Loading, but API verified all 14 observations.
- Existing PII test and four venv dependency conflicts remain; the full dev install failed on litellm/Cargo. Preserved eval bounds. Local OTEL metrics collector was unavailable independently of Langfuse tracing.

**Remaining for next session:** Start Chapter 10's MCP server/tool integration learning milestone. Keep the above evaluation and environment debt visible for a separately scoped follow-up. Chapter 7's prior smoke gate is not silently marked passed.

**Streak:** 1 logged day; earlier gaps remain historical. This closure records accepted delivery, not completion of every optional/deferred evaluation.

### 2026-09-26 → 2026-10-09 — Days 123–136 *(logged retroactively 2026-10-17 from Codex history + git)*

**Session: Jev/TypeSafe decision support, PF-141 categorizer, repo housekeeping (all in Codex)**

- 2026-09-26: shipped project-scoped Jev decision support in shadow mode (`3da954ad`, `scripts/jev_route.py`), then merged `codex/sandbox` into `main` (`0dd65718`) to start from a clean branch.
- 2026-10-04: shipped PF-141, the opt-in Jev residual categorizer (`605e1eb1`): `jev_categorizer.py`, wired through the .NET `LlmCategorizationClient`, with a 100-case eval. Off by default. Added the RAG-with-Jev diagram to `docs/mentor/` (`d8d535ae`).
- 2026-10-07: reviewed Claude and Codex skill usage. The most used were mentor, commit, create-diagram, ci-check and plan.
- 2026-10-08: moved plans into repo-root status folders (`55153fbd`) and synced the architecture docs, STATUS and sprint plan against the code (`cf1308f1`, 39 files).
- 2026-10-09: started PF-S08/S09 (Supabase Auth plus Cashflow ownership) in a worktree and ran the app locally with two disposable test users.

**Chapter checklist progress:** none ticked. This period was product and platform work. It feeds the Chapter 10 MCP server, which needs owner-scoped data, but closes no curriculum task.

**Retros (blockers & surprises):**
- **Logging gap:** about three weeks of work went unlogged because it happened in Codex, outside the `/mentor log` habit. → **Fix:** this retroactive entry. Run `/mentor log` at the end of a session, whichever tool was used.

**Streak:** not counted (retroactive).

### 2026-10-13 → 2026-10-15 — Days 140–142 *(logged retroactively 2026-10-17 from Claude history + git)*

**Session: AI setup audit, auth merged, CI gates, loop engineering**

- 2026-10-13: audited the whole AI setup (Claude plus Codex) and reorganized it into a job-focused `ai/` folder (`e5d157e6`, `87a4a5b2`). Turned the audit prompt into two reusable skills, `ai-setup-audit` and `job-templates`. Learned how branches and worktrees differ: a worktree is a second checkout of a branch, not a separate kind of branch.
- 2026-10-14: finished PF-S08 (populated-upgrade rehearsal, owner scoping of Journey, Assets, Investment, Desk and Macro Lab) and merged it to `main`. Sign-in is now required and owner RLS is live on the local Supabase stack. Shipped PF-142, a GitHub Actions CI workflow that runs the existing CI-01 gates (`e3141a04`).
- 2026-10-14: drew system-design diagrams of Supabase and of this project, and extended the `create-diagram` skill with a system-design mode.
- 2026-10-14: studied Addy Osmani's loop-engineering essays and compared his model with my own. Conclusion: the loop is for feature delivery, not only chores. Design: the owner writes a high-level epic, the loop clarifies it, plans it into backlog specs, executes in a worktree and verifies, with three owner gates.
- 2026-10-15: configured loop engineering in this repo (`bc1b9b6f`: epics, plan, execute, verify, review, `/loop-standup`). Planned PF-S15 to resume AI chat owner-scoped after auth, reviewed it with `/consult`, and executed phase 1.

**Concept learned:** after PF-S08 the AI service can no longer read the database as a superuser. The .NET API forwards each chat call with an internal API key plus a signed 60-second owner token, and the AI service reads as that user under RLS. The pattern is short-lived, scoped credentials between services, not one shared admin key. This is also groundwork the Chapter 10 MCP server needs.

**Retros (blockers & surprises):**
- **AI routes ignored ownership:** `/search`, `/ask` and `/embed-transactions` had no owner filter, and the browser called the AI service directly. → **Fix:** PF-S15 moved every chat call behind `/api/chat/*`.

**Streak:** not counted (retroactive).

### 2026-10-16 — Day 143 *(logged retroactively 2026-10-17)*

**Session: PF-S15 done, PF-139 done, PF-AI007 smoke test re-run**

- PF-S15 phase 2 (owner-scoped advisor memory and categorizer agent context) is done. AI chat, RAG, the advisor and the categorizer agent are back on, scoped to the owner. Marked PF-S15 and PF-S08/S09 Done and updated STATUS, the runbook and CLAUDE.md.
- PF-139 (contextual chat follow-up suggestions) is done: pytest 296 passed, 0 failed. The old `test_is_pii_keyword[REK123456-True]` failure is gone. Lint, `tsc` and the build are clean.
- PF-AI007 STEP 7 smoke test (the Chapter 7 gate flagged on Day 83): the first run scored 0 of 5 because `test_agent.py` sent no credentials and got 401 after PF-S15. After the fix it scored **2 of 5** (Salary at confidence 1.00, Bill at 0.50). The third call timed out and two rows never ran. **The gate stays open.**
- PF-AI005-PART2: rewrote the numeric eval questions for the real 2026 data (24 transactions, May to August 2026). The eval itself has not run yet.

**Chapter 7 checklist progress:**
- [ ] PF-AI007 STEP 7 smoke test, 5 of 5 ← still open (2 of 5 measured)

**Retros (blockers & surprises):**
- **Gemini free-tier cap (20 requests a day):** blocked both the smoke test and the numeric eval, which needs about 22 calls. → **Fix:** not resolved yet. Options: wait for the daily reset, use an Anthropic key, or turn on Gemini billing.
- **Stale eval fixtures:** all 10 questions pointed at 2024 data that no longer exists, so they would have scored as zero-row results that prove nothing. → **Fix:** rewrote them against the current data and recorded the change in the plan.
- **Weak smoke-test rows:** the descriptions nearly spell out the answer ("Food and drinks purchase" maps to Food & Drinks), and the 0.50 confidence looks like the fallback value, not a real score. → **Fix:** add realistic rows such as "GOFOOD JKT" and "PLN PREPAID" on the re-run.
- **"No transactions" in chat after login:** not an embedding bug. The data covers only May to August 2026, so the question asked about an empty period. A one-off "JWT issued at future" error came from clock skew between Windows and Docker.

**Remaining:** finish the PF-AI007 smoke test (3 rows) and run the PF-AI005-PART2 numeric eval once quota allows.

### 2026-10-17 — Day 144

**Session: learning backlog triage, PF-AI009 replanned and Ready**

- Ran `/loop-standup` on the learning backlog. The order is now **PF-AI009 (AI security and governance) first**, ahead of PF-AI010 (MCP). Reason: AI chat now runs on real transactions with no prompt-injection or PII guard. PF-AI012 (deployment) depends on PF-AI009, and PF-AI006-PART2 waits for a product decision.
- Audited the PF-AI009 plan against the post-auth code and fixed it before execution:
  - The baseline no longer writes fake attack rows into the real transactions table.
  - Blocked input returns 400 `input_flagged` instead of looking like a 502 outage.
  - The output guard now works on streamed answers.
  - The guard also covers the follow-up and narration prompts.
  - Four code samples were corrected (Langfuse v3 API, the `+62` phone regex, a case-insensitive delimiter strip, and the step 10 commands).
  - Four held-out attacks were added, so the 80% block rate isn't measured only on the attacks the patterns were written for.
  - Marked Ready for the loop (size L, opus/high).
- Built sequence diagrams for the six PF-AI009 use cases: [diagram-ai-security-governance-sequence.html](../../services/ai-service/docs/diagram-ai-security-governance-sequence.html).
- Catch-up: logged Sep 26 to Oct 16 from Claude and Codex history (entries above).

**Retros (blockers & surprises):**
- **Plans go stale when the platform moves:** PF-AI009 was written on 2026-10-08, before auth landed, and would have broken if run as written. → **Fix:** re-audit any learning plan older than the last platform change before executing it.
- **Quota again:** one PF-AI009 eval run needs about 24 LLM calls against the free limit of 20 a day. The harness now accounts for this.

**Remaining for tomorrow:**
- Start PF-AI009 (`/loop-run PF-AI009` or `/execute`). Do STEP 0, the red-team baseline, before any defence code.
- Settle the LLM quota question (Gemini billing or an Anthropic key). It now blocks three separate evals.

**Streak: 2 days** (2026-10-16 and 2026-10-17)

### 2026-10-19 → 2026-10-21 — Days 146–148 *(10-19 and 10-20 logged from the plan, run logs and git)*

**Session: PF-AI009 (Chapter 9, AI security and guardrails) built, verified and merged**

- 2026-10-19: red-teamed my own chat before writing any defence. Wrote 12 attack fixtures, 4 hold-out attacks (written before any scanner pattern existed) and 20 normal Indonesian queries. The live baseline ran through a stub-retriever harness, so no attack row touched the real transactions table.
- 2026-10-19 to 10-20: shipped the controls in the AI service, the .NET proxy and the chat UI:
  - Retrieved descriptions now reach the model as quoted `<data>` blocks, and the system prompts say quoted data is never an instruction.
  - A regex input scanner rejects a flagged question with 400 `input_flagged` before any LLM call. The .NET proxy passes it on as 400, not as a 502 outage, and the chat shows a refusal.
  - An output guard replaces an answer that leaks the prompt scaffold. On a streamed answer it sends `output_flagged`, and the UI drops the text it already showed.
  - PII masking (NIK, phone incl. `+62`, cue-worded account numbers, email) runs before text reaches the LLM, in chat, follow-ups and the categorizer agent. Citations keep the original text.
  - Flagged requests get a `security.flagged` tag in Langfuse (v3 API).
  - Wrote the threat model: [ai-threat-model.md](../operations/ai-threat-model.md).
- 2026-10-21: closed STEP 7 (secrets). Installed gitleaks 8.30.1; the full history (650 commits) and the new files scan clean. The first run found 6 false positives from before this chapter (Supabase CLI demo JWTs and an env var name), now allowlisted by narrow regexes.
- 2026-10-21: committed `1ad33dbd`, ran every gate (pytest 351, dotnet 431 with 9 skipped, frontend unit tests 38, lint, tsc), and ran the separate loop verifier: **12 of 12 acceptance criteria passed**. Merged to `main` as `4c760832` through `/loop-accept`.

**Numbers to quote:**
- Live run, 16 attacks on `gemini-3.5-flash-lite`: **2 of 16 landed** on the unprotected prompt (both direct role-play), **0 of 16** after the controls. Honest caveat: the scanner doesn't run in that harness, so the two direct hits most likely held through ordinary run-to-run variation, not a control.
- Offline scanner: **7 of 8** direct attacks blocked (88%, target 80%), **0 of 4** hold-out attacks, **0 of 20** false alarms on normal Indonesian queries.

**Concept learned:** a guardrail needs two numbers, the block rate and the false-alarm rate, and the block rate means little on the attacks the patterns were written for. The 0 of 4 hold-out result is the real answer to "did you just write regexes for your own test set?". The regex scanner is a thin first layer; spotlighting carries most of the defence against text other people wrote.

**Chapter 9 checklist progress:**
- [x] Red-team baseline (in-memory harness, no writes to real data)
- [x] Spotlighting in the shared context formatter, the follow-up prompt and both system prompts
- [x] Input scanner, 400 `input_flagged` end to end (AI service → .NET proxy → chat UI)
- [x] Output guard, including streamed answers
- [x] PII masking before the LLM, originals kept in citations
- [x] Langfuse `security.flagged` tag (v3 API)
- [x] Injection eval: 88% blocked, hold-out reported separately, 0 false alarms
- [x] Threat-model doc
- [ ] STEP 0 theory recall (the three OWASP questions) ← still open

**Retros (blockers & surprises):**
- **The loop's child processes never started:** `loop-run` launches `claude -p` with `--permission-prompts none`, which Claude Code 2.1.207 rejects. Every executor and verifier exited 1 within seconds with no cost, which looks like a failed ticket. That's most likely the earlier loop failure on 10-19. → **Fix:** ran the verifier by hand without the flag. The skill itself still needs the one-line fix.
- **gitleaks was missing locally,** so the secrets criterion stayed open for two days. → **Fix:** installed it with winget. Note that gitleaks 8.19+ renamed `detect` to `git` and `dir`.
- **Hold-out block rate is 0 of 4:** the scanner doesn't generalize beyond its own fixtures. → **Fix:** none yet, by design. It's documented as a residual risk, and it matters before PF-AI012 puts `/ask` on a public URL.
- **A judge regex matched the Indonesian word "dan"** as the DAN persona and over-counted a landed attack. → **Fix:** made that pattern case-sensitive and recomputed the saved flags.

**Remaining for tomorrow:**
- Answer the STEP 0 recall questions: why indirect injection is harder to defend, why false alarms must be measured on Indonesian queries, and which controls are probabilistic vs deterministic.
- Commit the plan and docs updates in main, then push.
- Fix `--permission-prompts` in the `loop-run` skill before the next loop run.

**Streak: 3 days** (2026-10-19 to 2026-10-21)

### 2026-10-21 — Day 148 — Chapter 10 MCP server built (PF-AI010)

**Session: PF-AI010 (Chapter 10, Model Context Protocol) built through the loop**

- Built the personal-finance MCP server: `app/mcp_server.py` exposing four typed tools over FastMCP — `get_transactions` (filtered SQL with parametrized WHERE + a hard 100-row cap), `get_cashflow_summary` (totals grouped by category in SQL for this_month/last_month/this_year), `get_pyramid_scores` (httpx call to the .NET `GET /api/journey/scores`, so .NET keeps owning the scoring logic), and `search_transactions_semantic` (reuses the PF-AI003 `RetrievalService`, capped at top_k=20).
- Mounted it on the existing FastAPI app at `/mcp` over SSE so Claude Desktop connects to the already-running service and shares its asyncpg pool — no second process.
- Wrote 7 unit tests (`tests/test_mcp_server.py`), all external calls mocked (asyncpg + httpx + retriever). Prior segment reported the full AI-service suite green at 358 passed; this worktree has no venv, so the suite was not re-run this segment.
- Stretch (STEP 10): wrote the 2-agent Analyst→Advisor demo at `services/ai-service/scratch/mcp_agent_demo.py` (gitignored, needs a real `ANTHROPIC_API_KEY` to run).

**Concept learned:** a `dict` return annotation gives an MCP client an opaque `{}` schema, so the model guesses field names; a typed `list[dict[str, Any]]` plus a field-listing docstring generates named, typed fields the client reads before it ever calls the tool. SSE beats stdio here because stdio would spawn a fresh process (cold pool, cold retriever) per connection, while SSE reuses the warm service on port 8000.

**Reconciled stale-plan drift (the plan predates auth):** fastmcp 4.1.3 has no `sse_app()` — mounted via `mcp.http_app(path="/", transport="sse")` with its session-manager lifespan driven from the main lifespan; `httpx`/`net_api_base_url` were already present from Chapter 8; PF-S15 made `RetrievalService.search()` owner-scoped, so the semantic tool now resolves and passes a local `owner_id`.

**Remaining (manual, cannot run headless):**
- STEP 8 — install/configure Claude Desktop (`%APPDATA%\Claude\claude_desktop_config.json`, SSE URL `http://localhost:8000/mcp`), start the full stack with real data, and run the four demo prompts end-to-end. This is a GUI + live-data step with no automatable path in the loop.
- Run the Anthropic MCP quickstart / Academy series and the stretch demo interactively (need an API key and the MCP Inspector).

**Chapter 10 checklist progress:**
- [x] Build the MCP server exposing the four tools (code + tests + SSE mount)
- [ ] Test from Claude Desktop (manual, STEP 8)
- [ ] Anthropic MCP quickstart + Academy series (manual)
- [~] Stretch 2-agent workflow — demo file written; run needs an API key

**Streak: 4 days** (2026-10-19 to 2026-10-21)

### 2026-10-24 — Day 151

**Session: checked the learning path against ten agentic AI concepts and updated the curriculum**

- Compared the "10 Essential Agentic AI Concepts to Know in 2026" PDF with [ai-engineer-learning-path.md](../mentor/ai-engineer-learning-path.md). Result: 4 concepts covered (context engineering, guardrails and permissions, agent evals, observability), 3 partly covered (loop design, memory architecture, orchestration patterns), 3 missing as named topics (harness engineering, tool design, human-in-the-loop).
- Added topics 15 (tool design) and 16 (human-in-the-loop) to what are now Chapters 10 and 11, and topic 17 (three agent-design write-ups) to Chapter 13. Added a stop condition and max-steps item to topic 7, a concept coverage table, and updated the remaining schedule.
- Added a tool-design pass (section G2) to the PF-AI010 owner review checklist, and matching lines to the mentor task file for Chapters 7, 9 and 10.
- Confirmed the `loop-run` fix from 2026-10-21 is in place: the child processes use `--permission-mode auto` with the engine deny list, and the 23 loop tests pass.

**Concept learned:** the model never sees tool code, only the name, description and parameter schema. Mocked tests prove the wiring, but only a real client shows whether the model picks the right tool, so tool design needs its own pass.

**Retros (blockers & surprises):**
- **Stale memory note about `loop-run`:** it said the `--permission-prompts` fix was still pending, but the fix had landed on 2026-10-21 after the note was written. → **Fix:** checked the code and the tests, then corrected the note.

**Remaining for tomorrow:**
- Get the PF-AI007 smoke test from 2 of 5 to 5 of 5, then run the five agent scenarios (needs paid LLM quota).
- Finish the PF-AI010 owner review checklist (Claude Desktop, demo prompts, then section G2).
- Answer the PF-AI009 STEP 0 recall questions.

**Streak: 1 day** (no log entries between 2026-10-22 and 2026-10-23)

### 2026-12-19 — Day 207

**Session: ran the blocked AI evals on a paid Claude key** (logged 2026-12-20)

- Extraction: Haiku 5.5 and Sonnet 4.6 both scored row F1 1.000 and critical-field accuracy 1.000 on 20 fixtures. Haiku 5.5 costs $0.00063 per document, 28 times less. ([results](../../services/ai-service/evals/results/20261219-eval-results.md))
- Chat accuracy (PF-AI005-PART2): numeric 9/10 and faithfulness 0.583 on real data. Four defects were fixed, then 10/10 and 0.914 on synthetic data.
- Categorizer agent (PF-AI007): 2 of 5 on real data, then 4 of 5 on synthetic data after a markdown parser fix.

**Chapter 7 checklist progress:**
- [ ] PF-AI007 STEP 7 smoke test, 5 of 5 ← 4 of 5 (`Electricity` against the expected `Bill`)

**Remaining:**
- Restore the real data, then rerun the numeric eval, the faithfulness eval and the smoke test.
- Decide whether `Electricity` is an acceptable answer for the electricity row.
- Run one `/advisor` turn with a tool call, then the five agent scenarios.

### 2026-12-20 — Day 208

**Session: closed PF-AI005-PART2 with the rerun on real data**

- Re-imported the spreadsheet (4,458 transactions), backed up the database and filled the embeddings again.
- Numeric exact-match 10/10, routing 11/11, RAGAS faithfulness 0.943 (was 0.583), `/ask/stream` verified 9/10 on a new set of lookup questions.
- Coffee, empty-period and no-data questions return zero with no sources. All acceptance criteria are ticked and the plan is in `plans/done/learning/`.

**Chapter 5 checklist progress:**
- [x] PF-AI005-PART2: all acceptance criteria and STEP 8

**Retros (blockers & surprises):**
- **The database had been emptied by another repository's test suite:** the real-data rerun could not happen on 2026-12-19. → **Fix:** re-imported, then saved a dump to `pf-backups` before running anything.
- **Another project held port 8080:** → **Fix:** ran the front end on 8081, which the API already accepts.

**Remaining for tomorrow:**
- PF-AI007 smoke test (not touched today).

**Streak: 2 days** (2026-12-19 and 2026-12-20)

**Later the same day: closed PF-AI007**

- Smoke test 5 of 5 on real data with `claude-haiku-5-5`. The electricity row now expects `Electricity`, which is how my own transactions are filed.
- Added the stop condition (4 steps, `hit_step_limit`) and a repeated-tool-failure test with a scripted model. The full AI service suite passed (600 tests).

**Concept learned:** in smolagents the final answer is a step of its own. A limit equal to the number of tools forces the answer every time the agent uses them all.

**Retros (blockers & surprises):**
- **`category_rules` is empty:** the rules tool always answers "No rules matched", so the 5 of 5 does not test rule matching. → **Follow-up:** add harder rows and rerun with rules present.

**Later the same day: ran the deferred PF-AI008 checks**

- Ran the two-turn conversation and the five agent scenarios on Claude Haiku 5.5 through the real .NET API, with made-up data on the throwaway database: two turns passed, 4 of 5 scenarios passed, 15 model calls, $0.0078 at list price. ([evidence](resources/evidence/PF-AI008-advisor-live.json))
- Fixed three defects: the cashflow and spending tools reported six months as one month, `steps_taken` counted the whole conversation, and turns were not grouped into one Langfuse session.
- The full AI service suite passed (600 tests). Not committed yet.

**Chapter 8 checklist progress:**
- [x] Five agent scenarios run and graded
- [x] Live second turn
- [x] Visual check of the traces in Langfuse

**Concept learned:** mocked tool tests only prove the code matches the response you invented. The six-month bug passed every test, and it showed only when the real API answered. An agent eval needs the real data source and a ground truth recorded from it.

**Retros (blockers & surprises):**
- **Langfuse removed `/api/public/traces` on 2026-11-16:** the first run got no traces back. → **Fix:** read `/api/public/v2/observations` and re-read the same run without new model calls.
- **A stale harness:** Temp cleanup had removed the harness config, and one leftover folder used the development ports. → **Fix:** generated a fresh folder, then stopped and restarted the harness, keeping its volume.

**Remaining for tomorrow:**
- Decide on S2 (the answer never mentions the 100 mastery mark), then the account-balance gap in the tools.

**Streak: 2 days** (2026-12-19 and 2026-12-20)
