using System.Text.Json;
using System.Text.Json.Nodes;
using FluentValidation;
using MediatR;
using Microsoft.Extensions.Logging.Abstractions;
using Moq;
using PersonalFinance.Application.Commands.Holdings;
using PersonalFinance.Application.Commands.Investments;
using PersonalFinance.Application.Commands.MacroScenarios;
using PersonalFinance.Application.Dtos;
using PersonalFinance.Application.Interfaces;
using PersonalFinance.Application.Investments;
using PersonalFinance.Application.Services;
using PersonalFinance.Domain.Entities;
using PersonalFinance.Domain.Events;
using PersonalFinance.Infrastructure.External;
using PersonalFinance.Tests.Support;
using Supabase.Postgrest.Exceptions;
using static PersonalFinance.Tests.Cashflow.CashflowRows;

namespace PersonalFinance.Tests.Investment;

/// <summary>
/// The Holdings, MacroScenarios and Investments handlers, plus MacroScenarioService, run as written
/// against FakePostgrest. Each write asserts the request it sends, including the caller's bearer token.
/// Tables with a user_id column get it set to the caller; investment_snapshots and investment_holdings
/// have no such column (the owner is reached through the setup and RLS). The fake does not check RLS or SQL.
/// </summary>
public sealed class InvestmentHandlersTests : IAsyncLifetime
{
    private const string Bearer = $"Bearer {TestCaller.Token}";
    private const string NoRow = """{"code":"PGRST116","message":"no rows"}""";
    private static readonly Guid AccountId = Guid.Parse("a0000000-0000-0000-0000-000000000001");
    private static readonly Guid HoldingId = Guid.Parse("c0000000-0000-0000-0000-000000000001");
    private static readonly Guid SetupId = Guid.Parse("e0000000-0000-0000-0000-000000000001");
    private static readonly Guid ScenarioId = Guid.Parse("f0000000-0000-0000-0000-000000000001");

    private FakePostgrest _fake = null!;
    private Supabase.Client _client = null!;

    public async Task InitializeAsync()
    {
        _fake = await FakePostgrest.StartAsync();
        _client = await _fake.CreateClientAsync();
    }

    public async Task DisposeAsync() => await _fake.DisposeAsync();

    private static JsonElement Body(RecordedRequest request) => JsonDocument.Parse(request.Body).RootElement.Clone();

    private static string One(object row) => JsonSerializer.Serialize(row);

    // ── Holdings ──────────────────────────────────────────────────────────────

    private static object HoldingRow(decimal quantity = 100m, decimal costBasis = 925_000m) => new
    {
        id = HoldingId, user_id = TestCaller.Id, account_id = AccountId, ticker = "BBCA", quantity, cost_basis = costBasis, currency = "IDR",
    };

    private CreateHoldingCommandHandler CreateHolding() => new(_client, new TestCaller(),
        new CreateHoldingCommandValidator(), NullLogger<CreateHoldingCommandHandler>.Instance);

    private UpdateHoldingCommandHandler UpdateHolding() => new(_client, NullLogger<UpdateHoldingCommandHandler>.Instance);

    private DeleteHoldingCommandHandler DeleteHolding() => new(_client, NullLogger<DeleteHoldingCommandHandler>.Instance);

    [Fact]
    public async Task CreateHolding_Valid_InsertsOwnedRowWithExactDecimals()
    {
        // Arrange
        _fake.On("POST", "holdings", Json(HoldingRow(1_000.5m, 9_250_125.75m)), 201);

        // Act
        var saved = await CreateHolding().Handle(
            new CreateHoldingCommand(AccountId, "BBCA", 1_000.5m, 9_250_125.75m, "IDR"), CancellationToken.None);

        // Assert
        Assert.Equal(HoldingId, saved.Id);
        var request = Assert.Single(_fake.Requests);
        Assert.Equal(Bearer, request.Headers["Authorization"]);
        var body = Body(request);
        Assert.Equal(TestCaller.Id, body.GetProperty("user_id").GetGuid());
        Assert.Equal(AccountId, body.GetProperty("account_id").GetGuid());
        Assert.Equal("BBCA", body.GetProperty("ticker").GetString());
        Assert.Equal(1_000.5m, body.GetProperty("quantity").GetDecimal());
        Assert.Equal(9_250_125.75m, body.GetProperty("cost_basis").GetDecimal());
    }

    [Fact]
    public async Task CreateHolding_ZeroQuantity_ThrowsValidationAndSendsNothing()
    {
        // Arrange / Act / Assert
        await Assert.ThrowsAsync<ValidationException>(() => CreateHolding().Handle(
            new CreateHoldingCommand(AccountId, "BBCA", 0m, 1m, "IDR"), CancellationToken.None));
        Assert.Empty(_fake.Requests);
    }

    [Fact]
    public async Task CreateHolding_DatabaseError_ThrowsPostgrestException()
    {
        // Arrange
        _fake.On("POST", "holdings", ServerError, 500);

        // Act / Assert
        await Assert.ThrowsAsync<PostgrestException>(() => CreateHolding().Handle(
            new CreateHoldingCommand(AccountId, "BBCA", 1m, 1m, "IDR"), CancellationToken.None));
    }

    [Fact]
    public async Task UpdateHolding_Existing_PatchesQuantityAndCostBasisOnly()
    {
        // Arrange
        _fake.On("GET", "holdings", One(HoldingRow()));
        _fake.On("PATCH", "holdings", Json(HoldingRow(200m, 1_850_000m)));

        // Act
        var updated = await UpdateHolding().Handle(new UpdateHoldingCommand(HoldingId, 200m, 1_850_000m), CancellationToken.None);

        // Assert
        Assert.NotNull(updated);
        Assert.Equal(200m, updated.Quantity);
        Assert.Equal(1_850_000m, updated.CostBasis);
        var patch = Assert.Single(_fake.RequestsTo("PATCH", "holdings"));
        Assert.Equal(Bearer, patch.Headers["Authorization"]);
        Assert.Contains($"id=eq.{HoldingId}", Query(patch));
        Assert.Equal(["cost_basis", "quantity", "updated_at"], Body(patch).EnumerateObject().Select(p => p.Name).Order());
    }

    [Fact]
    public async Task UpdateHolding_NotFound_ReturnsNullAndSendsNoPatch()
    {
        // Arrange
        _fake.On("GET", "holdings", NoRow, 406);

        // Act
        var updated = await UpdateHolding().Handle(new UpdateHoldingCommand(HoldingId, 1m, 1m), CancellationToken.None);

        // Assert
        Assert.Null(updated);
        Assert.Empty(_fake.RequestsTo("PATCH", "holdings"));
    }

    [Fact]
    public async Task DeleteHolding_Existing_DeletesThatRowOnly()
    {
        // Arrange
        _fake.On("GET", "holdings", One(HoldingRow()));
        _fake.On("DELETE", "holdings", Json(HoldingRow()));

        // Act
        var deleted = await DeleteHolding().Handle(new DeleteHoldingCommand(HoldingId), CancellationToken.None);

        // Assert
        Assert.True(deleted);
        var delete = Assert.Single(_fake.RequestsTo("DELETE", "holdings"));
        Assert.Equal(Bearer, delete.Headers["Authorization"]);
        Assert.Equal($"id=eq.{HoldingId}", Query(delete).TrimStart('?'));
    }

    [Fact]
    public async Task DeleteHolding_NotFound_ReturnsFalseAndSendsNoDelete()
    {
        // Arrange
        _fake.On("GET", "holdings", NoRow, 406);

        // Act
        var deleted = await DeleteHolding().Handle(new DeleteHoldingCommand(HoldingId), CancellationToken.None);

        // Assert
        Assert.False(deleted);
        Assert.Empty(_fake.RequestsTo("DELETE", "holdings"));
    }

    // ── Macro scenarios ───────────────────────────────────────────────────────

    private const string Drivers = """{"inflation":3.5,"rate":6.25}""";

    private static object ScenarioRow(string name = "Soft landing") => new
    {
        id = ScenarioId, user_id = TestCaller.Id, name, drivers_json = JsonNode.Parse(Drivers),
        created_at = "2026-11-01T00:00:00+00:00", updated_at = "2026-11-01T00:00:00+00:00",
    };

    private readonly Mock<IMediator> _mediator = new();

    private CreateMacroScenarioCommandHandler CreateScenario() => new(_client, new TestCaller(),
        new CreateMacroScenarioCommandValidator(), _mediator.Object, NullLogger<CreateMacroScenarioCommandHandler>.Instance);

    private DeleteMacroScenarioCommandHandler DeleteScenario() => new(_client, NullLogger<DeleteMacroScenarioCommandHandler>.Instance);

    [Fact]
    public async Task CreateScenario_Valid_InsertsOwnedRowWithRealJsonAndPublishesTheEvent()
    {
        // Arrange
        _fake.On("POST", "macro_scenarios", Json(ScenarioRow()), 201);

        // Act
        var saved = await CreateScenario().Handle(new CreateMacroScenarioCommand("Soft landing", Drivers), CancellationToken.None);

        // Assert
        Assert.Equal(ScenarioId, saved.Id);
        Assert.Equal(Drivers, saved.DriversJson);
        var request = Assert.Single(_fake.Requests);
        Assert.Equal(Bearer, request.Headers["Authorization"]);
        var body = Body(request);
        Assert.Equal(TestCaller.Id, body.GetProperty("user_id").GetGuid());
        Assert.Equal("Soft landing", body.GetProperty("name").GetString());
        // The jsonb column must get an object, not a JSON string holding the object.
        var drivers = body.GetProperty("drivers_json");
        Assert.Equal(JsonValueKind.Object, drivers.ValueKind);
        Assert.Equal(3.5m, drivers.GetProperty("inflation").GetDecimal());
        _mediator.Verify(m => m.Publish(It.Is<MacroScenarioCreatedEvent>(e => e.Scenario.Id == ScenarioId), It.IsAny<CancellationToken>()), Times.Once);
    }

    [Fact]
    public async Task CreateScenario_DriversNotJson_ThrowsValidationAndPublishesNothing()
    {
        // Arrange / Act / Assert
        await Assert.ThrowsAsync<ValidationException>(() =>
            CreateScenario().Handle(new CreateMacroScenarioCommand("Soft landing", "not json"), CancellationToken.None));
        Assert.Empty(_fake.Requests);
        _mediator.Verify(m => m.Publish(It.IsAny<MacroScenarioCreatedEvent>(), It.IsAny<CancellationToken>()), Times.Never);
    }

    [Fact]
    public async Task CreateScenario_DatabaseError_PublishesNothing()
    {
        // Arrange
        _fake.On("POST", "macro_scenarios", ServerError, 500);

        // Act / Assert
        await Assert.ThrowsAsync<PostgrestException>(() =>
            CreateScenario().Handle(new CreateMacroScenarioCommand("Soft landing", Drivers), CancellationToken.None));
        _mediator.Verify(m => m.Publish(It.IsAny<MacroScenarioCreatedEvent>(), It.IsAny<CancellationToken>()), Times.Never);
    }

    [Fact]
    public async Task DeleteScenario_Existing_DeletesThatRowOnly()
    {
        // Arrange
        _fake.On("GET", "macro_scenarios", One(ScenarioRow()));
        _fake.On("DELETE", "macro_scenarios", Json(ScenarioRow()));

        // Act
        var deleted = await DeleteScenario().Handle(new DeleteMacroScenarioCommand(ScenarioId), CancellationToken.None);

        // Assert
        Assert.True(deleted);
        Assert.Equal($"id=eq.{ScenarioId}", Query(Assert.Single(_fake.RequestsTo("DELETE", "macro_scenarios"))).TrimStart('?'));
    }

    [Fact]
    public async Task DeleteScenario_NotFound_ReturnsFalseAndSendsNoDelete()
    {
        // Arrange
        _fake.On("GET", "macro_scenarios", NoRow, 406);

        // Act
        var deleted = await DeleteScenario().Handle(new DeleteMacroScenarioCommand(ScenarioId), CancellationToken.None);

        // Assert
        Assert.False(deleted);
        Assert.Empty(_fake.RequestsTo("DELETE", "macro_scenarios"));
    }

    [Fact]
    public async Task GetAllAsync_ReadsNewestFirstAndKeepsTheDriversAsJsonText()
    {
        // Arrange
        _fake.On("GET", "macro_scenarios", Json(ScenarioRow("Soft landing"), ScenarioRow("Stagflation")));
        var service = new MacroScenarioService(_client, NullLogger<MacroScenarioService>.Instance);

        // Act
        var scenarios = await service.GetAllAsync();

        // Assert
        Assert.Equal(["Soft landing", "Stagflation"], scenarios.Select(s => s.Name));
        Assert.Equal(Drivers, scenarios[0].DriversJson);
        Assert.Contains("order=created_at.desc", Query(Assert.Single(_fake.Requests)));
    }

    [Fact]
    public async Task GetAllAsync_NoScenarios_ReturnsEmpty()
    {
        // Arrange
        _fake.On("GET", "macro_scenarios", "[]");

        // Act
        var scenarios = await new MacroScenarioService(_client, NullLogger<MacroScenarioService>.Instance).GetAllAsync();

        // Assert
        Assert.Empty(scenarios);
    }

    // ── Investment setups ─────────────────────────────────────────────────────

    private static object SetupRow(string name = "Dividend core", string archetype = "balanced") => new
    {
        id = SetupId, user_id = TestCaller.Id, name, archetype_id = archetype, base_currency = "IDR",
        created_at = "2026-11-01T00:00:00+00:00", updated_at = "2026-11-01T00:00:00+00:00",
    };

    private CreateInvestmentSetupCommandHandler CreateSetup() => new(_client, new TestCaller(),
        new CreateInvestmentSetupCommandValidator(), NullLogger<CreateInvestmentSetupCommandHandler>.Instance);

    private UpdateInvestmentSetupCommandHandler UpdateSetup() => new(_client,
        new UpdateInvestmentSetupCommandValidator(), NullLogger<UpdateInvestmentSetupCommandHandler>.Instance);

    private DeleteInvestmentSetupCommandHandler DeleteSetup() => new(_client, NullLogger<DeleteInvestmentSetupCommandHandler>.Instance);

    [Fact]
    public async Task CreateSetup_Valid_InsertsOwnedRow()
    {
        // Arrange
        _fake.On("POST", "investment_setups", Json(SetupRow()), 201);

        // Act
        var saved = await CreateSetup().Handle(new CreateInvestmentSetupCommand("Dividend core", "balanced"), CancellationToken.None);

        // Assert
        Assert.Equal(SetupId, saved.Id);
        var request = Assert.Single(_fake.Requests);
        Assert.Equal(Bearer, request.Headers["Authorization"]);
        var body = Body(request);
        Assert.Equal(TestCaller.Id, body.GetProperty("user_id").GetGuid());
        Assert.Equal("balanced", body.GetProperty("archetype_id").GetString());
        Assert.Equal("IDR", body.GetProperty("base_currency").GetString());
    }

    [Fact]
    public async Task CreateSetup_UnknownArchetype_ThrowsValidationAndSendsNothing()
    {
        // Arrange / Act / Assert
        await Assert.ThrowsAsync<ValidationException>(() =>
            CreateSetup().Handle(new CreateInvestmentSetupCommand("Dividend core", "moonshot"), CancellationToken.None));
        Assert.Empty(_fake.Requests);
    }

    [Fact]
    public async Task UpdateSetup_Existing_PatchesOnlyTheEditableColumns()
    {
        // Arrange
        _fake.On("PATCH", "investment_setups", Json(SetupRow("Renamed")));

        // Act
        var updated = await UpdateSetup().Handle(
            new UpdateInvestmentSetupCommand(SetupId, "Renamed", "balanced"), CancellationToken.None);

        // Assert
        Assert.NotNull(updated);
        Assert.Equal("Renamed", updated.Name);
        var patch = Assert.Single(_fake.Requests);
        Assert.Equal(Bearer, patch.Headers["Authorization"]);
        Assert.Contains($"id=eq.{SetupId}", Query(patch));
        Assert.Equal(["archetype_id", "base_currency", "name", "updated_at"], Body(patch).EnumerateObject().Select(p => p.Name).Order());
    }

    [Fact]
    public async Task UpdateSetup_NoRowMatches_ReturnsNull()
    {
        // Arrange: RLS hides a foreign setup, so the update matches nothing.
        _fake.On("PATCH", "investment_setups", "[]");

        // Act
        var updated = await UpdateSetup().Handle(
            new UpdateInvestmentSetupCommand(SetupId, "Renamed", "balanced"), CancellationToken.None);

        // Assert
        Assert.Null(updated);
    }

    [Fact]
    public async Task UpdateSetup_UnknownArchetype_ThrowsValidationAndSendsNothing()
    {
        // Arrange / Act / Assert
        await Assert.ThrowsAsync<ValidationException>(() =>
            UpdateSetup().Handle(new UpdateInvestmentSetupCommand(SetupId, "Renamed", "moonshot"), CancellationToken.None));
        Assert.Empty(_fake.Requests);
    }

    [Fact]
    public async Task DeleteSetup_Existing_DeletesThatRowOnly()
    {
        // Arrange
        _fake.On("GET", "investment_setups", One(SetupRow()));
        _fake.On("DELETE", "investment_setups", Json(SetupRow()));

        // Act
        var deleted = await DeleteSetup().Handle(new DeleteInvestmentSetupCommand(SetupId), CancellationToken.None);

        // Assert
        Assert.True(deleted);
        var delete = Assert.Single(_fake.RequestsTo("DELETE", "investment_setups"));
        Assert.Equal(Bearer, delete.Headers["Authorization"]);
        Assert.Equal($"id=eq.{SetupId}", Query(delete).TrimStart('?'));
    }

    [Fact]
    public async Task DeleteSetup_NotFound_ReturnsFalseAndSendsNoDelete()
    {
        // Arrange
        _fake.On("GET", "investment_setups", NoRow, 406);

        // Act
        var deleted = await DeleteSetup().Handle(new DeleteInvestmentSetupCommand(SetupId), CancellationToken.None);

        // Assert
        Assert.False(deleted);
        Assert.Empty(_fake.RequestsTo("DELETE", "investment_setups"));
    }

    // ── Setup holdings (replace-all) ──────────────────────────────────────────

    private UpsertInvestmentHoldingsCommandHandler Upsert() => new(_client,
        new UpsertInvestmentHoldingsCommandValidator(), NullLogger<UpsertInvestmentHoldingsCommandHandler>.Instance);

    private static InvestmentHoldingDto Position(string name, string assetClass, decimal? allocation, string? ticker = null) =>
        new(Guid.Empty, SetupId, ticker, name, assetClass, null, allocation, null, null);

    private static object HoldingRowFor(string name, decimal allocation) => new
    {
        id = Guid.NewGuid(), setup_id = SetupId, ticker = (string?)null, name, asset_class = "equity", allocation_pct = allocation,
        created_at = "2026-11-01T00:00:00+00:00",
    };

    [Fact]
    public async Task Upsert_TwoHoldings_DeletesTheOldOnesThenInsertsBothForTheSetup()
    {
        // Arrange: allocations 60.5 + 39.5 = 100.
        _fake.On("GET", "investment_setups", One(SetupRow()));
        _fake.On("DELETE", "investment_holdings", "[]");
        _fake.On("POST", "investment_holdings", Json(HoldingRowFor("BBCA", 60.5m), HoldingRowFor("Gold", 39.5m)), 201);

        // Act
        var saved = await Upsert().Handle(new UpsertInvestmentHoldingsCommand(SetupId,
            [Position("BBCA", "equity", 60.5m, "BBCA"), Position("Gold", "equity", 39.5m)]), CancellationToken.None);

        // Assert
        Assert.Equal(2, saved.Count);
        var order = _fake.Requests.Select(r => $"{r.Method} {r.Table}").ToArray();
        Assert.Equal(["GET investment_setups", "DELETE investment_holdings", "POST investment_holdings"], order);
        var delete = _fake.RequestsTo("DELETE", "investment_holdings").Single();
        Assert.Equal($"setup_id=eq.{SetupId}", Query(delete).TrimStart('?'));
        var rows = Body(_fake.RequestsTo("POST", "investment_holdings").Single()).EnumerateArray().ToList();
        Assert.Equal(2, rows.Count);
        Assert.All(rows, r => Assert.Equal(SetupId, r.GetProperty("setup_id").GetGuid()));
        Assert.Equal([60.5m, 39.5m], rows.Select(r => r.GetProperty("allocation_pct").GetDecimal()));
        Assert.All(_fake.Requests, r => Assert.Equal(Bearer, r.Headers["Authorization"]));
    }

    [Fact]
    public async Task Upsert_EmptyList_ClearsTheHoldingsAndInsertsNothing()
    {
        // Arrange
        _fake.On("GET", "investment_setups", One(SetupRow()));
        _fake.On("DELETE", "investment_holdings", "[]");

        // Act
        var saved = await Upsert().Handle(new UpsertInvestmentHoldingsCommand(SetupId, []), CancellationToken.None);

        // Assert
        Assert.Empty(saved);
        Assert.Empty(_fake.RequestsTo("POST", "investment_holdings"));
        Assert.Single(_fake.RequestsTo("DELETE", "investment_holdings"));
    }

    [Fact]
    public async Task Upsert_SetupNotVisible_ThrowsNotFoundAndDeletesNothing()
    {
        // Arrange: RLS hides another owner's setup; its holdings must never be replaced.
        _fake.On("GET", "investment_setups", NoRow, 406);

        // Act / Assert
        await Assert.ThrowsAsync<KeyNotFoundException>(() => Upsert().Handle(
            new UpsertInvestmentHoldingsCommand(SetupId, [Position("BBCA", "equity", 10m)]), CancellationToken.None));
        Assert.Empty(_fake.RequestsTo("DELETE", "investment_holdings"));
    }

    [Fact]
    public async Task Upsert_AllocationOverOneHundred_ThrowsValidationAndSendsNothing()
    {
        // Arrange / Act / Assert
        await Assert.ThrowsAsync<ValidationException>(() => Upsert().Handle(
            new UpsertInvestmentHoldingsCommand(SetupId, [Position("BBCA", "equity", 100.01m)]), CancellationToken.None));
        Assert.Empty(_fake.Requests);
    }

    // ── Portfolio review ──────────────────────────────────────────────────────

    private readonly Mock<IPortfolioReviewClient> _review = new();

    private RunPortfolioReviewCommandHandler Review() => new(_client, _review.Object,
        new RunPortfolioReviewCommandValidator(), NullLogger<RunPortfolioReviewCommandHandler>.Instance);

    private static PortfolioReviewResponseDto ReviewResponse(string? provider = "gemini", string? model = "gemini-2.5-flash") => new(
        Diagnostics: JsonNode.Parse("""{"summary":"Concentrated in banks"}""")!.AsObject(),
        HoldingsEvaluation: null, MacroMap: null, Scenarios: null, ResilienceTest: null, DecisionTree: null,
        RecommendedPortfolio: null, Provider: provider, Model: model);

    private static object SnapshotRow() => new
    {
        id = Guid.NewGuid(), setup_id = SetupId, label = "Nov 2026", snapshot_date = "2026-12-06", total_value = 250_000_000.50m,
        currency = "IDR", ai_provider = "gemini", ai_model = "gemini-2.5-flash", analysis_json = "{}",
        created_at = "2026-12-06T00:00:00+00:00",
    };

    private void StubSetupAndHoldings(string archetype = "capital-preservation")
    {
        _fake.On("GET", "investment_setups", Json(SetupRow("Dividend core", archetype)));
        _fake.On("GET", "investment_holdings", Json(HoldingRowFor("BBCA", 60.5m), HoldingRowFor("Bonds", 39.5m)));
    }

    [Fact]
    public async Task Review_Success_SendsSetupAndHoldingsToTheReviewerAndStoresTheProvenanceWithTheSnapshot()
    {
        // Arrange
        StubSetupAndHoldings();
        PortfolioReviewRequestDto? sent = null;
        _review.Setup(r => r.ReviewAsync(It.IsAny<PortfolioReviewRequestDto>(), It.IsAny<CancellationToken>()))
            .Callback((PortfolioReviewRequestDto req, CancellationToken _) => sent = req)
            .ReturnsAsync(ReviewResponse());
        _fake.On("POST", "investment_snapshots", Json(SnapshotRow()), 201);
        var before = DateOnly.FromDateTime(DateTime.UtcNow);

        // Act
        await Review().Handle(new RunPortfolioReviewCommand(SetupId, "Nov 2026", 250_000_000.50m), CancellationToken.None);

        // Assert: the reviewer got the setup name, the full archetype, the label, the value and both holdings.
        Assert.NotNull(sent);
        Assert.Equal("Dividend core", sent.SetupName);
        Assert.Equal("capital-preservation", Assert.IsType<Archetype>(sent.Archetype).Id);
        Assert.Equal("Nov 2026", sent.SnapshotLabel);
        Assert.Equal(250_000_000.50m, sent.TotalValue);
        Assert.Equal([60.5m, 39.5m], sent.Holdings.Select(h => h.AllocationPct!.Value));

        // The snapshot stores who produced the review, and the analysis as camelCase JSON text.
        var post = Assert.Single(_fake.RequestsTo("POST", "investment_snapshots"));
        Assert.Equal(Bearer, post.Headers["Authorization"]);
        var body = Body(post);
        Assert.Equal(SetupId, body.GetProperty("setup_id").GetGuid());
        Assert.Equal(250_000_000.50m, body.GetProperty("total_value").GetDecimal());
        Assert.Equal("gemini", body.GetProperty("ai_provider").GetString());
        Assert.Equal("gemini-2.5-flash", body.GetProperty("ai_model").GetString());
        Assert.Equal("Concentrated in banks",
            JsonDocument.Parse(body.GetProperty("analysis_json").GetString()!).RootElement.GetProperty("diagnostics").GetProperty("summary").GetString());
        Assert.InRange(DateOnly.Parse(body.GetProperty("snapshot_date").GetString()!), before, DateOnly.FromDateTime(DateTime.UtcNow));
        // investment_snapshots has no user_id column; sending one would be rejected by PostgREST.
        Assert.False(body.TryGetProperty("user_id", out _));
    }

    [Fact]
    public async Task Review_ReviewerGivesNoProvenance_StoresUnknown()
    {
        // Arrange
        StubSetupAndHoldings();
        _review.Setup(r => r.ReviewAsync(It.IsAny<PortfolioReviewRequestDto>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(ReviewResponse(provider: null, model: null));
        _fake.On("POST", "investment_snapshots", Json(SnapshotRow()), 201);

        // Act
        await Review().Handle(new RunPortfolioReviewCommand(SetupId, "Nov 2026"), CancellationToken.None);

        // Assert
        var body = Body(Assert.Single(_fake.RequestsTo("POST", "investment_snapshots")));
        Assert.Equal("unknown", body.GetProperty("ai_provider").GetString());
        Assert.Equal("unknown", body.GetProperty("ai_model").GetString());
    }

    [Fact]
    public async Task Review_ArchetypeNoLongerInTheCatalog_SendsTheRawIdInstead()
    {
        // Arrange
        StubSetupAndHoldings(archetype: "retired-archetype");
        PortfolioReviewRequestDto? sent = null;
        _review.Setup(r => r.ReviewAsync(It.IsAny<PortfolioReviewRequestDto>(), It.IsAny<CancellationToken>()))
            .Callback((PortfolioReviewRequestDto req, CancellationToken _) => sent = req)
            .ReturnsAsync(ReviewResponse());
        _fake.On("POST", "investment_snapshots", Json(SnapshotRow()), 201);

        // Act
        await Review().Handle(new RunPortfolioReviewCommand(SetupId, "Nov 2026"), CancellationToken.None);

        // Assert
        Assert.Equal("retired-archetype", sent!.Archetype);
    }

    [Fact]
    public async Task Review_SetupNotFound_ThrowsNotFoundWithoutCallingTheReviewer()
    {
        // Arrange
        _fake.On("GET", "investment_setups", "[]");

        // Act / Assert
        await Assert.ThrowsAsync<KeyNotFoundException>(() =>
            Review().Handle(new RunPortfolioReviewCommand(SetupId, "Nov 2026"), CancellationToken.None));
        _review.Verify(r => r.ReviewAsync(It.IsAny<PortfolioReviewRequestDto>(), It.IsAny<CancellationToken>()), Times.Never);
    }

    [Fact]
    public async Task Review_ReviewerFails_StoresNoSnapshot()
    {
        // Arrange
        StubSetupAndHoldings();
        _review.Setup(r => r.ReviewAsync(It.IsAny<PortfolioReviewRequestDto>(), It.IsAny<CancellationToken>()))
            .ThrowsAsync(new LlmExtractionException("AI review service temporarily unavailable.", isTransient: true));

        // Act / Assert
        await Assert.ThrowsAsync<LlmExtractionException>(() =>
            Review().Handle(new RunPortfolioReviewCommand(SetupId, "Nov 2026"), CancellationToken.None));
        Assert.Empty(_fake.RequestsTo("POST", "investment_snapshots"));
    }

    [Fact]
    public async Task Review_NegativeTotalValue_ThrowsValidationAndReadsNothing()
    {
        // Arrange / Act / Assert
        await Assert.ThrowsAsync<ValidationException>(() =>
            Review().Handle(new RunPortfolioReviewCommand(SetupId, "Nov 2026", -1m), CancellationToken.None));
        Assert.Empty(_fake.Requests);
    }
}
