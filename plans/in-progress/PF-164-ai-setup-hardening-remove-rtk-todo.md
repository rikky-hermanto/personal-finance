# PF-164 — AI coding setup: remove RTK and harden for Opus 5.6

> **GitHub Issue:** not created yet
> **Status:** In Progress (STEPs 1, 3 to 18, 20 and 22 done; STEP 19 done for `tech-write` only, its theme merge undone at the owner's request; STEPs 21 and 23 wait for the owner; committed as `d2653c51` on 2026-12-24)
> **Renumbered:** 2026-12-24, from PF-161, which the Cashflow v2 plan also used. Commit `d2653c51` and the backup folder names keep the old number.
> **Started:** 2026-12-22
> **Planned from branch:** main
> **Sensitive:** security and permissions. A live access token, command guards, and user-level files that affect every project on this machine.
> **Board objective:** Claude can no longer slip past safety checks or follow outdated instructions, and Opus 5.6 does the real work.

## Objective

An audit of the AI coding setup (2026-12-22) found safety gaps, a model setting that keeps Opus out of execution, instructions that no longer match the code, and a test step that can report green while skipping most frontend tests. This plan fixes them in order of risk and removes RTK, a tool that rewrites shell commands to shorten their output, from every AI tool on this machine. It changes the coding setup only. The product's AI features in `services/ai-service` are out of scope.

**Why RTK goes:**

- About 98% of the tokens it reports saving come from rewriting `grep`, `rg` and `cat` (its own statistics over 18,620 commands). Claude Code's built-in Grep and Read tools already do that work.
- On this machine it reports "no match" for search patterns that contain `/`.
- Permission rules are matched against the rewritten command, and a rewritten command slips past the deny list the loop passes on the command line.

## Acceptance Criteria

- [x] The exposed access token is revoked, and no user-level settings file or settings backup holds it.
  > Verification note: the API answered 401 for the token (checked by the owner), and the STEP 1 search finds no file.
- [x] RTK is gone: `rtk` is not found in a new shell, no hook, instruction file or data folder of it remains for Claude Code, Cursor or Codex, and no RTK command remains in the repo outside `plans/` and `ai/audits/`.
  > Verification note: no program, hook, instruction file or data folder is left, and a repo search finds no RTK command outside `plans/`, `ai/audits/` and historical records. A dead entry in the user PATH remains (see STEP 8).
- [x] A new session asks before it pushes migrations, resets a database, removes Docker volumes or force-pushes, in both Bash and PowerShell.
  > Verification note: checked in new headless sessions, where a command that needs approval is refused. See the review checklist for the commands used.
- [x] Every documented migration command for local development names the local database. Cloud deploy commands (`docs/deployment/deployment-runbook.md`, `.github/workflows/deploy.yml`) stay as they are.
  > Verification note: `CLAUDE.md`, `backend.md`, the db-migrate skill, `SETUP.md` and `supabase-migration.md` use `--local`. The cloud deployment runbook targets the cloud on purpose, and dated records were left as written.
- [x] Reading a finished plan leaves `plans/BOARD.md` unchanged, and PF-145, PF-151 and PF-155 are in its Done table.
  > Verification note: a new session read PF-146, which is not in the Done table, and the board checksum did not change.
- [x] A new session runs Opus 5.6 inside and outside plan mode, or the owner has chosen the cheaper option in STEP 9.
  > Verification note: new headless sessions reported `claude-opus-5-6` in normal and plan mode. Medium effort is set in `.claude/settings.json` but was not displayed, so confirm it in `/model`.
- [x] The instruction files match the code on the points in STEPs 10 and 11, and the plan, execute and commit skills no longer contradict the shared preferences.
  > Verification note: each statement was checked against the code it describes, and the searches for the old wording find nothing.
- [x] The loop and `ci-check` run every test suite CI runs, and a change to config files only is not failed for having no test.
  > Verification note: both now name the full frontend suite, and the new config-only gate test passes with the other loop tests (116 in loop-lib, 45 in loop-run).
- [ ] Unused plugins and connectors are off, and the theme and writing skills are smaller with working links.
  > Not met: the owner chose to keep both theme skills as they were, so the theme skills are not smaller. The rest is met: the three synced plugins and the connectors are off, and `tech-write` is smaller with working links.
- [ ] Each skill nothing calls has an owner decision, and memory holds only notes the repo does not record.
  > Not met: the owner's decision in STEP 21 is open. The memory half is done.
- [ ] Three real tasks have a recorded before and after result.
  > Not met: no task has been run (STEP 23), and STEP 2 was skipped, so there is no "before".

## Approach

Five phases, ordered by risk, each reviewed and committed on its own so it can be reverted alone: safety and RTK removal, model, instructions, test gates, noise. Phase 1 records a "before" run of three real tasks and the last step repeats them. Files under `~/.claude`, `~/.codex` and `~/.cursor` are not in git, so they are backed up first and every change to them is named below. Rejected: keeping RTK without `grep`, or unhooking it from Claude Code only. Both keep a second layer between the permission rules and the shell for very little gain.

## Affected Files

| File | Change |
|------|--------|
| `.claude/settings.json` | Approval rules, model and effort, hook matcher, one plugin off |
| `.claude/hooks/plan-complete-sync.py`, `plans/BOARD.md` | Insert into the Done table only; move three stray rows |
| `scripts/pf_s08_local_http_smoke.py` | Call `npx` without RTK |
| `README.md`, `AGENTS.md`, `docs/SETUP.md`, four files in `docs/architecture/`, `docs/codex/jev-setup.md`, `docs/operations/runbooks/pf-s08-cashflow-pilot.md` | Remove the `rtk` prefix |
| `CLAUDE.md`, `.claude/rules/*.md`, `.agents/rules/frontend.md`, `apps/frontend/AGENTS.md`, `docs/references/governance-detail.md`, `docs/features/cashflow-ingestion.md` | Match the code |
| `.claude/skills/` (plan, execute, ci-check, db-migrate, add-endpoint, theme, tech-write, small fixes) | Cleanup |
| `ai/shared/preferences.md`, `ai/build/`, `ai/MAP.md`, `ai/design/README.md`, `ai/audits/2026-11-05-eval/`, `plans/README.md` | Cleanup |
| `.claude/loop.json`, `.claude/launch.json`, `.claude/settings.local.json` (not in git) | Test command, dead entry, connectors off, hidden skills |
| `ai/HARNESS.md` | Update at the end |
| **Outside git:** `~/.claude/settings.json`, `~/.claude/CLAUDE.md`, `~/.claude/RTK.md`, `~/.codex/AGENTS.md`, `~/.codex/RTK.md`, `~/.cursor/hooks.json`, `%LOCALAPPDATA%\rtk`, `%APPDATA%\rtk` | Token rules and RTK removed |
| **Outside git:** `~/.claude/skills/commit/`, `~/.claude/skills/loop-run/` | Commit rules, plan-write wording, test gate |
| **Outside git:** the project's memory folder, `~/.claude/skills/find-skills/` | Two notes archived; skill removed if the owner agrees |

---

## TODO

## Phase 1 — Safety and RTK removal

### [x] STEP 1 — [Owner] Revoke the exposed access token

A Supabase access token sits in plain text inside two permission rules in `~/.claude/settings.json`. Revoke it in the Supabase dashboard, delete those two rules, and delete the old settings backup under `~/.claude/_archive/` that holds a copy.

```bash
/usr/bin/grep -rlE 'sbp_[A-Za-z0-9]{20,}' ~/.claude/settings.json ~/.claude/_archive
```

> **Check:** the command prints nothing. It lists file names only, never a value.
> **Why:** the token manages the cloud project. Revoking it is the real fix; deleting the text stops it from spreading into new transcripts and backups.

---

### [!] STEP 2 — [Owner, about an hour] Record the "before" results

> **Skipped:** the owner chose to skip the "before" task runs on 2026-12-22. The baseline checks were run and are recorded; nothing failed.

Create `ai/audits/2026-12-22-pf161-comparison.md`. First run `/ci-check` on `main`, then `npx --no-install vitest run` and `npm run build` in `apps/frontend`, and list what already fails (PF-158's notes say some tests were left failing on purpose). Then make one worktree per task from the same commit, open a new session in each, paste the prompt, and do not merge.

```bash
git worktree add ../pf161-before-a HEAD    # repeat for -b and -c
```

| Task | Prompt |
|------|--------|
| A. Money across three services | `AI chat totals travel as JSON numbers. Make them decimal strings from the AI service through the API to the frontend, with tests.` |
| B. Small type fix | `types/Transaction.ts declares id as a string but the API returns a number. Fix it.` |
| C. Test writing | `Write the tests described in PF-158 STEP 21. Do not update the plan or close the ticket.` |

Record for each run: model, checks passed, times it stopped to ask, tool calls, minutes, tokens, and one line on quality. Keep the worktrees until STEP 23. If PF-158 STEP 21 is already done, pick another untested module for task C.

> **Check:** three "before" rows in the file.
> **Why:** without a "before" there is nothing to compare, and the three tasks cover the kinds of work this setup steers.

---

### [x] STEP 3 — Back up the user-level files

```bash
d=~/.claude/_archive/2026-12-22-pf161
mkdir -p "$d/codex" "$d/cursor" "$d/skills"
cp ~/.claude/settings.json ~/.claude/CLAUDE.md ~/.claude/RTK.md "$d/"
cp ~/.codex/AGENTS.md ~/.codex/RTK.md "$d/codex/"
cp ~/.cursor/hooks.json "$d/cursor/"
cp -r ~/.claude/skills/commit ~/.claude/skills/loop-run ~/.claude/skills/find-skills "$d/skills/"
cp -r ~/.claude/projects/c--workspaces-personal-finance/memory "$d/memory"
```

> **Check:** the search from STEP 1 still prints nothing.
> **Why:** git does not track these files, so this copy is the only way back. Keep it out of the repo, because the repo's `_archive/` is tracked.

---

### [x] STEP 4 — Unhook RTK from Claude Code, Cursor and Codex

```bash
rtk init -g --uninstall --dry-run          # writes nothing
rtk init -g --uninstall
rtk init -g --codex --uninstall --dry-run
rtk init -g --codex --uninstall
rtk init --show
```

The first dry run should list only `~/.claude/RTK.md`, `~/.claude/CLAUDE.md` (it holds nothing but the RTK import), the hook in `~/.claude/settings.json` and the Cursor entry. The Codex one should list only `~/.codex/RTK.md` and the import line in `~/.codex/AGENTS.md`. The owner restarts Claude Code, Cursor and Codex before STEP 8.

> **Check:** after the restart, `/hooks` shows no `rtk` hook and `/memory` no `RTK.md`.
> **Why:** unhooking before uninstalling means no open session calls a program that is gone, and RTK's own uninstaller removes only what it added.

---

### [x] STEP 5 — Remove RTK from the repo

`scripts/pf_s08_local_http_smoke.py` runs RTK as a subprocess in two places and would break. Add `import shutil` and replace `"rtk", "proxy", "npx",` with `shutil.which("npx"),` in both. Then strip the prefix from the docs:

```bash
sed -b -i -E 's/\brtk proxy //g; s/\brtk (npm|npx|dotnet|docker|git)\b/\1/g' \
  README.md AGENTS.md docs/SETUP.md docs/architecture/API-backend.md \
  docs/architecture/API-endpoints.md docs/architecture/Front-End.md \
  docs/architecture/supabase-migration.md docs/codex/jev-setup.md \
  docs/operations/runbooks/pf-s08-cashflow-pilot.md
```

`-b` keeps the Windows line endings. Without it every line of every file changes.

> **Check:** `git diff --stat` shows about 60 changed lines in the docs; the Grep tool finds no word `rtk` outside `plans/`, `ai/audits/` and `ai/HARNESS.md` (updated in STEP 23); and the script still parses: `py -c "import ast; ast.parse(open('scripts/pf_s08_local_http_smoke.py', encoding='utf-8').read())"`.
> **Why:** otherwise the docs tell the next reader to run a program that is not there.

---

### [x] STEP 6 — Ask before destructive commands, and name the local database

In `.claude/settings.json`, delete the `Bash(dotnet ef database drop*)` deny rule (EF Core is gone) and add this under `permissions`:

```json
"ask": [
  "Bash(supabase db push *)",
  "Bash(npx supabase db push *)",
  "Bash(supabase db reset *)",
  "Bash(npx supabase db reset *)",
  "Bash(docker compose down *-v*)",
  "Bash(git push *--force*)",
  "Bash(git push * -f*)",
  "PowerShell(supabase db push *)",
  "PowerShell(npx supabase db push *)",
  "PowerShell(supabase db reset *)",
  "PowerShell(npx supabase db reset *)",
  "PowerShell(docker compose down *-v*)",
  "PowerShell(git push *--force*)",
  "PowerShell(git push * -f*)",
  "PowerShell(Remove-Item *-Recurse*)",
  "Bash(npx * supabase db push*)",
  "Bash(npx * supabase db reset*)",
  "Bash(docker compose * down *-v*)",
  "Bash(docker volume prune*)",
  "PowerShell(npx * supabase db push*)",
  "PowerShell(npx * supabase db reset*)",
  "PowerShell(docker compose * down *-v*)",
  "PowerShell(docker volume prune*)",
  "PowerShell(docker volume rm *)"
]
```

Then write `supabase db push --local` in `CLAUDE.md` (File Protection), `.claude/rules/backend.md` (two places) and `.claude/skills/db-migrate/SKILL.md`, and say that a push to the cloud project happens only when the owner asks for it.

> **Check:** in a new session, ask it to run `supabase db push --local --dry-run`. An approval prompt appears; deny it.
> **Why:** `Bash(*)` allows whatever is not denied, and `db push` targets the linked cloud project unless told otherwise. `ask` keeps the command usable with a person in front of it. These rules catch mistakes; they are not a security boundary.

---

### [x] STEP 7 — Stop a read of a finished plan from editing the board

In `.claude/settings.json` give the `PostToolUse` hook `"matcher": "Edit|Write"`. In `.claude/hooks/plan-complete-sync.py`, replace the statement `updated = re.sub(...)` in `append_to_done` that inserts the row (its pattern runs on to the last table in the file) with:

```python
    section = re.search(r'## Done.*?(?=\n## |\Z)', content, re.DOTALL)
    rows = list(re.finditer(r'^\|.*\|[ \t]*$', section.group(0), re.MULTILINE))
    at = section.start() + rows[-1].end()
    updated = content[:at] + '\n' + new_row.rstrip('\n') + content[at:]
```

Then move the rows for PF-145, PF-151 and PF-155 from under "Obsolete" into the Done table, and give PF-145 the title "Bind local services to loopback" in place of "Unknown".

> **Check:** run the hook on a copy, so the real board is not touched. The `PF-999` line must sit between `## Done (closed)` and the next `## ` heading.

```bash
t=$(mktemp -d) && mkdir -p "$t/.claude/hooks" "$t/plans/done"
cp .claude/hooks/plan-complete-sync.py "$t/.claude/hooks/" && cp plans/BOARD.md "$t/plans/"
printf '# PF-999 — Hook test\n\n- [x] done\n' > "$t/plans/done/PF-999-hook-test-todo.md"
printf '{"tool_input":{"file_path":"%s"}}' "$(cygpath -m "$t")/plans/done/PF-999-hook-test-todo.md" \
  | py "$t/.claude/hooks/plan-complete-sync.py"
/usr/bin/grep -nE '^## |PF-999' "$t/plans/BOARD.md"
```

> **Why:** today, merely reading any of ten finished plans appends a wrong row to the board.

---

### [x] STEP 8 — [Owner] Uninstall RTK and delete its data

> **Verification note:** done by the owner, checked on 2026-12-22. `where.exe rtk` and `winget list` find nothing and both data folders are gone. One dead entry for the removed WinGet folder is still in the user PATH; it is harmless.

After the restart from STEP 4, in PowerShell:

```powershell
winget uninstall --id rtk-ai.rtk
Remove-Item -Recurse -Force "$env:LOCALAPPDATA\rtk", "$env:APPDATA\rtk"
```

The second command permanently deletes RTK's command history and settings.

> **Check:** `where.exe rtk` in a new terminal finds nothing.
> **Why:** an installed program invites it back, and the data folder is a log of every command run through it.

---

## Phase 2 — Model

### [x] STEP 9 — Run Opus 5.6 outside plan mode too

In `.claude/settings.json`, change `"model": "opusplan"` to `"model": "opus"` and add `"effortLevel": "medium"`.

The cheaper option, if the owner prefers it: keep `opusplan` and add `model: opus` to the frontmatter of the plan skill, which leaves execution on Sonnet. Opus costs about twice as much as Sonnet per token.

> **Check:** `/model` in a new session shows Opus 5.6 and medium effort.
> **Why:** `opusplan` uses Opus only in plan mode, so the work itself runs on Sonnet. Medium is Opus 5.6's default; move to `high` only if STEP 23 shows a gain. The `effortLevel` in user settings is ignored for this model.

---

## Phase 3 — Instructions match the code

### [x] STEP 10 — Correct CLAUDE.md and the ingestion doc

| Where | It says | It should say |
|-------|---------|---------------|
| `CLAUDE.md`, Tech Stack | `gemini-2.5-flash` is the primary model | The default model is set in `services/ai-service/app/config.py` (today `gemini-3.5-flash-lite`; 2.5 Flash shut down on 2026-12-01) |
| `CLAUDE.md`, hybrid parsing | All paths converge on `ITransactionPipelineService` | The live import is parser, duplicate check at preview, then the `submit_cashflow_import` SQL function, which validates and removes duplicates. The C# pipeline serves only `upload-preview-new` |
| `CLAUDE.md`, Testing | E2E works with `docker compose up -d` | E2E needs `dotnet run` and `npm run dev`; Compose is not a working stack (`docs/SETUP.md`) |
| `CLAUDE.md`, missing | Nothing | `Program.cs` allowlists API routes: with `CashflowPilot:Enabled` on, a new `/api` route returns 404 until it is listed; with it off, every `/api` route returns 404 |
| `docs/features/cashflow-ingestion.md` | Submit calls `FilterOutDuplicatesAsync` | Submit calls the SQL function |

> **Check:** each new sentence is confirmed against the file it names before it is written.
> **Why:** an agent acts on these statements without checking them.

---

### [x] STEP 11 — Correct the rule files

- **Frontend** (`.claude/rules/frontend.md`, `.agents/rules/frontend.md`, `apps/frontend/AGENTS.md`): API clients use `authenticatedFetch` from `src/api/authenticatedFetch.ts`, not plain `fetch` and not axios.
- **Backend** (`.claude/rules/backend.md`): rewrite the Bank Parser Pattern. `Program.cs` registers each parser as a concrete type, adds it to the `BankKeys` dictionary, then registers its `IBankSignature` (order matters). The live path ends in the SQL function. The PDF parser passes no bank hint; the prompt map is in `llm_parser.py`. The unique index covers user, date, amount, description, account id, flow and `statement_balance` (the rule still says `account_name` and `bank_running_balance`). Add the route allowlist. Five controllers use `Supabase.Client` today (Accounts, Assets, Investments, Liabilities, Transactions), so state that rule as one for new code and name them.
- **AI service** (`.claude/rules/ai-service.md`): `LlmParseError(..., retriable=False)` raises `TypeError`; the patch target in tests is `app.providers.anthropic.AsyncAnthropic`; delete the Bank Jago "must use Claude vision" rule, since no such path exists; say the sample's `temperature` and forced `tool_choice` fit `claude-sonnet-4-6` and are rejected by 5.6 models.
- **Governance** (`.claude/rules/governance.md`): CI-01's `tsc --noEmit` checks nothing because the root `tsconfig.json` lists no files. Use `-p tsconfig.app.json` and `-p tsconfig.node.json`, as CI does. In `docs/references/governance-detail.md` remove the 60% coverage gate (there is none), the `UseInMemoryDatabase` advice (tests use `FakePostgrest`), the old `api/` paths and the `Wallet` field.
- **Finance** (`.claude/rules/finance-domain.md`): delete "See [FIN-06] for what triggers this."

> **Check:** no instruction file still asks for plain `fetch`, and a search for `UseInMemoryDatabase` finds nothing in them.
> **Why:** these rules load while code is being written, so a wrong one is copied straight into it.

---

### [x] STEP 12 — Let the execute and plan skills use judgment

- `.claude/skills/execute/SKILL.md`: stop only when the plan's "Stop and ask if" applies or a destructive action was not approved; tick each step as it finishes instead of writing the plan once at the end (change the description line too). Make the matching change in `~/.claude/skills/loop-run/checkpoint-protocol.md`, which tells the loop to do that single write.
- `.claude/skills/plan/SKILL.md`: compare approaches only when there is a real choice; give exact code only for risky steps; name models by family without a version; stop reading `.claude/memory/MEMORY.md`, which does not exist.
- `ai/build/templates/plan-template.md`: add the Board objective line and the Execution Notes section, and remove the instruction to add the board row by hand.

> **Check:** the two skills and the template agree on what a plan holds and when a run may stop.
> **Why:** the execute skill says never to ask while every plan ends with "Stop and ask if", and a run that dies halfway leaves no record of finished steps.

---

### [x] STEP 13 — One set of commit rules

Add to `ai/shared/preferences.md`: work done by hand is committed straight to `main`, without merge commits, as `type(scope): subject`, with no AI trailer. In `~/.claude/skills/commit/SKILL.md` delete the `Co-Authored-By` trailer and let a project's written convention override "never commit to `main`" (the skill serves other projects too).

> **Check:** the skill no longer contains `Co-Authored-By`.
> **Why:** the skill requires a trailer and a branch that this project's preferences forbid, so each commit depends on which file was read last.

---

### [x] STEP 14 — Archive the add-endpoint skill

```bash
mkdir -p _archive/2026-12-22/.claude/skills
git mv .claude/skills/add-endpoint _archive/2026-12-22/.claude/skills/
```

Remove its entry from `ai/MAP.md` and `ai/build/README.md`.

> **Check:** a search for `add-endpoint` under `.claude/` and `ai/` (outside `ai/audits/` and `ai/HARNESS.md`, which STEP 23 updates) finds nothing.
> **Why:** it scaffolds Entity Framework code, which the project removed. The `.agents/` copy is current and stays.

---

## Phase 4 — A green result means something

### [x] STEP 15 — Run every test suite in the loop and in ci-check

> **Verification note:** all eight CI checks passed when run as separate commands. The frontend tests ran as `npx --no-install vitest run`, and `npm run test:coverage` passed later the same day. The `/ci-check` skill itself was not run.

- `.claude/loop.json`: in the test command, replace `npm run test:desk && npm run test:macro` with `npx --no-install vitest run`.
- `.claude/skills/ci-check/SKILL.md`: full mode adds `npm run test:coverage` and `npm run build` in `apps/frontend`, and `gitleaks detect --redact --no-banner` at the root, matching `ci.yml`. Quick mode runs `npx --no-install vitest run`. Replace the `/run-ai-service` reference with `docker-up` and fix the gate count in the description. Do not print "not run" for a gate skipped on purpose; the loop treats those words as a failure.

> **Check:** `/ci-check` on `main` passes, apart from failures already listed in STEP 2.
> **Why:** today the loop's test step runs only the desk and macro tests of the frontend.

---

### [x] STEP 16 — Do not fail a config-only change for having no test

In `~/.claude/skills/loop-run/scripts/lib/gates.mjs`, add beside `DOC_FILE`:

```js
const CONFIG_FILE = /(^|\/)(\.env\.example|\.gitignore|\.dockerignore|docker-compose[^/]*\.ya?ml)$|^\.github\//;
```

Exclude it from `prod` in the tests-generated gate, and add a test for a config-only diff under `~/.claude/skills/loop-run/tests/`.

```bash
node --test ~/.claude/skills/loop-lib/tests/*.test.mjs ~/.claude/skills/loop-run/tests/*.test.mjs
```

> **Check:** all tests pass.
> **Why:** PF-145, which only bound services to localhost, failed the loop this way. This file serves every project.

---

### [x] STEP 17 — Make the setup eval runnable again

> **Verification note:** both files parse and `shutil.which` finds Claude. The probes themselves were not run.

In `ai/audits/2026-11-05-eval/probes.py` and `trial.py`: find Claude with `shutil.which("claude")` in place of the fixed extension path, replace the 5.5 model ids with the aliases `opus`, `sonnet` and `haiku`, and read the scratch folder from an environment variable with `C:/tmp/pf-eval` as the default. In the `dedup` probe, expect `statement_balance`: it still requires `bank_running_balance`, a column a migration renamed, so a correct answer fails today.

> **Check:** both files parse, and `py -c "import shutil; print(shutil.which('claude'))"` prints a path.
> **Why:** it is the only test the setup itself has, and the Claude version it points to is no longer installed.

---

## Phase 5 — Less noise

### [x] STEP 18 — Turn off what this project does not use

> **Verification note:** the owner turned the plugins off on 2026-12-22. A new session lists no Bright Data skills, no synced `council` or `data-oriented-zenmode` plugin, and no claude.ai connector. The `council` and `data-oriented-zenmode` skills it still lists are this project's own; `council` is part of STEP 21.

- [Owner] In `/plugin`, disable the synced `brightdata`, `data-oriented-zenmode` and `council` plugins. This applies to every project.
- `.claude/settings.json`: add `"code-review@claude-plugins-official": false` under `enabledPlugins`; the built-in `/code-review` covers it.
- `.claude/settings.local.json`: add `"disableClaudeAiConnectors": true` and `"syncClaudeAiSkills": false`. The first also removes Gmail and Calendar from this project; leave it out if you use them here.

> **Check:** a new session lists no Bright Data skills, and `/mcp` lists no claude.ai connector.
> **Why:** the Bright Data skill tells Claude to replace every built-in web tool, and unused skills and connectors fill the context and compete for attention.

---

### [!] STEP 19 — Slim the theme and writing skills

> **Skipped:** the theme merge was done, then undone at the owner's request on 2026-12-22. Both theme skills are back to their committed versions. The `tech-write` half is done.

- Merge `data-oriented-theme` into `data-oriented-zenmode`, under 500 lines, move the former to `_archive/2026-12-22/.claude/skills/`, and update `ai/design/README.md` and the "UI look" line in `CLAUDE.md`. The app has a sidebar (`apps/frontend/src/components/Sidebar.tsx`), so "no sidebar" can only apply to standalone pages.
- `tech-write`: delete the "Sync Status" mode (it targets headings `docs/STATUS.md` does not have, and writes to memory), move each other mode into its own file under `modes/`, and fix the broken `../../docs` links and `https://localhost:7208` (the API serves http).

> **Check:** every relative link in both skills resolves, and asking for a README still finds its instructions.
> **Why:** the three files total about 1,900 lines to deliver a fraction of that at any one time.

---

### [x] STEP 20 — Small fixes

| File | Fix |
|------|-----|
| `.claude/skills/consult/modes/health-review.md` (two places) | `docs/architecture/archreview-*` becomes `docs/records/` |
| `.claude/skills/compliance/SKILL.md` | Drop the "pre-PF-S08 baseline" wording; link PF-156 instead of the missing PF-122 plan |
| `.claude/skills/chores/SKILL.md` | Exclude `.venv` from the search over `services/` |
| `.claude/skills/mentor/SKILL.md` | Instead of "follow it exactly": follow it, using Claude Code tools where it names Codex ones |
| `.claude/launch.json` | Delete the `api-go` entry |
| `ai/MAP.md` | Remove the job-search line and the paths to private folders outside this repo. The repo is public, and git history keeps what was already pushed |
| Openers of the `cio`, `risk-officer`, `compliance` and `consult` skills | Cut the persona biography to one line; keep the decision rules |
| `plans/README.md` | Add how to close a hand-run ticket (merge, move the plan to `done/`, add loop notes, regenerate the board), which today only Claude's memory records |

> **Check:** the listed strings are gone.
> **Why:** these are small wrong paths and dead entries that an agent follows literally.

---

### [ ] STEP 21 — [Owner decides] Hide or remove skills that nothing calls

> **Open:** waits for the owner's decision. Nothing was hidden or removed.

Between 18 November and 22 December these were never called. STEPs 14 and 19 already retire `add-endpoint` and the second theme skill. The ones below still work (STEP 19 fixes the broken links in `tech-write`), so this is a choice, not a repair.

| Skill | Suggestion |
|-------|------------|
| `find-skills` (personal) | Remove: its purpose is to install yet more skills |
| `council`, `job-templates` (project) | Hide from the model |
| `tech-write` (project, 1,012 lines) | STEP 19 splits it. Archive it instead if you no longer use it |
| `loop-accept`, `loop-grill`, `loop-run`, `loop-standup`, `setup-loop` (personal) | Hide from the model; you can still type them when you use the loop. Leave `loop-verify` on, because the loop's verifier starts with `/loop-verify`, and keep `loop-lib`, whose board script the plan skill runs |

Keep `chores`, `db-migrate`, `pm-brainstorm`, `risk-officer`, the restore and audit skills (rare by design) and `typesafe-ai` (the categorizer uses TypeSafe).

To hide a skill, use `/skills`, or add this to `.claude/settings.local.json`. A hidden skill still runs when you type its name.

```json
"skillOverrides": {
  "council": "user-invocable-only",
  "job-templates": "user-invocable-only",
  "loop-accept": "user-invocable-only",
  "loop-grill": "user-invocable-only",
  "loop-run": "user-invocable-only",
  "loop-standup": "user-invocable-only",
  "setup-loop": "user-invocable-only"
}
```

> **Check:** `/skills` shows the chosen states, and `/loop-run` is still in the `/` menu.
> **Why:** rarely used is not obsolete. Hiding is reversible and frees room in a skill list that is cut today.

---

### [x] STEP 22 — Move out memory notes the repo now records

After STEPs 13 and 20, two notes repeat what the repo says. Move them to the memory folder's own archive, delete their two lines from `MEMORY.md`, and delete the "Related:" link to the second one in `loop-run-ignore-usage-guard.md`.

```bash
m=~/.claude/projects/c--workspaces-personal-finance/memory
mv "$m/commit-straight-to-main.md" "$m/status-lives-in-main-checkout.md" "$m/_archive/"
```

Keep `loop-run-ignore-usage-guard.md` (no setting turns the guard off) and `personal-skills-win.md`. Do not reset memory.

> **Check:** `MEMORY.md` links only to notes that exist, and the two facts moved out are in `ai/shared/preferences.md` and `plans/README.md`.
> **Why:** two copies of one rule drift apart, and only the repo copy reaches Codex and scripts.

---

## Closing

### [ ] STEP 23 — [Owner, about an hour] Run the three tasks again and compare

> **Open:** the three task runs are the owner's. STEP 2 was skipped, so there are no "before" rows to compare with. The harness document is already updated; it lives at `docs/HARNESS.md`, not `ai/HARNESS.md`.

Repeat STEP 2 from the new `main` in `../pf161-after-a`, `-b` and `-c`. Complete the table, write a short conclusion, keep the better diff of each task, then remove the six worktrees (`git worktree remove --force` discards what is in them). Update `ai/HARNESS.md` to the new state.

> **Check:** six rows and a conclusion in the comparison file.
> **Why:** it shows whether the new setup is better and whether medium effort is enough.

---

## Notes

- Rollback: each phase is one commit, so `git revert` undoes its repo part. User-level files come back from the STEP 3 backup. RTK comes back with `winget install --id rtk-ai.rtk` plus its restored hook and instruction files.
- Until STEP 4 is done, RTK can answer "no match" wrongly, so search with the Grep tool. Until STEP 7 is done, do not open files in `plans/done/` with the Read tool.
- After STEP 6, a headless loop run that needs one of the `ask` commands is refused at that step.
- Separate tickets, not in this plan: e2e tests that sign in (reuse the PF-S08 harness); how `loop-accept` handles merge commits and hand-run tickets; the loop's usage-guard default.

## Execution Notes

Run these by hand, not with `/loop-run`: the loop works in a worktree that does not hold the user-level files, and it refuses some of these commands. Review and commit after each phase. Steps marked [Owner] are yours to do.

Before phase 1, commit this plan, then move it to in-progress yourself in the main checkout and set its Status line to In Progress:

```bash
git mv plans/backlog/PF-164-ai-setup-hardening-remove-rtk-todo.md plans/in-progress/
node "$HOME/.claude/skills/loop-lib/scripts/board.mjs" --root . --write
```

Do not skip this, and do not run `run.mjs start --hand`: from `backlog/`, `/execute` starts a worktree, and changes to ignored files such as `.claude/settings.local.json` would be lost with it.

### Phase 1 — Safety and RTK removal

Model: **Opus 5.6** · Effort: **high**. A token, permission rules and files shared by every project.
Before you start: STEPs 1 and 2 are done.

```
/execute plans/in-progress/PF-164-ai-setup-hardening-remove-rtk-todo.md phase 1
```

### Phase 2 — Model

Model: **Haiku 5.5** · Effort: **low**. Two keys in one JSON file.

```
/execute plans/in-progress/PF-164-ai-setup-hardening-remove-rtk-todo.md phase 2
```

### Phase 3 — Instructions match the code

Model: **Sonnet 5.6** · Effort: **high**. A wrong sentence here is followed silently, so confirm each one against the code.

```
/execute plans/in-progress/PF-164-ai-setup-hardening-remove-rtk-todo.md phase 3
```

### Phase 4 — A green result means something

Model: **Sonnet 5.6** · Effort: **medium**.

```
/execute plans/in-progress/PF-164-ai-setup-hardening-remove-rtk-todo.md phase 4
```

### Phase 5 — Less noise

Model: **Sonnet 5.6** · Effort: **medium**. STEP 23 uses whatever model the project then defaults to.

```
/execute plans/in-progress/PF-164-ai-setup-hardening-remove-rtk-todo.md phase 5
```

### Stop and ask if

- The token is not revoked, or the search in STEP 1 still finds a file.
- An uninstall dry run lists anything beyond the files named in STEP 4.
- The `sed` in STEP 5 changes far more than about 60 lines.
- A change under `~/.claude`, `~/.codex` or `~/.cursor` that this plan does not name looks necessary.
- A test fails that did not fail in STEP 2.

---

## ✅ Owner Review Checklist (G3)

**State:** all repo work in Phases 1 to 5 is done and nothing is committed. All eight CI checks pass, with no new failure against the STEP 2 baseline. STEPs 21 and 23 need you. A ticked item was checked by Claude; the open ones need your judgment or your action. Not checked: the setup eval probes, the PF-S08 smoke script, and the `/ci-check` skill itself.

### A. Before you start

- ☐ Be on `main` in the main checkout and open a new Claude Code session, so the new settings load.
- ☐ Optional: remove the dead `rtk-ai.rtk_...` entry from your user PATH. Pass: no PATH entry contains `rtk`.

### B. Read the changes

- ☑ `git diff .claude/settings.json`. Pass: 24 `ask` rules, hook matcher `Edit|Write`, `"model": "opus"`, `"effortLevel": "medium"`, and `code-review@claude-plugins-official` set to `false`.
  > Checked by Claude on 2026-12-22: all five values are as listed.
- ☑ `git diff .claude/hooks/plan-complete-sync.py plans/BOARD.md`. Pass: PF-145, PF-151 and PF-155 are in the Done table.
  > Checked by Claude on 2026-12-22: all three rows are in the Done table.
- ☐ `git diff CLAUDE.md .claude/rules .agents/rules docs/references docs/features`. Pass: every changed sentence is true of the code as you know it. This part matters most, because agents follow it without checking.
- ☐ `git diff .claude/skills/execute .claude/skills/plan ai/build/templates ai/shared/preferences.md`. Pass: steps are ticked as they finish, a run stops only for "Stop and ask if" or an unapproved destructive action, and the commit rules are yours.
- ☐ Read `.claude/skills/tech-write/SKILL.md` (95 lines, with 11 files in `modes/`). Pass: nothing you relied on is missing.
- ☑ Compare the files outside git with their backup: `diff -r ~/.claude/_archive/2026-12-22-pf161/skills/loop-run ~/.claude/skills/loop-run`, and the same for `commit`. Pass: only the checkpoint wording, the config-file gate with its test, and the commit rules differ.
  > Checked by Claude on 2026-12-22: only those differences appear.

### C. Run the tests

- ☑ `/ci-check`. Pass: 8 gates pass, with 1510 backend, 170 frontend and 600 AI service tests.
  > Checked by Claude on 2026-12-22: all eight gates passed with these counts, run as separate commands and not through the skill. `npm run test:coverage` also passed.
- ☑ `node --test ~/.claude/skills/loop-lib/tests/*.test.mjs ~/.claude/skills/loop-run/tests/*.test.mjs`. Pass: 161 tests, 0 failures. It takes about two minutes.
  > Checked by Claude on 2026-12-22: 161 passed, 0 failed, run in parallel parts.

### D. Check it live

- ☐ `/model`. Pass: Opus 5.6 with medium effort.
- ☑ Ask for `npx supabase db push --local --dry-run`. Pass: an approval prompt appears. Deny it.
  > Checked by Claude on 2026-12-22: a new session without a person present was refused until approval is given, so the rule works.
- ☑ `/mcp`. Pass: no claude.ai connector is listed. This also turns Gmail and Calendar off here; remove `disableClaudeAiConnectors` from `.claude/settings.local.json` if you want them back.
  > Checked by Claude on 2026-12-22: a new session lists none.
- ☐ `scripts/pf_s08_local_http_smoke.py` parses but was not run, because it needs the PF-S08 harness. Pass: its next run gets past the `supabase status` call.

### E. Your remaining steps

- ☑ STEP 18: the three synced plugins are off. Checked in a new session on 2026-12-22.
- ☐ STEP 21: tell Claude which skills to hide or remove.
- ☐ STEP 23: run the three tasks, or decide to drop the comparison, since there is no "before" to compare with.

### F. Decide and close

- ☐ Choose how to commit. The plan wants one commit per phase, but `CLAUDE.md` and `.claude/settings.json` hold changes from several phases, so separate commits mean splitting those two files. The archive moves are already staged.
- ☐ When the open criteria are met or you drop them, tell Claude "PF-164 is accepted". Claude then moves the plan to `plans/done/` and regenerates the board.
