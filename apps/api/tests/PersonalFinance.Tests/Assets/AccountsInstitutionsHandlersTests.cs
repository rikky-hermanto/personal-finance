using System.Text.Json;
using FluentValidation;
using Microsoft.Extensions.Logging.Abstractions;
using Moq;
using PersonalFinance.Application.Commands.Accounts;
using PersonalFinance.Application.Commands.Institutions;
using PersonalFinance.Application.Dtos;
using PersonalFinance.Application.Interfaces;
using PersonalFinance.Domain.Entities;
using PersonalFinance.Tests.Support;
using static PersonalFinance.Tests.Cashflow.CashflowRows;

namespace PersonalFinance.Tests.Assets;

/// <summary>
/// The Account and Institution handlers. Their writes go through ICashflowMutationService (a checked
/// database function, mocked here), so the owner comes from the token and the handlers send no body of
/// their own. The read-back of the saved row runs on FakePostgrest: it must be scoped to the caller
/// and to the id the function returned. The fake does not check RLS or SQL.
/// </summary>
public sealed class AccountsInstitutionsHandlersTests : IAsyncLifetime
{
    private const string Bearer = $"Bearer {TestCaller.Token}";
    private const string NoRow = """{"code":"PGRST116","message":"no rows"}""";
    private static readonly Guid AccountId = Guid.Parse("aaaaaaaa-0000-0000-0000-0000000000a1");
    private static readonly Guid InstitutionId = Guid.Parse("dddddddd-0000-0000-0000-0000000000d1");

    private FakePostgrest _fake = null!;
    private Supabase.Client _client = null!;
    private readonly Mock<ICashflowMutationService> _mutations = new();

    public async Task InitializeAsync()
    {
        _fake = await FakePostgrest.StartAsync();
        _client = await _fake.CreateClientAsync();
    }

    public async Task DisposeAsync() => await _fake.DisposeAsync();

    private static string One(object row) => JsonSerializer.Serialize(row);

    private static object AccountRow(string name = "BCA Tahapan") => new
    {
        id = AccountId, user_id = TestCaller.Id, institution_id = InstitutionId, name, account_type = "checking",
        currency = "IDR", opening_balance = 1_500_000.25m, opening_date = "2026-01-01",
        is_active = true, include_in_cashflow = true,
    };

    private static object InstitutionRow(string name = "BCA") => new
    {
        id = InstitutionId, user_id = TestCaller.Id, name, type = "bank", country = "ID",
    };

    private CreateAccountCommandHandler CreateAccount() => new(_client, new CreateAccountCommandValidator(),
        NullLogger<CreateAccountCommandHandler>.Instance, new TestCaller(), _mutations.Object);

    private UpdateAccountCommandHandler UpdateAccount() => new(_client,
        NullLogger<UpdateAccountCommandHandler>.Instance, new TestCaller(), _mutations.Object);

    private DeleteAccountCommandHandler DeleteAccount() => new(
        NullLogger<DeleteAccountCommandHandler>.Instance, _mutations.Object);

    private CreateInstitutionCommandHandler CreateInstitution() => new(_client, new CreateInstitutionCommandValidator(),
        NullLogger<CreateInstitutionCommandHandler>.Instance, new TestCaller(), _mutations.Object);

    private UpdateInstitutionCommandHandler UpdateInstitution() => new(_client,
        NullLogger<UpdateInstitutionCommandHandler>.Instance, new TestCaller(), _mutations.Object);

    private DeleteInstitutionCommandHandler DeleteInstitution() => new(
        NullLogger<DeleteInstitutionCommandHandler>.Instance, _mutations.Object);

    private static CreateAccountCommand NewAccount(string accountType = "checking") => new(
        InstitutionId, "BCA Tahapan", accountType, "IDR", 1_500_000.25m, new DateOnly(2026, 1, 1));

    // ── Accounts ──────────────────────────────────────────────────────────────

    [Fact]
    public async Task CreateAccount_Valid_CreatesThroughTheCheckedFunctionAndReadsTheRowBack()
    {
        // Arrange
        var command = NewAccount();
        _mutations.Setup(m => m.CreateAccountAsync(command, It.IsAny<CancellationToken>())).ReturnsAsync(AccountId);
        _fake.On("GET", "accounts", One(AccountRow()));

        // Act
        var saved = await CreateAccount().Handle(command, CancellationToken.None);

        // Assert
        Assert.Equal(AccountId, saved.Id);
        Assert.Equal(1_500_000.25m, saved.OpeningBalance);
        var read = Assert.Single(_fake.Requests);
        Assert.Equal("GET", read.Method);
        Assert.Equal(Bearer, read.Headers["Authorization"]);
        Assert.Contains($"user_id=eq.{TestCaller.Id}", Query(read));
        Assert.Contains($"id=eq.{AccountId}", Query(read));
        _mutations.Verify(m => m.CreateAccountAsync(command, It.IsAny<CancellationToken>()), Times.Once);
    }

    [Fact]
    public async Task CreateAccount_UnknownAccountType_ThrowsValidationBeforeAnyWrite()
    {
        // Arrange / Act / Assert
        await Assert.ThrowsAsync<ValidationException>(() =>
            CreateAccount().Handle(NewAccount("piggy_bank"), CancellationToken.None));
        _mutations.Verify(m => m.CreateAccountAsync(It.IsAny<CreateAccountCommand>(), It.IsAny<CancellationToken>()), Times.Never);
        Assert.Empty(_fake.Requests);
    }

    [Fact]
    public async Task CreateAccount_RowNotVisibleAfterCreate_ThrowsBackendFailure()
    {
        // Arrange: the function returned an id but the owner cannot read the row back.
        var command = NewAccount();
        _mutations.Setup(m => m.CreateAccountAsync(command, It.IsAny<CancellationToken>())).ReturnsAsync(AccountId);
        _fake.On("GET", "accounts", NoRow, 406);

        // Act
        var failure = await Assert.ThrowsAsync<CashflowMutationException>(() =>
            CreateAccount().Handle(command, CancellationToken.None));

        // Assert
        Assert.Equal(CashflowMutationFailure.BackendFailure, failure.Failure);
    }

    [Fact]
    public async Task UpdateAccount_Existing_ReturnsTheStoredRowForTheCaller()
    {
        // Arrange
        var command = new UpdateAccountCommand(AccountId, "BCA Utama", "checking", "IDR", true, null, null);
        _mutations.Setup(m => m.UpdateAccountAsync(command, It.IsAny<CancellationToken>())).ReturnsAsync(true);
        _fake.On("GET", "accounts", One(AccountRow("BCA Utama")));

        // Act
        var updated = await UpdateAccount().Handle(command, CancellationToken.None);

        // Assert
        Assert.NotNull(updated);
        Assert.Equal("BCA Utama", updated.Name);
        var read = Assert.Single(_fake.Requests);
        Assert.Contains($"user_id=eq.{TestCaller.Id}", Query(read));
        Assert.Contains($"id=eq.{AccountId}", Query(read));
    }

    [Fact]
    public async Task UpdateAccount_FunctionFindsNoRow_ReturnsNullWithoutReading()
    {
        // Arrange
        var command = new UpdateAccountCommand(AccountId, "BCA Utama", "checking", "IDR", true, null, null);
        _mutations.Setup(m => m.UpdateAccountAsync(command, It.IsAny<CancellationToken>())).ReturnsAsync(false);

        // Act
        var updated = await UpdateAccount().Handle(command, CancellationToken.None);

        // Assert
        Assert.Null(updated);
        Assert.Empty(_fake.Requests);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task DeleteAccount_ReturnsWhatTheCheckedFunctionReports(bool found)
    {
        // Arrange
        _mutations.Setup(m => m.DeleteAccountAsync(AccountId, It.IsAny<CancellationToken>())).ReturnsAsync(found);

        // Act
        var deleted = await DeleteAccount().Handle(new DeleteAccountCommand(AccountId), CancellationToken.None);

        // Assert
        Assert.Equal(found, deleted);
        Assert.Empty(_fake.Requests);
    }

    // ── Institutions ──────────────────────────────────────────────────────────

    [Fact]
    public async Task CreateInstitution_Valid_CreatesThroughTheCheckedFunctionAndReadsTheRowBack()
    {
        // Arrange
        var command = new CreateInstitutionCommand("BCA", "bank");
        _mutations.Setup(m => m.CreateInstitutionAsync(command, It.IsAny<CancellationToken>())).ReturnsAsync(InstitutionId);
        _fake.On("GET", "institutions", One(InstitutionRow()));

        // Act
        var saved = await CreateInstitution().Handle(command, CancellationToken.None);

        // Assert
        Assert.Equal(InstitutionId, saved.Id);
        var read = Assert.Single(_fake.Requests);
        Assert.Equal(Bearer, read.Headers["Authorization"]);
        Assert.Contains($"user_id=eq.{TestCaller.Id}", Query(read));
        Assert.Contains($"id=eq.{InstitutionId}", Query(read));
    }

    [Fact]
    public async Task CreateInstitution_UnknownType_ThrowsValidationBeforeAnyWrite()
    {
        // Arrange / Act / Assert
        await Assert.ThrowsAsync<ValidationException>(() =>
            CreateInstitution().Handle(new CreateInstitutionCommand("BCA", "casino"), CancellationToken.None));
        _mutations.Verify(m => m.CreateInstitutionAsync(It.IsAny<CreateInstitutionCommand>(), It.IsAny<CancellationToken>()), Times.Never);
    }

    [Fact]
    public async Task CreateInstitution_RowNotVisibleAfterCreate_ThrowsBackendFailure()
    {
        // Arrange
        var command = new CreateInstitutionCommand("BCA", "bank");
        _mutations.Setup(m => m.CreateInstitutionAsync(command, It.IsAny<CancellationToken>())).ReturnsAsync(InstitutionId);
        _fake.On("GET", "institutions", NoRow, 406);

        // Act
        var failure = await Assert.ThrowsAsync<CashflowMutationException>(() =>
            CreateInstitution().Handle(command, CancellationToken.None));

        // Assert
        Assert.Equal(CashflowMutationFailure.BackendFailure, failure.Failure);
    }

    [Fact]
    public async Task UpdateInstitution_Existing_ReturnsTheStoredRowForTheCaller()
    {
        // Arrange
        var command = new UpdateInstitutionCommand(InstitutionId, "BCA Digital", "bank", "ID", null);
        _mutations.Setup(m => m.UpdateInstitutionAsync(command, It.IsAny<CancellationToken>())).ReturnsAsync(true);
        _fake.On("GET", "institutions", One(InstitutionRow("BCA Digital")));

        // Act
        var updated = await UpdateInstitution().Handle(command, CancellationToken.None);

        // Assert
        Assert.NotNull(updated);
        Assert.Equal("BCA Digital", updated.Name);
        var read = Assert.Single(_fake.Requests);
        Assert.Contains($"user_id=eq.{TestCaller.Id}", Query(read));
        Assert.Contains($"id=eq.{InstitutionId}", Query(read));
    }

    [Fact]
    public async Task UpdateInstitution_FunctionFindsNoRow_ReturnsNullWithoutReading()
    {
        // Arrange
        var command = new UpdateInstitutionCommand(InstitutionId, "BCA", "bank", "ID", null);
        _mutations.Setup(m => m.UpdateInstitutionAsync(command, It.IsAny<CancellationToken>())).ReturnsAsync(false);

        // Act
        var updated = await UpdateInstitution().Handle(command, CancellationToken.None);

        // Assert
        Assert.Null(updated);
        Assert.Empty(_fake.Requests);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task DeleteInstitution_ReturnsWhatTheCheckedFunctionReports(bool found)
    {
        // Arrange
        _mutations.Setup(m => m.DeleteInstitutionAsync(InstitutionId, It.IsAny<CancellationToken>())).ReturnsAsync(found);

        // Act
        var deleted = await DeleteInstitution().Handle(new DeleteInstitutionCommand(InstitutionId), CancellationToken.None);

        // Assert
        Assert.Equal(found, deleted);
        Assert.Empty(_fake.Requests);
    }
}
