using FluentValidation;
using MediatR;
using Microsoft.Extensions.Logging;
using PersonalFinance.Application.Interfaces;
using PersonalFinance.Domain.Entities;

namespace PersonalFinance.Application.Features.Liabilities;

public record CreateLiabilityCommand(
    string Name,
    string LiabilityType,
    decimal Principal,
    DateOnly StartDate,
    Guid? AccountId = null,
    Guid? AssetId = null,
    decimal? InterestRate = null,
    DateOnly? EndDate = null,
    decimal? MonthlyPayment = null
) : IRequest<LiabilityDto>, IAffectsJourney;

public class CreateLiabilityCommandValidator : AbstractValidator<CreateLiabilityCommand>
{
    public CreateLiabilityCommandValidator()
    {
        RuleFor(x => x.Name).ValidName();
        RuleFor(x => x.LiabilityType).ValidLiabilityType();
        RuleFor(x => x.Principal).ValidPrincipal();
        RuleFor(x => x).Must(x => !(x.AccountId.HasValue && x.AssetId.HasValue))
            .WithMessage("A liability cannot link to both an account and an asset simultaneously.");
    }
}

public class CreateLiabilityCommandHandler(
    Supabase.Client supabase,
    ICurrentUser caller,
    IValidator<CreateLiabilityCommand> validator,
    ILogger<CreateLiabilityCommandHandler> logger
) : IRequestHandler<CreateLiabilityCommand, LiabilityDto>
{
    public async Task<LiabilityDto> Handle(CreateLiabilityCommand request, CancellationToken cancellationToken)
    {
        logger.LogDebug("Creating liability: {Name}", request.Name);
        await validator.ValidateAndThrowAsync(request, cancellationToken);

        var entity = new Liability
        {
            Id = Guid.NewGuid(),
            UserId = caller.UserId,
            Name = request.Name,
            LiabilityType = request.LiabilityType,
            AccountId = request.AccountId,
            AssetId = request.AssetId,
            Principal = request.Principal,
            InterestRate = request.InterestRate,
            StartDate = request.StartDate.ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc),
            EndDate = request.EndDate.HasValue
                ? request.EndDate.Value.ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc)
                : null,
            MonthlyPayment = request.MonthlyPayment,
            CreatedAt = DateTime.UtcNow,
            UpdatedAt = DateTime.UtcNow
        };

        var result = await supabase.From<Liability>().Insert(entity);
        var inserted = result.Models.First();
        logger.LogInformation("Liability created with ID: {Id}", inserted.Id);
        return LiabilityDto.From(inserted);
    }
}
