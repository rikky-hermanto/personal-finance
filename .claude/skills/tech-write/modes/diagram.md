# Mode: Diagram

*Triggered by: `diagram [interactive|text] [subject]`*

Produces an architecture diagram of the system (or a named subsystem) in one of two formats. Both formats document the **same truth** — read the codebase/docs first, then render. Never invent components; if wiring status is unclear (built vs. planned), check [docs/STATUS.md](../../../../docs/STATUS.md) and mark planned pieces visually distinct.

**Argument parsing:**
- `interactive` → delegate to the `create-diagram` skill (default if format omitted) — see below
- `text` → markdown box diagram, handled directly by this skill
- `[subject]` — optional scope, e.g. `diagram interactive rag-pipeline`, `diagram text upload-flow`. Omitted → full system architecture.

**Output location (text format):** `docs/architecture/` — filename `diagram-<subject-kebab>.md` (full system: update [architecture-diagram.md](../../../../docs/architecture/architecture-diagram.md)). The interactive format's output location is defined in `create-diagram`.

**Local files only — never publish externally.** Write the HTML/MD to its repo path and stop there. Do NOT call the Artifact tool or host the output on claude.ai — the local file IS the deliverable (self-contained HTML opens by double-click). Standing user preference; exception only if the user explicitly asks for a shareable link.

### Step 1 — Gather the truth (both formats)

1. Read [docs/architecture/architecture-diagram.md](../../../../docs/architecture/architecture-diagram.md) — the canonical topology
2. Read `docs/STATUS.md` for built ✅ / in-progress 🔄 / planned 🚧 status per component
3. If the subject is a subsystem, read its source (controllers, services, parsers) to get node/edge details right
4. List nodes and edges explicitly before rendering: node name, subtitle, group/lane, badges (tech, model, tool rows), status; edge source → target. (In interactive format the relationship verb goes into node tooltip/panel prose — edges render unlabeled.)

### Format: `interactive` — HTML node-graph

Delegated entirely to the **`create-diagram`** skill (personal copy in `~/.claude/skills/create-diagram/`) — that skill is the canonical source of truth for this format (the one-view contract, stub-card rules, edge routing/layout rules, theming, implementation rules, and the `verify-diagram.js` geometry harness). Do not reproduce or re-derive that ruleset here.

**Dispatch:** invoke it via the Skill tool (`skill: "create-diagram"`, `args: "[subject]"`), or tell the user to run `/create-diagram [subject]` directly.

Step 1 above (gather the truth) still applies before dispatching — hand `create-diagram` a subject that's already been scoped against `docs/architecture/architecture-diagram.md` and `docs/STATUS.md`.

If the ruleset itself needs to change (new layout rule, new failure mode, a fixed defect), edit `~/.claude/skills/create-diagram/SKILL.md` — never patch a duplicate copy here.

### Format: `text` — markdown box diagram

Follow the established house style of [architecture-diagram.md](../../../../docs/architecture/architecture-diagram.md):

- Unicode box-drawing (`┌ ─ ┐ │ ▼`), layered top-to-bottom: Frontend → API → Data/AI → cross-cutting (double-line `╔ ╗` box for observability)
- Status emojis inline: ✅ live · 🔄 in progress · 🚧 planned (+ ticket refs like `PF-S11`)
- Edge labels on the connector lines (`│ REST fetch() · JWT`)
- Follow with supporting tables (wiring status, endpoints) when documenting the full system
- Keep line width ≤ ~95 chars so it renders without horizontal scroll in most viewers

### After delivering (both formats)

- Add/refresh a link in `docs/INDEX.md` if it exists
- Interactive format: after-delivery steps (open in browser, where future edits go) are owned by `create-diagram` — see its "After delivering" section
- Text format note: `> ⚠️ Keep current: regenerate via /tech-write diagram text after architecture changes`
