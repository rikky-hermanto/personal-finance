---
name: ci-check
description: Run the 9 CI gates locally before pushing (build, all test suites, lint, type check, frontend build, secret scan, mocked e2e), or just tests and lint with `quick` — maps to governance rule CI-01
---

# Skill: ci-check

Run the 9 gates that `.github/workflows/ci.yml` runs, locally, before every `git push` or pull request. Maps to governance rule CI-01. All 9 must pass.

The backend, frontend, AI service and secret-scan gates don't depend on each other, so run those four groups at the same time. Within a group, keep the order.

## Gates

### Gate 1 — Backend build

```bash
cd apps/api && dotnet build PersonalFinance.slnx
```

Expected: `Build succeeded.` with 0 errors. Warnings do not fail the build (see CI-02).

### Gate 2 — Backend tests

```bash
cd apps/api && dotnet test PersonalFinance.slnx
```

Expected: All tests pass. No skipped tests without justification.

### Gate 3 — Frontend lint

```bash
cd apps/frontend && npm run lint
```

Expected: No ESLint errors. Warnings are acceptable but should be noted.

### Gate 4 — TypeScript type check

```bash
cd apps/frontend && npx --no-install tsc --noEmit -p tsconfig.app.json && npx --no-install tsc --noEmit -p tsconfig.node.json
```

Expected: No output (zero type errors). Any error is a blocker. The root `tsconfig.json` has `files: []`, so a bare `tsc --noEmit` checks nothing.

Note: TypeScript strict mode is currently disabled (CODE-04 violation, PF-052). Once enabled, this gate will be stricter.

### Gate 5 — Frontend unit tests

```bash
cd apps/frontend && npm run test:coverage
```

Expected: every `src/**/*.test.ts` file passes.

### Gate 6 — Frontend build

```bash
cd apps/frontend && npm run build
```

Expected: the Vite build finishes without errors.

### Gate 7 — AI service tests

```bash
cd services/ai-service
source .venv/Scripts/activate   # Windows Git Bash
pytest
```

Expected: All tests pass. No real Anthropic API calls (all mocked per ai-service.md rules).

### Gate 8 — Secret scan

```bash
gitleaks detect --redact --no-banner
```

Run it from the repo root. Expected: `no leaks found`. It scans committed history, so it does not see uncommitted changes.

### Gate 9 — Mocked e2e

```bash
cd apps/frontend && npx --no-install tsc --noEmit -p tsconfig.e2e.json && CI=1 npm run e2e:mocked
```

Expected: 0 failed. Skipped tests must be `test.fixme` with a named bug. Run it after Gate 6, not alongside it.

## Quick mode (`/ci-check quick`)

For fast iteration (formerly `/test-all`): run only the test and lint gates, then report.

| Directory | Command |
|---|---|
| `apps/api` | `dotnet test PersonalFinance.slnx --verbosity normal` |
| `apps/frontend` | `npm run lint` |
| `apps/frontend` | `npx --no-install vitest run` |
| `services/ai-service` | `.venv/Scripts/python -m pytest` |

Report passed/failed/skipped counts per suite and lint errors/warnings. Quick mode is not enough before a push — run all gates then.

Type-check note: the frontend root `tsconfig.json` is references-only (`files: []`), so for a real check run `npx --no-install tsc --noEmit -p tsconfig.app.json` and `-p tsconfig.node.json` from `apps/frontend`.

## Report

List each gate with pass or fail and its counts. If a gate was meant to run and could not (missing tool, crash), write "not run" and the reason, never a pass: the loop treats those words as a failure. For gates that quick mode leaves out on purpose, say "quick mode: tests and lint only" and don't use the words "not run".

## If a gate fails

| Gate | Common cause | Fix |
|------|-------------|-----|
| dotnet build | Missing package reference | `dotnet restore PersonalFinance.slnx` |
| dotnet test | New code broke existing test | Fix the code, not the test (THINK-04) |
| npm run lint | ESLint error | Fix the linting issue; never disable rules inline |
| tsc -p tsconfig.app.json / tsconfig.node.json | Type error | Add proper types; never use `any` or `// @ts-ignore` |
| vitest | New code broke existing logic | Fix the code, not the test (THINK-04) |
| npm run build | Bad import or missing asset | Fix the import; Vite names the file |
| gitleaks | Secret in a commit | Stop, rotate the credential, then tell the owner |
| playwright | UI change, or a request without a stub | Fix the UI, or stub the new request; never weaken the assertion |
| pytest | Mock not set up | Ensure all Anthropic calls are mocked (ai-service.md) |

## Related

- Rules: `.claude/rules/governance.md` (CI-01 through CI-03)
- Run the AI service: `/docker-up ai-service`
- Backend tests only: `cd apps/api && dotnet test`
