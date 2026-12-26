# C4 Container View — Current Implementation

> **Reviewed:** 2026-12-24. Implemented source relationships; runtime was not checked.

```mermaid
flowchart LR
    User[User] --> UI[React 18 / Vite]
    UI -->|sign-in| AU[Supabase Auth]
    UI -->|REST + SSE chat, user token| API[.NET 10 API]
    API -->|JWKS token check| AU
    UI -->|transaction INSERT subscription| RT[Supabase Realtime]
    API -->|PostgREST| SB[Supabase API]
    SB --> DB[(Supabase Postgres 17 + pgvector)]
    API -.->|experimental upload, route closed| ST[Supabase Storage]
    API -->|extraction / reviews / chat proxy / background embeddings| AI[Python FastAPI]
    AI -->|advisor tools| API
    AI -->|asyncpg queries| DB
    AI --> LLM[Gemini default, other vendors by setting]
    AI --> EMB[Gemini / OpenAI embeddings]
    DB --> RT
    API --> OT[OTel / Alloy]
    AI --> OT
    OT --> LGTM[Prometheus / Loki / Tempo / Grafana]
    AI --> LF[Langfuse]
```

| Container / capability | Code status | Boundary |
|---|---|---|
| Frontend | Implemented | Journey/Cashflow/Assets/Investment/Big Purchases/Chat/Desk/Lab/Settings behind sign-in |
| .NET API | Implemented, net10.0 | Services + MediatR + Supabase; JWT validation, route allowlist; no EF persistence |
| FastAPI | Implemented | Extraction, categorization, RAG/SSE, follow-ups, two separate agent endpoints and an MCP server |
| Supabase database | SQL migrations + SDK integration implemented | Applied migrations not checked in this review |
| Storage | Bucket and client implemented | Standard upload does not use it; async PDF/image stub cannot finish |
| Realtime | Transaction INSERT subscription implemented | Upload-status realtime remains pending |
| Supabase Auth integration | Implemented (PF-S08/S09) | Email/password, no public signup; owner RLS on `user_id` |
| Database webhook extraction | Planned | No statement_uploads schema or Python webhook route |
| Standalone Compose Postgres 16 | Still configured | Separate database on 5432, not Supabase database on 54322 |
| OTel/LGTM/Langfuse | Instrumentation/configuration implemented | Collector/dashboard health not checked in this review |

Dockerfiles exist; current Compose does not configure a complete Supabase-based deployment. See [setup](../SETUP.md) and the [detailed architecture](architecture-diagram.md).
