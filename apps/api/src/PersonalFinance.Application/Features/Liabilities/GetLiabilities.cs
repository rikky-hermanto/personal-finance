using MediatR;
using Microsoft.Extensions.Logging;
using PersonalFinance.Application.Interfaces;
using PersonalFinance.Domain.Entities;
using static Supabase.Postgrest.Constants;

namespace PersonalFinance.Application.Features.Liabilities;

public record GetLiabilitiesQuery : IRequest<List<LiabilityDto>>;

public class GetLiabilitiesQueryHandler(
    Supabase.Client supabase,
    IValuationService valuations,
    ILogger<GetLiabilitiesQueryHandler> logger
) : IRequestHandler<GetLiabilitiesQuery, List<LiabilityDto>>
{
    public async Task<List<LiabilityDto>> Handle(GetLiabilitiesQuery request, CancellationToken cancellationToken)
    {
        var result = await supabase.From<Liability>().Order("name", Ordering.Ascending).Get(cancellationToken);

        var dtos = new List<LiabilityDto>();
        foreach (var liability in result.Models)
            dtos.Add(LiabilityDto.From(liability, await LoanToValueAsync(liability, cancellationToken)));

        logger.LogDebug("Listed {Count} liabilities", dtos.Count);
        return dtos;
    }

    // Principal over the asset's latest value. Empty, never zero, when there is no value to compare with.
    private async Task<decimal?> LoanToValueAsync(Liability liability, CancellationToken cancellationToken)
    {
        if (liability.AssetId is not { } assetId) return null;

        var latest = await valuations.GetLatestAsync("asset", assetId, cancellationToken);
        return latest is { ValueIdr: > 0 } ? liability.Principal / latest.ValueIdr : null;
    }
}
