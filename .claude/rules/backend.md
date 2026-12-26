---
description: Rules for .NET backend development
paths: apps/api/**,supabase/**
---

# Backend Development Rules (.NET 10)

## Clean Architecture Layers

**Dependency direction: Domain ← Application ← Infrastructure ← Api**

| Layer | Location | Dependencies | Contains |
|-------|----------|-------------|----------|
| Domain | `apps/api/src/PersonalFinance.Domain/` | Supabase.Postgrest (attributes/BaseModel only) | Entities, domain events |
| Application | `apps/api/src/PersonalFinance.Application/` | Domain | Commands, handlers, validators, services, interfaces, DTOs |
| Infrastructure | `apps/api/src/PersonalFinance.Infrastructure/` | Application | Bank parsers, Supabase DI + StorageService, external HTTP clients (AI service) |
| Api | `apps/api/src/PersonalFinance.Api/` | All layers | Controllers, middleware, Program.cs (composition root) |

> The **Persistence project was deleted in PF-S07** (EF Core fully removed). All data access goes through the `supabase-csharp` SDK (PostgREST), exposed to handlers behind Application-layer interfaces with Supabase-backed implementations.

**Rules:**
- Domain MUST have zero dependencies on other projects (Supabase.Postgrest attribute/model package is the only external dep)
- Application MUST NOT reference Infrastructure or Api
- New controllers MUST NOT touch `Supabase.Client` directly — go through services or MediatR. Four existing ones still inject it (Accounts, Assets, Investments, Transactions); don't copy that pattern. `Architecture/ControllerDependencyTests` fails on a new one, and on a listed one that no longer needs its exception

**Key files** (paths under `apps/api/`): solution `PersonalFinance.slnx` · composition root `src/PersonalFinance.Api/Program.cs` · Supabase DI `src/PersonalFinance.Infrastructure/Supabase/DependencyInjection.cs` · tests `tests/PersonalFinance.Tests/`. Run `dotnet` commands from `apps/api/`.

## CQRS Pattern (MediatR)

**New features are slices.** Put them in `Application/Features/{Feature}/`, one file per use case holding its command or query, its handler and, where needed, its validator, with the feature's DTO beside them. Reference: [Features/Liabilities](../../apps/api/src/PersonalFinance.Application/Features/Liabilities/). Reasoning, and when code belongs in the shared core instead: [docs/architecture/README.md](../../docs/architecture/README.md).

Older features keep `Application/Commands/`, `Application/Validation/` and `Application/Dtos/`. Move one only when you are already changing it.

The shapes are the same in both layouts:

**Command:** `public record Create{Entity}Command({Entity} {Entity}) : IRequest<{Entity}>;`
**Handler:**
```csharp
public class Create{Entity}CommandHandler : IRequestHandler<Create{Entity}Command, {Entity}>
{
    // Inject: Supabase.Client (or a repository-style I{Entity}Service), IMediator, IValidator<Create{Entity}Command>
    // 1. Validate via FluentValidation: await _validator.ValidateAndThrowAsync(request)
    // 2. Persist via PostgREST: var result = await _supabase.From<{Entity}>().Insert(entity)
    //    (reads: await _supabase.From<{Entity}>().Filter(...).Get(); updates: .Update(); deletes: .Delete())
    // 3. If the write changes what the Journey scores, mark the command IAffectsJourney; the pipeline publishes the event
    // 4. Return the DTO (older handlers return the entity and let the controller map it)
}
```
**Validator:** `public class Create{Entity}CommandValidator : AbstractValidator<Create{Entity}Command>`

## Adding a New Entity (checklist)

1. Entity class → `Domain/Entities/{Entity}.cs` — inherit `BaseModel` (Supabase.Postgrest.Models), annotate with `[Table("snake_case_name")]`, `[PrimaryKey("id", shouldInsert: false)]`, `[Column("snake_case")]` matching the DB schema
2. SQL migration → `supabase/migrations/{yyyyMMddHHmmss}_add_{entity}.sql` (CREATE TABLE + indexes + RLS policy) — apply via `supabase db push --local`
3. DTO → `Application/Features/{Feature}/{Entity}Dto.cs`; only DTOs shared across features or layers go in `Application/Dtos/`
4. Command, handler and validator → one file, `Application/Features/{Feature}/Create{Entity}.cs`; queries the same way, `Get{Entities}.cs`
5. A rule that create and update share → one helper in the slice, as in `LiabilityRules.cs`
6. Domain Event → `Domain/Events/{Entity}CreatedEvent.cs` (implements `INotification`)
7. Service interface + implementation → `Application/Interfaces/I{Entity}Service.cs` + `Application/Services/{Entity}Service.cs`
8. Controller → `Api/Controllers/{Entity}Controller.cs` (`[ApiController]`, `[Route("api/[controller]")]`)
9. DI registration → `Api/Program.cs` (AddScoped); Supabase client itself comes from `AddSupabase()` in `Infrastructure/Supabase/DependencyInjection.cs`
10. Route allowlist → add the new `/api` path to the middleware in `Api/Program.cs`. With `CashflowPilot:Enabled` on, an unlisted route returns 404; with it off, every `/api` route does. Writes outside the owner-scoped modules also need an entry in the `checkedMutation` list
11. Tests → `tests/PersonalFinance.Tests/Features/{Feature}/` for a slice, `Services/{Entity}ServiceTests.cs` for a shared service

## Supabase Data Conventions

- All persistence via `supabase-csharp` SDK: `supabase.From<T>().Filter(...).Get()` / `.Insert()` / `.Update()` / `.Delete()`
- Snake_case column names declared explicitly via `[Column("snake_case")]` attributes on entities (no naming-convention magic)
- DateTime values stored as UTC — normalize with `DateTime.SpecifyKind(v, DateTimeKind.Utc)` before insert when source kind is ambiguous
- Schema changes go in `supabase/migrations/` as timestamped SQL files (`{yyyyMMddHHmmss}_description.sql`) — never alter the schema ad hoc
- Apply migrations: `supabase db push --local` (a push to the cloud project happens only when the owner asks for it) · Rebuild local DB from scratch: `supabase db reset`
- Env vars: `Supabase__Url`, `Supabase__AnonKey`, `Supabase__ServiceRoleKey` (server ops, bypasses RLS); `ConnectionStrings__Default` remains only for the NpgSql health check
- NEVER expose the service role key to the frontend

## Testing Conventions

- **Framework:** xUnit + Moq
- **Pattern:** Moq for Supabase-dependent services; pure-logic tests (no DB) for validators, parsers, dedup logic. EF Core and its in-memory database were removed in PF-S07; do not reintroduce them
- **Naming:** `MethodName_Condition_ExpectedResult`
- **Structure:** Arrange / Act / Assert with `// Arrange`, `// Act`, `// Assert` comments
- **Reference:** `tests/PersonalFinance.Tests/Commands/CreateAssetCommandHandlerTests.cs` (validator testing, no DB) and `tests/PersonalFinance.Tests/Services/DeduplicationTests.cs` (pure logic)
- **Supabase-backed services:** Moq cannot fake `Supabase.Client`, so test these classes on [FakePostgrest](../../apps/api/tests/PersonalFinance.Tests/Support/FakePostgrest.cs), a loopback server the real client talks to; its doc comment tables what each call sends and what a stub must return. Stub every table the method touches (anything unstubbed answers 501). On every write, assert the bearer token is the caller's (`TestCaller.Token`) and assert the owner, which depends on the write path. The checked cashflow functions (`SupabaseCashflowMutationService`, an `HttpClient` calling `rpc/*`; point `SupabaseSettings.Url` at the fake) must send no `user_id`, because the database takes the owner from the token. Direct PostgREST writes to the other tables (assets, goals, journey, desk and so on) must send `user_id` equal to `TestCaller.Id`: the column has no default, and RLS only checks the value. Tables with no `user_id` column (`investment_snapshots`, `investment_holdings`; the owner is reached through the setup) must send none. The SDK serializes every column, so a model with no owner set still sends `"user_id": null`. The fake does not check RLS or SQL
- **No skipped tests:** the `CategoryRuleService` tests that were `[Fact(Skip = ...)]` now run on `FakePostgrest` (PF-158, PF-034's harness need). Don't add a `Skip` for "needs Supabase": put the test on the harness, or, for what the fake cannot see (RLS, SQL, seeded data), say so in the test's comment and check it from the migration files or the pf-s08 scripts

## Bank Parser Pattern

- Implement `IBankStatementParser` for new deterministic bank formats (see THINK-01: direct parser before LLM)
- Bank detection uses the `IBankSignature` Chain of Responsibility registry in `Infrastructure/Parsers/BankIdentifier.cs` (PF-124) — add a new `IBankSignature` implementation for the bank's fingerprint; `BankIdentifier` iterates the chain and returns the first match. The old monolith `IdentifyAsync()` is gone
- Register in `Program.cs`, in this order: the parser as its concrete type (`AddScoped<NewParser>()`), an entry in the `BankKeys` dictionary passed to `StatementImportService`, then its signature (`AddScoped<IBankSignature, NewSignature>()`). Signature order matters: the first match wins
- Return `List<TransactionDto>` with fields: Date, Description, Remarks, Flow (DB/CR), Type, AmountIdr, Currency, AccountName (renamed from `Wallet` in PF-125) — the frozen cross-service contract lives in `.claude/rules/ai-service.md`; check it before adding/renaming fields
- **Live path:** `upload-preview` parses, resolves accounts and tags duplicates (`IdentifyDuplicatesAsync`). Submit calls the `submit_cashflow_import` SQL function, which validates the rows and leaves out duplicates. `ITransactionPipelineService` serves only the experimental `upload-preview-new`, so a rule added there does not affect real imports
- Categorization uses longest-keyword-match via `ICategoryRuleService.CategorizeAsync()` — load rules once per parse, never per row (PERF-01)
- **Routing:** direct parsers (BCA CSV, NeoBank PDF, Default CSV) are synchronous, deterministic and cost no LLM calls. Unrecognized PDFs go to `LlmPdfParser`, then `ILlmExtractionClient`, then the AI service `POST /parse-pdf`. Images skip the identifier and go straight to `POST /parse-image`.
- Bank-specific prompts live in the `_BANK_PROMPTS` map in the AI service's `llm_parser.py` (only Superbank today). `LlmPdfParser` passes `bankHint: null`, so a PDF import never selects one; only the image path forwards a hint. BCA CSV uses semantic-anchor detection through `CsvTokenizer` and `BankKeys` (PF-104).
- Not built yet: the bank profile YAML config (PF-045) and the event-driven webhook pipeline from Storage to the AI service (PF-S11).
- **Deduplication** has three tiers: Tier 1 is the file hash (`uploaded_files` table); Tiers 2 and 3 are a composite UNIQUE index on `(user_id, date, amount_idr, description, account_id, flow, statement_balance)`, with a null `account_id` or `statement_balance` replaced by a fixed value.
- Full design: [docs/features/cashflow-ingestion.md](../../docs/features/cashflow-ingestion.md).
