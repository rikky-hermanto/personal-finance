using Microsoft.Extensions.Logging.Abstractions;
using PersonalFinance.Infrastructure.Services;
using PersonalFinance.Tests.Support;
using Supabase.Postgrest.Exceptions;
using static PersonalFinance.Tests.Cashflow.CashflowRows;

namespace PersonalFinance.Tests.Assets;

/// <summary>
/// NetWorthService and ValuationService on FakePostgrest. NetWorthCalculator's arithmetic has its own
/// tests; these check that the service reads every table the balance sheet needs, passes the right
/// filters, and returns the calculator's figures for a fixture worked out on paper.
/// The fake does not check RLS or SQL.
/// </summary>
public sealed class NetWorthAndValuationServiceTests : IAsyncLifetime
{
    private const string NoRow = """{"code":"PGRST116","message":"no rows"}""";
    private static readonly Guid Checking = Guid.Parse("a0000000-0000-0000-0000-000000000001");
    private static readonly Guid Savings = Guid.Parse("a0000000-0000-0000-0000-000000000002");
    private static readonly Guid ClosedAccount = Guid.Parse("a0000000-0000-0000-0000-000000000003");
    private static readonly Guid House = Guid.Parse("b0000000-0000-0000-0000-000000000001");
    private static readonly Guid Flat = Guid.Parse("b0000000-0000-0000-0000-000000000002");
    private static readonly Guid Bitcoin = Guid.Parse("b0000000-0000-0000-0000-000000000003");
    private static readonly Guid Unvalued = Guid.Parse("b0000000-0000-0000-0000-000000000004");
    private static readonly Guid Stock = Guid.Parse("c0000000-0000-0000-0000-000000000001");

    private FakePostgrest _fake = null!;
    private Supabase.Client _client = null!;

    public async Task InitializeAsync()
    {
        _fake = await FakePostgrest.StartAsync();
        _client = await _fake.CreateClientAsync();
    }

    public async Task DisposeAsync() => await _fake.DisposeAsync();

    private NetWorthService NetWorth() => new(_client, NullLogger<NetWorthService>.Instance);

    private ValuationService Valuations() => new(_client, NullLogger<ValuationService>.Instance);

    private static object AccountRow(Guid id, string type, decimal opening, string openedOn = "2026-01-01", bool active = true) => new
    {
        id, user_id = TestCaller.Id, name = "acct", account_type = type, currency = "IDR", opening_balance = opening,
        opening_date = openedOn, is_active = active, include_in_cashflow = true,
    };

    private static object AssetRow(Guid id, string assetClass) => new
    {
        id, user_id = TestCaller.Id, name = "asset", asset_class = assetClass, currency = "IDR", valuation_strategy = "Manual",
    };

    private static object HoldingRow(Guid id) => new
    {
        id, user_id = TestCaller.Id, account_id = Checking, ticker = "BBCA", quantity = 100m, cost_basis = 9_000m, currency = "IDR",
    };

    private static object LiabilityRow(decimal principal) => new
    {
        id = Guid.NewGuid(), user_id = TestCaller.Id, name = "debt", liability_type = "installment", principal,
        start_date = "2026-01-01",
    };

    private static object ValuationRow(string subjectType, Guid subjectId, decimal valueIdr, string valuedAt) => new
    {
        id = Guid.NewGuid(), user_id = TestCaller.Id, subject_type = subjectType, subject_id = subjectId,
        value_native = valueIdr, currency = "IDR", fx_rate_to_idr = 1m, value_idr = valueIdr, source = "manual",
        valued_at = $"{valuedAt}T00:00:00+00:00",
    };

    // ── Current net worth ─────────────────────────────────────────────────────

    [Fact]
    public async Task GetCurrentAsync_BalanceSheetFixture_ReturnsAssetsMinusLiabilities()
    {
        // Arrange. Fixture worked out on paper (formulas.md "Net worth": assets minus liabilities, every item at its latest value):
        //   account Checking     no valuation, opening balance              10,000,000.00  liquid
        //   account Savings      latest valuation (20,000,000 is older)     25,000,000.50  liquid
        //   account Closed       inactive, so left out                       (99,999,999.00)
        //   asset House          real_estate, latest valuation             750,000,000.00  not liquid
        //   asset Bitcoin        crypto                                      5,000,000.00  liquid
        //   asset Unvalued       no valuation, so left out
        //   holding BBCA         latest valuation                           12,345,678.25  liquid
        //   assets   = 10,000,000.00 + 25,000,000.50 + 750,000,000.00 + 5,000,000.00 + 12,345,678.25 = 802,345,678.75
        //   debts    = 300,000,000.00 + 2,500,000.75                                                  = 302,500,000.75
        //   net worth = 802,345,678.75 - 302,500,000.75                                                = 499,845,678.00
        //   liquid   = 10,000,000.00 + 25,000,000.50 + 5,000,000.00 + 12,345,678.25                   =  52,345,678.75
        _fake.On("GET", "accounts", Json(
            AccountRow(Checking, "checking", 10_000_000m),
            AccountRow(Savings, "savings", 1_000_000m),
            AccountRow(ClosedAccount, "checking", 99_999_999m, active: false)));
        _fake.On("GET", "assets", Json(AssetRow(House, "real_estate"), AssetRow(Bitcoin, "crypto"), AssetRow(Unvalued, "cash")));
        _fake.On("GET", "holdings", Json(HoldingRow(Stock)));
        _fake.On("GET", "liabilities", Json(LiabilityRow(300_000_000m), LiabilityRow(2_500_000.75m)));
        _fake.On("GET", "valuations", Json(
            ValuationRow("account", Savings, 20_000_000m, "2026-09-01"),
            ValuationRow("account", Savings, 25_000_000.50m, "2026-11-01"),
            ValuationRow("asset", House, 750_000_000m, "2026-10-01"),
            ValuationRow("asset", Bitcoin, 5_000_000m, "2026-11-02"),
            ValuationRow("holding", Stock, 12_345_678.25m, "2026-11-03")));

        // Act
        var summary = await NetWorth().GetCurrentAsync();

        // Assert
        Assert.Equal(802_345_678.75m, summary.AssetsIdr);
        Assert.Equal(302_500_000.75m, summary.LiabilitiesIdr);
        Assert.Equal(499_845_678.00m, summary.NetWorthIdr);
        Assert.Equal(52_345_678.75m, summary.LiquidIdr);
        Assert.All(_fake.Requests, r => Assert.Equal($"Bearer {TestCaller.Token}", r.Headers["Authorization"]));
        Assert.Equal(5, _fake.Requests.Count);
    }

    [Fact]
    public async Task GetCurrentAsync_NothingRecorded_ReturnsZeros()
    {
        // Arrange
        foreach (var table in new[] { "accounts", "assets", "holdings", "liabilities", "valuations" })
            _fake.On("GET", table, "[]");

        // Act
        var summary = await NetWorth().GetCurrentAsync();

        // Assert
        Assert.Equal(0m, summary.NetWorthIdr);
        Assert.Equal(0m, summary.AssetsIdr);
        Assert.Equal(0m, summary.LiabilitiesIdr);
        Assert.Equal(0m, summary.LiquidIdr);
    }

    [Fact]
    public async Task GetCurrentAsync_DatabaseError_ThrowsPostgrestException()
    {
        // Arrange
        _fake.On("GET", "accounts", ServerError, 500);

        // Act / Assert
        await Assert.ThrowsAsync<PostgrestException>(() => NetWorth().GetCurrentAsync());
    }

    // ── Allocation ────────────────────────────────────────────────────────────

    [Fact]
    public async Task GetAllocationByClassAsync_SumsLatestValuePerAssetByClass()
    {
        // Arrange. By hand: real_estate = House latest 750,000,000 (the 700,000,000 is older) + Flat 300,000,000
        // = 1,050,000,000; crypto = 5,000,000; Unvalued has no valuation, so it is left out.
        _fake.On("GET", "assets", Json(
            AssetRow(House, "real_estate"), AssetRow(Flat, "real_estate"), AssetRow(Bitcoin, "crypto"), AssetRow(Unvalued, "cash")));
        _fake.On("GET", "valuations", Json(
            ValuationRow("asset", House, 700_000_000m, "2026-06-01"),
            ValuationRow("asset", House, 750_000_000m, "2026-10-01"),
            ValuationRow("asset", Flat, 300_000_000m, "2026-10-05"),
            ValuationRow("asset", Bitcoin, 5_000_000m, "2026-11-02")));

        // Act
        var allocation = await NetWorth().GetAllocationByClassAsync();

        // Assert
        Assert.Equal(2, allocation.Count);
        Assert.Equal(1_050_000_000m, allocation["real_estate"]);
        Assert.Equal(5_000_000m, allocation["crypto"]);
        var valuationRead = Assert.Single(_fake.RequestsTo("GET", "valuations"));
        Assert.Contains("subject_type=eq.asset", Query(valuationRead));
    }

    [Fact]
    public async Task GetAllocationByClassAsync_NoAssets_ReturnsEmpty()
    {
        // Arrange
        _fake.On("GET", "assets", "[]");
        _fake.On("GET", "valuations", "[]");

        // Act
        var allocation = await NetWorth().GetAllocationByClassAsync();

        // Assert
        Assert.Empty(allocation);
    }

    // ── History ───────────────────────────────────────────────────────────────

    [Fact]
    public async Task GetHistoryAsync_CarriesEarlierValuesForwardAndAsksOnlyUpToTheEndDate()
    {
        // Arrange. By hand, asking for 2026-03-15 to 2026-05-01:
        //   2026-03-01 (before the window): Checking is valued at 5,000,000 and is carried forward, no point.
        //   2026-04-01: Flat is valued at 20,000,000, so assets = 5,000,000 + 20,000,000 = 25,000,000.
        //   debts 3,000,000, so the point is 25,000,000 - 3,000,000 = 22,000,000.
        _fake.On("GET", "accounts", Json(AccountRow(Checking, "checking", 1_000_000m)));
        _fake.On("GET", "assets", Json(AssetRow(Flat, "real_estate")));
        _fake.On("GET", "holdings", "[]");
        _fake.On("GET", "liabilities", Json(LiabilityRow(3_000_000m)));
        _fake.On("GET", "valuations", Json(
            ValuationRow("account", Checking, 5_000_000m, "2026-03-01"),
            ValuationRow("asset", Flat, 20_000_000m, "2026-04-01")));
        var from = new DateTime(2026, 3, 15, 0, 0, 0, DateTimeKind.Utc);
        var to = new DateTime(2026, 5, 1, 0, 0, 0, DateTimeKind.Utc);

        // Act
        var points = await NetWorth().GetHistoryAsync(from, to);

        // Assert
        var point = Assert.Single(points);
        Assert.Equal(new DateTime(2026, 4, 1), point.Date);
        Assert.Equal(25_000_000m, point.AssetsIdr);
        Assert.Equal(3_000_000m, point.LiabilitiesIdr);
        Assert.Equal(22_000_000m, point.ValueIdr);
        var valuationRead = Assert.Single(_fake.RequestsTo("GET", "valuations"));
        Assert.Contains("valued_at=lte.2026-05-01T00:00:00", Query(valuationRead));
        Assert.Contains("order=valued_at.asc", Query(valuationRead));
    }

    [Fact]
    public async Task GetHistoryAsync_NoValuations_ReturnsNoPoints()
    {
        // Arrange
        _fake.On("GET", "accounts", "[]");
        _fake.On("GET", "assets", "[]");
        _fake.On("GET", "holdings", "[]");
        _fake.On("GET", "liabilities", "[]");
        _fake.On("GET", "valuations", "[]");

        // Act
        var points = await NetWorth().GetHistoryAsync(DateTime.UtcNow.AddMonths(-1), DateTime.UtcNow);

        // Assert
        Assert.Empty(points);
    }

    // ── ValuationService ──────────────────────────────────────────────────────

    [Fact]
    public async Task GetLatestAsync_Found_ReturnsNewestRowForTheSubject()
    {
        // Arrange
        _fake.On("GET", "valuations", System.Text.Json.JsonSerializer.Serialize(
            ValuationRow("asset", House, 750_000_000m, "2026-10-01")));

        // Act
        var latest = await Valuations().GetLatestAsync("asset", House);

        // Assert
        Assert.NotNull(latest);
        Assert.Equal(750_000_000m, latest.ValueIdr);
        var request = Assert.Single(_fake.Requests);
        Assert.Equal($"Bearer {TestCaller.Token}", request.Headers["Authorization"]);
        var query = Query(request);
        Assert.Contains("subject_type=eq.asset", query);
        Assert.Contains($"subject_id=eq.{House}", query);
        Assert.Contains("order=valued_at.desc", query);
        Assert.Contains("limit=1", query);
    }

    [Fact]
    public async Task GetLatestAsync_NoValuation_ReturnsNull()
    {
        // Arrange
        _fake.On("GET", "valuations", NoRow, 406);

        // Act
        var latest = await Valuations().GetLatestAsync("asset", House);

        // Assert
        Assert.Null(latest);
    }

    [Fact]
    public async Task GetHistoryAsync_ForSubject_ReturnsRowsNewestFirstAsAsked()
    {
        // Arrange
        _fake.On("GET", "valuations", Json(
            ValuationRow("asset", House, 750_000_000m, "2026-10-01"),
            ValuationRow("asset", House, 700_000_000m, "2026-06-01")));

        // Act
        var history = await Valuations().GetHistoryAsync("asset", House);

        // Assert
        Assert.Equal([750_000_000m, 700_000_000m], history.Select(v => v.ValueIdr));
        var query = Query(Assert.Single(_fake.Requests));
        Assert.Contains($"subject_id=eq.{House}", query);
        Assert.Contains("order=valued_at.desc", query);
    }

    [Fact]
    public async Task GetHistoryAsync_NoRows_ReturnsEmptyList()
    {
        // Arrange
        _fake.On("GET", "valuations", "[]");

        // Act
        var history = await Valuations().GetHistoryAsync("account", Checking);

        // Assert
        Assert.Empty(history);
    }

    [Fact]
    public async Task GetHistoryAsync_DatabaseError_ThrowsPostgrestException()
    {
        // Arrange
        _fake.On("GET", "valuations", ServerError, 500);

        // Act / Assert
        await Assert.ThrowsAsync<PostgrestException>(() => Valuations().GetHistoryAsync("asset", House));
    }
}
