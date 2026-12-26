using System.Text.Json;
using FluentValidation;
using MediatR;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using Moq;
using PersonalFinance.Application.Behaviors;
using PersonalFinance.Application.Commands.Assets;
using PersonalFinance.Application.Commands.Valuations;
using PersonalFinance.Application.Features.Liabilities;
using PersonalFinance.Application.Interfaces;
using PersonalFinance.Domain.Entities;
using PersonalFinance.Tests.Support;
using Supabase.Postgrest.Exceptions;
using static PersonalFinance.Tests.Cashflow.CashflowRows;

namespace PersonalFinance.Tests.Assets;

/// <summary>
/// The Asset, Liability and Valuation handlers, run as written against FakePostgrest. Each write
/// asserts the request it sends, including the caller's bearer token and the owner in the body
/// (direct PostgREST writes send user_id equal to the caller: RLS only checks the value).
/// The handlers do not publish AssetUpdatedEvent themselves: the commands carry IAffectsJourney and
/// PublishAssetUpdatedBehavior publishes it after the handler returns, so the event tests send the
/// command through a real MediatR pipeline. The fake does not check RLS or SQL.
/// </summary>
public sealed class AssetsHandlersTests : IAsyncLifetime
{
    private const string Bearer = $"Bearer {TestCaller.Token}";
    private const string NoRow = """{"code":"PGRST116","message":"no rows"}""";
    private static readonly Guid AssetId = Guid.Parse("aaaaaaaa-0000-0000-0000-0000000000a1");
    private static readonly Guid LiabilityId = Guid.Parse("bbbbbbbb-0000-0000-0000-0000000000b1");
    private static readonly Guid ValuationId = Guid.Parse("cccccccc-0000-0000-0000-0000000000c1");

    private FakePostgrest _fake = null!;
    private Supabase.Client _client = null!;
    private readonly Mock<IFxRateService> _fx = new();

    public async Task InitializeAsync()
    {
        _fake = await FakePostgrest.StartAsync();
        _client = await _fake.CreateClientAsync();
    }

    public async Task DisposeAsync() => await _fake.DisposeAsync();

    // ── Helpers ───────────────────────────────────────────────────────────────

    private static JsonElement Body(RecordedRequest request) => JsonDocument.Parse(request.Body).RootElement.Clone();

    private static string One(object row) => JsonSerializer.Serialize(row);

    private static object AssetRow(Guid id, string name = "Rumah Cipete") => new
    {
        id, user_id = TestCaller.Id, name, asset_class = "real_estate", currency = "IDR",
        valuation_strategy = "Manual", created_at = "2026-11-01T00:00:00+00:00", updated_at = "2026-11-01T00:00:00+00:00",
    };

    private static object LiabilityRow(Guid id, string name = "KPR") => new
    {
        id, user_id = TestCaller.Id, name, liability_type = "installment", principal = 250_000_000m,
        start_date = "2026-01-01", created_at = "2026-11-01T00:00:00+00:00", updated_at = "2026-11-01T00:00:00+00:00",
    };

    private static object ValuationRow(Guid id, decimal valueNative, decimal rate, decimal valueIdr) => new
    {
        id, user_id = TestCaller.Id, subject_type = "asset", subject_id = AssetId, value_native = valueNative,
        currency = "USD", fx_rate_to_idr = rate, value_idr = valueIdr, source = "manual",
        valued_at = "2026-11-01T00:00:00+00:00", created_at = "2026-11-01T00:00:00+00:00",
    };

    private CreateAssetCommandHandler CreateAsset() => new(_client, new TestCaller(),
        new CreateAssetCommandValidator(), NullLogger<CreateAssetCommandHandler>.Instance);

    private UpdateAssetCommandHandler UpdateAsset() => new(_client, NullLogger<UpdateAssetCommandHandler>.Instance);

    private DeleteAssetCommandHandler DeleteAsset() => new(_client, NullLogger<DeleteAssetCommandHandler>.Instance);

    private CreateLiabilityCommandHandler CreateLiability() => new(_client, new TestCaller(),
        new CreateLiabilityCommandValidator(), NullLogger<CreateLiabilityCommandHandler>.Instance);

    private UpdateLiabilityCommandHandler UpdateLiability() => new(_client,
        new UpdateLiabilityCommandValidator(), NullLogger<UpdateLiabilityCommandHandler>.Instance);

    private DeleteLiabilityCommandHandler DeleteLiability() => new(_client, NullLogger<DeleteLiabilityCommandHandler>.Instance);

    private CreateValuationCommandHandler CreateValuation() => new(_client, new TestCaller(), _fx.Object,
        new CreateValuationCommandValidator(), NullLogger<CreateValuationCommandHandler>.Instance);

    private DeleteValuationCommandHandler DeleteValuation() => new(_client, NullLogger<DeleteValuationCommandHandler>.Instance);

    // ── Assets ────────────────────────────────────────────────────────────────

    [Fact]
    public async Task CreateAsset_ValidCommand_InsertsOwnedRowAndReturnsSavedAsset()
    {
        // Arrange
        _fake.On("POST", "assets", Json(AssetRow(AssetId)), 201);
        var command = new CreateAssetCommand("Rumah Cipete", "real_estate", null,
            new DateOnly(2026, 1, 15), 2_500_000_000m, "IDR", "Manual", """{"city":"Jakarta"}""");

        // Act
        var saved = await CreateAsset().Handle(command, CancellationToken.None);

        // Assert
        Assert.Equal(AssetId, saved.Id);
        var request = Assert.Single(_fake.Requests);
        Assert.Equal("POST", request.Method);
        Assert.Equal(Bearer, request.Headers["Authorization"]);
        var body = Body(request);
        Assert.Equal(TestCaller.Id, body.GetProperty("user_id").GetGuid());
        Assert.Equal("Rumah Cipete", body.GetProperty("name").GetString());
        Assert.Equal("real_estate", body.GetProperty("asset_class").GetString());
        Assert.Equal(2_500_000_000m, body.GetProperty("acquisition_cost").GetDecimal());
        Assert.StartsWith("2026-01-15T00:00:00", body.GetProperty("acquired_date").GetString());
        Assert.Equal("""{"city":"Jakarta"}""", body.GetProperty("metadata").GetString());
        // The database assigns the id; sending one would let a client choose it.
        Assert.False(body.TryGetProperty("id", out _));
    }

    [Fact]
    public async Task CreateAsset_UnknownAssetClass_ThrowsValidationAndSendsNothing()
    {
        // Arrange
        var command = new CreateAssetCommand("Rumah", "castle", null, null, null, "IDR");

        // Act / Assert
        await Assert.ThrowsAsync<ValidationException>(() => CreateAsset().Handle(command, CancellationToken.None));
        Assert.Empty(_fake.Requests);
    }

    [Fact]
    public async Task CreateAsset_DatabaseError_ThrowsPostgrestException()
    {
        // Arrange
        _fake.On("POST", "assets", ServerError, 500);

        // Act / Assert
        await Assert.ThrowsAsync<PostgrestException>(() =>
            CreateAsset().Handle(new CreateAssetCommand("Rumah", "real_estate", null, null, null, "IDR"), CancellationToken.None));
    }

    [Fact]
    public async Task UpdateAsset_Existing_PatchesOnlyTheEditableColumns()
    {
        // Arrange
        _fake.On("GET", "assets", One(AssetRow(AssetId)));
        _fake.On("PATCH", "assets", Json(AssetRow(AssetId)));
        var command = new UpdateAssetCommand(AssetId, "Rumah Baru", "vehicle", "IDR", "Manual", null);

        // Act
        var updated = await UpdateAsset().Handle(command, CancellationToken.None);

        // Assert
        Assert.NotNull(updated);
        Assert.Equal("Rumah Baru", updated.Name);
        Assert.Equal("vehicle", updated.AssetClass);
        var patch = Assert.Single(_fake.RequestsTo("PATCH", "assets"));
        Assert.Equal(Bearer, patch.Headers["Authorization"]);
        Assert.Contains($"id=eq.{AssetId}", Query(patch));
        // The owner, the cost and the dates are not editable here, and an update must never change the owner.
        Assert.Equal(
            ["asset_class", "currency", "metadata", "name", "updated_at", "valuation_strategy"],
            Body(patch).EnumerateObject().Select(p => p.Name).Order());
    }

    [Fact]
    public async Task UpdateAsset_NotFound_ReturnsNullAndSendsNoPatch()
    {
        // Arrange
        _fake.On("GET", "assets", NoRow, 406);

        // Act
        var updated = await UpdateAsset().Handle(
            new UpdateAssetCommand(AssetId, "Rumah", "real_estate", "IDR", "Manual", null), CancellationToken.None);

        // Assert
        Assert.Null(updated);
        Assert.Empty(_fake.RequestsTo("PATCH", "assets"));
    }

    [Fact]
    public async Task DeleteAsset_Existing_DeletesThatRowOnly()
    {
        // Arrange
        _fake.On("GET", "assets", One(AssetRow(AssetId)));
        _fake.On("DELETE", "assets", Json(AssetRow(AssetId)));

        // Act
        var deleted = await DeleteAsset().Handle(new DeleteAssetCommand(AssetId), CancellationToken.None);

        // Assert
        Assert.True(deleted);
        var delete = Assert.Single(_fake.RequestsTo("DELETE", "assets"));
        Assert.Equal(Bearer, delete.Headers["Authorization"]);
        Assert.Equal($"id=eq.{AssetId}", Query(delete).TrimStart('?'));
    }

    [Fact]
    public async Task DeleteAsset_NotFound_ReturnsFalseAndSendsNoDelete()
    {
        // Arrange
        _fake.On("GET", "assets", NoRow, 406);

        // Act
        var deleted = await DeleteAsset().Handle(new DeleteAssetCommand(AssetId), CancellationToken.None);

        // Assert
        Assert.False(deleted);
        Assert.Empty(_fake.RequestsTo("DELETE", "assets"));
    }

    [Fact]
    public async Task DeleteAsset_DatabaseError_ThrowsPostgrestException()
    {
        // Arrange
        _fake.On("GET", "assets", ServerError, 500);

        // Act / Assert
        await Assert.ThrowsAsync<PostgrestException>(() =>
            DeleteAsset().Handle(new DeleteAssetCommand(AssetId), CancellationToken.None));
    }

    // ── Liabilities ───────────────────────────────────────────────────────────

    [Fact]
    public async Task CreateLiability_ValidCommand_InsertsOwnedRowWithDateOnlyColumns()
    {
        // Arrange
        _fake.On("POST", "liabilities", Json(LiabilityRow(LiabilityId)), 201);
        var command = new CreateLiabilityCommand("KPR", "installment", 250_000_000m,
            new DateOnly(2026, 1, 1), InterestRate: 0.095m, EndDate: new DateOnly(2046, 1, 1), MonthlyPayment: 2_330_000m);

        // Act
        var saved = await CreateLiability().Handle(command, CancellationToken.None);

        // Assert
        Assert.Equal(LiabilityId, saved.Id);
        var request = Assert.Single(_fake.Requests);
        Assert.Equal(Bearer, request.Headers["Authorization"]);
        var body = Body(request);
        Assert.Equal(TestCaller.Id, body.GetProperty("user_id").GetGuid());
        Assert.Equal(250_000_000m, body.GetProperty("principal").GetDecimal());
        Assert.Equal(0.095m, body.GetProperty("interest_rate").GetDecimal());
        Assert.Equal(2_330_000m, body.GetProperty("monthly_payment").GetDecimal());
        Assert.StartsWith("2026-01-01T00:00:00", body.GetProperty("start_date").GetString());
        Assert.StartsWith("2046-01-01T00:00:00", body.GetProperty("end_date").GetString());
    }

    [Fact]
    public async Task CreateLiability_ZeroPrincipal_ThrowsValidationAndSendsNothing()
    {
        // Arrange
        var command = new CreateLiabilityCommand("KPR", "installment", 0m, new DateOnly(2026, 1, 1));

        // Act / Assert
        await Assert.ThrowsAsync<ValidationException>(() => CreateLiability().Handle(command, CancellationToken.None));
        Assert.Empty(_fake.Requests);
    }

    [Fact]
    public async Task CreateLiability_LinkedToAccountAndAsset_ThrowsValidation()
    {
        // Arrange
        var command = new CreateLiabilityCommand("KPR", "installment", 1m, new DateOnly(2026, 1, 1),
            AccountId: Guid.NewGuid(), AssetId: Guid.NewGuid());

        // Act / Assert
        await Assert.ThrowsAsync<ValidationException>(() => CreateLiability().Handle(command, CancellationToken.None));
        Assert.Empty(_fake.Requests);
    }

    [Fact]
    public async Task UpdateLiability_Existing_PatchesEditableColumnsAndClearsEndDate()
    {
        // Arrange
        _fake.On("GET", "liabilities", One(LiabilityRow(LiabilityId)));
        _fake.On("PATCH", "liabilities", Json(LiabilityRow(LiabilityId)));
        var command = new UpdateLiabilityCommand(LiabilityId, "KPR Rumah", "installment", 240_000_000m, 0.09m, null, 2_300_000m);

        // Act
        var updated = await UpdateLiability().Handle(command, CancellationToken.None);

        // Assert
        Assert.NotNull(updated);
        Assert.Equal(240_000_000m, updated.Principal);
        var patch = Assert.Single(_fake.RequestsTo("PATCH", "liabilities"));
        Assert.Equal(Bearer, patch.Headers["Authorization"]);
        Assert.Contains($"id=eq.{LiabilityId}", Query(patch));
        var body = Body(patch);
        Assert.Equal(
            ["end_date", "interest_rate", "liability_type", "monthly_payment", "name", "principal", "updated_at"],
            body.EnumerateObject().Select(p => p.Name).Order());
        Assert.Equal(JsonValueKind.Null, body.GetProperty("end_date").ValueKind);
        Assert.Equal(240_000_000m, body.GetProperty("principal").GetDecimal());
    }

    [Fact]
    public async Task UpdateLiability_ZeroPrincipal_ThrowsValidationAndSendsNothing()
    {
        // Arrange
        var command = new UpdateLiabilityCommand(LiabilityId, "KPR", "installment", 0m, null, null, null);

        // Act / Assert
        await Assert.ThrowsAsync<ValidationException>(() => UpdateLiability().Handle(command, CancellationToken.None));
        Assert.Empty(_fake.Requests);
    }

    [Fact]
    public async Task UpdateLiability_NotFound_ReturnsNullAndSendsNoPatch()
    {
        // Arrange
        _fake.On("GET", "liabilities", NoRow, 406);

        // Act
        var updated = await UpdateLiability().Handle(
            new UpdateLiabilityCommand(LiabilityId, "KPR", "installment", 1m, null, null, null), CancellationToken.None);

        // Assert
        Assert.Null(updated);
        Assert.Empty(_fake.RequestsTo("PATCH", "liabilities"));
    }

    [Fact]
    public async Task DeleteLiability_Existing_DeletesThatRowOnly()
    {
        // Arrange
        _fake.On("GET", "liabilities", One(LiabilityRow(LiabilityId)));
        _fake.On("DELETE", "liabilities", Json(LiabilityRow(LiabilityId)));

        // Act
        var deleted = await DeleteLiability().Handle(new DeleteLiabilityCommand(LiabilityId), CancellationToken.None);

        // Assert
        Assert.True(deleted);
        var delete = Assert.Single(_fake.RequestsTo("DELETE", "liabilities"));
        Assert.Equal(Bearer, delete.Headers["Authorization"]);
        Assert.Equal($"id=eq.{LiabilityId}", Query(delete).TrimStart('?'));
    }

    [Fact]
    public async Task DeleteLiability_NotFound_ReturnsFalseAndSendsNoDelete()
    {
        // Arrange
        _fake.On("GET", "liabilities", NoRow, 406);

        // Act
        var deleted = await DeleteLiability().Handle(new DeleteLiabilityCommand(LiabilityId), CancellationToken.None);

        // Assert
        Assert.False(deleted);
        Assert.Empty(_fake.RequestsTo("DELETE", "liabilities"));
    }

    // ── Valuations ────────────────────────────────────────────────────────────

    [Fact]
    public async Task CreateValuation_ForeignCurrency_ConvertsAtTheRateForTheValuedDay()
    {
        // Arrange: formulas.md "Net worth" counts every asset in IDR, so USD 1,000.00 at
        // 16,250.50 IDR per USD is 1,000.00 x 16,250.50 = 16,250,500.00 IDR.
        var valuedAt = new DateTime(2026, 11, 1, 0, 0, 0, DateTimeKind.Utc);
        _fx.Setup(f => f.GetRateToIdrAsync("USD", new DateOnly(2026, 11, 1), It.IsAny<CancellationToken>()))
            .ReturnsAsync(16_250.50m);
        _fake.On("POST", "valuations", Json(ValuationRow(ValuationId, 1_000m, 16_250.50m, 16_250_500m)), 201);
        var command = new CreateValuationCommand("asset", AssetId, 1_000m, "USD", valuedAt, "manual", "appraisal");

        // Act
        var saved = await CreateValuation().Handle(command, CancellationToken.None);

        // Assert
        Assert.Equal(16_250_500m, saved.ValueIdr);
        var request = Assert.Single(_fake.Requests);
        Assert.Equal(Bearer, request.Headers["Authorization"]);
        var body = Body(request);
        Assert.Equal(TestCaller.Id, body.GetProperty("user_id").GetGuid());
        Assert.Equal(AssetId, body.GetProperty("subject_id").GetGuid());
        Assert.Equal(1_000m, body.GetProperty("value_native").GetDecimal());
        Assert.Equal(16_250.50m, body.GetProperty("fx_rate_to_idr").GetDecimal());
        Assert.Equal(16_250_500m, body.GetProperty("value_idr").GetDecimal());
        Assert.Equal("appraisal", body.GetProperty("notes").GetString());
    }

    [Fact]
    public async Task CreateValuation_IdrWithoutValuedAt_StampsTodayAndUsesTodaysRate()
    {
        // Arrange: IDR at rate 1 leaves the amount unchanged.
        DateOnly? rateDate = null;
        _fx.Setup(f => f.GetRateToIdrAsync("IDR", It.IsAny<DateOnly?>(), It.IsAny<CancellationToken>()))
            .Callback((string _, DateOnly? d, CancellationToken _) => rateDate = d)
            .ReturnsAsync(1m);
        _fake.On("POST", "valuations", Json(ValuationRow(ValuationId, 750_000_000m, 1m, 750_000_000m)), 201);
        var before = DateOnly.FromDateTime(DateTime.UtcNow);

        // Act
        await CreateValuation().Handle(
            new CreateValuationCommand("asset", AssetId, 750_000_000m, "IDR"), CancellationToken.None);

        // Assert
        var after = DateOnly.FromDateTime(DateTime.UtcNow);
        Assert.Contains(rateDate, new DateOnly?[] { before, after });
        var body = Body(Assert.Single(_fake.Requests));
        Assert.Equal(750_000_000m, body.GetProperty("value_idr").GetDecimal());
        Assert.Equal(1m, body.GetProperty("fx_rate_to_idr").GetDecimal());
        Assert.True(DateTime.TryParse(body.GetProperty("valued_at").GetString(), out _));
    }

    [Fact]
    public async Task CreateValuation_UnknownSubjectType_ThrowsValidationBeforeAnyRateOrWrite()
    {
        // Arrange
        var command = new CreateValuationCommand("boat", AssetId, 1m, "IDR");

        // Act / Assert
        await Assert.ThrowsAsync<ValidationException>(() => CreateValuation().Handle(command, CancellationToken.None));
        Assert.Empty(_fake.Requests);
        _fx.Verify(f => f.GetRateToIdrAsync(It.IsAny<string>(), It.IsAny<DateOnly?>(), It.IsAny<CancellationToken>()), Times.Never);
    }

    [Fact]
    public async Task DeleteValuation_Existing_DeletesThatRowOnly()
    {
        // Arrange
        _fake.On("GET", "valuations", One(ValuationRow(ValuationId, 1m, 1m, 1m)));
        _fake.On("DELETE", "valuations", Json(ValuationRow(ValuationId, 1m, 1m, 1m)));

        // Act
        var deleted = await DeleteValuation().Handle(new DeleteValuationCommand(ValuationId), CancellationToken.None);

        // Assert
        Assert.True(deleted);
        var delete = Assert.Single(_fake.RequestsTo("DELETE", "valuations"));
        Assert.Equal(Bearer, delete.Headers["Authorization"]);
        Assert.Equal($"id=eq.{ValuationId}", Query(delete).TrimStart('?'));
    }

    [Fact]
    public async Task DeleteValuation_NotFound_ReturnsFalseAndSendsNoDelete()
    {
        // Arrange
        _fake.On("GET", "valuations", NoRow, 406);

        // Act
        var deleted = await DeleteValuation().Handle(new DeleteValuationCommand(ValuationId), CancellationToken.None);

        // Assert
        Assert.False(deleted);
        Assert.Empty(_fake.RequestsTo("DELETE", "valuations"));
    }

    // ── Pipeline: AssetUpdatedEvent ───────────────────────────────────────────

    private sealed class RecordingHandler : INotificationHandler<AssetUpdatedEvent>
    {
        public List<Guid> Published { get; } = [];
        public Task Handle(AssetUpdatedEvent notification, CancellationToken ct)
        {
            Published.Add(notification.UserId);
            return Task.CompletedTask;
        }
    }

    /// <summary>The real handlers and validators, wired as Program.cs wires them, with a recording subscriber.</summary>
    private (IMediator Mediator, RecordingHandler Recorder) BuildPipeline()
    {
        var recorder = new RecordingHandler();
        var services = new ServiceCollection();
        services.AddLogging();
        // MediatR needs one assembly to scan; the contracts assembly holds no handlers, so only the ones added below exist.
        services.AddMediatR(cfg =>
        {
            cfg.RegisterServicesFromAssembly(typeof(IRequest).Assembly);
            cfg.AddOpenBehavior(typeof(PublishAssetUpdatedBehavior<,>));
        });
        services.AddSingleton(_client);
        services.AddSingleton<ICurrentUser>(new TestCaller());
        services.AddSingleton(_fx.Object);
        services.AddSingleton<INotificationHandler<AssetUpdatedEvent>>(recorder);
        services.AddValidatorsFromAssemblyContaining<CreateAssetCommandValidator>();
        services.AddTransient<IRequestHandler<CreateAssetCommand, Asset>, CreateAssetCommandHandler>();
        services.AddTransient<IRequestHandler<UpdateAssetCommand, Asset?>, UpdateAssetCommandHandler>();
        services.AddTransient<IRequestHandler<DeleteAssetCommand, bool>, DeleteAssetCommandHandler>();
        services.AddTransient<IRequestHandler<CreateLiabilityCommand, LiabilityDto>, CreateLiabilityCommandHandler>();
        services.AddTransient<IRequestHandler<UpdateLiabilityCommand, LiabilityDto?>, UpdateLiabilityCommandHandler>();
        services.AddTransient<IRequestHandler<DeleteLiabilityCommand, bool>, DeleteLiabilityCommandHandler>();
        services.AddTransient<IRequestHandler<CreateValuationCommand, Valuation>, CreateValuationCommandHandler>();
        services.AddTransient<IRequestHandler<DeleteValuationCommand, bool>, DeleteValuationCommandHandler>();
        return (services.BuildServiceProvider().GetRequiredService<IMediator>(), recorder);
    }

    private void StubEveryRoute()
    {
        _fx.Setup(f => f.GetRateToIdrAsync(It.IsAny<string>(), It.IsAny<DateOnly?>(), It.IsAny<CancellationToken>())).ReturnsAsync(1m);
        _fake.On("GET", "assets", One(AssetRow(AssetId)));
        _fake.On("POST", "assets", Json(AssetRow(AssetId)), 201);
        _fake.On("PATCH", "assets", Json(AssetRow(AssetId)));
        _fake.On("DELETE", "assets", Json(AssetRow(AssetId)));
        _fake.On("GET", "liabilities", One(LiabilityRow(LiabilityId)));
        _fake.On("POST", "liabilities", Json(LiabilityRow(LiabilityId)), 201);
        _fake.On("PATCH", "liabilities", Json(LiabilityRow(LiabilityId)));
        _fake.On("DELETE", "liabilities", Json(LiabilityRow(LiabilityId)));
        _fake.On("GET", "valuations", One(ValuationRow(ValuationId, 1m, 1m, 1m)));
        _fake.On("POST", "valuations", Json(ValuationRow(ValuationId, 1m, 1m, 1m)), 201);
        _fake.On("DELETE", "valuations", Json(ValuationRow(ValuationId, 1m, 1m, 1m)));
    }

    public static TheoryData<string> JourneyCommands => new()
    {
        "CreateAsset", "UpdateAsset", "DeleteAsset",
        "CreateLiability", "UpdateLiability", "DeleteLiability",
        "CreateValuation", "DeleteValuation",
    };

    private static Task SendAsync(IMediator mediator, string name) => name switch
    {
        "CreateAsset" => mediator.Send(new CreateAssetCommand("Rumah", "real_estate", null, null, null, "IDR")),
        "UpdateAsset" => mediator.Send(new UpdateAssetCommand(AssetId, "Rumah", "real_estate", "IDR", "Manual", null)),
        "DeleteAsset" => mediator.Send(new DeleteAssetCommand(AssetId)),
        "CreateLiability" => mediator.Send(new CreateLiabilityCommand("KPR", "installment", 1_000_000m, new DateOnly(2026, 1, 1))),
        "UpdateLiability" => mediator.Send(new UpdateLiabilityCommand(LiabilityId, "KPR", "installment", 1_000_000m, null, null, null)),
        "DeleteLiability" => mediator.Send(new DeleteLiabilityCommand(LiabilityId)),
        "CreateValuation" => mediator.Send(new CreateValuationCommand("asset", AssetId, 1m, "IDR")),
        "DeleteValuation" => mediator.Send(new DeleteValuationCommand(ValuationId)),
        _ => throw new ArgumentOutOfRangeException(nameof(name), name, null),
    };

    [Theory]
    [MemberData(nameof(JourneyCommands))]
    public async Task Send_JourneyCommand_PublishesOneAssetUpdatedForTheCaller(string command)
    {
        // Arrange: without this event the pyramid stops updating after an asset edit.
        StubEveryRoute();
        var (mediator, recorder) = BuildPipeline();

        // Act
        await SendAsync(mediator, command);

        // Assert
        Assert.Equal([TestCaller.Id], recorder.Published);
    }

    [Fact]
    public async Task Send_InvalidCommand_PublishesNothing()
    {
        // Arrange: a rejected write changes no data, so scores must not be recomputed.
        StubEveryRoute();
        var (mediator, recorder) = BuildPipeline();

        // Act / Assert
        await Assert.ThrowsAsync<ValidationException>(() =>
            mediator.Send(new CreateAssetCommand("", "real_estate", null, null, null, "IDR")));
        Assert.Empty(recorder.Published);
    }

    [Fact]
    public async Task Send_DatabaseFailure_PublishesNothing()
    {
        // Arrange
        StubEveryRoute();
        _fake.On("POST", "assets", ServerError, 500);
        var (mediator, recorder) = BuildPipeline();

        // Act / Assert
        await Assert.ThrowsAsync<PostgrestException>(() =>
            mediator.Send(new CreateAssetCommand("Rumah", "real_estate", null, null, null, "IDR")));
        Assert.Empty(recorder.Published);
    }
}
