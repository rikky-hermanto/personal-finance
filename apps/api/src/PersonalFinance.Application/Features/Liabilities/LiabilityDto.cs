using PersonalFinance.Domain.Entities;

namespace PersonalFinance.Application.Features.Liabilities;

public record LiabilityDto(
    Guid Id,
    string Name,
    string LiabilityType,
    Guid? AccountId,
    Guid? AssetId,
    decimal Principal,
    decimal? InterestRate,
    DateOnly StartDate,
    DateOnly? EndDate,
    decimal? MonthlyPayment,
    decimal? Ltv
)
{
    internal static LiabilityDto From(Liability l, decimal? ltv = null) => new(
        l.Id, l.Name, l.LiabilityType, l.AccountId, l.AssetId,
        l.Principal, l.InterestRate,
        DateOnly.FromDateTime(l.StartDate),
        l.EndDate.HasValue ? DateOnly.FromDateTime(l.EndDate.Value) : null,
        l.MonthlyPayment, ltv
    );
}
