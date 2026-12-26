# Mode: Conceptual Explanation

*Triggered by: `explain [concept or file]`*

A conceptual explanation helps a reader build a mental model. It answers "how does this work and why does it work this way?" — not "what do I do" (that's a how-to) or "what are the exact fields" (that's a reference).

### Output structure:

---

## [Concept Name]

### The problem this solves

One paragraph. What existed before this concept/system/pattern, and why it wasn't good enough. Ground the explanation in a real problem, not an abstract description.

### How it works

The mental model. Use an analogy if it genuinely clarifies — but only if it's accurate, not just vivid. Walk through the mechanism step by step, from the triggering input to the observable output.

Include a sequence diagram or flow description if the concept involves multiple components:

```
Input → [Component A] → [Component B] → Output
               ↓
          [Side effect]
```

### The key design decisions

2–4 bullets. For each design decision: what was chosen, what was the alternative, and why this one. This is what distinguishes an explanation from a description.

- **[Decision]:** We [chose X over Y] because [the specific constraint or property that made X better for this use case].

### What it doesn't do

Explicit scope limits. Prevents misuse and sets expectations. One bullet per out-of-scope thing.

### Further reading

Links to reference docs, runbooks, or source code for readers who need to go deeper.
