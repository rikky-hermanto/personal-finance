# Mode: Doc Audit

*Triggered by: `audit [file or section]`*

The user has an existing document and wants an honest assessment of its quality, completeness, and structure.

### Step 1 — Read the target

Read the full document specified in `$ARGUMENTS`.

### Step 2 — Evaluate against the Diátaxis framework

Classify the document's intent: Is it a **tutorial** (learning-oriented), **how-to guide** (task-oriented), **reference** (information-oriented), or **explanation** (understanding-oriented)? Mixed-type docs are a red flag.

### Output structure:

---

## Doc Audit: [Document name or path]

**Document type:** Tutorial / How-to guide / Reference / Explanation / Mixed (problem)  
**Primary audience:** [who this should be written for]  
**Overall grade:** A / B / C / D / F

---

### What works

Specific things the document gets right. Cite line ranges or section names — no generic praise.

### Issues found

Rate each: 🔴 Blocks understanding · 🟡 Reduces usefulness · 🟢 Polish/style

| # | Issue | Severity | Location | Fix |
|---|-------|----------|----------|-----|
| 1 | | 🔴 | Section X, line Y | |

**For each 🔴 and 🟡 issue:**

**Issue [#]: [Title]**
- **Problem:** What is wrong and why it matters to the reader.
- **Fix:** Concrete change. If the fix is "rewrite this section," provide the rewrite.

### Structural diagnosis

Is the document organized in the right shape for its purpose? Does information appear in the right order? Is the scope right — too narrow, too broad, or off-topic?

### Missing content

What does this document fail to answer that a reader in the target audience will need?

| Missing | Impact | Priority |
|---------|--------|----------|
| | | High / Medium / Low |

### Verdict: PUBLISH / REVISE / REWRITE

One paragraph. The decisive reason for the verdict. If REVISE or REWRITE, list the 1–3 changes that matter most.
