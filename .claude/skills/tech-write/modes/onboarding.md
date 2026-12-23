# Mode: Onboarding Guide

*Triggered by: `onboarding`*

An onboarding guide serves a developer on their first day. They have high cognitive load. They need orientation, then a working local environment, then a mental model of where things live. Nothing else belongs in an onboarding guide.

**If an onboarding doc already exists** (check `docs/` for onboarding/getting-started guides — e.g., via `docs/INDEX.md` or a glob), ask first: "Update the existing guide or create a new one?" Updating preserves links and reader habits; only create a second guide when the audience genuinely differs.

### Output structure:

---

## Developer Onboarding: [Project Name]

**Time to first running app:** [realistic estimate]  
**Audience:** New developer contributing to [project name]

---

### What you're joining

3–5 sentences. The purpose of the project, the problem it solves, and the current phase of development. No hype — just orientation.

### The mental model

Before touching code: what are the main moving parts and how do they interact? A single diagram or a flow description. Enough to understand what "working" looks like.

```
[User] → [Frontend :8080] → [.NET API :7208] → [Supabase DB :54321]
                                     ↓
                          [Python AI Service :8000]
```

### Step 1: Set up your environment

Exact prerequisites. Exact versions. No ambiguity.

| Tool | Version | Install |
|------|---------|---------|
| Node.js | >=20 | [link] |
| .NET SDK | 10.x | [link] |
| Python | 3.12+ | [link] |
| Docker Desktop | latest | [link] |

### Step 2: Get the code running

The minimum steps to reach a working local environment. Numbered. Exact commands. One command per numbered step.

```bash
# 1. Clone and install
git clone [repo]
cd [project]

# 2. [next step]
```

**Checkpoint:** [What the developer should see when all services are running]

### Step 3: Make your first change

A guided hello-world walk-through. Takes the developer through a small change end-to-end so they experience the full development loop before touching real work.

1. Open [file]
2. Change [line] to [value]
3. Observe [expected behavior]
4. Revert the change

### Where things live

The 10 paths a developer needs to know. Not a full tree — the landmarks.

| What you're looking for | Where to find it |
|------------------------|-----------------|
| API controllers | `apps/api/src/PersonalFinance.Api/Controllers/` |
| Frontend pages | `apps/frontend/src/pages/` |
| ... | ... |

### The development loop

How to run tests, how changes are hot-reloaded, how to see logs.

| Task | Command |
|------|---------|
| Run all tests | `cd apps/api && dotnet test` |
| Watch frontend | `cd apps/frontend && npm run dev` |

### Key concepts to read before your first PR

Links, not summaries. Each link: `[doc name](path) — one phrase on why it matters`.

### Who to ask

[Names / handles / channels for questions — if applicable]
