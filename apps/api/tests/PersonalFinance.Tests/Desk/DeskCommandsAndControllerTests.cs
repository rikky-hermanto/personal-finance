using FluentValidation;
using MediatR;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Logging.Abstractions;
using Moq;
using PersonalFinance.Api.Controllers;
using PersonalFinance.Application.Commands.Desk;
using PersonalFinance.Application.Constants;
using PersonalFinance.Application.Dtos.Desk;
using PersonalFinance.Application.Interfaces;
using PersonalFinance.Application.Validation.Desk;

namespace PersonalFinance.Tests.Desk;

/// <summary>
/// The four Desk command handlers (validator first, then the service call), the four validators, and
/// DeskController with a mocked IMediator and services. Money limits in the mandate come from
/// DeskDefaults, whose sources are cited there (FIN-02).
/// </summary>
public sealed class DeskCommandsAndControllerTests
{
    private static readonly Guid VersionId = Guid.Parse("d2000000-0000-0000-0000-000000000001");
    private static readonly Guid PositionId = Guid.Parse("d0000000-0000-0000-0000-000000000001");
    private static readonly Guid IssueId = Guid.Parse("d1000000-0000-0000-0000-000000000001");

    private readonly Mock<IDeskService> _desk = new();
    private readonly Mock<IDeskMandateService> _mandates = new();
    private readonly Mock<IMediator> _mediator = new();

    private static MandateParamsDto Params() => DeskDefaults.MandateDefault with { ActiveTradingNav = 20_000_000m };

    private static DeskMandateVersionDto Version(string status = "draft") =>
        new(VersionId, 2, status, "standard", Params(), null, "reason", null, new DateTime(2026, 11, 1));

    private static DeskPositionDto PositionDto() => new(
        PositionId, "IBKR", "BBCA", "IDX Stock", null, 1_000m, 10m, 9_250.5m, null, 9_500m, null,
        9_250_500m, 9_500_000m, 249_500m, 2.70m, 12.5m, "Active Trading", null, false, false, null);

    private static DeskReconIssueDto IssueDto() =>
        new(IssueId, "r1", "Cash mismatch", "IBKR", 1_250_000m, "IDR", "accept", [["Accept", "accept"]], null);

    private static JournalStatsDto Stats(int closed, decimal compliance) =>
        new(closed, 0m, 0m, 0m, 0m, null, compliance, 0, 0);

    private static DeskStateDto State(JournalStatsDto stats) => new(
        [], [], [], [], [], null,
        new NavChainDto(0m, 0m, 0m, 0m, 0m, DeskDefaults.Regimes["Normal"], 0m, 0m, 0m, 0m, 0m),
        new GateResultDto([], "BLOCKED", []), stats, "Normal");

    // ── SaveMandateDraftCommandHandler ────────────────────────────────────────

    [Fact]
    public async Task SaveDraft_Valid_PassesEveryFieldToTheService()
    {
        // Arrange
        var handler = new SaveMandateDraftCommandHandler(_mandates.Object, new SaveMandateDraftCommandValidator(),
            NullLogger<SaveMandateDraftCommandHandler>.Instance);
        _mandates.Setup(m => m.SaveDraftAsync(Params(), "standard", new DateOnly(2026, 12, 15), "Raise")).ReturnsAsync(Version());

        // Act
        var draft = await handler.Handle(new SaveMandateDraftCommand(Params(), "standard", new DateOnly(2026, 12, 15), "Raise"), CancellationToken.None);

        // Assert
        Assert.Equal(VersionId, draft.Id);
        _mandates.Verify(m => m.SaveDraftAsync(Params(), "standard", new DateOnly(2026, 12, 15), "Raise"), Times.Once);
    }

    [Fact]
    public async Task SaveDraft_NegativeNav_ThrowsValidationAndCallsNoService()
    {
        // Arrange
        var handler = new SaveMandateDraftCommandHandler(_mandates.Object, new SaveMandateDraftCommandValidator(),
            NullLogger<SaveMandateDraftCommandHandler>.Instance);

        // Act / Assert
        await Assert.ThrowsAsync<ValidationException>(() => handler.Handle(
            new SaveMandateDraftCommand(Params() with { ActiveTradingNav = -1m }, null, null, null), CancellationToken.None));
        _mandates.VerifyNoOtherCalls();
    }

    // ── ApproveMandateCommandHandler ──────────────────────────────────────────

    [Fact]
    public async Task Approve_Valid_PassesTheReasonAndTheReviewTickToTheService()
    {
        // Arrange
        var handler = new ApproveMandateCommandHandler(_mandates.Object, new ApproveMandateCommandValidator(),
            NullLogger<ApproveMandateCommandHandler>.Instance);
        _mandates.Setup(m => m.ApproveAsync(VersionId, "Quarterly review", true)).ReturnsAsync(Version("approved"));

        // Act
        var approved = await handler.Handle(new ApproveMandateCommand(VersionId, "Quarterly review", true), CancellationToken.None);

        // Assert
        Assert.Equal("approved", approved.Status);
    }

    [Theory]
    [InlineData("", true)]
    [InlineData("Quarterly review", false)]
    public async Task Approve_MissingReasonOrReviewTick_ThrowsValidationAndCallsNoService(string reason, bool reviewed)
    {
        // Arrange
        var handler = new ApproveMandateCommandHandler(_mandates.Object, new ApproveMandateCommandValidator(),
            NullLogger<ApproveMandateCommandHandler>.Instance);

        // Act / Assert
        await Assert.ThrowsAsync<ValidationException>(() =>
            handler.Handle(new ApproveMandateCommand(VersionId, reason, reviewed), CancellationToken.None));
        _mandates.VerifyNoOtherCalls();
    }

    // ── ResolveReconIssueCommandHandler ───────────────────────────────────────

    [Fact]
    public async Task ResolveRecon_Valid_PassesTheIssueAndResolution()
    {
        // Arrange
        var handler = new ResolveReconIssueCommandHandler(_desk.Object, new ResolveReconIssueCommandValidator(),
            NullLogger<ResolveReconIssueCommandHandler>.Instance);
        _desk.Setup(d => d.ResolveReconIssueAsync(IssueId, "accept")).ReturnsAsync(IssueDto());

        // Act
        var resolved = await handler.Handle(new ResolveReconIssueCommand(IssueId, "accept"), CancellationToken.None);

        // Assert
        Assert.Equal("accept", resolved.Resolution);
    }

    [Fact]
    public async Task ResolveRecon_EmptyResolution_ThrowsValidationAndCallsNoService()
    {
        // Arrange
        var handler = new ResolveReconIssueCommandHandler(_desk.Object, new ResolveReconIssueCommandValidator(),
            NullLogger<ResolveReconIssueCommandHandler>.Instance);

        // Act / Assert
        await Assert.ThrowsAsync<ValidationException>(() =>
            handler.Handle(new ResolveReconIssueCommand(IssueId, ""), CancellationToken.None));
        _desk.VerifyNoOtherCalls();
    }

    // ── SetPositionSleeveCommandHandler ───────────────────────────────────────

    [Fact]
    public async Task SetSleeve_Valid_PassesThePositionAndSleeve()
    {
        // Arrange
        var handler = new SetPositionSleeveCommandHandler(_desk.Object, new SetPositionSleeveCommandValidator(),
            NullLogger<SetPositionSleeveCommandHandler>.Instance);
        _desk.Setup(d => d.SetPositionSleeveAsync(PositionId, "Active Trading")).ReturnsAsync(PositionDto());

        // Act
        var updated = await handler.Handle(new SetPositionSleeveCommand(PositionId, "Active Trading"), CancellationToken.None);

        // Assert
        Assert.Equal("Active Trading", updated.Sleeve);
    }

    [Fact]
    public async Task SetSleeve_EmptySleeve_ThrowsValidationAndCallsNoService()
    {
        // Arrange
        var handler = new SetPositionSleeveCommandHandler(_desk.Object, new SetPositionSleeveCommandValidator(),
            NullLogger<SetPositionSleeveCommandHandler>.Instance);

        // Act / Assert
        await Assert.ThrowsAsync<ValidationException>(() =>
            handler.Handle(new SetPositionSleeveCommand(PositionId, ""), CancellationToken.None));
        _desk.VerifyNoOtherCalls();
    }

    // ── SaveMandateDraftCommandValidator: one passing and one failing case per rule ──

    private static readonly SaveMandateDraftCommandValidator DraftValidator = new();

    private static bool IsValid(MandateParamsDto parameters) =>
        DraftValidator.Validate(new SaveMandateDraftCommand(parameters, null, null, null)).IsValid;

    [Fact]
    public void Validate_DefaultMandate_Passes() => Assert.True(IsValid(DeskDefaults.MandateDefault));

    [Fact]
    public void Validate_NullParams_FailsOnlyTheNotNullRule()
    {
        // Arrange / Act
        var result = DraftValidator.Validate(new SaveMandateDraftCommand(null!, null, null, null));

        // Assert
        Assert.False(result.IsValid);
        Assert.Single(result.Errors);
        Assert.Equal("Params", result.Errors[0].PropertyName);
    }

    [Theory]
    [InlineData(0, true)]
    [InlineData(1, true)]
    [InlineData(-0.01, false)]
    public void Validate_ActiveTradingNav_MustNotBeNegative(double nav, bool valid) =>
        Assert.Equal(valid, IsValid(DeskDefaults.MandateDefault with { ActiveTradingNav = (decimal)nav }));

    [Theory]
    [InlineData("absolute", true)]
    [InlineData("pctOfReconciled", true)]
    [InlineData("percent", false)]
    [InlineData("", false)]
    public void Validate_ActiveTradingNavMode_MustBeAKnownMode(string mode, bool valid) =>
        Assert.Equal(valid, IsValid(DeskDefaults.MandateDefault with { ActiveTradingNavMode = mode }));

    [Theory]
    [InlineData(0, true)]
    [InlineData(100, true)]
    [InlineData(-0.01, false)]
    [InlineData(100.01, false)]
    public void Validate_RiskPerTradePct_MustBeBetween0And100(double pct, bool valid) =>
        Assert.Equal(valid, IsValid(DeskDefaults.MandateDefault with { RiskPerTradePct = (decimal)pct }));

    [Theory]
    [InlineData(0, true)]
    [InlineData(100, true)]
    [InlineData(-0.01, false)]
    [InlineData(100.01, false)]
    public void Validate_MaxSingleStockPct_MustBeBetween0And100(double pct, bool valid) =>
        Assert.Equal(valid, IsValid(DeskDefaults.MandateDefault with { MaxSingleStockPct = (decimal)pct }));

    [Theory]
    [InlineData(1, true)]
    [InlineData(0, false)]
    [InlineData(-1, false)]
    public void Validate_ConsecutiveLossStop_MustBePositive(int stop, bool valid) =>
        Assert.Equal(valid, IsValid(DeskDefaults.MandateDefault with { ConsecutiveLossStop = stop }));

    // ── The other validators ──────────────────────────────────────────────────

    [Fact]
    public void Validate_ApproveWithReasonAndTick_Passes() =>
        Assert.True(new ApproveMandateCommandValidator().Validate(new ApproveMandateCommand(VersionId, "Quarterly review", true)).IsValid);

    [Fact]
    public void Validate_ApproveWithEmptyVersionId_Fails() =>
        Assert.False(new ApproveMandateCommandValidator().Validate(new ApproveMandateCommand(Guid.Empty, "Quarterly review", true)).IsValid);

    [Fact]
    public void Validate_ApproveWithoutReason_FailsOnChangeReason()
    {
        // Arrange / Act
        var result = new ApproveMandateCommandValidator().Validate(new ApproveMandateCommand(VersionId, "", true));

        // Assert
        Assert.Contains(result.Errors, e => e.PropertyName == "ChangeReason");
    }

    [Fact]
    public void Validate_ApproveWithoutTick_FailsOnReviewed()
    {
        // Arrange / Act
        var result = new ApproveMandateCommandValidator().Validate(new ApproveMandateCommand(VersionId, "Quarterly review", false));

        // Assert
        Assert.Contains(result.Errors, e => e.PropertyName == "Reviewed");
    }

    [Fact]
    public void Validate_ResolveWithIssueAndResolution_Passes() =>
        Assert.True(new ResolveReconIssueCommandValidator().Validate(new ResolveReconIssueCommand(IssueId, "accept")).IsValid);

    [Fact]
    public void Validate_ResolveWithEmptyIssueId_Fails() =>
        Assert.False(new ResolveReconIssueCommandValidator().Validate(new ResolveReconIssueCommand(Guid.Empty, "accept")).IsValid);

    [Fact]
    public void Validate_ResolveWithEmptyResolution_Fails() =>
        Assert.False(new ResolveReconIssueCommandValidator().Validate(new ResolveReconIssueCommand(IssueId, "")).IsValid);

    [Fact]
    public void Validate_SleeveWithPositionAndSleeve_Passes() =>
        Assert.True(new SetPositionSleeveCommandValidator().Validate(new SetPositionSleeveCommand(PositionId, "Active Trading")).IsValid);

    [Fact]
    public void Validate_SleeveWithEmptyPositionId_Fails() =>
        Assert.False(new SetPositionSleeveCommandValidator().Validate(new SetPositionSleeveCommand(Guid.Empty, "Active Trading")).IsValid);

    [Fact]
    public void Validate_SleeveWithEmptySleeve_Fails() =>
        Assert.False(new SetPositionSleeveCommandValidator().Validate(new SetPositionSleeveCommand(PositionId, "")).IsValid);

    // ── DeskController ────────────────────────────────────────────────────────

    private DeskController Controller() => new(_mediator.Object, _desk.Object, _mandates.Object)
    {
        ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext() },
    };

    private static T Ok<T>(IActionResult result) => Assert.IsAssignableFrom<T>(Assert.IsType<OkObjectResult>(result).Value);

    [Fact]
    public async Task GetState_ReturnsTheServiceState()
    {
        // Arrange
        var state = State(Stats(0, 0m));
        _desk.Setup(d => d.GetStateAsync()).ReturnsAsync(state);

        // Act
        var result = Ok<DeskStateDto>(await Controller().GetState());

        // Assert
        Assert.Same(state, result);
    }

    [Fact]
    public async Task GetMandateVersions_ReturnsTheServiceVersions()
    {
        // Arrange
        _mandates.Setup(m => m.GetVersionsAsync()).ReturnsAsync([Version(), Version("approved")]);

        // Act
        var versions = Ok<List<DeskMandateVersionDto>>(await Controller().GetMandateVersions());

        // Assert
        Assert.Equal(2, versions.Count);
    }

    [Theory]
    [InlineData(19, 0.90, true)]
    [InlineData(20, 0.90, false)]
    public async Task GetMandatePresets_UnlocksStandardFromTheJournalStatsInTheState(int closed, double compliance, bool standardLocked)
    {
        // Arrange: DeskDefaults.StandardUnlockClosedTrades (20) trades at StandardUnlockComplianceRate (0.90).
        _desk.Setup(d => d.GetStateAsync()).ReturnsAsync(State(Stats(closed, (decimal)compliance)));

        // Act
        var presets = Ok<List<MandatePresetDto>>(await Controller().GetMandatePresets());

        // Assert
        Assert.Equal(2, presets.Count);
        Assert.Equal(standardLocked, presets.Single(p => p.Key == DeskDefaults.StandardPresetKey).Locked);
    }

    [Fact]
    public async Task SaveMandateDraft_SendsTheCommandAndReturnsTheDraft()
    {
        // Arrange
        var command = new SaveMandateDraftCommand(Params(), "standard", null, null);
        _mediator.Setup(m => m.Send(command, It.IsAny<CancellationToken>())).ReturnsAsync(Version());

        // Act
        var draft = Ok<DeskMandateVersionDto>(await Controller().SaveMandateDraft(command));

        // Assert
        Assert.Equal("draft", draft.Status);
    }

    [Fact]
    public async Task ApproveMandate_SendsTheCommandAndReturnsTheApprovedVersion()
    {
        // Arrange
        var command = new ApproveMandateCommand(VersionId, "Quarterly review", true);
        _mediator.Setup(m => m.Send(command, It.IsAny<CancellationToken>())).ReturnsAsync(Version("approved"));

        // Act
        var approved = Ok<DeskMandateVersionDto>(await Controller().ApproveMandate(command));

        // Assert
        Assert.Equal("approved", approved.Status);
    }

    [Fact]
    public async Task ResolveReconIssue_BuildsTheCommandFromTheRouteIdAndBody()
    {
        // Arrange
        _mediator.Setup(m => m.Send(new ResolveReconIssueCommand(IssueId, "accept"), It.IsAny<CancellationToken>())).ReturnsAsync(IssueDto());

        // Act
        var resolved = Ok<DeskReconIssueDto>(await Controller().ResolveReconIssue(IssueId, new ResolveReconIssueRequest("accept")));

        // Assert
        Assert.Equal(IssueId, resolved.Id);
    }

    [Fact]
    public async Task SetPositionSleeve_BuildsTheCommandFromTheRouteIdAndBody()
    {
        // Arrange
        _mediator.Setup(m => m.Send(new SetPositionSleeveCommand(PositionId, "Active Trading"), It.IsAny<CancellationToken>())).ReturnsAsync(PositionDto());

        // Act
        var updated = Ok<DeskPositionDto>(await Controller().SetPositionSleeve(PositionId, new SetPositionSleeveRequest("Active Trading")));

        // Assert
        Assert.Equal("Active Trading", updated.Sleeve);
    }
}
