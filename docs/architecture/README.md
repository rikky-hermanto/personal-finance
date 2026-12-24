# How the backend is layered, and why

> For someone new to the project, or for me in six months. Checked against the code on 2026-12-24.

Most code answers two questions at once: *what is this about?* and *what kind of thing is it?* The file that adds a debt is about debts, and it is also a database write. You can sort your folders by either answer, and whichever you choose, the other becomes harder to find.

This backend sorts by both, at different levels. The four projects are sorted by kind, because the rule that keeps a finance app honest is a rule about kinds: the arithmetic must not depend on the web server. Inside one of those projects, new features are sorted by subject, because the work you do on a normal day is about a subject. Nobody sits down to change "the validators". They sit down to change debts.

The rest of this page follows one request through that arrangement, then explains the choices.

## One request, from screen to database

You owe money on a house, so you open the Liabilities tab, fill in the *Add Liability* dialog and press save.

```
 AddLiabilityDialog            React: collects the form
        │  POST /api/liabilities, with your access token
        ▼
 Program.cs pipeline           Api: who are you, and is this route open?
        ▼
 LiabilitiesController         Api: turns HTTP into a command
        ▼
 CreateLiabilityCommandHandler Application: checks it, builds the row
        │  the same token travels on
        ▼
 PostgREST → liabilities       Supabase: may this person write this row?
        │
        ▼
 AssetUpdatedEvent             Application: recalculate the pyramid
```

The browser attaches your Supabase access token. The API verifies that token before any of our own code for debts runs, and by default no endpoint answers without one. Another gate in `Program.cs` compares the path with a list of open routes and answers 404 for anything not on it. That is why a brand-new endpoint seems not to exist until you add it there.

Then the request reaches the controller, which is almost disappointingly small:

```csharp
[HttpPost]
public async Task<IActionResult> Create(CreateLiabilityCommand command) => Ok(await mediator.Send(command));
```

This is the whole job of a controller: speak HTTP on one side, send a message on the other. It doesn't know how a debt is stored, or that saving one affects your score.

The message lands in [`CreateLiability.cs`](../../apps/api/src/PersonalFinance.Application/Features/Liabilities/CreateLiability.cs). Open that file and you have the use case in front of you: the command that says what may be sent, the validator that says what is acceptable, and the handler that does the work. The validator reads like the policy it is:

```csharp
RuleFor(x => x.Name).ValidName();
RuleFor(x => x.LiabilityType).ValidLiabilityType();
RuleFor(x => x.Principal).ValidPrincipal();
RuleFor(x => x).Must(x => !(x.AccountId.HasValue && x.AssetId.HasValue))
    .WithMessage("A liability cannot link to both an account and an asset simultaneously.");
```

The first three rules come from `LiabilityRules.cs`, next door, because updating a debt must obey them too. For a while it did not: creating a debt worth zero was refused, while editing one down to zero was accepted. Commands sat in one folder and validators in another, so nothing in front of you showed that one was missing. Side by side, a gap like that is hard to overlook.

An invalid request gets a 400. ASP.NET runs the validator while it reads the request body, so the controller is never reached. The handler validates again, because a command can also be sent from inside the application, where no HTTP request was ever parsed.

If the command is sound, the handler builds the row, stamps it with the owner taken from the verified token (never from the request body), and sends it to PostgREST, the HTTP interface Supabase puts in front of PostgreSQL. It uses your token, not a master key. So the last word belongs to the database, where a row-level security policy checks that the row is yours and that any account or asset it links to is yours as well. A bug in our C# can't write into someone else's data.

One line in the command has been quietly waiting for this moment:

```csharp
) : IRequest<LiabilityDto>, IAffectsJourney;
```

`IAffectsJourney` is an empty interface, a label. A MediatR behavior wraps every command that carries it, and once the handler succeeds it publishes `AssetUpdatedEvent`. The pyramid is then recalculated within the same request. If that recalculation fails, the failure is logged and your debt stays saved. The handler itself never mentions scoring, so nobody writing a new one has to remember how to trigger it, only to add the label.

## What each project is for

There are four projects, and references between them point inward: Api knows Infrastructure and Application, Infrastructure knows Application, Application knows Domain, and Domain knows none of the others. The compiler enforces this. Application can't call a bank parser directly, because it can't see one.

**Domain** holds the nouns, such as `Liability` and `Account`. **Application** holds what the product does with them: the use cases, the scoring rules, the quests, and the interfaces for anything it needs from outside. **Infrastructure** supplies those outside things: bank statement parsers, exchange rates, file storage, the calls to the AI service. **Api** is the front door, where HTTP, sign-in and the wiring of everything else live.

The practical test is to ask what would force a file to change. If a bank redesigns its PDF, that is Infrastructure. If we decide a healthy savings rate is a different number, that is Application, and nothing else should move.

## Slice or shared core?

A *slice* is a folder in `Application/Features/` that holds one feature, with one file per use case. Liabilities is the first and the reference:

```
Features/Liabilities/
  GetLiabilities.cs      the query, and the loan-to-value sum
  CreateLiability.cs     command, validator, handler
  UpdateLiability.cs     command, validator, handler
  DeleteLiability.cs     command, handler
  LiabilityDto.cs        what every one of them returns
  LiabilityRules.cs      the checks create and update share
```

Something belongs in a slice when it exists for one feature and would be deleted along with it. Loan-to-value is a good example. It is a real financial figure, but only the list of debts shows it, so it lives in `GetLiabilities.cs`, a few lines from the query that needs it.

Something belongs in the shared core when several features must agree on it. Scoring is the clearest case. `JourneyScoringService` reads transactions, savings and debts together, and there must be only one answer to "what is my debt ratio?". Copying that into slices would give us two answers, and in a finance product the second one is a bug that looks like a feature. Quests, statement parsing and the goal arithmetic stay shared for the same reason.

When in doubt, start in the slice. Moving code out once a second feature needs it is easy, because by then you know what the two have in common.

New features use this layout. Older ones still keep commands in `Commands/`, validators in `Validation/` and DTOs in `Dtos/`, and they move only when we are already changing them. Until then you will meet both styles, and that is expected.

## How each layer is tested

Each kind of test is chosen for what it can see, and just as much for what it can't.

Pure rules, such as validators and scoring formulas, are tested directly, with numbers in and numbers out. Handlers run against `FakePostgrest`, a small local server that the real Supabase client talks to, so the tests check the actual request: its filters, its body, its token. `LiabilitiesHttpTests` goes one step further out and calls the real routes through the real `Program.cs`, which is how we know the wiring holds.

None of these can see the database's own rules, because the fake doesn't have any. That job belongs to the SQL access tests in `supabase/tests`. Most of them play two people and try to make one read, change or link to the other's rows; one audits which tables and functions are exposed at all. They run at the start of `node scripts/e2e-live.mjs run`, on a database that exists only for that run, before the browser journeys. That happens nightly, not on every push, so a broken policy is found by the next morning rather than before a merge.

One test guards the architecture itself. [`ControllerDependencyTests`](../../apps/api/tests/PersonalFinance.Tests/Architecture/ControllerDependencyTests.cs) fails if a controller asks for the database client.

## Where we knowingly bend the rules

A stricter reading of Clean Architecture would object to several things here. They are choices, not oversights, and it is better to read them here than to discover them.

**Domain is not pure.** Entities carry PostgREST attributes such as `[Table("liabilities")]`. The pure version needs a second set of classes and a mapping between them, for every table, to protect us from a change of database library that we don't expect.

**Many handlers use the database client directly.** `CreateLiabilityCommandHandler` receives a `Supabase.Client`, not an `ILiabilityRepository`. Such an interface would have one implementation and one caller. We add one when it earns its place, as `IValuationService` does by serving both assets and debts.

**Four controllers still touch the database.** Accounts, Assets, Investments and Transactions predate the rule. The architecture test lists them by name, and the list can only get shorter: a new offender fails the test, and so does an entry that no longer belongs there.

**The debt list asks for valuations one at a time.** Each debt linked to an asset costs one extra request. For a household's handful of debts nobody will notice. It would matter if this pattern were copied to transactions.

## What this is not

It is not a Vertical Slice rewrite. In that style each feature owns everything it touches, and the layers disappear. We kept the layers, because the boundary around the arithmetic is worth more to us than the last bit of convenience. The slices are folders, and undoing the idea would mean moving files back. [Clean Architecture and vertical slices, told through one debt](clean-architecture-vs-vertical-slice.md) shows the same feature before and after, and what going all the way would look like.

It is also not settled for the whole codebase. Liabilities is a pilot, and whether the next feature follows is still to be decided.

## Where to go next

To build something, copy the shape of [`Features/Liabilities`](../../apps/api/src/PersonalFinance.Application/Features/Liabilities/) and follow the checklist in [backend.md](../../.claude/rules/backend.md). For the routes, see [API-endpoints.md](API-endpoints.md). For how the services fit together beyond the .NET API, see [architecture-diagram.md](architecture-diagram.md).

> ⚠️ Keep current: this text also exists as an [interactive page](how-the-backend-is-layered.html); change both together. The code samples come from `Features/Liabilities` and `LiabilitiesController`. The list of four controllers must match `ControllerDependencyTests`, and the last section changes once the pilot is judged.
