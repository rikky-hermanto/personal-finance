# PF-162: Front-end testing that is safe, fast and running in CI

> **Board objective:** UI regressions fail CI on every push, and no e2e test can touch the owner's real data.

**Status:** Built and checked locally on `test/pf-162` (2026-12-23). Waiting for Rikky to review, merge and push; the first GitHub runs are still to be seen.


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

## Results (2026-12-23)

| Phase | Outcome |
|---|---|
| 0, 1A, 1B, 1C | Done. Fake API, disposable live stack (`node scripts/e2e-live.mjs run`), and a project-scoped `playwright-cli` skill |
| 2A, 2B | Done. 82 mocked tests: 73 pass, 9 are `test.fixme` for the app bugs below |
| 2C | Done. 8 live journeys in 7 files, plus 5 setup checks |
| 3A | Done locally. With a wrong amount on the Overview card the suite failed (4 tests, exit 1, traces saved). Restored, it passed three times in a row in 166, 162 and 151 seconds, build included |
| 3B | Done locally. Three full live runs in a row passed (13 passed each, 5m15s, 4m57s, 5m20s, cleanup complete). Reported by lane B |
| 4 | Done. Final code: lint 0 errors (9 old warnings), three type checks clean, 277 unit tests passed, build passed, mocked suite 73 passed and 9 fixme in 165 seconds. The API and AI service suites were not run: their code did not change |

All 36 original tests are accounted for: 26 mocked (23 by lane A, 3 by lane C) and 10 live. None skips silently any more.

**How the gate works.** CI mode tests the production build, not the dev server. Retries are 0 in both suites, so a test that passes only the second time is red. Reproduce CI with `CI=1 npm run e2e:mocked` in `apps/frontend`.

**Not proven.** Both workflows need a push to run on GitHub, so the 5-minute target, the browser cache and the nightly run on Linux are untested. Typed samples catch front-end drift, not a change in the real API's JSON; only the nightly run covers that.

## App bugs found (not fixed here)

Bugs 1 to 9 each have a `test.fixme` that fails on today's app. When you fix one, change its `test.fixme` to `test`.

| # | Bug | Where |
|---|---|---|
| 1 | **Wrong data.** Editing a category rule, or renaming its category, erases its money direction. The page never sends `flow`, and the database then sets it to null, so a money-in or money-out rule starts matching both. Existing rules may already be affected; nobody looked at real data | `CategoryManager.tsx`, `update_cashflow_rule` |
| 2 | Export of category rules opens the API URL without a token, so the API should refuse it (missing token seen, real 401 not) | `CategoryManager.tsx` `handleExport` |
| 3 | A failed load of category rules shows "0 rules" | `CategoryManager.tsx` |
| 4 | A failed add, edit or delete of a rule says nothing | `CategoryManager.tsx` |
| 5 | Editing a rule with a category of its own shows "Food & Dining" | `CategoryManager.tsx` |
| 6 | From 1280 to 1536 px wide, the pyramid covers the level card's link, so it can't be clicked | `PixelPyramid.tsx` |
| 7 | L2 habits show raw codes ("liquid savings ratio"). The old copy also says "DTI target < 36%", but the rubric uses 29.6% and 20%; check it before reuse | `src/utils/journeyLabels.ts` |
| 8 | The level dots in the plant view do nothing: their scroll target is no longer on the page | `LivingGardenHero.tsx` |
| 9 | When quests fail to load, Journey says "Nothing to suggest right now." | `JourneyPage.tsx` |

Without a test:
- `BucketsService` and `PersistSnapshotsAsync` in `JourneyScoringService` use the host's date, while scoring uses Asia/Jakarta. On a UTC host they disagree for seven hours a day. Seen in the code, not reproduced.
- The sidebar's collapse button has no accessible name.

**Product decision.** "TRANSFER MASUK GAJI ..." is imported as an uncategorized transfer, as the documented rule says. A salary worded like that doesn't count as income in the Journey score.

One `src/` change was made: the icon buttons in the category rules table now have accessible names.

## Docs to update after merge

These files have uncommitted edits in the main checkout, so they were left alone. The "from" text is the wording there today.

**`CLAUDE.md`**
- Infrastructure: from "vite build, pytest and gitleaks on push and PR, but not e2e." to "vite build, pytest, gitleaks and the mocked Playwright suite on push and PR; `e2e-live.yml` runs the live journeys nightly."
- Project layout: from "e2e/ (Playwright)" to "e2e/ (Playwright: mocked/ on a fake API, live/ on a throwaway stack)".
- Testing, Frontend: replace "E2E needs the local stack running with `dotnet run` and `npm run dev`; Docker Compose alone is not a complete stack ([docs/SETUP.md](docs/SETUP.md))." with "`npm run e2e:mocked` needs no backend and runs in CI. Live journeys run only through `node scripts/e2e-live.mjs run`, on a disposable stack; never point them at the normal one."

**`.claude/rules/frontend.md`**, replace the E2E bullet:
> - **E2E, mocked:** `e2e/mocked/` runs the real UI on a fake API: `npm run e2e:mocked` (`CI=1` for the exact CI gate). Import `test` from `./support/test`, stub with `api.get(...)`; a request without a stub fails the test. New UI behaviour gets its test here.
> - **E2E, live:** `e2e/live/` holds a few full-stack journeys. Run them only with `node scripts/e2e-live.mjs run`, which builds and removes a disposable stack. Not a merge gate.
> - A known app bug is a `test.fixme` with the reason, never a weaker assertion.

**`.agents/rules/frontend.md`**: from "Vitest desk/macro suites and Playwright E2E already exist." to "Vitest suites and two Playwright suites exist: `e2e/mocked/` (fake API, in CI) and `e2e/live/` (disposable stack)."

**`AGENTS.md`**: from "Playwright starts the frontend itself; relevant backend services must still be available." to "`npm run e2e` starts its own frontend on a fake API and needs no services. Live journeys run only through `node scripts/e2e-live.mjs run`."

**`apps/frontend/AGENTS.md`**
- From `npm run e2e -- e2e/health.spec.ts` to `npm run e2e:mocked -- journey`.
- Replace the paragraph that starts "Playwright configuration is" with: "`playwright.config.ts` runs `e2e/mocked/` on a fake API at port 8089 (`E2E_MOCKED_PORT` changes it) and needs no backend. `playwright.live.config.ts` runs `e2e/live/` and refuses any stack but the disposable one; use `node scripts/e2e-live.mjs run` from the root."

**`docs/SETUP.md`**, Local checks: replace "Playwright (`npm run e2e` from root) starts/reuses the frontend; backend-dependent specs still need their services." with "`npm run e2e` from root runs the mocked Playwright suite and needs no services. `node scripts/e2e-live.mjs run` builds a disposable stack (Docker, ports 554xx), runs the live journeys and removes it."

**`docs/HARNESS.md`**
- Playwright row: `| Playwright | 82 mocked tests on a fake API (in CI), 8 live journeys (nightly) | Yes. 9 mocked tests are marked fixme for known app bugs |`
- Weak point 5: "Fixed". Weak point 7: "Fixed in PF-162".

**`.claude/skills/ci-check/SKILL.md`**: change "8 gates" to "9 gates", replace "Playwright e2e is not part of CI or of this skill." with the new gate, and add `playwright` to the failure table:
> ### Gate 9: mocked e2e
> `cd apps/frontend && npx --no-install tsc --noEmit -p tsconfig.e2e.json && CI=1 npm run e2e:mocked`
> Expected: 0 failed. Skipped tests must be `test.fixme` with a named bug. Run it after Gate 6, not alongside it.

**`docs/operations/runbooks/pf-s08-cashflow-pilot.md`**: add under the browser checks: "For browser journeys, `node scripts/e2e-live.mjs run` builds and removes its own stack (`personal-finance-e2e-live`). It uses the same 554xx ports, so it refuses to start while a PF-S08 harness is running."

**`plans/BOARD.md`**: regenerate with `node "$HOME/.claude/skills/loop-lib/scripts/board.mjs" --root . --write`. PF-041 (GitHub #49, Playwright infrastructure) looks covered by this ticket; close it if you agree.

**`.claude/loop.json`**: no change needed. Its e2e command now runs the mocked suite.
