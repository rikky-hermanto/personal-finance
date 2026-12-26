# Accepted risks

Findings the owner has decided to live with, recorded so they are a conscious choice and not an oversight. Add one row per accepted item; keep names, credentials and other sensitive values out of this file.

| Finding | Decision | Date | Reason |
|---------|----------|------|--------|
| Real names in the public category-rules export (`docs/references/data/category-rules-2026-05-07.csv`, plus two PF-107 docs), present in git history since commit `c77208a7` | Current tree scrubbed in PF-143. History is not rewritten and nothing is force-pushed. The copies in old commits stay exposed and that is accepted. | 2026-10-22 | Owner decision under E-001: a history rewrite plus force-push breaks every clone and open branch. |

## Third-party data (PF-149)

Which data goes where, and which setting controls it: [SETUP.md](../SETUP.md#what-leaves-the-machine-pf-149).

| Finding | Decision | Date | Reason | Evidence | Reverse by |
|---------|----------|------|--------|----------|------------|
| Gemini data use: the Gemini API key is on the free tier, where Google may use prompts to improve its products. Statement text, descriptions and amounts are sent to Gemini. | Accepted | 2026-10-22 | Owner decision under E-001 | The owner's own statement on 2026-10-22. The billing state was not checked in Google AI Studio or Cloud Console. | Enable billing on the key's Google project, then update this row with the date checked |
| Langfuse stores prompts: Langfuse cloud receives prompts and responses of LLM calls, including real statement text, transaction descriptions and amounts. No masking is applied for Langfuse. | Accepted, no masking | 2026-10-22 | Owner decision under E-001 | `services/ai-service/app/observability.py` | Set `LANGFUSE_ENABLED=false` in `services/ai-service/.env` and restart the AI service |

## Dependencies (PF-147)

Known dependency advisories that are deliberately left open, with the reason each one cannot hurt users and the date the decision was made. Re-check each row when the package is next touched. Decided by the owner on 2026-10-22 under PF-147: fix what ships to users, accept build-time-only advisories in writing.

### npm: `apps/frontend`

| Package | Advisory | Why it cannot reach users | Date |
|---------|----------|---------------------------|------|
| `tailwindcss` 3.4.x and its chain (`chokidar`, `braces`, `micromatch`, `fast-glob`, `postcss-nested`, `postcss-selector-parser`) | GHSA-vfj7-8cjw-p6xm and related ReDoS/stack-exhaustion | Runs only during `vite build` on the developer machine and in the Docker build stage. The runtime image is static files served by nginx. Input is the repo's own source, not attacker data. No fix exists on the 3.x line. | 2026-10-22 |
| `tailwindcss-animate` | Inherits the `tailwindcss` advisories | Tailwind plugin, build-time only. Moved from `dependencies` to `devDependencies` in PF-147, where it belongs. | 2026-10-22 |
| Dev tooling (`vite`/`esbuild`/`rollup`, `vitest`, `eslint` plugins, `js-yaml`, `shell-quote`, `ajv`, `browserslist`, `flatted`, `tinypool`) | Reported by plain `npm audit` only; absent from `npm audit --omit=dev` | Dev server, test runner and linter. Never installed in the runtime image. The Vite dev server listens on all interfaces (`host: "::"` in `vite.config.ts`), so other devices on the same network can reach it while it runs. | 2026-10-22 |

### Python: `services/ai-service`

Every advisory below is fixed only on the 1.x line of the package. Moving to 1.x needs `langchain-google-genai` 4.x, which no longer ships `google.api_core`, and `app/agents/chat_model_factory.py` patches that client directly (`ResourceExhausted`, `client.generate_content`). That is an agent rewrite, so it is a separate ticket, not part of PF-147. Tried on 2026-10-22: the dependency install resolved, but the advisor tests failed at import. Exposure, updated 2026-11-23 (PF-157): the earlier reasoning, "runs locally for the single owner", was replaced on the assumption that PF-156 had deployed the AI service. As of 2026-12-24 nothing is deployed (PF-156 is in progress), so the points below are the conditions for that deployment. What still limits the exposure is that **production keeps `AI_AGENTS_ENABLED=false` and `AiChat__AgentsEnabled=false`** (both default to off, and `docs/deployment/deployment-runbook.md` sets both to "false"; turning them on is described in `docs/operations/runbooks/pf-s08-cashflow-pilot.md`), so the advisor and its `langgraph` code are not reachable from the internet. **Enabling agents in production requires the `langchain`/`langgraph` 1.x migration first.** The agents only receive the owner's own data and a signed owner token, and the advisories concern checkpoint, SDK and serialization paths that the app does not expose to third parties.

PF-157 locked the runtime dependencies in `services/ai-service/requirements.txt` (hashed; the Docker image and CI install from it). `pip-audit` on that lock reports only the advisories in the table below. Their ids are listed in `services/ai-service/pip-audit-ignore.txt`, which the weekly `security-audit` workflow reads, so a new advisory fails the audit while these stay quiet. Every id in that file must have a row here. Everything else the 2026-11-23 evaluation flagged (`python-multipart`, `urllib3`, `aiohttp`, `cryptography`, `litellm`, `pyasn1`, `pydantic-settings`) is fixed by the lock resolving to current versions.

| Package (installed) | Advisory (fixed in) | Date |
|---------------------|---------------------|------|
| `langgraph` 0.6.11 | PYSEC-2026-83 (1.0.10) | 2026-10-22 |
| `langgraph-checkpoint` 3.0.1 | PYSEC-2026-2573 (4.1.1), PYSEC-2026-2574 (4.0.0) | 2026-10-22 |
| `langgraph-sdk` 0.2.15 | PYSEC-2026-2194, PYSEC-2026-2575 (0.3.15), PYSEC-2026-4240 (0.4.4) | 2026-10-22 |
| `langchain-core` 0.3.86 | PYSEC-2026-2193 (1.2.22), PYSEC-2026-2562 (1.2.11) | 2026-10-22 |
| `langchain-anthropic` 0.3.22 | PYSEC-2026-2556 (1.4.6) | 2026-10-22 |
| `langchain` 0.3.30 | PYSEC-2026-2192 (1.3.9). Declared explicitly in PF-147 because `langfuse.langchain` needs it; it used to arrive only through the eval stack. | 2026-10-22 |
| `langchain-text-splitters` 0.3.11 | PYSEC-2026-77 (1.1.2) | 2026-10-22 |
| `setuptools` 65.5.0 | PYSEC-2022-43012, PYSEC-2025-49, PYSEC-2026-1918, PYSEC-2026-3447. Only the bootstrap copy that `python -m venv` installs; it is not an app dependency and the runtime image does not run it. | 2026-10-22 |

### Python: `pillow` and `orjson` (2026-12-23)

`pillow` 13.0.0 has CVE-2026-137940 (moderate: an ImageMath integer division can crash the process). It is **accepted until a fixed release is out**; the fix is merged upstream but not released. `pillow` arrives only through `smolagents`, and neither our code nor any installed package calls `ImageMath`. Remove the id from `pip-audit-ignore.txt` when the next `pillow` release is locked.

`orjson` 3.13.0 has PYSEC-2026-4403 to 4406 (up to critical, no fixed release). It is **replaced, not accepted**: the lock ships `meteorjson[orjson]`, the patched drop-in fork from Trail of Bits, which also redirects `import orjson` in `langgraph-sdk` and `langsmith`. **The fork is maintained only until 2027-05-31.** The `langgraph` 1.x migration should drop the direct dependency before then.

### npm: `react-router` (2026-12-23)

**Fixed, not accepted**: `react-router-dom` 7.18.8. It was accepted under PF-147 while on 6.x.

### npm: `zod` (PF-157)

`zod` was a high advisory in `npm audit --omit=dev` (memory exhaustion on oversized collections, client-side). It is **fixed, not accepted**: `zod` 4.6.7 and `@hookform/resolvers` 5.9.2, migrated on 2026-11-23. Only `GoalFormDialog.tsx` and `LoginPage.tsx` use it and neither needed code changes.

The eval-only stack (`ragas`, `langchain-openai`, `langchain-community`, plus `datasets`, `fsspec`, `diskcache`) is now the `eval` extra in `pyproject.toml`. It is not in the production image or the `dev` install, so its own advisories (for example `ragas` PYSEC-2026-3046/3047) do not ship. Install it only to run `evals/`.
