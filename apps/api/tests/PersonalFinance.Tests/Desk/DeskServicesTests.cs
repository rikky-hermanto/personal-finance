using System.Text.Json;
using System.Text.Json.Nodes;
using FluentValidation;
using Microsoft.Extensions.Logging.Abstractions;
using PersonalFinance.Application.Constants;
using PersonalFinance.Application.Dtos.Desk;
using PersonalFinance.Application.Services.Desk;
using PersonalFinance.Domain.Entities.Desk;
using PersonalFinance.Tests.Support;
using Supabase.Postgrest.Exceptions;
using static PersonalFinance.Tests.Cashflow.CashflowRows;

namespace PersonalFinance.Tests.Desk;

/// <summary>
/// DeskService, DeskMandateService and DeskMappers on FakePostgrest. The desk state is the one place
/// the gate is evaluated in production, and it always evaluates with no trade plan (no Pre-Trade
/// screen exists yet, PF-134), so the FIN-04 tests read the gate from GetStateAsync: a rule that
/// needs data the desk does not have yet must say "unresolved", never "pass".
/// The fake does not check RLS or SQL.
/// </summary>
public sealed class DeskServicesTests : IAsyncLifetime
{
    private const string Bearer = $"Bearer {TestCaller.Token}";
    private const string NoRow = """{"code":"PGRST116","message":"no rows"}""";
    private static readonly Guid PositionId = Guid.Parse("d0000000-0000-0000-0000-000000000001");
    private static readonly Guid IssueId = Guid.Parse("d1000000-0000-0000-0000-000000000001");
    private static readonly Guid VersionId = Guid.Parse("d2000000-0000-0000-0000-000000000001");

    private FakePostgrest _fake = null!;
    private Supabase.Client _client = null!;

    public async Task InitializeAsync()
    {
        _fake = await FakePostgrest.StartAsync();
        _client = await _fake.CreateClientAsync();
    }

    public async Task DisposeAsync() => await _fake.DisposeAsync();

    private DeskService Desk() => new(_client, new TestCaller(), NullLogger<DeskService>.Instance);

    private DeskMandateService Mandates() => new(_client, new TestCaller(), NullLogger<DeskMandateService>.Instance);

    private static JsonElement Body(RecordedRequest request) => JsonDocument.Parse(request.Body).RootElement.Clone();

    private static string One(object row) => JsonSerializer.Serialize(row);

    private static string Wib(int daysAgo) => DateOnly.FromDateTime(DateTime.UtcNow.AddHours(7)).AddDays(-daysAgo).ToString("yyyy-MM-dd");

    // ── Rows ──────────────────────────────────────────────────────────────────

    private static object AccountRow(string key, decimal equity) => new
    {
        id = Guid.NewGuid(), user_id = TestCaller.Id, external_key = key, name = key, broker_key = key, currency = "IDR",
        reported_equity = equity, cash = 0m, status = "Reconciled",
    };

    private static object PositionRow(Guid id, string symbol, decimal mv, string sleeve, decimal cost, decimal pnl, decimal pnlPct) => new
    {
        id, user_id = TestCaller.Id, broker = "IBKR", symbol, asset_class = "IDX Stock", cost_idr = cost, mv_idr = mv,
        pnl_idr = pnl, pnl_pct = pnlPct, weight = 0m, sleeve,
    };

    private static object ReconRow(Guid id, string resolution = "unresolved") => new
    {
        id, user_id = TestCaller.Id, external_key = "r1", label = "Cash mismatch", account = "IBKR", amount = 1_250_000m, currency = "IDR",
        resolution, options = JsonNode.Parse("""[["Accept broker figure","accept"],["Keep mine","keep"]]"""),
    };

    private static object JournalRow(string day, decimal netPnl, decimal realizedR) => new
    {
        id = Guid.NewGuid(), user_id = TestCaller.Id, trade_date = day, symbol = "BBCA", broker = "IBKR", net_pnl = netPnl,
        realized_r = realizedR, compliant = true, tags = JsonNode.Parse("[]"),
    };

    private static object VersionRow(Guid id, int version, string status, MandateParamsDto parameters, string? reason = null) => new
    {
        id, user_id = TestCaller.Id, version, status, preset = "Standard", @params = JsonSerializer.SerializeToNode(parameters),
        change_reason = reason, created_at = "2026-11-01T00:00:00+00:00", updated_at = "2026-11-01T00:00:00+00:00",
    };

    private static MandateParamsDto Approved() => DeskDefaults.MandateDefault with { ActiveTradingNav = 20_000_000m, ActiveTradingNavApproved = true };

    private void StubDeskState()
    {
        _fake.On("GET", "desk_broker_accounts", Json(AccountRow("ibkr", 60_000_000m), AccountRow("stockbit", 40_000_000m)));
        _fake.On("GET", "desk_positions", Json(
            PositionRow(PositionId, "BBCA", 25_000_000m, "Legacy / Unclassified", 24_000_000m, 1_000_000m, 4.17m),
            PositionRow(Guid.NewGuid(), "BBRI", 15_000_000m, "Active Trading", 15_000_000m, 0m, 0m)));
        _fake.On("GET", "desk_recon_issues", Json(ReconRow(IssueId)));
        _fake.On("GET", "desk_journal_entries", Json(JournalRow(Wib(1), 300_000m, 2m), JournalRow(Wib(0), -120_000m, -1m)));
        _fake.On("GET", "desk_open_trades", Json(
            new { id = Guid.NewGuid(), user_id = TestCaller.Id, symbol = "BBCA", broker = "IBKR", initial_risk = 150_000m },
            new { id = Guid.NewGuid(), user_id = TestCaller.Id, symbol = "BBRI", broker = "IBKR", initial_risk = 50_000m }));
        _fake.On("GET", "desk_mandate_versions", Json(
            VersionRow(VersionId, 2, "approved", Approved(), "Quarterly review"),
            VersionRow(Guid.NewGuid(), 1, "draft", DeskDefaults.MandateDefault)));
    }

    private void StubEmptyDesk()
    {
        foreach (var table in new[] { "desk_broker_accounts", "desk_positions", "desk_recon_issues", "desk_journal_entries", "desk_open_trades", "desk_mandate_versions" })
            _fake.On("GET", table, "[]");
    }

    // ── DeskService.GetStateAsync ─────────────────────────────────────────────

    [Fact]
    public async Task GetStateAsync_Fixture_ComputesTheNavChainFromTheRows()
    {
        // Arrange. By hand, with the approved mandate's Active Trading NAV of 20,000,000 (risk 0.50%, daily limit 1.00%):
        //   reconciled NAV = 60,000,000 + 40,000,000                       = 100,000,000
        //   legacy MV      = BBCA, the one position in the Legacy sleeve   =  25,000,000
        //   reserve        = 100,000,000 - 25,000,000 - 20,000,000         =  55,000,000
        //   risk budget    = 20,000,000 x 0.50% x 1.00 (regime Normal)    =     100,000
        //   open risk      = 150,000 + 50,000                              =     200,000
        //   heat           = 200,000 / 20,000,000 x 100                    =        1.00 %
        //   daily limit    = 20,000,000 x 1.00%                            =     200,000
        //   headroom       = 200,000 - 120,000 lost today                  =      80,000
        StubDeskState();

        // Act
        var state = await Desk().GetStateAsync();

        // Assert
        var chain = state.NavChain;
        Assert.Equal(100_000_000m, chain.TentativeNav);
        Assert.Equal(100_000_000m, chain.ReconciledNav);
        Assert.Equal(25_000_000m, chain.LegacyMv);
        Assert.Equal(20_000_000m, chain.ActiveTradingNav);
        Assert.Equal(55_000_000m, chain.Reserve);
        Assert.Equal(100_000m, chain.AdjustedRiskBudget);
        Assert.Equal(200_000m, chain.OpenRisk);
        Assert.Equal(1.00m, chain.Heat);
        Assert.Equal(200_000m, chain.DailyLossLimit);
        Assert.Equal(80_000m, chain.DailyHeadroom);
        Assert.Equal("Normal", state.DrawdownRegime);
    }

    [Fact]
    public async Task GetStateAsync_Fixture_MapsEveryTableAndPicksTheNewestApprovedMandate()
    {
        // Arrange
        StubDeskState();

        // Act
        var state = await Desk().GetStateAsync();

        // Assert
        Assert.Equal(2, state.Accounts.Count);
        Assert.Equal(["BBCA", "BBRI"], state.Positions.Select(p => p.Symbol));
        var issue = Assert.Single(state.ReconIssues);
        Assert.Equal([["Accept broker figure", "accept"], ["Keep mine", "keep"]], issue.Options);
        Assert.Equal(2, state.Journal.Count);
        Assert.Equal(2, state.JournalStats.Closed);
        Assert.Equal(1, state.JournalStats.ConsecutiveLosses);
        Assert.Equal([2, 1], state.MandateVersions.Select(v => v.Version));
        Assert.Equal(VersionId, state.ActiveMandate!.Id);
        Assert.Equal("approved", state.ActiveMandate.Status);
        Assert.Equal(20_000_000m, state.ActiveMandate.Params.ActiveTradingNav);
    }

    [Fact]
    public async Task GetStateAsync_Fixture_ScopesEveryReadToTheCallerAndOrdersThem()
    {
        // Arrange
        StubDeskState();

        // Act
        await Desk().GetStateAsync();

        // Assert
        Assert.Equal(6, _fake.Requests.Count);
        Assert.All(_fake.Requests, r =>
        {
            Assert.Equal(Bearer, r.Headers["Authorization"]);
            Assert.Contains($"user_id=eq.{TestCaller.Id}", Query(r));
        });
        Assert.Contains("order=symbol.asc", Query(_fake.RequestsTo("GET", "desk_positions").Single()));
        Assert.Contains("order=trade_date.asc", Query(_fake.RequestsTo("GET", "desk_journal_entries").Single()));
        Assert.Contains("order=version.desc", Query(_fake.RequestsTo("GET", "desk_mandate_versions").Single()));
    }

    [Fact]
    public async Task GetStateAsync_NothingRecorded_UsesTheUnapprovedDefaultMandateAndBlocksTheGate()
    {
        // Arrange
        StubEmptyDesk();

        // Act
        var state = await Desk().GetStateAsync();

        // Assert
        Assert.Null(state.ActiveMandate);
        Assert.Equal(0m, state.NavChain.ReconciledNav);
        Assert.Equal(DeskDefaults.MandateDefault.ActiveTradingNav, state.NavChain.ActiveTradingNav);
        Assert.Equal(0m, state.NavChain.AdjustedRiskBudget);
        Assert.Equal("BLOCKED", state.Gate.Overall);
        Assert.Equal("blocked", state.Gate.Rows.Single(r => r.Id == "nav-approved").State);
        Assert.Contains("Active Trading NAV has not been approved", state.Gate.BlockingReasons);
    }

    [Fact]
    public async Task GetStateAsync_DatabaseError_ThrowsPostgrestException()
    {
        // Arrange
        _fake.On("GET", "desk_broker_accounts", ServerError, 500);

        // Act / Assert
        await Assert.ThrowsAsync<PostgrestException>(() => Desk().GetStateAsync());
    }

    // ── FIN-04: the gate never renders an unevaluated rule as a pass ──────────

    [Theory]
    [InlineData("entry-stop")]
    [InlineData("stop-direction")]
    [InlineData("risk-per-trade")]
    [InlineData("single-symbol")]
    [InlineData("cash")]
    [InlineData("add-to-loser")]
    [InlineData("min-rr")]
    public async Task GetStateAsync_NoTradePlan_RuleThatNeedsOneIsUnresolvedNotPass(string ruleId)
    {
        // Arrange: the desk gate always evaluates with a null plan, so a rule that needs entry,
        // stop or size has nothing to check and must not render green (FIN-04).
        StubDeskState();

        // Act
        var rule = (await Desk().GetStateAsync()).Gate.Rows.Single(r => r.Id == ruleId);

        // Assert
        Assert.Equal("unresolved", rule.State);
        Assert.False(rule.NotImplemented);
    }

    [Fact]
    public async Task GetStateAsync_ClusterHeat_IsUnresolvedAndMarkedNotImplemented()
    {
        // Arrange: needs a correlation-group model that does not exist yet (PF-135).
        StubDeskState();

        // Act
        var rule = (await Desk().GetStateAsync()).Gate.Rows.Single(r => r.Id == "cluster-heat");

        // Assert
        Assert.Equal("unresolved", rule.State);
        Assert.True(rule.NotImplemented);
    }

    [Fact]
    public async Task GetStateAsync_AnyDesk_NoRuleIsPassWhileNotImplemented()
    {
        // Arrange
        StubDeskState();

        // Act
        var gate = (await Desk().GetStateAsync()).Gate;

        // Assert
        Assert.Equal(18, gate.Rows.Count);
        Assert.DoesNotContain(gate.Rows, r => r.State == "pass" && r.NotImplemented);
    }

    [Fact]
    public async Task GetStateAsync_ApprovedMandateAndTodaysLoss_ChecksTheLossRulesAgainstTheJournal()
    {
        // Arrange: today's loss 120,000 is under the daily limit 200,000 (1.00% of 20,000,000), the weekly limit
        // 500,000 (2.50%) and the monthly limit 1,000,000 (5.00%), and one losing trade is under the stop of 3.
        StubDeskState();

        // Act
        var gate = (await Desk().GetStateAsync()).Gate;

        // Assert
        Assert.Equal("pass", gate.Rows.Single(r => r.Id == "nav-approved").State);
        Assert.Equal("pass", gate.Rows.Single(r => r.Id == "daily-loss").State);
        Assert.Equal("pass", gate.Rows.Single(r => r.Id == "weekly-loss").State);
        Assert.Equal("pass", gate.Rows.Single(r => r.Id == "monthly-loss").State);
        Assert.Equal("pass", gate.Rows.Single(r => r.Id == "consecutive-loss").State);
    }

    [Fact]
    public async Task GetStateAsync_LossOverTheDailyLimit_BlocksTheGate()
    {
        // Arrange: today's loss 250,000 is over the 200,000 daily limit.
        StubDeskState();
        _fake.On("GET", "desk_journal_entries", Json(JournalRow(Wib(0), -250_000m, -1m)));

        // Act
        var state = await Desk().GetStateAsync();

        // Assert
        Assert.Equal("BLOCKED", state.Gate.Overall);
        Assert.Equal("blocked", state.Gate.Rows.Single(r => r.Id == "daily-loss").State);
        Assert.Equal(0m, Math.Max(0m, state.NavChain.DailyHeadroom));
    }

    // ── DeskService writes ────────────────────────────────────────────────────

    [Fact]
    public async Task SetPositionSleeveAsync_Existing_PatchesTheRowForTheCaller()
    {
        // Arrange
        var row = PositionRow(PositionId, "BBCA", 25_000_000m, "Legacy / Unclassified", 24_000_000m, 1_000_000m, 4.17m);
        _fake.On("GET", "desk_positions", Json(row));
        _fake.On("PATCH", "desk_positions", Json(PositionRow(PositionId, "BBCA", 25_000_000m, "Active Trading", 24_000_000m, 1_000_000m, 4.17m)));

        // Act
        var updated = await Desk().SetPositionSleeveAsync(PositionId, "Active Trading");

        // Assert
        Assert.Equal("Active Trading", updated.Sleeve);
        var read = _fake.RequestsTo("GET", "desk_positions").Single();
        Assert.Contains($"id=eq.{PositionId}", Query(read));
        Assert.Contains($"user_id=eq.{TestCaller.Id}", Query(read));
        var patch = _fake.RequestsTo("PATCH", "desk_positions").Single();
        Assert.Equal(Bearer, patch.Headers["Authorization"]);
        Assert.Contains($"id=eq.{PositionId}", Query(patch));
        var body = Body(patch);
        Assert.Equal("Active Trading", body.GetProperty("sleeve").GetString());
        // The row is written back with the owner it was read with: the caller.
        Assert.Equal(TestCaller.Id, body.GetProperty("user_id").GetGuid());
    }

    [Fact]
    public async Task SetPositionSleeveAsync_NotFound_ThrowsAndSendsNoPatch()
    {
        // Arrange
        _fake.On("GET", "desk_positions", "[]");

        // Act / Assert
        await Assert.ThrowsAsync<KeyNotFoundException>(() => Desk().SetPositionSleeveAsync(PositionId, "Active Trading"));
        Assert.Empty(_fake.RequestsTo("PATCH", "desk_positions"));
    }

    [Fact]
    public async Task ResolveReconIssueAsync_Existing_StampsTheResolutionAndKeepsTheOptionsAsJson()
    {
        // Arrange
        _fake.On("GET", "desk_recon_issues", Json(ReconRow(IssueId)));
        _fake.On("PATCH", "desk_recon_issues", Json(ReconRow(IssueId, "accept")));

        // Act
        var resolved = await Desk().ResolveReconIssueAsync(IssueId, "accept");

        // Assert
        Assert.Equal("accept", resolved.Resolution);
        var patch = _fake.RequestsTo("PATCH", "desk_recon_issues").Single();
        Assert.Equal(Bearer, patch.Headers["Authorization"]);
        Assert.Contains($"id=eq.{IssueId}", Query(patch));
        var body = Body(patch);
        Assert.Equal("accept", body.GetProperty("resolution").GetString());
        Assert.Equal(TestCaller.Id, body.GetProperty("user_id").GetGuid());
        Assert.NotEqual(JsonValueKind.Null, body.GetProperty("resolved_at").ValueKind);
        // jsonb must be written back as an array, not as a JSON string holding one.
        Assert.Equal(JsonValueKind.Array, body.GetProperty("options").ValueKind);
    }

    [Fact]
    public async Task ResolveReconIssueAsync_NotFound_ThrowsAndSendsNoPatch()
    {
        // Arrange
        _fake.On("GET", "desk_recon_issues", "[]");

        // Act / Assert
        await Assert.ThrowsAsync<KeyNotFoundException>(() => Desk().ResolveReconIssueAsync(IssueId, "accept"));
        Assert.Empty(_fake.RequestsTo("PATCH", "desk_recon_issues"));
    }

    // ── DeskMandateService ────────────────────────────────────────────────────

    [Fact]
    public async Task GetVersionsAsync_ReadsTheCallersVersionsNewestFirst()
    {
        // Arrange
        _fake.On("GET", "desk_mandate_versions", Json(
            VersionRow(VersionId, 2, "approved", Approved()), VersionRow(Guid.NewGuid(), 1, "draft", DeskDefaults.MandateDefault)));

        // Act
        var versions = await Mandates().GetVersionsAsync();

        // Assert
        Assert.Equal([2, 1], versions.Select(v => v.Version));
        var query = Query(Assert.Single(_fake.Requests));
        Assert.Contains($"user_id=eq.{TestCaller.Id}", query);
        Assert.Contains("order=version.desc", query);
    }

    [Theory]
    [InlineData(new int[0], 1)]
    [InlineData(new[] { 3, 2, 1 }, 4)]
    [InlineData(new[] { 7 }, 8)]
    public async Task SaveDraftAsync_NumbersTheDraftAfterTheHighestExistingVersion(int[] existing, int expected)
    {
        // Arrange
        _fake.On("GET", "desk_mandate_versions", Json(existing.Select(v => VersionRow(Guid.NewGuid(), v, "draft", DeskDefaults.MandateDefault))));
        _fake.On("POST", "desk_mandate_versions", Json(VersionRow(VersionId, expected, "draft", Approved())), 201);

        // Act
        await Mandates().SaveDraftAsync(Approved(), "standard", new DateOnly(2026, 12, 15), "Raise the limit");

        // Assert
        var body = Body(_fake.RequestsTo("POST", "desk_mandate_versions").Single());
        Assert.Equal(expected, body.GetProperty("version").GetInt32());
    }

    [Fact]
    public async Task SaveDraftAsync_WritesAnOwnedDraftWithTheParamsAsJson()
    {
        // Arrange
        _fake.On("GET", "desk_mandate_versions", "[]");
        _fake.On("POST", "desk_mandate_versions", Json(VersionRow(VersionId, 1, "draft", Approved())), 201);

        // Act
        var draft = await Mandates().SaveDraftAsync(Approved(), "standard", new DateOnly(2026, 12, 15), "Raise the limit");

        // Assert
        Assert.Equal(VersionId, draft.Id);
        var post = _fake.RequestsTo("POST", "desk_mandate_versions").Single();
        Assert.Equal(Bearer, post.Headers["Authorization"]);
        var body = Body(post);
        Assert.Equal(TestCaller.Id, body.GetProperty("user_id").GetGuid());
        Assert.Equal("draft", body.GetProperty("status").GetString());
        Assert.Equal("standard", body.GetProperty("preset").GetString());
        Assert.Equal("Raise the limit", body.GetProperty("change_reason").GetString());
        // The jsonb column gets an object, and the figures survive the round trip exactly.
        var parameters = body.GetProperty("params");
        Assert.Equal(JsonValueKind.Object, parameters.ValueKind);
        Assert.Equal(20_000_000m, parameters.GetProperty("ActiveTradingNav").GetDecimal());
        Assert.Equal(0.50m, parameters.GetProperty("RiskPerTradePct").GetDecimal());
    }

    [Fact]
    public async Task SaveDraftAsync_EffectiveDate_IsSentAsUtcMidnightOfThePickedDay()
    {
        // Arrange: effective_date is a date column, so a date sent as local midnight on a host east of UTC
        // (2026-12-14T16:00:00Z on UTC+8) would be stored as the day before the one the user picked.
        _fake.On("GET", "desk_mandate_versions", "[]");
        _fake.On("POST", "desk_mandate_versions", Json(VersionRow(VersionId, 1, "draft", Approved())), 201);

        // Act
        await Mandates().SaveDraftAsync(Approved(), "standard", new DateOnly(2026, 12, 15), null);

        // Assert
        var body = Body(_fake.RequestsTo("POST", "desk_mandate_versions").Single());
        Assert.Equal("2026-12-15T00:00:00Z", body.GetProperty("effective_date").GetString());
    }

    [Fact]
    public async Task SaveDraftAsync_NoEffectiveDate_SendsNull()
    {
        // Arrange
        _fake.On("GET", "desk_mandate_versions", "[]");
        _fake.On("POST", "desk_mandate_versions", Json(VersionRow(VersionId, 1, "draft", Approved())), 201);

        // Act
        await Mandates().SaveDraftAsync(Approved(), null, null, null);

        // Assert
        var body = Body(_fake.RequestsTo("POST", "desk_mandate_versions").Single());
        Assert.Equal(JsonValueKind.Null, body.GetProperty("effective_date").ValueKind);
    }

    [Theory]
    [InlineData("", true)]                  // no reason
    [InlineData("   ", true)]               // a blank reason is no reason
    [InlineData("Quarterly review", false)] // reason given, "I have reviewed" not ticked
    public async Task ApproveAsync_MissingReasonOrReviewTick_ThrowsValidationAndSendsNothing(string reason, bool reviewed)
    {
        // Arrange: a direct API call without the checkbox must never approve a mandate.

        // Act / Assert
        await Assert.ThrowsAsync<ValidationException>(() => Mandates().ApproveAsync(VersionId, reason, reviewed));
        Assert.Empty(_fake.Requests);
    }

    [Fact]
    public async Task ApproveAsync_NotFound_ThrowsNotFoundAndSendsNoPatch()
    {
        // Arrange
        _fake.On("GET", "desk_mandate_versions", "[]");

        // Act / Assert
        await Assert.ThrowsAsync<KeyNotFoundException>(() => Mandates().ApproveAsync(VersionId, "Quarterly review", true));
        Assert.Empty(_fake.RequestsTo("PATCH", "desk_mandate_versions"));
    }

    [Fact]
    public async Task ApproveAsync_AlreadyApproved_ThrowsValidationAndSendsNoPatch()
    {
        // Arrange
        _fake.On("GET", "desk_mandate_versions", Json(VersionRow(VersionId, 2, "approved", Approved())));

        // Act / Assert
        await Assert.ThrowsAsync<ValidationException>(() => Mandates().ApproveAsync(VersionId, "Quarterly review", true));
        Assert.Empty(_fake.RequestsTo("PATCH", "desk_mandate_versions"));
    }

    [Fact]
    public async Task ApproveAsync_Draft_MarksItApprovedWithReasonAndTimeAndKeepsTheParamsAsJson()
    {
        // Arrange
        _fake.On("GET", "desk_mandate_versions", Json(VersionRow(VersionId, 2, "draft", Approved())));
        _fake.On("PATCH", "desk_mandate_versions", Json(VersionRow(VersionId, 2, "approved", Approved(), "Quarterly review")));

        // Act
        var approved = await Mandates().ApproveAsync(VersionId, "Quarterly review", true);

        // Assert
        Assert.Equal("approved", approved.Status);
        var read = _fake.RequestsTo("GET", "desk_mandate_versions").Single();
        Assert.Contains($"id=eq.{VersionId}", Query(read));
        Assert.Contains($"user_id=eq.{TestCaller.Id}", Query(read));
        var patch = _fake.RequestsTo("PATCH", "desk_mandate_versions").Single();
        Assert.Equal(Bearer, patch.Headers["Authorization"]);
        var body = Body(patch);
        Assert.Equal("approved", body.GetProperty("status").GetString());
        Assert.Equal("Quarterly review", body.GetProperty("change_reason").GetString());
        Assert.NotEqual(JsonValueKind.Null, body.GetProperty("approved_at").ValueKind);
        Assert.Equal(JsonValueKind.Object, body.GetProperty("params").ValueKind);
        Assert.Equal(TestCaller.Id, body.GetProperty("user_id").GetGuid());
    }

    // ── DeskMappers ───────────────────────────────────────────────────────────

    [Fact]
    public void ToDto_MandateWithNullParams_FallsBackToTheDefaultMandate()
    {
        // Arrange
        var entity = new DeskMandateVersion { Id = VersionId, Version = 1, Status = "draft", Params = "null" };

        // Act
        var dto = DeskMappers.ToDto(entity);

        // Assert
        Assert.Equal(DeskDefaults.MandateDefault, dto.Params);
        Assert.Null(dto.EffectiveDate);
    }

    [Fact]
    public void ToDto_MandateWithEffectiveDate_ReturnsTheDateOnly()
    {
        // Arrange
        var entity = new DeskMandateVersion
        {
            Id = VersionId, Version = 1, Status = "approved", Params = JsonSerializer.Serialize(Approved()),
            EffectiveDate = new DateTime(2026, 12, 15, 9, 30, 0), ApprovedAt = new DateTime(2026, 12, 1),
        };

        // Act
        var dto = DeskMappers.ToDto(entity);

        // Assert
        Assert.Equal(new DateOnly(2026, 12, 15), dto.EffectiveDate);
        Assert.Equal(20_000_000m, dto.Params.ActiveTradingNav);
    }

    [Fact]
    public void ToDto_ReconIssueAndJournalWithNullJson_GiveEmptyLists()
    {
        // Arrange
        var issue = new DeskReconIssue { Id = IssueId, Options = "null" };
        var entry = new DeskJournalEntry { Id = Guid.NewGuid(), TradeDate = new DateTime(2026, 12, 6, 14, 0, 0), Tags = "null", NetPnl = -120_000m };

        // Act
        var issueDto = DeskMappers.ToDto(issue);
        var entryDto = DeskMappers.ToDto(entry);

        // Assert
        Assert.Empty(issueDto.Options);
        Assert.Empty(entryDto.Tags);
        Assert.Equal(new DateOnly(2026, 12, 6), entryDto.TradeDate);
        Assert.Equal(-120_000m, entryDto.NetPnl);
    }

    [Fact]
    public void ToDto_AccountAndPosition_CarryEveryFigureAcrossUnchanged()
    {
        // Arrange
        var account = new DeskBrokerAccount
        {
            Id = Guid.NewGuid(), ExternalKey = "ibkr", Name = "IBKR", Currency = "USD", ReportedEquity = 60_000_000.25m,
            ReportedEquityNative = 3_700.10m, Cash = 1_000.5m, CashNative = 0.06m, CashCurrencyNative = "USD",
            BuyingPower = 2_000m, BuyingPowerCurrency = "USD", Status = "Reconciled", BrokerKey = "ibkr", PortfolioLabel = "Main",
        };
        var position = new DeskPosition
        {
            Id = PositionId, Broker = "IBKR", Symbol = "BBCA", AssetClass = "IDX Stock", QtyShares = 1_000m, QtyLots = 10m,
            AvgPrice = 9_250.5m, LastPrice = 9_500m, CostIdr = 9_250_500m, MvIdr = 9_500_000m, PnlIdr = 249_500m, PnlPct = 2.70m,
            Weight = 12.5m, Sleeve = "Active Trading", StopPrice = 9_000m, Unconfirmed = true, EstimatedCostBasis = true,
            AccountExternalKey = "ibkr",
        };

        // Act
        var accountDto = DeskMappers.ToDto(account);
        var positionDto = DeskMappers.ToDto(position);

        // Assert
        Assert.Equal(60_000_000.25m, accountDto.ReportedEquity);
        Assert.Equal(3_700.10m, accountDto.ReportedEquityNative);
        Assert.Equal("Main", accountDto.PortfolioLabel);
        Assert.Equal(9_250_500m, positionDto.CostIdr);
        Assert.Equal(249_500m, positionDto.PnlIdr);
        Assert.Equal("Active Trading", positionDto.Sleeve);
        Assert.True(positionDto.Unconfirmed);
        Assert.Equal("ibkr", positionDto.AccountExternalKey);
    }
}
