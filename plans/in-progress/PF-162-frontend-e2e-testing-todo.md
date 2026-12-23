# PF-162: Front-end testing that is safe, fast and running in CI

> **Board objective:** UI regressions fail CI on every push, and no e2e test can touch the owner's real data.

**Status:** In progress. Phase 0 is done (2026-12-23). Built on `test/pf-162` in four parallel lanes.


**Goal:** UI regressions fail CI on every push, and no test can touch your real data.
**Run order:** 0, then 1A + 1B + 1C together, then 2A + 2B + 2C together, then 3A + 3B together, then 4.
**Parallel rule:** one git worktree per lane. Each lane edits only its own files; shared files change only in phases 0 and 4.

## Phase 0: Foundation (alone, first)
- Commit or set aside today's uncommitted work first: new worktrees won't contain it, and it includes `pf_s08_local_http_smoke.py`.
- Split `apps/frontend/e2e/` into `mocked/` (fake API) and `live/` (full stack), each with its own Playwright config and port.
- Add a guard: live tests refuse to start unless every URL points at the disposable stack (Supabase port 55421).
- Make all `package.json` changes here: `e2e:mocked`, `e2e:live`, and a pinned `@playwright/cli`. Git-ignore saved sessions.
- **Done when:** `e2e:live` aimed at the normal stack stops before sending any request.

## Phase 1: Tooling (3 lanes in parallel)
- **1A Fake API** (`e2e/mocked/support/`): fake signed-in session and typed sample data. Any API call without a stub fails the test.
- **1B Live stack** (`e2e/live/support/`, `scripts/`): one command starts the disposable database, API and frontend, creates users, signs in once, and cleans up. AI calls are stubbed.
- **1C Playwright CLI** (`.claude/skills/`): install its skill and add one rule: disposable user or fake API only, and finish by writing a test.
- **Done when:** 1A and 1B each have one passing sample test, and 1C can open a page using 1A's fake session after merge.

## Phase 2: Tests (3 lanes in parallel)
- **2A Mocked, Journey** (needs 1A): port the Journey and harvest specs; replace the stale Dashboard spec with a navigation test.
- **2B Mocked, Cashflow and Settings** (needs 1A): category rules, import preview, transaction filters, empty and error states.
- **2C Live journeys** (needs 1B): sign-in and isolation, session expiry, import and dedup, account updates net worth, import updates Journey, Big Purchases, health.
- **Done when:** all 36 current tests are ported, merged or deleted with a reason, and none skips silently or passes without checking anything.

## Phase 3: CI (2 lanes in parallel)
- **3A** (needs 2A, 2B): add a mocked job to `ci.yml` on every push and PR. Target: under 5 minutes, traces uploaded on failure.
- **3B** (needs 2C): new `e2e-live.yml`, nightly and on demand, on a throwaway Supabase with no real secrets or paid AI calls.
- **Done when:** a deliberately broken screen turns 3A red, and 3B passes three runs in a row.

## Phase 4: Wrap up (alone, last)
- Update `CLAUDE.md`, the frontend rules, `docs/SETUP.md`, `docs/HARNESS.md` and the plan board; run all CI checks.

**Main risks:** fake data drifting from the real API (typed samples plus the nightly run), and 1B, the largest lane, because the PF-S08 harness applies its later migrations by hand.
**Not included:** component tests (PF-038), the Vite upgrade, visual snapshots, and turning e2e on in the loop.
**Your call:** should the nightly run block deploys? I suggest no until it has been stable for two weeks.

## Notes
- Baseline after the split, before any port: the 26 tests in `e2e/mocked/` gave 17 failed, 8 skipped, 1 passed. The pass was vacuous.
- `playwright.config.ts` is now the fake-API config, so a bare `playwright test` can't reach a real server.
- `playwright.live.config.ts` replaces `playwright.pf-s08.config.ts` and carries the guard.
