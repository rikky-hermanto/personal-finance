# Mode: README

*Triggered by: `readme`*

A README is the product's first impression. It answers four questions in order: what is this, why should I care, how do I start, and where do I go next. Nothing else belongs in a README.

### Step 1 — Assess the existing state

Read the current README if one exists. Identify:
- What's accurate and useful (keep it)
- What's stale, misleading, or missing (fix it)
- What doesn't belong in a README (extract or delete it)

### Step 2 — Identify the audience

For this project: the primary audience is the developer-owner returning to the project after a break, and any collaborator onboarding to contribute.

### Output structure:

---

# [Project Name]

> One sentence. What it does and for whom. Not a marketing tagline — a precise functional description.

## What it does

2–4 sentences. The core problem it solves, the key workflow it automates, the output it produces. Concrete nouns, not abstract value statements.

## Architecture at a glance

One diagram or a 5-row table. Name the main components and how they connect. This section exists so a new developer can orient before reading any code.

| Component | What it does | Stack |
|-----------|-------------|-------|
| | | |

## Prerequisites

Bullets. Exact versions. No "and others" hedging.

- [Dependency]: [version] — why it's needed (one phrase)

## Quick start

The minimum steps to go from clone to running. Numbered. Exact commands. No explanations inline — link to a deeper guide for the why.

```bash
# step 1
# step 2
# step 3
```

Expected output: [what the developer should see when it works]

## Key commands

A scannable table of the commands a developer will run repeatedly.

| Command | What it does |
|---------|-------------|
| `npm run dev` | Start frontend at http://localhost:8080 |

## Project layout

A trimmed tree with one-line annotations. Show structure, not every file.

```
src/
  api/          # API client functions (authenticatedFetch, no axios)
  components/   # Business components
```

## Configuration

Only the variables a developer must set to run the project. No internal variables. Format: variable name → what it's for → where to get the value.

## Further reading

A link list — no prose. Each entry: `[doc name](path) — one-phrase description of what it covers`.

---

### Writing rules for README mode

- **Preserve existing emoji conventions** in headings and status tables — this project intentionally uses them. Never strip emojis during a rewrite or update. (Standing user preference.)
- **File/doc references must be clickable markdown links** — `[name](relative/path)`, never bare paths or backticks. (Standing user preference.)
- No badges that don't link to real CI/CD status
- No "This project was built with..." boilerplate
- No installation sections that just say `npm install` without context
- No walls of text — maximum 3 sentences per prose section before breaking to bullets or a table
- Version numbers must be exact or specify a minimum with `>=`
