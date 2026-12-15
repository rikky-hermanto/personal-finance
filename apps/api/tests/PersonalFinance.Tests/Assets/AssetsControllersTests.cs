using System.Text.Json;
using MediatR;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Moq;
using PersonalFinance.Api.Controllers;
using PersonalFinance.Application.Commands.Accounts;
using PersonalFinance.Application.Commands.Assets;
using PersonalFinance.Application.Commands.Holdings;
using PersonalFinance.Application.Commands.Institutions;
using PersonalFinance.Application.Commands.Liabilities;
using PersonalFinance.Application.Commands.Valuations;
using PersonalFinance.Application.Dtos;
using PersonalFinance.Application.Interfaces;
using PersonalFinance.Domain.Entities;
using PersonalFinance.Tests.Support;
using static PersonalFinance.Tests.Cashflow.CashflowRows;

namespace PersonalFinance.Tests.Assets;

/// <summary>
/// One test per action of the Assets, Liabilities, NetWorth and Accounts controllers: a mocked
/// IMediator and services, and the Supabase client these controllers still read directly pointed at
/// FakePostgrest. A command that finds no row returns null or false, and the controller maps that
/// to 404. The fake does not check RLS or SQL.
/// </summary>
public sealed class AssetsControllersTests : IAsyncLifetime
{
    private static readonly Guid AssetId = Guid.Parse("aaaaaaaa-0000-0000-0000-0000000000a1");
    private static readonly Guid AccountA = Guid.Parse("a0000000-0000-0000-0000-000000000001");
    private static readonly Guid AccountB = Guid.Parse("a0000000-0000-0000-0000-000000000002");
    private static readonly Guid InstitutionX = Guid.Parse("dddddddd-0000-0000-0000-0000000000d1");
    private static readonly Guid LiabilityId = Guid.Parse("bbbbbbbb-0000-0000-0000-0000000000b1");
    private static readonly Guid ValuationId = Guid.Parse("cccccccc-0000-0000-0000-0000000000c1");

    private FakePostgrest _fake = null!;
    private Supabase.Client _client = null!;
    private readonly Mock<IMediator> _mediator = new();
    private readonly Mock<IValuationService> _valuations = new();
    private readonly Mock<ITransactionService> _transactions = new();
    private readonly Mock<ICashflowMutationService> _mutations = new();
    private readonly Mock<INetWorthService> _netWorth = new();

    public async Task InitializeAsync()
    {
        _fake = await FakePostgrest.StartAsync();
        _client = await _fake.CreateClientAsync();
    }

    public async Task DisposeAsync() => await _fake.DisposeAsync();

    private static T WithContext<T>(T controller) where T : ControllerBase
    {
        controller.ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext() };
        return controller;
    }

    private AssetsController Assets() => WithContext(new AssetsController(_mediator.Object, _client, _valuations.Object));

    private LiabilitiesController Liabilities() => WithContext(new LiabilitiesController(_mediator.Object, _client, _valuations.Object));

    private NetWorthController NetWorth() => WithContext(new NetWorthController(_netWorth.Object));

    private AccountsController Accounts() => WithContext(new AccountsController(
        _mediator.Object, _client, new TestCaller(), _transactions.Object, _mutations.Object));

    // IsAssignableFrom, not IsType: a controller returns a lazy LINQ iterator where the test asks for IEnumerable<T>.
    private static T Ok<T>(IActionResult result) => Assert.IsAssignableFrom<T>(Assert.IsType<OkObjectResult>(result).Value);

    private static Asset NewAsset(string name = "Rumah Cipete") => new()
    {
        Id = AssetId, UserId = TestCaller.Id, Name = name, AssetClass = "real_estate", Currency = "IDR",
        AcquiredDate = new DateTime(2026, 1, 15, 0, 0, 0, DateTimeKind.Utc), AcquisitionCost = 2_500_000_000m,
        ValuationStrategy = "Manual", Metadata = """{"city":"Jakarta"}""",
    };

    private static object AssetRow(string name, string acquired = "2026-01-15") => new
    {
        id = AssetId, user_id = TestCaller.Id, name, asset_class = "real_estate", currency = "IDR",
        // acquired_date is a date column: PostgREST sends the plain date, with no time or offset.
        acquired_date = acquired, acquisition_cost = 2_500_000_000m, valuation_strategy = "Manual",
    };

    private static object AccountRow(Guid id, string name, decimal opening, Guid? institution = null,
        string openedOn = "2026-01-01") => new
    {
        id, user_id = TestCaller.Id, institution_id = institution, name, account_type = "checking", currency = "IDR",
        opening_balance = opening, opening_date = openedOn, is_active = true, include_in_cashflow = true,
    };

    // ── AssetsController: assets ──────────────────────────────────────────────

    [Fact]
    public async Task GetAssets_ReturnsDtosOrderedByNameWithDateOnlyAcquisition()
    {
        // Arrange
        _fake.On("GET", "assets", Json(AssetRow("Rumah Cipete")));

        // Act
        var dtos = Ok<IEnumerable<AssetDto>>(await Assets().GetAssets()).ToList();

        // Assert
        var dto = Assert.Single(dtos);
        Assert.Equal(new DateOnly(2026, 1, 15), dto.AcquiredDate);
        Assert.Equal(2_500_000_000m, dto.AcquisitionCost);
        Assert.Contains("order=name.asc", Query(Assert.Single(_fake.Requests)));
    }

    [Fact]
    public async Task GetAssets_NoAssets_ReturnsEmptyList()
    {
        // Arrange
        _fake.On("GET", "assets", "[]");

        // Act
        var dtos = Ok<IEnumerable<AssetDto>>(await Assets().GetAssets());

        // Assert
        Assert.Empty(dtos);
    }

    [Fact]
    public async Task CreateAsset_SendsTheCommandAndReturnsTheSavedAssetDto()
    {
        // Arrange
        var command = new CreateAssetCommand("Rumah Cipete", "real_estate", null, null, null, "IDR");
        _mediator.Setup(m => m.Send(command, It.IsAny<CancellationToken>())).ReturnsAsync(NewAsset());

        // Act
        var dto = Ok<AssetDto>(await Assets().CreateAsset(command));

        // Assert
        Assert.Equal(AssetId, dto.Id);
        Assert.Equal("Rumah Cipete", dto.Name);
    }

    [Fact]
    public async Task UpdateAsset_Found_SendsTheCommandWithTheRouteId()
    {
        // Arrange
        var body = new UpdateAssetCommand(Guid.Empty, "Rumah Baru", "real_estate", "IDR", "Manual", null);
        _mediator.Setup(m => m.Send(It.Is<UpdateAssetCommand>(c => c.Id == AssetId && c.Name == "Rumah Baru"), It.IsAny<CancellationToken>()))
            .ReturnsAsync(NewAsset("Rumah Baru"));

        // Act
        var dto = Ok<AssetDto>(await Assets().UpdateAsset(AssetId, body));

        // Assert
        Assert.Equal("Rumah Baru", dto.Name);
    }

    [Fact]
    public async Task UpdateAsset_NotFound_Returns404()
    {
        // Arrange
        _mediator.Setup(m => m.Send(It.IsAny<UpdateAssetCommand>(), It.IsAny<CancellationToken>())).ReturnsAsync((Asset?)null);

        // Act
        var result = await Assets().UpdateAsset(AssetId, new UpdateAssetCommand(Guid.Empty, "x", "cash", "IDR", "Manual", null));

        // Assert
        Assert.IsType<NotFoundResult>(result);
    }

    [Theory]
    [InlineData(true, typeof(OkResult))]
    [InlineData(false, typeof(NotFoundResult))]
    public async Task DeleteAsset_MapsTheHandlerResult(bool deleted, Type expected)
    {
        // Arrange
        _mediator.Setup(m => m.Send(new DeleteAssetCommand(AssetId), It.IsAny<CancellationToken>())).ReturnsAsync(deleted);

        // Act
        var result = await Assets().DeleteAsset(AssetId);

        // Assert
        Assert.IsType(expected, result);
    }

    // ── AssetsController: holdings ────────────────────────────────────────────

    private static object HoldingRow(string ticker, decimal quantity, decimal costBasis) => new
    {
        id = Guid.NewGuid(), user_id = TestCaller.Id, account_id = AccountA, ticker, quantity, cost_basis = costBasis, currency = "IDR",
    };

    [Fact]
    public async Task GetHoldings_WithAccountFilter_FiltersByAccountAndOrdersByTicker()
    {
        // Arrange
        _fake.On("GET", "holdings", Json(HoldingRow("BBCA", 1_000.5m, 9_250_125.75m)));

        // Act
        var dtos = Ok<IEnumerable<HoldingDto>>(await Assets().GetHoldings(AccountA)).ToList();

        // Assert
        var dto = Assert.Single(dtos);
        Assert.Equal("BBCA", dto.Ticker);
        Assert.Equal(1_000.5m, dto.Quantity);
        Assert.Equal(9_250_125.75m, dto.CostBasis);
        var query = Query(Assert.Single(_fake.Requests));
        Assert.Contains($"account_id=eq.{AccountA}", query);
        Assert.Contains("order=ticker.asc", query);
    }

    [Fact]
    public async Task GetHoldings_WithoutAccountFilter_ReadsEveryHolding()
    {
        // Arrange
        _fake.On("GET", "holdings", "[]");

        // Act
        var dtos = Ok<IEnumerable<HoldingDto>>(await Assets().GetHoldings());

        // Assert
        Assert.Empty(dtos);
        Assert.DoesNotContain("account_id", Query(Assert.Single(_fake.Requests)));
    }

    [Fact]
    public async Task CreateHolding_SendsTheCommandAndReturnsTheSavedHoldingDto()
    {
        // Arrange
        var command = new CreateHoldingCommand(AccountA, "BBCA", 100m, 925_000m, "IDR");
        _mediator.Setup(m => m.Send(command, It.IsAny<CancellationToken>())).ReturnsAsync(
            new Holding { Id = Guid.NewGuid(), AccountId = AccountA, Ticker = "BBCA", Quantity = 100m, CostBasis = 925_000m, Currency = "IDR" });

        // Act
        var dto = Ok<HoldingDto>(await Assets().CreateHolding(command));

        // Assert
        Assert.Equal("BBCA", dto.Ticker);
        Assert.Equal(925_000m, dto.CostBasis);
    }

    [Fact]
    public async Task UpdateHolding_Found_SendsTheCommandWithTheRouteId()
    {
        // Arrange
        var holdingId = Guid.NewGuid();
        _mediator.Setup(m => m.Send(It.Is<UpdateHoldingCommand>(c => c.Id == holdingId && c.Quantity == 200m), It.IsAny<CancellationToken>()))
            .ReturnsAsync(new Holding { Id = holdingId, AccountId = AccountA, Ticker = "BBCA", Quantity = 200m, CostBasis = 1_850_000m, Currency = "IDR" });

        // Act
        var dto = Ok<HoldingDto>(await Assets().UpdateHolding(holdingId, new UpdateHoldingCommand(Guid.Empty, 200m, 1_850_000m)));

        // Assert
        Assert.Equal(200m, dto.Quantity);
    }

    [Fact]
    public async Task UpdateHolding_NotFound_Returns404()
    {
        // Arrange
        _mediator.Setup(m => m.Send(It.IsAny<UpdateHoldingCommand>(), It.IsAny<CancellationToken>())).ReturnsAsync((Holding?)null);

        // Act
        var result = await Assets().UpdateHolding(Guid.NewGuid(), new UpdateHoldingCommand(Guid.Empty, 1m, 1m));

        // Assert
        Assert.IsType<NotFoundResult>(result);
    }

    [Theory]
    [InlineData(true, typeof(OkResult))]
    [InlineData(false, typeof(NotFoundResult))]
    public async Task DeleteHolding_MapsTheHandlerResult(bool deleted, Type expected)
    {
        // Arrange
        var id = Guid.NewGuid();
        _mediator.Setup(m => m.Send(new DeleteHoldingCommand(id), It.IsAny<CancellationToken>())).ReturnsAsync(deleted);

        // Act
        var result = await Assets().DeleteHolding(id);

        // Assert
        Assert.IsType(expected, result);
    }

    // ── AssetsController: valuations ──────────────────────────────────────────

    private static Valuation NewValuation() => new()
    {
        Id = ValuationId, UserId = TestCaller.Id, SubjectType = "asset", SubjectId = AssetId, ValueNative = 1_000m,
        Currency = "USD", FxRateToIdr = 16_250.50m, ValueIdr = 16_250_500m, Source = "manual", Notes = "appraisal",
        ValuedAt = new DateTime(2026, 11, 1, 0, 0, 0, DateTimeKind.Utc),
    };

    [Fact]
    public async Task GetValuations_ReturnsTheSubjectsHistoryAsDtos()
    {
        // Arrange
        _valuations.Setup(v => v.GetHistoryAsync("asset", AssetId, It.IsAny<CancellationToken>()))
            .ReturnsAsync([NewValuation()]);

        // Act
        var dtos = Ok<IEnumerable<ValuationDto>>(await Assets().GetValuations("asset", AssetId)).ToList();

        // Assert
        var dto = Assert.Single(dtos);
        Assert.Equal(16_250_500m, dto.ValueIdr);
        Assert.Equal(16_250.50m, dto.FxRateToIdr);
    }

    [Fact]
    public async Task CreateValuation_SendsTheCommandAndReturnsTheSavedValuationDto()
    {
        // Arrange
        var command = new CreateValuationCommand("asset", AssetId, 1_000m, "USD");
        _mediator.Setup(m => m.Send(command, It.IsAny<CancellationToken>())).ReturnsAsync(NewValuation());

        // Act
        var dto = Ok<ValuationDto>(await Assets().CreateValuation(command));

        // Assert
        Assert.Equal(ValuationId, dto.Id);
        Assert.Equal("appraisal", dto.Notes);
    }

    [Theory]
    [InlineData(true, typeof(OkResult))]
    [InlineData(false, typeof(NotFoundResult))]
    public async Task DeleteValuation_MapsTheHandlerResult(bool deleted, Type expected)
    {
        // Arrange
        _mediator.Setup(m => m.Send(new DeleteValuationCommand(ValuationId), It.IsAny<CancellationToken>())).ReturnsAsync(deleted);

        // Act
        var result = await Assets().DeleteValuation(ValuationId);

        // Assert
        Assert.IsType(expected, result);
    }

    // ── LiabilitiesController ─────────────────────────────────────────────────

    private static object LiabilityRow(string name, decimal principal, Guid? assetId) => new
    {
        id = Guid.NewGuid(), user_id = TestCaller.Id, name, liability_type = "installment", asset_id = assetId, principal,
        interest_rate = 0.095m, start_date = "2026-01-01", end_date = "2046-01-01",
        monthly_payment = 2_330_000.50m,
    };

    [Fact]
    public async Task GetAll_LinkedToAnAsset_ReportsLoanToValueAsPrincipalOverLatestValue()
    {
        // Arrange. Loan to value = principal / asset value = 240,000,000 / 800,000,000 = 0.3 exactly.
        _fake.On("GET", "liabilities", Json(LiabilityRow("KPR", 240_000_000m, AssetId)));
        _valuations.Setup(v => v.GetLatestAsync("asset", AssetId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new Valuation { SubjectType = "asset", SubjectId = AssetId, ValueIdr = 800_000_000m });

        // Act
        var dtos = Ok<List<LiabilityDto>>(await Liabilities().GetAll());

        // Assert
        var dto = Assert.Single(dtos);
        Assert.Equal(0.3m, dto.Ltv);
        Assert.Equal(new DateOnly(2026, 1, 1), dto.StartDate);
        Assert.Equal(new DateOnly(2046, 1, 1), dto.EndDate);
        Assert.Equal(2_330_000.50m, dto.MonthlyPayment);
        Assert.Contains("order=name.asc", Query(Assert.Single(_fake.Requests)));
    }

    [Fact]
    public async Task GetAll_NoAssetLinkNoValuationOrZeroValue_LeavesLoanToValueEmpty()
    {
        // Arrange: no link, a link with no valuation, and a zero-value asset (must not divide by zero).
        var unvalued = Guid.NewGuid();
        var worthless = Guid.NewGuid();
        _fake.On("GET", "liabilities", Json(
            LiabilityRow("Personal", 5_000_000m, null),
            LiabilityRow("No valuation", 1_000_000m, unvalued),
            LiabilityRow("Zero value", 1_000_000m, worthless)));
        _valuations.Setup(v => v.GetLatestAsync("asset", unvalued, It.IsAny<CancellationToken>())).ReturnsAsync((Valuation?)null);
        _valuations.Setup(v => v.GetLatestAsync("asset", worthless, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new Valuation { ValueIdr = 0m });

        // Act
        var dtos = Ok<List<LiabilityDto>>(await Liabilities().GetAll());

        // Assert
        Assert.Equal(3, dtos.Count);
        Assert.All(dtos, d => Assert.Null(d.Ltv));
    }

    [Fact]
    public async Task CreateLiability_SendsTheCommandAndReturnsTheDtoWithoutLoanToValue()
    {
        // Arrange
        var command = new CreateLiabilityCommand("KPR", "installment", 240_000_000m, new DateOnly(2026, 1, 1));
        _mediator.Setup(m => m.Send(command, It.IsAny<CancellationToken>())).ReturnsAsync(new Liability
        {
            Id = LiabilityId, Name = "KPR", LiabilityType = "installment", Principal = 240_000_000m,
            StartDate = new DateTime(2026, 1, 1, 0, 0, 0, DateTimeKind.Utc),
        });

        // Act
        var dto = Ok<LiabilityDto>(await Liabilities().Create(command));

        // Assert
        Assert.Equal(LiabilityId, dto.Id);
        Assert.Equal(240_000_000m, dto.Principal);
        Assert.Null(dto.Ltv);
        Assert.Null(dto.EndDate);
    }

    [Fact]
    public async Task UpdateLiability_Found_SendsTheCommandWithTheRouteId()
    {
        // Arrange
        _mediator.Setup(m => m.Send(It.Is<UpdateLiabilityCommand>(c => c.Id == LiabilityId), It.IsAny<CancellationToken>()))
            .ReturnsAsync(new Liability
            {
                Id = LiabilityId, Name = "KPR", LiabilityType = "installment", Principal = 200_000_000m,
                StartDate = new DateTime(2026, 1, 1, 0, 0, 0, DateTimeKind.Utc),
            });

        // Act
        var dto = Ok<LiabilityDto>(await Liabilities().Update(
            LiabilityId, new UpdateLiabilityCommand(Guid.Empty, "KPR", "installment", 200_000_000m, null, null, null)));

        // Assert
        Assert.Equal(200_000_000m, dto.Principal);
    }

    [Fact]
    public async Task UpdateLiability_NotFound_Returns404()
    {
        // Arrange
        _mediator.Setup(m => m.Send(It.IsAny<UpdateLiabilityCommand>(), It.IsAny<CancellationToken>())).ReturnsAsync((Liability?)null);

        // Act
        var result = await Liabilities().Update(LiabilityId,
            new UpdateLiabilityCommand(Guid.Empty, "KPR", "installment", 1m, null, null, null));

        // Assert
        Assert.IsType<NotFoundResult>(result);
    }

    [Theory]
    [InlineData(true, typeof(OkResult))]
    [InlineData(false, typeof(NotFoundResult))]
    public async Task DeleteLiability_MapsTheHandlerResult(bool deleted, Type expected)
    {
        // Arrange
        _mediator.Setup(m => m.Send(new DeleteLiabilityCommand(LiabilityId), It.IsAny<CancellationToken>())).ReturnsAsync(deleted);

        // Act
        var result = await Liabilities().Delete(LiabilityId);

        // Assert
        Assert.IsType(expected, result);
    }

    // ── NetWorthController ────────────────────────────────────────────────────

    [Fact]
    public async Task GetCurrent_ReturnsTheServiceSummary()
    {
        // Arrange
        var summary = new NetWorthSummaryDto(499_845_678.00m, 802_345_678.75m, 302_500_000.75m, 52_345_678.75m);
        _netWorth.Setup(n => n.GetCurrentAsync(It.IsAny<CancellationToken>())).ReturnsAsync(summary);

        // Act
        var result = Ok<NetWorthSummaryDto>(await NetWorth().GetCurrent(CancellationToken.None));

        // Assert
        Assert.Equal(summary, result);
    }

    [Fact]
    public async Task GetAllocation_ReturnsTheServiceAllocation()
    {
        // Arrange
        IReadOnlyDictionary<string, decimal> allocation = new Dictionary<string, decimal> { ["real_estate"] = 1_050_000_000m };
        _netWorth.Setup(n => n.GetAllocationByClassAsync(It.IsAny<CancellationToken>())).ReturnsAsync(allocation);

        // Act
        var result = Ok<IReadOnlyDictionary<string, decimal>>(await NetWorth().GetAllocation(CancellationToken.None));

        // Assert
        Assert.Equal(1_050_000_000m, result["real_estate"]);
    }

    [Fact]
    public async Task GetHistory_NoDates_AsksForTheLastTwelveMonths()
    {
        // Arrange
        DateTime from = default, to = default;
        _netWorth.Setup(n => n.GetHistoryAsync(It.IsAny<DateTime>(), It.IsAny<DateTime>(), It.IsAny<CancellationToken>()))
            .Callback((DateTime f, DateTime t, CancellationToken _) => (from, to) = (f, t))
            .ReturnsAsync([]);
        var before = DateTime.UtcNow;

        // Act
        var result = Ok<IReadOnlyList<NetWorthPointDto>>(await NetWorth().GetHistory());

        // Assert
        Assert.Empty(result);
        Assert.InRange(to, before, DateTime.UtcNow);
        Assert.InRange(from, before.AddMonths(-12), DateTime.UtcNow.AddMonths(-12));
    }

    [Fact]
    public async Task GetHistory_WithDates_PassesThemThrough()
    {
        // Arrange
        var from = new DateTime(2026, 1, 1, 0, 0, 0, DateTimeKind.Utc);
        var to = new DateTime(2026, 6, 30, 0, 0, 0, DateTimeKind.Utc);
        _netWorth.Setup(n => n.GetHistoryAsync(from, to, It.IsAny<CancellationToken>()))
            .ReturnsAsync([new NetWorthPointDto(new DateTime(2026, 4, 1), 22_000_000m, 25_000_000m, 3_000_000m)]);

        // Act
        var result = Ok<IReadOnlyList<NetWorthPointDto>>(await NetWorth().GetHistory(from, to));

        // Assert
        Assert.Equal(22_000_000m, Assert.Single(result).ValueIdr);
    }

    // ── AccountsController: institutions ──────────────────────────────────────

    [Fact]
    public async Task GetInstitutions_ReadsTheCallersRowsOrderedByName()
    {
        // Arrange
        _fake.On("GET", "institutions", Json(new { id = InstitutionX, user_id = TestCaller.Id, name = "BCA", type = "bank", country = "ID" }));

        // Act
        var dtos = Ok<IEnumerable<InstitutionDto>>(await Accounts().GetInstitutions()).ToList();

        // Assert
        Assert.Equal("BCA", Assert.Single(dtos).Name);
        var query = Query(Assert.Single(_fake.Requests));
        Assert.Contains($"user_id=eq.{TestCaller.Id}", query);
        Assert.Contains("order=name.asc", query);
    }

    [Fact]
    public async Task CreateInstitution_SendsTheCommandAndReturnsTheDto()
    {
        // Arrange
        var command = new CreateInstitutionCommand("BCA", "bank");
        _mediator.Setup(m => m.Send(command, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new Institution { Id = InstitutionX, Name = "BCA", Type = "bank", Country = "ID" });

        // Act
        var dto = Ok<InstitutionDto>(await Accounts().CreateInstitution(command));

        // Assert
        Assert.Equal(InstitutionX, dto.Id);
    }

    [Fact]
    public async Task UpdateInstitution_Found_SendsTheCommandWithTheRouteId()
    {
        // Arrange
        _mediator.Setup(m => m.Send(It.Is<UpdateInstitutionCommand>(c => c.Id == InstitutionX), It.IsAny<CancellationToken>()))
            .ReturnsAsync(new Institution { Id = InstitutionX, Name = "BCA Digital", Type = "bank", Country = "ID" });

        // Act
        var dto = Ok<InstitutionDto>(await Accounts().UpdateInstitution(
            InstitutionX, new UpdateInstitutionCommand(Guid.Empty, "BCA Digital", "bank", "ID", null)));

        // Assert
        Assert.Equal("BCA Digital", dto.Name);
    }

    [Fact]
    public async Task UpdateInstitution_NotFound_Returns404()
    {
        // Arrange
        _mediator.Setup(m => m.Send(It.IsAny<UpdateInstitutionCommand>(), It.IsAny<CancellationToken>())).ReturnsAsync((Institution?)null);

        // Act
        var result = await Accounts().UpdateInstitution(InstitutionX, new UpdateInstitutionCommand(Guid.Empty, "x", "bank", "ID", null));

        // Assert
        Assert.IsType<NotFoundResult>(result);
    }

    [Theory]
    [InlineData(true, typeof(OkResult))]
    [InlineData(false, typeof(NotFoundResult))]
    public async Task DeleteInstitution_MapsTheHandlerResult(bool deleted, Type expected)
    {
        // Arrange
        _mediator.Setup(m => m.Send(new DeleteInstitutionCommand(InstitutionX), It.IsAny<CancellationToken>())).ReturnsAsync(deleted);

        // Act
        var result = await Accounts().DeleteInstitution(InstitutionX);

        // Assert
        Assert.IsType(expected, result);
    }

    // ── AccountsController: accounts ──────────────────────────────────────────

    [Fact]
    public async Task GetAccounts_ReadsTheCallersRowsOrderedByName()
    {
        // Arrange
        _fake.On("GET", "accounts", Json(AccountRow(AccountA, "BCA Tahapan", 1_000_000m, InstitutionX)));

        // Act
        var dtos = Ok<IEnumerable<AccountDto>>(await Accounts().GetAccounts()).ToList();

        // Assert
        var dto = Assert.Single(dtos);
        Assert.Equal(new DateOnly(2026, 1, 1), dto.OpeningDate);
        Assert.Equal(1_000_000m, dto.OpeningBalance);
        var query = Query(Assert.Single(_fake.Requests));
        Assert.Contains($"user_id=eq.{TestCaller.Id}", query);
        Assert.Contains("order=name.asc", query);
    }

    [Fact]
    public async Task CreateAccount_SendsTheCommandAndReturnsTheDto()
    {
        // Arrange
        var command = new CreateAccountCommand(InstitutionX, "BCA Tahapan", "checking", "IDR", 1_000_000m, new DateOnly(2026, 1, 1));
        _mediator.Setup(m => m.Send(command, It.IsAny<CancellationToken>())).ReturnsAsync(new Account
        {
            Id = AccountA, Name = "BCA Tahapan", AccountType = "checking", Currency = "IDR", OpeningBalance = 1_000_000m,
            OpeningDate = new DateTime(2026, 1, 1, 0, 0, 0, DateTimeKind.Utc),
        });

        // Act
        var dto = Ok<AccountDto>(await Accounts().CreateAccount(command));

        // Assert
        Assert.Equal(AccountA, dto.Id);
        Assert.Equal(new DateOnly(2026, 1, 1), dto.OpeningDate);
    }

    [Fact]
    public async Task UpdateAccount_Found_SendsTheCommandWithTheRouteId()
    {
        // Arrange
        _mediator.Setup(m => m.Send(It.Is<UpdateAccountCommand>(c => c.Id == AccountA), It.IsAny<CancellationToken>()))
            .ReturnsAsync(new Account { Id = AccountA, Name = "BCA Utama", AccountType = "checking", Currency = "IDR" });

        // Act
        var dto = Ok<AccountDto>(await Accounts().UpdateAccount(
            AccountA, new UpdateAccountCommand(Guid.Empty, "BCA Utama", "checking", "IDR", true, null, null)));

        // Assert
        Assert.Equal("BCA Utama", dto.Name);
    }

    [Fact]
    public async Task UpdateAccount_NotFound_Returns404()
    {
        // Arrange
        _mediator.Setup(m => m.Send(It.IsAny<UpdateAccountCommand>(), It.IsAny<CancellationToken>())).ReturnsAsync((Account?)null);

        // Act
        var result = await Accounts().UpdateAccount(AccountA, new UpdateAccountCommand(Guid.Empty, "x", "checking", "IDR", true, null, null));

        // Assert
        Assert.IsType<NotFoundResult>(result);
    }

    [Theory]
    [InlineData(true, typeof(OkResult))]
    [InlineData(false, typeof(NotFoundResult))]
    public async Task DeleteAccount_MapsTheHandlerResult(bool deleted, Type expected)
    {
        // Arrange
        _mediator.Setup(m => m.Send(new DeleteAccountCommand(AccountA), It.IsAny<CancellationToken>())).ReturnsAsync(deleted);

        // Act
        var result = await Accounts().DeleteAccount(AccountA);

        // Assert
        Assert.IsType(expected, result);
    }

    // ── AccountsController: balances ──────────────────────────────────────────

    private static TransactionDto Tx(Guid? account, string flow, decimal amount, DateTime date) =>
        new() { AccountId = account, Flow = flow, AmountIdr = amount, Date = date };

    [Fact]
    public async Task GetAccountBalances_AddsCreditsAndSubtractsDebitsPerAccount()
    {
        // Arrange. By hand:
        //   BCA   opening 1,000,000.00 + credits 500,000.00 - debit 200,000.50 = 1,299,999.50, as of the latest row, 2026-11-05
        //   Cash  opening   500,000.00, no rows, so the balance is the opening balance, as of its opening date 2026-02-01
        //   the row with no account is left out
        _fake.On("GET", "accounts", Json(
            AccountRow(AccountA, "BCA", 1_000_000m, InstitutionX),
            AccountRow(AccountB, "Cash", 500_000m, openedOn: "2026-02-01")));
        _fake.On("GET", "institutions", Json(new { id = InstitutionX, user_id = TestCaller.Id, name = "Bank Central Asia", type = "bank", country = "ID" }));
        _transactions.Setup(t => t.GetTransactionsWithBalanceAsync(null, null, null, null)).ReturnsAsync(
        [
            Tx(AccountA, "CR", 500_000m, new DateTime(2026, 11, 2)),
            Tx(AccountA, "DB", 200_000.50m, new DateTime(2026, 11, 5)),
            Tx(null, "DB", 99_999m, new DateTime(2026, 11, 6)),
        ]);

        // Act
        var balances = Ok<IEnumerable<AccountBalanceDto>>(await Accounts().GetAccountBalances()).ToList();

        // Assert
        var bca = balances.Single(b => b.AccountId == AccountA);
        Assert.Equal("Bank Central Asia", bca.InstitutionName);
        Assert.Equal(1_000_000m, bca.OpeningBalance);
        Assert.Equal(1_299_999.50m, bca.CurrentBalance);
        Assert.Equal(new DateTime(2026, 11, 5), bca.AsOf);
        var cash = balances.Single(b => b.AccountId == AccountB);
        Assert.Equal("", cash.InstitutionName);
        Assert.Equal(500_000m, cash.CurrentBalance);
        Assert.Equal(new DateTime(2026, 2, 1), cash.AsOf);
        var accountsQuery = Query(_fake.RequestsTo("GET", "accounts").Single());
        Assert.Contains("is_active=eq.true", accountsQuery);
        Assert.Contains("include_in_cashflow=eq.true", accountsQuery);
        Assert.Contains($"user_id=eq.{TestCaller.Id}", accountsQuery);
    }

    [Fact]
    public async Task GetAccountBalances_NoAccounts_ReturnsEmptyWithoutReadingTransactions()
    {
        // Arrange
        _fake.On("GET", "accounts", "[]");

        // Act
        var balances = Ok<AccountBalanceDto[]>(await Accounts().GetAccountBalances());

        // Assert
        Assert.Empty(balances);
        _transactions.Verify(t => t.GetTransactionsWithBalanceAsync(
            It.IsAny<Guid?>(), It.IsAny<string?>(), It.IsAny<string?>(), It.IsAny<string?>()), Times.Never);
    }

    // ── AccountsController: patches ───────────────────────────────────────────

    [Fact]
    public async Task SetCashflowFlag_Succeeds_PublishesOneAssetUpdatedAndReturnsTheAccount()
    {
        // Arrange: the flag decides which accounts l1.full_picture waits for, so a change must trigger a pass (PF-152).
        _mutations.Setup(m => m.SetAccountCashflowFlagAsync(AccountA, false, It.IsAny<CancellationToken>())).ReturnsAsync(true);
        _fake.On("GET", "accounts", JsonSerializer.Serialize(AccountRow(AccountA, "BCA", 1_000_000m)));

        // Act
        var dto = Ok<AccountDto>(await Accounts().SetCashflowFlag(AccountA, include: false));

        // Assert
        Assert.Equal(AccountA, dto.Id);
        _mediator.Verify(m => m.Publish(It.Is<AssetUpdatedEvent>(e => e.UserId == TestCaller.Id), It.IsAny<CancellationToken>()), Times.Once);
        var query = Query(Assert.Single(_fake.Requests));
        Assert.Contains($"user_id=eq.{TestCaller.Id}", query);
        Assert.Contains($"id=eq.{AccountA}", query);
    }

    [Fact]
    public async Task SetCashflowFlag_AccountUnreadableAfterTheChange_Returns404()
    {
        // Arrange
        _mutations.Setup(m => m.SetAccountCashflowFlagAsync(AccountA, true, It.IsAny<CancellationToken>())).ReturnsAsync(true);
        _fake.On("GET", "accounts", """{"code":"PGRST116","message":"no rows"}""", 406);

        // Act
        var result = await Accounts().SetCashflowFlag(AccountA, include: true);

        // Assert
        Assert.IsType<NotFoundResult>(result);
    }

    [Fact]
    public async Task SetOpeningBalance_Succeeds_PassesTheAmountAndDateAndReturnsTheAccount()
    {
        // Arrange
        _mutations.Setup(m => m.SetOpeningBalanceAsync(AccountA, 2_500_000.75m, new DateOnly(2026, 3, 1), It.IsAny<CancellationToken>()))
            .ReturnsAsync(true);
        _fake.On("GET", "accounts", JsonSerializer.Serialize(AccountRow(AccountA, "BCA", 2_500_000.75m)));

        // Act
        var dto = Ok<AccountDto>(await Accounts().SetOpeningBalance(AccountA, new SetOpeningBalanceRequest(2_500_000.75m, new DateOnly(2026, 3, 1))));

        // Assert
        Assert.Equal(2_500_000.75m, dto.OpeningBalance);
        _mutations.Verify(m => m.SetOpeningBalanceAsync(AccountA, 2_500_000.75m, new DateOnly(2026, 3, 1), It.IsAny<CancellationToken>()), Times.Once);
    }

    [Fact]
    public async Task SetOpeningBalance_AccountNotFound_Returns404WithoutReading()
    {
        // Arrange
        _mutations.Setup(m => m.SetOpeningBalanceAsync(It.IsAny<Guid>(), It.IsAny<decimal>(), It.IsAny<DateOnly>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(false);

        // Act
        var result = await Accounts().SetOpeningBalance(AccountA, new SetOpeningBalanceRequest(1m, new DateOnly(2026, 3, 1)));

        // Assert
        Assert.IsType<NotFoundResult>(result);
        Assert.Empty(_fake.Requests);
    }
}
