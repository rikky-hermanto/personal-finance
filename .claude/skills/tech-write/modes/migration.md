# Mode: Migration Guide

*Triggered by: `migration [from] [to]`*

A migration guide is read by someone who has an existing working system and needs to reach a new state without breaking things. They are risk-averse. The doc must give them confidence, not excitement.

### Output structure:

---

## Migration Guide: [From] → [To]

**Applies to:** [who should follow this guide]  
**Estimated time:** [realistic duration]  
**Risk level:** Low / Medium / High — [one sentence why]  
**Rollback possible:** Yes / No — [conditions]

---

### Overview

What this migration does and why it's needed. Two to four sentences. No selling — just the facts.

### Before you start

Everything that must be true before the first step. This is a checklist — the reader should check every item before proceeding.

- [ ] [Prerequisite 1]
- [ ] [Prerequisite 2]
- [ ] Backup taken: `[backup command]`

### Migration steps

Numbered. Atomic. Each step should be independently verifiable before proceeding to the next. If a step can be reversed, say how.

**Step 1: [Action]**

```bash
command
```

Verify: [command or observation that confirms this step succeeded]  
Rollback: `[rollback command]` *(if applicable)*

**Step 2: [Action]**

*(Same structure)*

### Verify the migration

The end-to-end check that confirms the migration is complete and the system is working correctly.

```bash
# Smoke test command
```

Expected: [what a successful output looks like]

### Rollback procedure

If the migration needs to be reversed completely.

1. [Step]
2. [Step]

**Rollback duration:** [estimate]

### Known issues

Edge cases and known problems encountered during testing, with workarounds.

| Issue | When it occurs | Workaround |
|-------|---------------|------------|
| | | |
