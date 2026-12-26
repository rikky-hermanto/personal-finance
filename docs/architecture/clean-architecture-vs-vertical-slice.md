# Clean Architecture and vertical slices, told through one debt

> For someone new to the project, or for me in six months. Companion to [How the backend is layered, and why](README.md). The "before" code is commit `d2653c51`; the "after" code is what is in the repository now. Checked on 2026-12-24.

The two styles are usually presented as rivals. Clean Architecture is the careful one with too many folders, vertical slice is the quick one that ends in a mess, and you are asked to pick a side.

But they answer different questions. Clean Architecture asks **what may depend on what**. Vertical slice asks **what should sit next to what**. The first is about arrows, the second about distance. Once you see that, the choice stops being either/or, and the interesting question becomes how much of each you need.

We found out with a small feature: the list of debts. This page shows how it looked, what changed, how far we could have gone, and where we stopped.

## The same feature, cut two ways

Picture the backend as a sheet cake. The layers are kinds of code. The columns are things a person can do.

```
                     add a debt     edit a debt     list debts
                   ┌─────────────┬───────────────┬─────────────┐
  Controllers      │      ▒      │       ▒       │      ▒      │
  Commands         │      ▒      │       ▒       │             │
  Validation       │      ▒      │               │             │
  Dtos             │      ▒      │       ▒       │      ▒      │
                   └─────────────┴───────────────┴─────────────┘

  Folders by kind:  open one row, and see a little of every feature.
  Folders by slice: open one column, and see all of one feature.
```

Two cells in that picture deserve a second look. *Edit a debt* has nothing in the Validation row, and *list debts* has nothing below the controller except the shape it returns. Both gaps were real. Neither was easy to see while we were looking at rows.

## Before: sorted by kind

This is where the feature lived:

```
PersonalFinance.Api/
  Controllers/
    LiabilitiesController.cs                 the list query was hiding in here
PersonalFinance.Application/
  Commands/Liabilities/
    CreateLiabilityCommand.cs
    CreateLiabilityCommandHandler.cs
    UpdateLiabilityCommand.cs
    UpdateLiabilityCommandHandler.cs
    DeleteLiabilityCommand.cs
    DeleteLiabilityCommandHandler.cs
  Validation/
    CreateLiabilityCommandValidator.cs       and no validator for update
  Dtos/
    LiabilityDto.cs
```

It is a tidy arrangement, and each file has one clear purpose. The trouble shows when you try to change something.

### Example one: the check that wasn't there

Suppose you want to know what happens when someone edits a debt. You open the command:

```csharp
public record UpdateLiabilityCommand(
    Guid Id,
    string Name,
    string LiabilityType,
    decimal Principal,
    decimal? InterestRate,
    DateOnly? EndDate,
    decimal? MonthlyPayment
) : IRequest<Liability?>, IAffectsJourney;
```

Nothing looks wrong. You open the handler in the next file:

```csharp
public class UpdateLiabilityCommandHandler(
    Supabase.Client supabase,
    ILogger<UpdateLiabilityCommandHandler> logger
) : IRequestHandler<UpdateLiabilityCommand, Liability?>
```

Still nothing looks wrong, unless you happen to remember that the create handler also asks for an `IValidator`. To notice the difference you would have to visit a third folder and look for a file that doesn't exist. That is a hard thing to find.

So the API refused to create a debt with a principal of zero, and happily let you edit one down to zero. No layer rule was broken. Every arrow pointed the right way. The design was correct and the feature was wrong.

### Example two: the query that moved in with the controller

Listing debts had a different problem. There was a folder called `Commands`, but reading a list isn't a command, so the query had no obvious home. It settled in the controller:

```csharp
[HttpGet]
public async Task<IActionResult> GetAll()
{
    var result = await supabase.From<Liability>().Order("name", Ordering.Ascending).Get();

    var dtos = new List<LiabilityDto>();
    foreach (var l in result.Models)
    {
        decimal? ltv = null;
        if (l.AssetId.HasValue)
        {
            var latest = await valuationService.GetLatestAsync("asset", l.AssetId.Value);
            if (latest != null && latest.ValueIdr > 0)
                ltv = l.Principal / latest.ValueIdr;
        }

        dtos.Add(ToDto(l, ltv));
    }

    return Ok(dtos);
}
```

Look for the finance in there. `l.Principal / latest.ValueIdr` is loan-to-value, a real financial figure, worked out in the layer whose job is HTTP. Clean Architecture forbids exactly this, and the folders did nothing to prevent it.

That is worth admitting plainly. Sorting files by kind had not kept the layers clean. The project references do some of that work, and a test can do more. Folder names do none.

## After: sorted by use case

```
PersonalFinance.Api/
  Controllers/
    LiabilitiesController.cs                 HTTP only
PersonalFinance.Application/
  Features/Liabilities/
    GetLiabilities.cs                        query + handler
    CreateLiability.cs                       command + validator + handler
    UpdateLiability.cs                       command + validator + handler
    DeleteLiability.cs                       command + handler
    LiabilityDto.cs
    LiabilityRules.cs                        checks that create and update share
```

Now the edit is one file, read from top to bottom:

```csharp
public record UpdateLiabilityCommand(
    Guid Id,
    string Name,
    // …
) : IRequest<LiabilityDto?>, IAffectsJourney;

public class UpdateLiabilityCommandValidator : AbstractValidator<UpdateLiabilityCommand>
{
    public UpdateLiabilityCommandValidator()
    {
        RuleFor(x => x.Name).ValidName();
        RuleFor(x => x.LiabilityType).ValidLiabilityType();
        RuleFor(x => x.Principal).ValidPrincipal();
    }
}

public class UpdateLiabilityCommandHandler(
    Supabase.Client supabase,
    IValidator<UpdateLiabilityCommand> validator,
    ILogger<UpdateLiabilityCommandHandler> logger
) : IRequestHandler<UpdateLiabilityCommand, LiabilityDto?>
```

What may be sent, what is acceptable, what happens. If the middle part were missing, the file would look odd, and you would notice without looking for it.

The list query has a home of its own too. The arithmetic that used to sit between a `foreach` and an `Ok()` now has a name:

```csharp
// Principal over the asset's latest value. Empty, never zero, when there is no value to compare with.
private async Task<decimal?> LoanToValueAsync(Liability liability, CancellationToken cancellationToken)
{
    if (liability.AssetId is not { } assetId) return null;

    var latest = await valuations.GetLatestAsync("asset", assetId, cancellationToken);
    return latest is { ValueIdr: > 0 } ? liability.Principal / latest.ValueIdr : null;
}
```

And the controller has gone quiet:

```csharp
[HttpGet]
public async Task<IActionResult> GetAll() => Ok(await mediator.Send(new GetLiabilitiesQuery()));
```

The move did not make the code shorter. The controller and the Application files came to 264 lines before and 289 after, because the missing validator and the shared rules had to be written. What shrank is the distance. Understanding an edit took a command file, a handler file, a search in `Validation/`, and a mapping method in the controller. Now it takes one file, with the shared rules and the DTO beside it.

## What going all the way would look like

We moved files *inside* the Application project. A full vertical slice goes further: the slice owns its route as well, and the layers around it dissolve.

```
  Layers with slices inside (ours)         Full vertical slice (not ours)

  ┌──────────── Api ────────────┐          ┌─────────┐ ┌─────────┐ ┌─────────┐
  │     thin controllers        │          │ add a   │ │ edit a  │ │ list    │
  └──────────────┬──────────────┘          │ debt    │ │ debt    │ │ debts   │
  ┌──────────────▼──────────────┐          │         │ │         │ │         │
  │ Application                 │          │ route   │ │ route   │ │ route   │
  │  ┌──────┐ ┌──────┐ ┌──────┐ │          │ checks  │ │ checks  │ │ query   │
  │  │ add  │ │ edit │ │ list │ │          │ logic   │ │ logic   │ │ mapping │
  │  └──────┘ └──────┘ └──────┘ │          │ storage │ │ storage │ │ storage │
  │  scoring, quests, goal math │          └─────────┘ └─────────┘ └─────────┘
  └──────────────┬──────────────┘             one project, and the slices
  ┌──────────────▼──────────────┐             share as little as possible
  │ Domain: Liability, Account… │
  └─────────────────────────────┘
```

In code, editing a debt might become this. **It is a sketch, and it is not in the repository:**

```csharp
// Hypothetical: Features/Liabilities/UpdateLiability.cs in a single-project codebase
public static class UpdateLiability
{
    public record Request(string Name, string LiabilityType, decimal Principal);

    public class Validator : AbstractValidator<Request> { /* the same three rules */ }

    public static void Map(IEndpointRouteBuilder app) =>
        app.MapPut("/api/liabilities/{id:guid}", HandleAsync);

    private static async Task<IResult> HandleAsync(
        Guid id, Request request, IValidator<Request> validator, Supabase.Client supabase)
    {
        // validate, load, save and answer, all here
    }
}
```

There is something attractive about it. No controller, no mediator, one file from the URL to the database. For a product made of many unrelated screens it can be the better design.

Look at what went missing, though. This file knows about HTTP status codes and database filters at the same time, and nothing stops the next one from knowing about bank PDFs as well. In our four projects, Application code can't call a parser even by accident, because the reference isn't there. In a single project that boundary is a matter of good manners.

## Example three: the code that must not be sliced

If slices are pleasant, why not slice everything? Because some code isn't *about* one feature. Take a question that sounds trivial: what counts as spending?

```csharp
public static bool IsConsumption(Transaction t) => IsExpense(t) && !IsSavingsCategory(t);
```

Money you moved into savings has left your account, but you haven't consumed it. That one line decides whether a careful saver looks careless. It lives in [`JourneyScoringRules`](../../apps/api/src/PersonalFinance.Application/Services/JourneyScoringRules.cs), and several features rely on it:

```
   pyramid score ──────┐
   quests ─────────────┼──►  JourneyScoringRules  ──►  one answer
   Big Purchases check ┘
```

Vertical slice advice often says to prefer duplication over coupling, and for many things that is right. Two screens that both format a date owe each other nothing. But copy this rule into three slices, and one day somebody corrects two of them. Your score then says you are living within your means, while the check on your next big purchase says you aren't. Both screens work, all their tests pass, and the product has contradicted itself about your money.

So the test we use is not "is this code repeated?" but **"would it be a bug if the two copies disagreed?"** If it would, the code belongs in the shared core. If it wouldn't, let the slices go their own way.

The debt checks show the same test at a smaller scale. Create and update must agree on what a valid principal is, so they share `LiabilityRules.cs`. No other feature cares, so the file stays inside the slice.

## So which one is better?

| When you want to | Folders by kind | Slices inside layers (ours) | Full vertical slice |
|---|---|---|---|
| Change one use case | Visit several folders | One file, plus a thin controller | One file |
| Notice a missing piece | Hard: nothing points at the gap | Easy: it is missing in front of you | Easy |
| Keep arithmetic away from HTTP and parsers | Project references | Project references | Discipline |
| Keep one answer to a shared question | Shared services | Shared core, by the test above | Works against the grain |
| Delete a feature | Hunt through folders | Delete a folder and a controller | Delete a folder |

The middle column is not a compromise for its own sake. This product has many small features of the debt-list kind, where distance is the everyday cost. It also has one engine, the pyramid, where a contradiction is the expensive mistake. Slices take care of the first and layers of the second.

There is a price. The codebase now has two layouts, because the older features stay in `Commands/`, `Validation/` and `Dtos/` until we have another reason to touch them. A newcomer will ask why, and this page is the answer. Liabilities is also still a pilot. If the layout doesn't prove itself, going back means moving files.

## If you are converting a feature

The debt list was moved in this order, and the order mattered.

First came tests that call the real routes and check the JSON, without naming a single class. They passed on the old code, except for the new update checks, which failed as they should. Next, each command, handler and validator went into one file per use case. Then anything the controller was still working out for itself became a query. Finally, the same tests ran again, and this time all of them passed.

Do it only when you are already changing the feature. A tidy folder is a poor reason to touch working code.

> ⚠️ Keep current: this text also exists as an [interactive page](clean-architecture-vs-vertical-slice.html); change both together. The "after" samples come from `Features/Liabilities`. Update the last two sections once the pilot is judged.
