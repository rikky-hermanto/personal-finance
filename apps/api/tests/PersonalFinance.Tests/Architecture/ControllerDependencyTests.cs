using System.Reflection;
using Microsoft.AspNetCore.Mvc;

namespace PersonalFinance.Tests.Architecture;

/// <summary>
/// Controllers talk to MediatR or an Application service, never to the database client. The four below predate
/// the rule. The list may only shrink: a new offender fails, and so does an entry that no longer needs to be here.
/// </summary>
public class ControllerDependencyTests
{
    private static readonly string[] KnownExceptions =
        ["AccountsController", "AssetsController", "InvestmentsController", "TransactionsController"];

    [Fact]
    public void Controllers_InjectingSupabaseClient_AreExactlyTheKnownExceptions()
    {
        // Arrange
        var controllers = typeof(PersonalFinance.Api.Program).Assembly.GetTypes()
            .Where(t => typeof(ControllerBase).IsAssignableFrom(t) && !t.IsAbstract)
            .ToList();

        // Act
        var offenders = controllers.Where(InjectsSupabaseClient).Select(t => t.Name).Order().ToList();

        // Assert
        Assert.True(KnownExceptions.SequenceEqual(offenders),
            "Controllers must not inject Supabase.Client: send a query or command through MediatR instead " +
            "(reference: Application/Features/Liabilities). " +
            $"New offenders: [{string.Join(", ", offenders.Except(KnownExceptions))}]. " +
            $"Fixed, so remove from the list: [{string.Join(", ", KnownExceptions.Except(offenders))}].");
    }

    // Constructor parameters, and action parameters because [FromServices] injects there too.
    private static bool InjectsSupabaseClient(Type controller) =>
        controller.GetConstructors().Cast<MethodBase>()
            .Concat(controller.GetMethods(BindingFlags.Public | BindingFlags.Instance | BindingFlags.DeclaredOnly))
            .SelectMany(m => m.GetParameters())
            .Any(p => p.ParameterType == typeof(Supabase.Client));
}
