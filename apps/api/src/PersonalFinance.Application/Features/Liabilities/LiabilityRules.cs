using FluentValidation;

namespace PersonalFinance.Application.Features.Liabilities;

/// <summary>The checks that create and update share, so the two cannot drift apart.</summary>
internal static class LiabilityRules
{
    private static readonly string[] ValidTypes = ["revolving", "installment", "personal"];

    public static IRuleBuilderOptions<T, string> ValidName<T>(this IRuleBuilder<T, string> rule) =>
        rule.NotEmpty().WithMessage("Name is required.");

    public static IRuleBuilderOptions<T, string> ValidLiabilityType<T>(this IRuleBuilder<T, string> rule) =>
        rule.NotEmpty().Must(t => ValidTypes.Contains(t))
            .WithMessage("LiabilityType must be one of: revolving, installment, personal.");

    public static IRuleBuilderOptions<T, decimal> ValidPrincipal<T>(this IRuleBuilder<T, decimal> rule) =>
        rule.GreaterThan(0).WithMessage("Principal must be positive.");
}
