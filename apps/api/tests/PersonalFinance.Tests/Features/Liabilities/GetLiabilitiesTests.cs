using Microsoft.Extensions.Logging.Abstractions;
using Moq;
using PersonalFinance.Application.Features.Liabilities;
using PersonalFinance.Application.Interfaces;
using PersonalFinance.Domain.Entities;
using PersonalFinance.Tests.Support;
using static PersonalFinance.Tests.Cashflow.CashflowRows;

namespace PersonalFinance.Tests.Features.Liabilities;

/// <summary>The list query on FakePostgrest, which does not check RLS or SQL.</summary>
public sealed class GetLiabilitiesTests : IAsyncLifetime
{
    private static readonly Guid AssetId = Guid.Parse("aaaaaaaa-0000-0000-0000-0000000000a1");

    private FakePostgrest _fake = null!;
    private GetLiabilitiesQueryHandler _handler = null!;
    private readonly Mock<IValuationService> _valuations = new();

    public async Task InitializeAsync()
    {
        _fake = await FakePostgrest.StartAsync();
        _handler = new GetLiabilitiesQueryHandler(
            await _fake.CreateClientAsync(), _valuations.Object, NullLogger<GetLiabilitiesQueryHandler>.Instance);
    }

    public async Task DisposeAsync() => await _fake.DisposeAsync();

    private static object Row(string name, decimal principal, Guid? assetId) => new
    {
        id = Guid.NewGuid(), user_id = TestCaller.Id, name, liability_type = "installment", asset_id = assetId, principal,
        interest_rate = 0.095m, start_date = "2026-01-01", end_date = "2046-01-01",
        monthly_payment = 2_330_000.50m,
    };

    [Fact]
    public async Task Handle_LinkedToAnAsset_ReportsLoanToValueAsPrincipalOverLatestValue()
    {
        // Arrange. Loan to value = principal / asset value = 240,000,000 / 800,000,000 = 0.3 exactly.
        _fake.On("GET", "liabilities", Json(Row("KPR", 240_000_000m, AssetId)));
        _valuations.Setup(v => v.GetLatestAsync("asset", AssetId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new Valuation { SubjectType = "asset", SubjectId = AssetId, ValueIdr = 800_000_000m });

        // Act
        var dtos = await _handler.Handle(new GetLiabilitiesQuery(), CancellationToken.None);

        // Assert
        var dto = Assert.Single(dtos);
        Assert.Equal(0.3m, dto.Ltv);
        Assert.Equal(new DateOnly(2026, 1, 1), dto.StartDate);
        Assert.Equal(new DateOnly(2046, 1, 1), dto.EndDate);
        Assert.Equal(2_330_000.50m, dto.MonthlyPayment);
        var request = Assert.Single(_fake.Requests);
        Assert.Contains("order=name.asc", Query(request));
        Assert.Equal($"Bearer {TestCaller.Token}", request.Headers["Authorization"]);
    }

    [Fact]
    public async Task Handle_NoAssetLinkNoValuationOrZeroValue_LeavesLoanToValueEmpty()
    {
        // Arrange: no link, a link with no valuation, and a zero-value asset (must not divide by zero).
        var unvalued = Guid.NewGuid();
        var worthless = Guid.NewGuid();
        _fake.On("GET", "liabilities", Json(
            Row("Personal", 5_000_000m, null),
            Row("No valuation", 1_000_000m, unvalued),
            Row("Zero value", 1_000_000m, worthless)));
        _valuations.Setup(v => v.GetLatestAsync("asset", unvalued, It.IsAny<CancellationToken>())).ReturnsAsync((Valuation?)null);
        _valuations.Setup(v => v.GetLatestAsync("asset", worthless, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new Valuation { ValueIdr = 0m });

        // Act
        var dtos = await _handler.Handle(new GetLiabilitiesQuery(), CancellationToken.None);

        // Assert
        Assert.Equal(3, dtos.Count);
        Assert.All(dtos, d => Assert.Null(d.Ltv));
    }
}
