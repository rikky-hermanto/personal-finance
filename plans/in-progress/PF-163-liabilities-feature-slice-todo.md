# PF-163 — Liabilities as a feature slice, with guardrails and a layering README

> **GitHub Issue:** not created yet
> **Status:** In Progress (all steps done and verified 2026-12-24; committed as `b8c7bb36`; waits for the owner's review)
> **Started:** 2026-12-24
> **Planned from branch:** main
> **Sensitive:** security (SQL access tests for row ownership and grants)
> **Board objective:** The server refuses to save a debt edit with a missing name or zero amount, and the backend is easier to find your way around, starting with debts.

## Objective

The code for one use case is spread over four folders, so a small change means opening many files. This ticket keeps the four Clean Architecture projects and groups one feature, Liabilities, by use case inside Application. It adds two guardrails (an architecture test, and nightly SQL access tests) and a README that explains the layering. Approved plan: planning chat of 2026-12-24.

## Acceptance Criteria

- [x] Each Liabilities use case is one file in `Application/Features/Liabilities/`, and nothing of Liabilities is left in `Commands/`, `Validation/` or `Dtos/`.
- [x] `LiabilitiesController` depends on MediatR only.
- [x] Routes, response shapes and journey recalculation are unchanged.
- [x] An update with an empty name, an unknown type or a principal of zero or less returns 400 and writes nothing.
- [x] A test fails when a controller outside the listed exceptions (Accounts, Assets, Investments, Transactions) injects `Supabase.Client`. Proven by breaking the rule once.
- [x] `node scripts/e2e-live.mjs run` runs the four SQL access tests on its disposable database and fails when one fails.
- [x] `docs/architecture/README.md` exists, matches the final code, and is linked from the root README and `docs/INDEX.md`.
- [x] Both `backend.md` rule files, `apps/api/AGENTS.md` and the `add-endpoint` skill name Liabilities as the reference slice.
- [x] The .NET suite, the mocked browser tests and the live run pass.

## Approach

Slices are folders inside Application, not a Vertical Slice rewrite: the project references stay as they are. Each use-case file holds its command or query, its handler and, where needed, its validator. The one behaviour change is that updates are validated like creates. Out of scope: scoring, quests, parsers, other features, frontend hooks, compliance-tool and `Program.cs` (registration is found by assembly scan, and PF-156 edits that file).

## Affected Files

| File | Change |
|------|--------|
| `apps/api/src/PersonalFinance.Application/Features/Liabilities/*.cs` | Create |
| `apps/api/src/PersonalFinance.Application/Commands/Liabilities/`, `Validation/CreateLiabilityCommandValidator.cs`, `Dtos/LiabilityDto.cs` | Delete (moved) |
| `apps/api/src/PersonalFinance.Api/Controllers/LiabilitiesController.cs` | Edit |
| `apps/api/tests/PersonalFinance.Tests/` | Move and adapt Liabilities tests, add the architecture test |
| `scripts/e2e-live.mjs`, `supabase/tests/` | Edit |
| `supabase/migrations/20261224000000_pf_163_close_default_grants.sql` | Create (added during the work, see Notes) |
| `docs/architecture/README.md` | Create |
| `README.md`, `docs/INDEX.md`, `backend.md` (both), `apps/api/AGENTS.md`, `add-endpoint` skill | Edit |

---

## TODO

### [x] STEP 1 — Write the update-validation and list-query tests
> **Why:** they pin the one behaviour change and the moved query before the code moves.

### [x] STEP 2 — Move Liabilities into its slice and thin the controller
> **Why:** the pilot itself.

### [x] STEP 3 — Add the architecture test, and break the rule once
> **Why:** a rule that only lives in a document is copied around, not followed. A guard that was never seen failing proves nothing.

### [x] STEP 4 — Run the four SQL access tests in the live run
> **Why:** the .NET fake does not check RLS or SQL, so nothing automated covers them today.

### [x] STEP 5 — Write the README and link it
> **Why:** the layering is only explained as rules, not as reasons.

### [x] STEP 6 — Update the agent instructions
> **Why:** new features copy whatever the instructions call the reference.

### [x] STEP 7 — Run every check
> **Why:** the .NET suite, the mocked browser tests and the live run each see something the others cannot.

---

## Notes

- Whether another feature follows is the owner's decision after this pilot. Old features move only when we are already changing them.

- **Added: a migration.** The grants audit found that `anon` had full table rights on the three goals tables and `quest_completions`, and that a signed-in user could delete quest completions, which PF-152 calls append-only. Row-level security still protected other owners' rows. The migration restores the grants PF-152 and PF-154 list. It ran on the disposable database only.
- **Added: the live script skips git-ignored migrations.** It copied the personal seed file `20260516000001_assets_seed.sql` into the test database, so the live run always failed on the owner's machine while CI passed.
- **Added: a sixth slice file.** `LiabilityRules.cs` holds the checks that create and update share.
- **Changed: commands return `LiabilityDto`,** not the entity, so the controller has nothing left to map. The JSON is the same.
- **Added on request:** `docs/architecture/clean-architecture-vs-vertical-slice.md`, the before-and-after comparison, and interactive HTML versions of both pages, linked to each other section by section (`how-the-backend-is-layered.html`, `clean-architecture-vs-vertical-slice.html`).
- **Not fixed, existed before:** the response to an update repeats the old end date, although the new one is saved. No screen calls the update route today. The Add Liability form also accepts a principal of 0, which the server refuses.

## Execution Notes

Model: **Opus** · Effort: **high**. Security tests and a refactor that must not change behaviour.
Before you start: Docker is running.

## ✅ Owner Review Checklist (G3)

State: verified on 2026-12-24 in the main checkout, uncommitted. .NET 1,540 passed. Mocked browser tests 73 passed, 9 skipped (known `test.fixme` bugs). Live run: 4 SQL tests and 13 browser tests passed.

### A. Before you start
- ☐ Docker is running, and `git status` on `main` shows only this work.

### B. Read the code
- ☐ The migration `20261224000000_pf_163_close_default_grants.sql`: its grants equal those in the PF-152 and PF-154 migrations.
- ☐ `apps/api/src/PersonalFinance.Application/Features/Liabilities/`: this is the layout new features will copy.
- ☐ `docs/architecture/README.md`: "Where we knowingly bend the rules" says what you would say.

### C. Run the tests
- ☐ `dotnet test apps/api/PersonalFinance.slnx`: 1,540 passed.
- ☐ `npm run e2e`: 73 passed, 9 skipped.
- ☐ `node scripts/e2e-live.mjs run`: four "SQL access test passed" lines, then 12 and 1 browser tests passed.

### D. Decide and close
- ☐ Apply the migration to your local database with `supabase db push --local`.
- ☐ Decide whether the next feature follows this layout, then ask Claude to commit and move this plan to `done/`.
