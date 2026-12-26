# AI harness: where we stand

The AI coding setup of this project, checked on 2026-12-22. The fixes from that check are ticket PF-164 on the [board](../plans/BOARD.md) (PF-161 in commits and backups before 2026-12-24). They are applied except for the owner's steps: deciding which unused skills to hide, and comparing three real tasks.

## Position

For a solo developer, the number of layers is enough. What was missing is reliability: guards that actually hold, and checks that are actually complete. PF-164 addressed both. Until real tasks confirm it, we don't add agents or personas, a memory server, a new eval platform or a more autonomous loop.

## Layers

| Layer | State | Built into Claude Code | What we added |
|---|---|---|---|
| Scaffolding | In use | CLAUDE.md, rules, skills, auto memory, worktrees | [Job map](../ai/MAP.md), plan folders with a generated board, [CI](../.github/workflows/ci.yml) |
| Agent harness | In use | Agent loop, permissions, hooks, plan mode | [`Bash(*)` with 7 deny and 24 ask rules](../.claude/settings.json), a board sync hook, three notification and logging hooks, 19 project and 20 personal skills |
| Eval harness, coding setup | Partial | `claude plugin eval` | The loop verifier (2 saved passing verdicts), [13 probes from 5 November](../ai/audits/2026-11-05-eval/probes.py), repaired to find the installed Claude but not rerun yet, 1 Codex eval case |
| Eval harness, product AI | In use | Nothing | [Datasets, graders and budgets](../services/ai-service/evals/README.md); CI runs only the offline injection gate, through pytest |
| Orchestration | Partial | Subagents, workflows, worktrees | [Loop engine](../.claude/loop.json) made of 7 personal skills (recent tickets were run by hand, the last started on 27 November; the last entry in its metrics is from 26 October), two Claude GitHub workflows |

We have no custom subagents, custom commands, `.mcp.json` or `CLAUDE.local.md`.

**Context and model.** About 21 KB of instruction files load at session start (CLAUDE.md, shared preferences, one always-on rule and the memory index), before skill descriptions and connector instructions. Five other rule files load only for matching paths. The project sets `opus` at medium effort, inside and outside plan mode.

## What an agent can check its work with

These are the application's tests, not an eval harness.

| Check | Size | Can an agent trust a pass? |
|---|---|---|
| `dotnet test` | 110 test files | Yes |
| `pytest` | 49 test files, LLM calls mocked | Yes |
| Lint and type check | ESLint, two tsconfig files | Yes, with `-p tsconfig.app.json` and `-p tsconfig.node.json`. Plain `tsc --noEmit` checks nothing here |
| Vitest | 22 test files | Yes: the loop, `ci-check` and CI all run every file |
| Playwright | 82 mocked tests on a fake API (in CI), 8 live journeys (nightly) | Yes. 9 mocked tests are marked fixme for known app bugs |

## Weak points found, in the order we fixed them

| # | Weak point | Status |
|---|---|---|
| 1 | Permission rules saw a command after RTK had rewritten it, and nothing asked before a database reset, `docker compose down -v` or a force push written after the branch name | Fixed: RTK is uninstalled, and 24 rules ask first |
| 2 | A plain `supabase db push` goes to the cloud project | Fixed: the docs use `--local`, and every push asks |
| 3 | Work ran on Sonnet unless the model was switched by hand | Fixed |
| 4 | Instructions trailed the code: model name, import path, API client, route allowlist, parser registration, type check | Fixed |
| 5 | A green result could be partial | Fixed |
| 6 | Synced plugins, connectors and overlapping skills compete for attention, and the skill list is too long to load in full | Partly: connectors are off for this project and two skills are retired. The owner still turns off the synced plugins and decides on unused skills |
| 7 | Playwright specs cannot rely on a signed-in user | Fixed in PF-162 |
| 8 | Seven folders under `.worktrees/`, two of them no longer registered with git | Not planned. Check for unsaved work before removing any |

## Standing points

- A rule that must always hold becomes a permission rule or a hook, not capital letters in CLAUDE.md.
- The finance invariants, the loop verifier and its gates stay. The tests-generated gate no longer fails a ticket that only changes config files.
- Memory is not reset. A note moves out once the repo records the same thing.
- A skill is retired when it is obsolete (its target is gone, something supersedes it, or it was a one-time job), not because it is rarely used. A dormant one can be hidden from the model and still be typed by name.
- The Codex layer (`AGENTS.md`, `.agents/`, `.codex/`) stays next to the Claude setup.
- The product's AI features are a separate matter from the coding setup.

## Skill use, 18 November to 22 December

| Set | Total | Called at least once | Never called |
|---|---|---|---|
| Project | 19 | `execute` (10), `mentor` (6), `plan` (6), `docker-up` (4), and `ci-check`, `cio`, `compliance`, `consult` once each | 11. One was retired in PF-164: `add-endpoint` (it built Entity Framework code, which the project removed) |
| Personal | 20 | 9 | 11, including all seven loop skills |

The counts come from local session transcripts, which are deleted after about a month. They miss skills read as plain files (the UI theme, for example) and anything run from Codex. The loop's scripts are used although its skills were not called: the plan skill runs the board script, and hand runs record their status through the run script.

## Keeping this current

Check again after the PF-164 task comparison, and whenever a skill, hook or permission rule is added. Sources: `.claude/settings.json`, `.claude/skills/`, `.claude/loop.json`, `.github/workflows/ci.yml`, `.loop/metrics.jsonl`, and the earlier notes in [ai/audits/](../ai/audits/).
