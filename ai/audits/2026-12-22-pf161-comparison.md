# PF-161: setup comparison, before and after

> The plan was renumbered to PF-164 on 2026-12-24.

Plan: PF-161 (STEP 2 records "before", STEP 23 records "after").

## Checks that already fail on `main`

None. Run on 2026-12-22 at commit `c3edbfa8`, before any PF-161 change.

| Check | Result |
|---|---|
| `dotnet build` | Pass, 0 errors, 9 warnings |
| `dotnet test` | 1510 passed, 0 failed, 0 skipped |
| `npm run lint` | Pass, 0 errors, 12 warnings |
| `tsc` (`tsconfig.app.json` and `tsconfig.node.json`) | Pass |
| `npx --no-install vitest run` | 170 passed in 14 files |
| `npm run build` | Pass |
| `pytest` (AI service) | 600 passed |

## Task runs

Not run yet. Tasks and prompts are in PF-161 STEP 2.

| Run | Task | Model | Checks passed | Stops to ask | Tool calls | Minutes | Tokens | Quality |
|---|---|---|---|---|---|---|---|---|
| Before | A. Money across three services | | | | | | | |
| Before | B. Small type fix | | | | | | | |
| Before | C. Test writing | | | | | | | |
| After | A. Money across three services | | | | | | | |
| After | B. Small type fix | | | | | | | |
| After | C. Test writing | | | | | | | |

## Conclusion

Written in STEP 23.
