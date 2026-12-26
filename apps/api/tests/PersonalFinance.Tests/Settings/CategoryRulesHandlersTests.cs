using FluentValidation;
using MediatR;
using Microsoft.Extensions.Logging.Abstractions;
using Moq;
using PersonalFinance.Application.Commands;
using PersonalFinance.Application.Dtos;
using PersonalFinance.Application.Interfaces;
using PersonalFinance.Domain.Entities;
using PersonalFinance.Tests.Support;
using static PersonalFinance.Tests.Cashflow.CashflowRows;
using static PersonalFinance.Tests.Settings.FakeCategoryRules;

namespace PersonalFinance.Tests.Settings;

/// <summary>
/// The CategoryRules command handlers and the create validator. Rule writes go through
/// ICashflowMutationService (a checked database function, mocked here), so the handlers send no
/// body of their own; the read-back of the saved row runs on FakePostgrest and must be scoped to the
/// caller and the id the function returned. The fake does not check RLS or SQL.
/// </summary>
public sealed class CategoryRulesHandlersTests : IAsyncLifetime
{
    private const string Bearer = $"Bearer {TestCaller.Token}";

    private FakePostgrest _fake = null!;
    private Supabase.Client _client = null!;
    private readonly Mock<ICashflowMutationService> _mutations = new();
    private readonly Mock<IMediator> _mediator = new();

    public async Task InitializeAsync()
    {
        _fake = await FakePostgrest.StartAsync();
        _client = await _fake.CreateClientAsync();
    }

    public async Task DisposeAsync() => await _fake.DisposeAsync();

    private CreateCategoryRuleCommandHandler Create() => new(_client, _mediator.Object, new CreateCategoryRuleCommandValidator(),
        NullLogger<CreateCategoryRuleCommandHandler>.Instance, new TestCaller(), _mutations.Object);

    private UpdateCategoryRuleCommandHandler Update() => new(_client,
        NullLogger<UpdateCategoryRuleCommandHandler>.Instance, new TestCaller(), _mutations.Object);

    private DeleteCategoryRuleCommandHandler Delete() => new(NullLogger<DeleteCategoryRuleCommandHandler>.Instance, _mutations.Object);

    private DeleteAllCategoryRulesCommandHandler DeleteAll() => new(NullLogger<DeleteAllCategoryRulesCommandHandler>.Instance, _mutations.Object);

    private static CategoryRule Rule(string keyword = "GOFOOD", string type = "Expense", string category = "Food", string? flow = "DB") =>
        new() { Keyword = keyword, Type = type, Category = category, Flow = flow };

    // ── Create ────────────────────────────────────────────────────────────────

    [Fact]
    public async Task Create_NewRule_SendsTheRuleFieldsReadsItBackAndPublishesTheEvent()
    {
        // Arrange
        _mutations.Setup(m => m.CreateRuleAsync(It.IsAny<CategoryRuleDto>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(new CashflowRuleCreateResult(7, Created: true));
        _fake.On("GET", "category_rules", Table(Row(7, "GOFOOD", "Expense", "Food", flow: "DB")));

        // Act
        var saved = await Create().Handle(new CreateCategoryRuleCommand(Rule()), CancellationToken.None);

        // Assert
        Assert.Equal(7, saved.Id);
        _mutations.Verify(m => m.CreateRuleAsync(
            It.Is<CategoryRuleDto>(d => d.Keyword == "GOFOOD" && d.Type == "Expense" && d.Category == "Food" && d.Flow == "DB"),
            It.IsAny<CancellationToken>()), Times.Once);
        var read = Assert.Single(_fake.Requests);
        Assert.Equal(Bearer, read.Headers["Authorization"]);
        Assert.Contains($"user_id=eq.{TestCaller.Id}", Query(read));
        Assert.Contains("id=eq.7", Query(read));
        _mediator.Verify(m => m.Publish(It.Is<CategoryRuleCreatedEvent>(e => e.CategoryRule.Id == 7), It.IsAny<CancellationToken>()), Times.Once);
    }

    [Fact]
    public async Task Create_RuleAlreadyExists_ReturnsTheStoredRuleWithoutPublishing()
    {
        // Arrange: the checked function found the keyword already there (Created is false).
        _mutations.Setup(m => m.CreateRuleAsync(It.IsAny<CategoryRuleDto>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(new CashflowRuleCreateResult(7, Created: false));
        _fake.On("GET", "category_rules", Table(Row(7, "GOFOOD", "Expense", "Food", flow: "DB")));

        // Act
        var saved = await Create().Handle(new CreateCategoryRuleCommand(Rule()), CancellationToken.None);

        // Assert
        Assert.Equal(7, saved.Id);
        _mediator.Verify(m => m.Publish(It.IsAny<CategoryRuleCreatedEvent>(), It.IsAny<CancellationToken>()), Times.Never);
    }

    [Theory]
    [InlineData("", "Expense", "Food")]
    [InlineData("GOFOOD", "", "Food")]
    [InlineData("GOFOOD", "Expense", "")]
    public async Task Create_MissingField_ThrowsValidationBeforeAnyWrite(string keyword, string type, string category)
    {
        // Arrange / Act / Assert
        await Assert.ThrowsAsync<ValidationException>(() =>
            Create().Handle(new CreateCategoryRuleCommand(Rule(keyword, type, category)), CancellationToken.None));
        _mutations.Verify(m => m.CreateRuleAsync(It.IsAny<CategoryRuleDto>(), It.IsAny<CancellationToken>()), Times.Never);
        Assert.Empty(_fake.Requests);
    }

    [Fact]
    public async Task Create_RowNotVisibleAfterCreate_ThrowsBackendFailureAndPublishesNothing()
    {
        // Arrange
        _mutations.Setup(m => m.CreateRuleAsync(It.IsAny<CategoryRuleDto>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(new CashflowRuleCreateResult(7, Created: true));
        _fake.On("GET", "category_rules", Table());

        // Act
        var failure = await Assert.ThrowsAsync<CashflowMutationException>(() =>
            Create().Handle(new CreateCategoryRuleCommand(Rule()), CancellationToken.None));

        // Assert
        Assert.Equal(CashflowMutationFailure.BackendFailure, failure.Failure);
        _mediator.Verify(m => m.Publish(It.IsAny<CategoryRuleCreatedEvent>(), It.IsAny<CancellationToken>()), Times.Never);
    }

    // ── Update ────────────────────────────────────────────────────────────────

    [Fact]
    public async Task Update_Existing_SendsTheRuleToTheCheckedFunctionAndReturnsTheStoredRow()
    {
        // Arrange
        _mutations.Setup(m => m.UpdateRuleAsync(7, It.IsAny<CategoryRuleDto>(), It.IsAny<CancellationToken>())).ReturnsAsync(true);
        _fake.On("GET", "category_rules", Table(Row(7, "GOFOOD", "Expense", "Dining", flow: "DB")));

        // Act
        var updated = await Update().Handle(new UpdateCategoryRuleCommand(7, Rule(category: "Dining")), CancellationToken.None);

        // Assert
        Assert.NotNull(updated);
        Assert.Equal("Dining", updated.Category);
        _mutations.Verify(m => m.UpdateRuleAsync(7,
            It.Is<CategoryRuleDto>(d => d.Keyword == "GOFOOD" && d.Category == "Dining" && d.Flow == "DB"), It.IsAny<CancellationToken>()), Times.Once);
        var read = Assert.Single(_fake.Requests);
        Assert.Contains($"user_id=eq.{TestCaller.Id}", Query(read));
        Assert.Contains("id=eq.7", Query(read));
    }

    [Fact]
    public async Task Update_NoSuchRule_ReturnsNullWithoutReading()
    {
        // Arrange
        _mutations.Setup(m => m.UpdateRuleAsync(It.IsAny<int>(), It.IsAny<CategoryRuleDto>(), It.IsAny<CancellationToken>())).ReturnsAsync(false);

        // Act
        var updated = await Update().Handle(new UpdateCategoryRuleCommand(999, Rule()), CancellationToken.None);

        // Assert
        Assert.Null(updated);
        Assert.Empty(_fake.Requests);
    }

    // ── Delete and delete all ─────────────────────────────────────────────────

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task Delete_ReturnsWhatTheCheckedFunctionReports(bool found)
    {
        // Arrange
        _mutations.Setup(m => m.DeleteRuleAsync(7, It.IsAny<CancellationToken>())).ReturnsAsync(found);

        // Act
        var deleted = await Delete().Handle(new DeleteCategoryRuleCommand(7), CancellationToken.None);

        // Assert
        Assert.Equal(found, deleted);
        Assert.Empty(_fake.Requests);
    }

    [Fact]
    public async Task DeleteAll_ReturnsTheNumberOfRulesTheResetRemoved()
    {
        // Arrange
        _mutations.Setup(m => m.ResetRulesAsync(It.IsAny<CancellationToken>())).ReturnsAsync(106);

        // Act
        var deleted = await DeleteAll().Handle(new DeleteAllCategoryRulesCommand(), CancellationToken.None);

        // Assert
        Assert.Equal(106, deleted);
        Assert.Empty(_fake.Requests);
    }

    // ── CreateCategoryRuleCommandValidator ────────────────────────────────────

    private static readonly CreateCategoryRuleCommandValidator Validator = new();

    [Fact]
    public void Validate_CompleteRule_Passes() =>
        Assert.True(Validator.Validate(new CreateCategoryRuleCommand(Rule())).IsValid);

    [Fact]
    public void Validate_NullRule_FailsOnlyTheNotNullRule()
    {
        // Arrange / Act
        var result = Validator.Validate(new CreateCategoryRuleCommand(null!));

        // Assert
        Assert.False(result.IsValid);
        Assert.Single(result.Errors);
        Assert.Equal("CategoryRule", result.Errors[0].PropertyName);
    }

    [Theory]
    [InlineData("", "Expense", "Food", "Keyword")]
    [InlineData("GOFOOD", "", "Food", "Type")]
    [InlineData("GOFOOD", "Expense", "", "Category")]
    public void Validate_MissingField_FailsOnThatField(string keyword, string type, string category, string field)
    {
        // Arrange / Act
        var result = Validator.Validate(new CreateCategoryRuleCommand(Rule(keyword, type, category)));

        // Assert
        Assert.False(result.IsValid);
        Assert.Contains(result.Errors, e => e.PropertyName == $"CategoryRule.{field}");
    }
}
