# Mode: Runbook

*Triggered by: `runbook [scenario]`*

A runbook is read by an on-call engineer who is stressed and may be half-awake. It must give them the right action in under 30 seconds. Every word that doesn't help them resolve the incident is a word that costs them time.

### Step 1 — Identify the scenario

Read any context available: the monitoring setup (`docs/architecture/architecture-diagram.md`, Grafana config), error logs, existing incident reports. If no context exists, ask the user: "What is the failure mode this runbook should cover?"

### Output structure:

---

## Runbook: [Scenario title — a failure state, not a component name]

**Severity:** P1 (service down) / P2 (degraded) / P3 (minor)  
**Service:** [Which service]  
**Last updated:** [date]

---

### Symptoms

What the on-call engineer observes when this scenario is occurring. Be specific — dashboard panel names, log patterns, error messages, user-facing behavior.

- Alert fires: `[alert name]`
- Grafana shows: [panel + what value it shows]
- Users see: [exact error or behavior]

### Immediate triage (< 5 min)

The first three checks. Each check is one command or one click — not an investigation.

```bash
# Check 1: [what this verifies]
command here

# Check 2: [what this verifies]
command here

# Check 3: [what this verifies]
command here
```

**If [condition A]:** → go to [Resolution A]  
**If [condition B]:** → go to [Resolution B]  
**If none of the above:** → go to [Escalation]

### Resolution A: [name]

Steps to resolve. Numbered. One action per step. Include the expected output after each action that verifies it worked.

1. [Action]
   ```bash
   command
   ```
   Expected: [what you should see]

2. [Action]

**Verify:** [How to confirm the incident is resolved]

### Resolution B: [name]

*(Same structure as Resolution A)*

### Escalation

Who to page and what information to include in the escalation.

- Page: [person/team]
- Include: [log snippet, error message, what was already tried]
- Slack channel: [if applicable]

### Post-incident

What to document and where. What follow-up action items to create.

---

### Writing rules for Runbook mode

- Commands must be copy-paste ready — no `<placeholder>` syntax that requires editing
- Every branch in the triage decision tree must go somewhere — no dead ends
- "Check the logs" is not a step. `docker compose logs api | grep ERROR | tail -50` is a step.
- Do not explain how services work in a runbook — link to architecture docs for that. Stay focused on actions.
