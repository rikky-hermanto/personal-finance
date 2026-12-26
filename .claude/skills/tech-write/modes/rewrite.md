# Mode: Rewrite

*Triggered by: `rewrite [file]`*

Read the source document completely, apply the audit criteria above internally, then produce the rewritten version directly. Do not show the audit — just the output.

Before writing, state in one sentence: "Rewriting [filename] as a [type] for [audience]." If type or audience is unclear, ask before rewriting.

Preserve all accurate technical content. Do not invent information not present in the source. Flag any section where the source content is ambiguous or potentially inaccurate with a `> ⚠️ Verify: [what needs checking]` block.

**Formatting conventions (standing user preferences — apply in rewrite and audit modes):**
- Preserve existing emoji conventions in headings and status tables — this project intentionally uses them; never strip.
- Render all file/doc references as clickable markdown links `[name](relative/path)`, never bare paths or backticks.

### Staleness decision tree (rewrite and audit modes)

When source content may be stale, use `CLAUDE.md` Tech Stack as the source of truth and route each suspect statement:

1. **Clearly stale** — contradicted by the current stack (e.g., EF Core references — EF Core was removed; old port numbers; deleted projects) → **update it** to current reality.
2. **Old but functional** — plausibly still true but unverified against the running system → keep it and **flag** with `> ⚠️ Verify: [what needs checking]`.
3. **Undeterminable** — neither confirmed nor contradicted by any available source → **ask the user** before changing it.
