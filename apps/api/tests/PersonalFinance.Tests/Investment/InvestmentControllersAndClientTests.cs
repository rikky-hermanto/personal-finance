using System.Net;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using MediatR;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Logging.Abstractions;
using Moq;
using PersonalFinance.Api.Controllers;
using PersonalFinance.Application.Commands.Investments;
using PersonalFinance.Application.Commands.MacroScenarios;
using PersonalFinance.Application.Dtos;
using PersonalFinance.Application.Interfaces;
using PersonalFinance.Application.Investments;
using PersonalFinance.Domain.Entities;
using PersonalFinance.Infrastructure.External;
using PersonalFinance.Tests.Support;
using static PersonalFinance.Tests.Cashflow.CashflowRows;

namespace PersonalFinance.Tests.Investment;

/// <summary>
/// The Investments and MacroScenarios controllers (a mocked IMediator and service, and the Supabase
/// client Investments still reads directly pointed at FakePostgrest), and PortfolioReviewClient
/// against a stubbed HttpMessageHandler standing in for the AI service. The portfolio-review
/// disclosure (FIN-05) is not part of the API result: it is the React component
/// InvestmentReviewDisclaimer on the three review pages, so it is out of reach here (PF-038).
/// The fake does not check RLS or SQL.
/// </summary>
public sealed class InvestmentControllersAndClientTests : IAsyncLifetime
{
    private static readonly Guid SetupId = Guid.Parse("e0000000-0000-0000-0000-000000000001");
    private static readonly Guid SnapshotId = Guid.Parse("e1000000-0000-0000-0000-000000000001");
    private static readonly Guid ScenarioId = Guid.Parse("f0000000-0000-0000-0000-000000000001");

    private FakePostgrest _fake = null!;
    private Supabase.Client _client = null!;
    private readonly Mock<IMediator> _mediator = new();
    private readonly Mock<IMacroScenarioService> _scenarios = new();

    public async Task InitializeAsync()
    {
        _fake = await FakePostgrest.StartAsync();
        _client = await _fake.CreateClientAsync();
    }

    public async Task DisposeAsync() => await _fake.DisposeAsync();

    private InvestmentsController Investments() => new(_mediator.Object, _client)
    {
        ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext() },
    };

    private MacroScenariosController Scenarios() => new(_mediator.Object, _scenarios.Object)
    {
        ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext() },
    };

    private static T Ok<T>(IActionResult result) => Assert.IsAssignableFrom<T>(Assert.IsType<OkObjectResult>(result).Value);

    private static InvestmentSetup NewSetup(string name = "Dividend core") => new()
    {
        Id = SetupId, UserId = TestCaller.Id, Name = name, ArchetypeId = "balanced", BaseCurrency = "IDR",
        CreatedAt = new DateTime(2026, 11, 1, 0, 0, 0, DateTimeKind.Utc), UpdatedAt = new DateTime(2026, 11, 2, 0, 0, 0, DateTimeKind.Utc),
    };

    private static object SetupRow(string name = "Dividend core") => new
    {
        id = SetupId, user_id = TestCaller.Id, name, archetype_id = "balanced", base_currency = "IDR",
        created_at = "2026-11-01T00:00:00+00:00", updated_at = "2026-11-02T00:00:00+00:00",
    };

    private static InvestmentSnapshot NewSnapshot() => new()
    {
        Id = SnapshotId, SetupId = SetupId, Label = "Nov 2026", SnapshotDate = new DateOnly(2026, 11, 30), TotalValue = 250_000_000.50m,
        Currency = "IDR", AiProvider = "gemini", AiModel = "gemini-2.5-flash", AnalysisJson = "{}",
    };

    // ── InvestmentsController ─────────────────────────────────────────────────

    [Fact]
    public void GetArchetypes_ReturnsEveryCatalogArchetype()
    {
        // Act
        var archetypes = Ok<IEnumerable<Archetype>>(Investments().GetArchetypes()).ToList();

        // Assert
        Assert.Equal(ArchetypeCatalog.All.Count, archetypes.Count);
        Assert.Contains(archetypes, a => a.Id == "capital-preservation");
    }

    [Fact]
    public async Task GetSetups_ReadsNewestFirstAndMapsToDtos()
    {
        // Arrange
        _fake.On("GET", "investment_setups", Json(SetupRow()));

        // Act
        var dtos = Ok<IEnumerable<InvestmentSetupDto>>(await Investments().GetSetups()).ToList();

        // Assert
        var dto = Assert.Single(dtos);
        Assert.Equal("Dividend core", dto.Name);
        Assert.Equal("balanced", dto.ArchetypeId);
        Assert.Contains("order=created_at.desc", Query(Assert.Single(_fake.Requests)));
    }

    [Fact]
    public async Task GetSetup_Found_ReturnsTheSetupWithItsHoldings()
    {
        // Arrange
        _fake.On("GET", "investment_setups", Json(SetupRow()));
        _fake.On("GET", "investment_holdings", Json(new
        {
            id = Guid.NewGuid(), setup_id = SetupId, name = "BBCA", asset_class = "equity", allocation_pct = 60.5m,
            created_at = "2026-11-01T00:00:00+00:00",
        }));

        // Act
        var body = JsonSerializer.SerializeToElement(Ok<object>(await Investments().GetSetup(SetupId)));

        // Assert
        Assert.Equal("Dividend core", body.GetProperty("Setup").GetProperty("Name").GetString());
        var holding = Assert.Single(body.GetProperty("Holdings").EnumerateArray());
        Assert.Equal(60.5m, holding.GetProperty("AllocationPct").GetDecimal());
        Assert.Contains($"id=eq.{SetupId}", Query(_fake.RequestsTo("GET", "investment_setups").Single()));
        Assert.Contains($"setup_id=eq.{SetupId}", Query(_fake.RequestsTo("GET", "investment_holdings").Single()));
    }

    [Fact]
    public async Task GetSetup_NotFound_Returns404WithoutReadingHoldings()
    {
        // Arrange
        _fake.On("GET", "investment_setups", "[]");

        // Act
        var result = await Investments().GetSetup(SetupId);

        // Assert
        Assert.IsType<NotFoundResult>(result);
        Assert.Empty(_fake.RequestsTo("GET", "investment_holdings"));
    }

    [Fact]
    public async Task CreateSetup_SendsTheCommandAndReturnsTheDto()
    {
        // Arrange
        var command = new CreateInvestmentSetupCommand("Dividend core", "balanced");
        _mediator.Setup(m => m.Send(command, It.IsAny<CancellationToken>())).ReturnsAsync(NewSetup());

        // Act
        var dto = Ok<InvestmentSetupDto>(await Investments().CreateSetup(command));

        // Assert
        Assert.Equal(SetupId, dto.Id);
    }

    [Fact]
    public async Task UpdateSetup_Found_SendsTheCommandWithTheRouteId()
    {
        // Arrange
        _mediator.Setup(m => m.Send(It.Is<UpdateInvestmentSetupCommand>(c => c.Id == SetupId && c.Name == "Renamed"), It.IsAny<CancellationToken>()))
            .ReturnsAsync(NewSetup("Renamed"));

        // Act
        var dto = Ok<InvestmentSetupDto>(await Investments().UpdateSetup(SetupId, new UpdateInvestmentSetupCommand(Guid.Empty, "Renamed", "balanced")));

        // Assert
        Assert.Equal("Renamed", dto.Name);
    }

    [Fact]
    public async Task UpdateSetup_NotFound_Returns404()
    {
        // Arrange
        _mediator.Setup(m => m.Send(It.IsAny<UpdateInvestmentSetupCommand>(), It.IsAny<CancellationToken>())).ReturnsAsync((InvestmentSetup?)null);

        // Act
        var result = await Investments().UpdateSetup(SetupId, new UpdateInvestmentSetupCommand(Guid.Empty, "x", "balanced"));

        // Assert
        Assert.IsType<NotFoundResult>(result);
    }

    [Theory]
    [InlineData(true, typeof(OkResult))]
    [InlineData(false, typeof(NotFoundResult))]
    public async Task DeleteSetup_MapsTheHandlerResult(bool deleted, Type expected)
    {
        // Arrange
        _mediator.Setup(m => m.Send(new DeleteInvestmentSetupCommand(SetupId), It.IsAny<CancellationToken>())).ReturnsAsync(deleted);

        // Act
        var result = await Investments().DeleteSetup(SetupId);

        // Assert
        Assert.IsType(expected, result);
    }

    [Fact]
    public async Task UpsertHoldings_SendsTheRouteSetupIdAndReturnsTheSavedHoldings()
    {
        // Arrange
        var dto = new InvestmentHoldingDto(Guid.Empty, SetupId, "BBCA", "Bank Central Asia", "equity", "Financials", 60.5m, null, null);
        _mediator.Setup(m => m.Send(
                It.Is<UpsertInvestmentHoldingsCommand>(c => c.SetupId == SetupId && c.Holdings.Count == 1), It.IsAny<CancellationToken>()))
            .ReturnsAsync([new InvestmentHolding { Id = Guid.NewGuid(), SetupId = SetupId, Ticker = "BBCA", Name = "Bank Central Asia", AssetClass = "equity", AllocationPct = 60.5m }]);

        // Act
        var saved = Ok<IEnumerable<InvestmentHoldingDto>>(await Investments().UpsertHoldings(SetupId, new UpsertHoldingsRequest([dto]))).ToList();

        // Assert
        Assert.Equal(60.5m, Assert.Single(saved).AllocationPct);
    }

    [Fact]
    public async Task RunReview_NoCurrency_DefaultsToIdrAndReturnsTheSnapshotDto()
    {
        // Arrange
        _mediator.Setup(m => m.Send(
                It.Is<RunPortfolioReviewCommand>(c => c.SetupId == SetupId && c.Label == "Nov 2026" && c.TotalValue == 250_000_000.50m && c.Currency == "IDR"),
                It.IsAny<CancellationToken>()))
            .ReturnsAsync(NewSnapshot());

        // Act
        var dto = Ok<InvestmentSnapshotDto>(await Investments().RunReview(SetupId, new RunReviewRequest("Nov 2026", 250_000_000.50m, null)));

        // Assert
        Assert.Equal(SnapshotId, dto.Id);
        Assert.Equal("gemini", dto.AiProvider);
        Assert.Equal(250_000_000.50m, dto.TotalValue);
    }

    [Fact]
    public async Task GetSnapshot_Found_FiltersBySnapshotAndSetup()
    {
        // Arrange
        _fake.On("GET", "investment_snapshots", Json(new
        {
            id = SnapshotId, setup_id = SetupId, label = "Nov 2026", snapshot_date = "2026-11-30", total_value = 250_000_000.50m,
            currency = "IDR", ai_provider = "gemini", ai_model = "gemini-2.5-flash", analysis_json = "{}",
            created_at = "2026-11-30T00:00:00+00:00",
        }));

        // Act
        var dto = Ok<InvestmentSnapshotDto>(await Investments().GetSnapshot(SetupId, SnapshotId));

        // Assert
        Assert.Equal(new DateOnly(2026, 11, 30), dto.SnapshotDate);
        var query = Query(Assert.Single(_fake.Requests));
        Assert.Contains($"id=eq.{SnapshotId}", query);
        Assert.Contains($"setup_id=eq.{SetupId}", query);
    }

    [Fact]
    public async Task GetSnapshot_NotFound_Returns404()
    {
        // Arrange
        _fake.On("GET", "investment_snapshots", "[]");

        // Act
        var result = await Investments().GetSnapshot(SetupId, SnapshotId);

        // Assert
        Assert.IsType<NotFoundResult>(result);
    }

    // ── MacroScenariosController ──────────────────────────────────────────────

    private static MacroScenario NewScenario() => new()
    {
        Id = ScenarioId, UserId = TestCaller.Id, Name = "Soft landing", DriversJson = """{"inflation":3.5}""",
        CreatedAt = new DateTime(2026, 11, 1, 0, 0, 0, DateTimeKind.Utc), UpdatedAt = new DateTime(2026, 11, 1, 0, 0, 0, DateTimeKind.Utc),
    };

    [Fact]
    public async Task GetAll_ReturnsTheSavedScenariosAsDtos()
    {
        // Arrange
        _scenarios.Setup(s => s.GetAllAsync(It.IsAny<CancellationToken>())).ReturnsAsync([NewScenario()]);

        // Act
        var dtos = Ok<IEnumerable<MacroScenarioDto>>(await Scenarios().GetAll(CancellationToken.None)).ToList();

        // Assert
        var dto = Assert.Single(dtos);
        Assert.Equal("Soft landing", dto.Name);
        Assert.Equal("""{"inflation":3.5}""", dto.DriversJson);
    }

    [Fact]
    public async Task Create_SendsTheCommandAndReturnsTheDto()
    {
        // Arrange
        var command = new CreateMacroScenarioCommand("Soft landing", """{"inflation":3.5}""");
        _mediator.Setup(m => m.Send(command, It.IsAny<CancellationToken>())).ReturnsAsync(NewScenario());

        // Act
        var dto = Ok<MacroScenarioDto>(await Scenarios().Create(command));

        // Assert
        Assert.Equal(ScenarioId, dto.Id);
    }

    [Theory]
    [InlineData(true, typeof(OkResult))]
    [InlineData(false, typeof(NotFoundResult))]
    public async Task Delete_MapsTheHandlerResult(bool deleted, Type expected)
    {
        // Arrange
        _mediator.Setup(m => m.Send(new DeleteMacroScenarioCommand(ScenarioId), It.IsAny<CancellationToken>())).ReturnsAsync(deleted);

        // Act
        var result = await Scenarios().Delete(ScenarioId);

        // Assert
        Assert.IsType(expected, result);
    }

    // ── PortfolioReviewClient ─────────────────────────────────────────────────

    private sealed class StubHandler(Func<HttpRequestMessage, HttpResponseMessage> send) : HttpMessageHandler
    {
        public List<(HttpMethod Method, string Path, string Body)> Calls { get; } = [];

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            Calls.Add((request.Method, request.RequestUri!.AbsolutePath, request.Content is null ? "" : await request.Content.ReadAsStringAsync(cancellationToken)));
            return send(request);
        }
    }

    private static (PortfolioReviewClient Client, StubHandler Http) NewClient(Func<HttpRequestMessage, HttpResponseMessage> respond)
    {
        var http = new StubHandler(respond);
        return (new PortfolioReviewClient(new HttpClient(http) { BaseAddress = new Uri("http://ai-service.test") },
            NullLogger<PortfolioReviewClient>.Instance), http);
    }

    private static PortfolioReviewRequestDto NewReviewRequest() => new(
        "Dividend core", "balanced", "Nov 2026", 250_000_000.50m, "IDR",
        [new InvestmentHoldingDto(Guid.Empty, SetupId, "BBCA", "Bank Central Asia", "equity", null, 60.5m, null, null)]);

    private static HttpResponseMessage Json200(string json) =>
        new(HttpStatusCode.OK) { Content = new StringContent(json, Encoding.UTF8, "application/json") };

    [Fact]
    public async Task ReviewAsync_Success_PostsSnakeCaseWithoutNullsAndReadsTheSections()
    {
        // Arrange
        var (client, http) = NewClient(_ => Json200("""{"diagnostics":{"summary":"ok"},"provider":"gemini","model":"gemini-2.5-flash"}"""));

        // Act
        var response = await client.ReviewAsync(NewReviewRequest());

        // Assert
        Assert.Equal("gemini", response.Provider);
        Assert.Equal("gemini-2.5-flash", response.Model);
        Assert.Equal("ok", response.Diagnostics!["summary"]!.GetValue<string>());
        var call = Assert.Single(http.Calls);
        Assert.Equal(HttpMethod.Post, call.Method);
        Assert.Equal("/portfolio-review", call.Path);
        var body = JsonNode.Parse(call.Body)!.AsObject();
        Assert.Equal("Dividend core", body["setup_name"]!.GetValue<string>());
        Assert.Equal("Nov 2026", body["snapshot_label"]!.GetValue<string>());
        Assert.Equal(250_000_000.50m, body["total_value"]!.GetValue<decimal>());
        var holding = body["holdings"]![0]!.AsObject();
        Assert.Equal("equity", holding["asset_class"]!.GetValue<string>());
        Assert.False(holding.ContainsKey("sector"), "null fields are left out of the request");
    }

    [Fact]
    public async Task ReviewAsync_ServiceUnavailable502_ThrowsTransientErrorWithoutLeakingTheBody()
    {
        // Arrange
        var (client, _) = NewClient(_ => new HttpResponseMessage(HttpStatusCode.BadGateway) { Content = new StringContent("LEAK-MARKER upstream stack trace") });

        // Act
        var failure = await Assert.ThrowsAsync<LlmExtractionException>(() => client.ReviewAsync(NewReviewRequest()));

        // Assert
        Assert.True(failure.IsTransient);
        Assert.DoesNotContain("LEAK-MARKER", failure.Message);
    }

    [Fact]
    public async Task ReviewAsync_ServerError500_ThrowsHttpRequestException()
    {
        // Arrange
        var (client, _) = NewClient(_ => new HttpResponseMessage(HttpStatusCode.InternalServerError));

        // Act / Assert
        await Assert.ThrowsAsync<HttpRequestException>(() => client.ReviewAsync(NewReviewRequest()));
    }

    [Fact]
    public async Task ReviewAsync_EmptyBody_ThrowsNonTransientError()
    {
        // Arrange
        var (client, _) = NewClient(_ => Json200("null"));

        // Act
        var failure = await Assert.ThrowsAsync<LlmExtractionException>(() => client.ReviewAsync(NewReviewRequest()));

        // Assert
        Assert.False(failure.IsTransient);
    }
}
