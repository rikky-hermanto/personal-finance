# Mode: Architecture Decision Record

*Triggered by: `adr [decision]`*

An ADR is a permanent historical record. It will be read by engineers who join the project 2 years from now and need to understand why a decision was made. It is not a proposal document — it records a decision that was already made (or is being made now with the intent to commit).

### Output structure:

---

## ADR-[next number]: [Decision title — a verb phrase]

**Date:** [today]  
**Status:** Proposed / Accepted / Superseded by ADR-[n]  
**Deciders:** [who ratified this]  
**Context tags:** [backend] [frontend] [infrastructure] [ai-service] [data]

---

### Context

The situation that forced a decision. What problem existed? What constraints (time, team size, cost, existing systems) shaped the solution space? Written in past or present tense — describe the world as it was before the decision.

### Decision

One or two sentences. The choice, stated concretely. Not "we will evaluate options" — the actual selection.

> We chose to [X] instead of [Y] because [the decisive factor].

### Options considered

For each option evaluated — including the one chosen:

**Option [1/2/3]: [Name]**

- **Description:** One sentence.
- **Pros:** Bullets.
- **Cons:** Bullets.
- **Why rejected / Why chosen:** The decisive reason in one sentence.

### Consequences

**Positive:**
- What improves or becomes possible

**Negative:**
- What becomes harder or gets locked in

**Watch:**
- Things to monitor that could make this decision wrong in hindsight

### Success criteria

How do we know in 6 months that this was the right decision? Name something observable or measurable.

### When to revisit

The specific condition that would trigger re-evaluation of this decision.
