# Frontend Architecture

> **Code reviewed:** 2026-12-24. Source reference; the app was not run for this review.

## Stack and layout

React 18 + TypeScript + Vite, React Router, TanStack React Query, Tailwind/shadcn/Radix, lucide-react and Recharts. Forms use react-hook-form/Zod; theme/focus behavior uses existing providers and tokens. Sources live under `apps/frontend/src`: api clients, components, hooks, pages, shared types and lib modules. `App.tsx` is the routing reference.

| Route group | Implemented screens |
|---|---|
| `/journey` | Journey and achievements; root and legacy dashboard redirect here |
| `/cashflow` | Overview, Transactions, Upload, Accounts, Statement, Analysis |
| `/assets` | Overview, Accounts, Investments, Properties, Liabilities |
| `/investment` | Overview, Holdings, Snapshots, AI Review, new/setup/review detail |
| `/big-purchases` | Plans, Achieved |
| `/desk` | Command, Portfolio, Mandate, Reconcile; Pre-Trade/Journal disabled |
| `/lab` | Macro Scenario Lab with personalization/comparison/saved scenarios |
| `/chat` | Transaction Q&A; shared chat context also powers the AI panel |
| `/settings` | Appearance, Categories, Regional, Data, Accounts (`/settings/banks` redirects there) |
| `/login` | Email/password sign-in |
| `/status` | Service health/status dashboard |

AppShell is wrapped by ErrorBoundary. Legacy upload/transactions/categories bookmarks redirect to nested routes. `RequireAuth` redirects signed-out visitors to `/login` on every route except `/login` and `/status`. There is no signup screen.

## Data paths and configuration

| Setting | Consumer |
|---|---|
| `VITE_API_URL` | .NET REST clients in src/api |
| `VITE_AI_CHAT_ENABLED` | Build-time flag; when off, `/chat` shows "AI chat is paused" |
| `VITE_AI_SERVICE_URL` | Only the docs link on `/status`; that page returns 404 on the AI service |
| `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` | Supabase sign-in and realtime client; both required at module import |

Vite dev server binds at port 8080; there is no configured dev API proxy. Match the API URL protocol/port to launch settings (the example env uses `http://localhost:7208`). These Vite settings are baked into production bundles. Current Dockerfile only explicitly injects VITE_API_URL; full container configuration remains unfinished. Server-only service-role keys must never be placed in VITE variables.

REST fetch clients send the session token through `authenticatedFetch`. They use feature-specific DTOs and error handling; do not assume every client has identical non-2xx behavior. React Query owns server state and mutation invalidation. Browser/local state owns theme/focus preferences, forms and transient chat state.

## Feature mechanics

- **Upload:** standard synchronous preview/submit endpoints, account linkage, editable/duplicate preview and optional bulk Suggest. Standard upload does not call the complete normalization/categorization service; it is not the experimental storage/webhook path.
- **Realtime:** TransactionsTab subscribes to public.transactions INSERT, filtered by the signed-in user. A one-second debounce groups notifications and invalidates transaction queries. It refetches data; it does not provide extraction job progress or all update/delete events.
- **Buckets:** BucketsCard on Cashflow Analysis fetches /api/buckets and /month-close, saves Future allocations and commitment demotions, and switches between learning/setup/normal/forecast/over/shortfall/month-close/variable-income presentations according to available data and state. Thresholds belong to the feature implementation, not universal financial rules.
- **Chat:** useChatSession calls the API's /api/chat/ask/stream through fetch-event-source; metadata/sources/verification live per assistant message. Stop/error/done abort the stream to avoid replaying paid requests. /api/chat/followups receives the last question/answer/context and falls back to static chips on failure. Message history stays in local context and is not sent to the stateful /advisor endpoint.
- **Trading Desk:** useDeskState consumes foundation state/mandate/recon endpoints. The TS desk calculation mirror has a golden-fixture parity suite. No live Pre-Trade/Journal screen exists.
- **Macro Lab:** pure solver and personalization functions in src/lib/macroScenario; server-state hooks load holdings/assets/liabilities/spending/Buckets and saved driver sets. Scenario create/delete uses /api/macro-scenarios. Estimates use current available data and fallback assumptions; they are not forecasts verified by the backend.
- **Big Purchases:** goals, contributions and cost items through /api/goals; amounts travel as strings and the server does the arithmetic.
- **Journey:** a switch between the pyramid and a growing plant, Monthly Harvest reveal, indicator/quest/achievement views and unavailable states; the five-tier visual framework includes finance domains not yet fully implemented.

## Quality and development

From repository root:

```powershell
npm --prefix apps/frontend run dev
npm run lint
npm run build
npm --prefix apps/frontend run test:coverage
npm run e2e
```

Vitest covers the pure logic in `src/lib`; `test:coverage` runs every file. Playwright has two suites: `e2e/mocked/` (8 spec files on a fake API, run on every push) and `e2e/live/` (7 spec files on a disposable stack, run nightly through `scripts/e2e-live.mjs`). There are no React component tests (PF-038).

TypeScript strictness/noImplicitAny remain disabled. The build is Vite bundling only; CI runs `tsc` separately on the app, node and e2e projects. Transaction display IDs are string while .NET IDs are int; adapters and existing number-valued finance contracts remain compatibility boundaries.

See [setup](../SETUP.md), [API reference](API-endpoints.md), [current status](../STATUS.md) and [architecture](architecture-diagram.md).
