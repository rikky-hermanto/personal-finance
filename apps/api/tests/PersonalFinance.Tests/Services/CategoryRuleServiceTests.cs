using Moq;
using Xunit;
using PersonalFinance.Application.Dtos;
using PersonalFinance.Application.Interfaces;
using PersonalFinance.Domain.Entities;
using MediatR;
using PersonalFinance.Application.Commands;
using Microsoft.Extensions.Logging;
using PersonalFinance.Tests.Settings;
using PersonalFinance.Tests.Support;
using Supabase.Postgrest.Exceptions;
using static PersonalFinance.Tests.Cashflow.CashflowRows;
using static PersonalFinance.Tests.Settings.FakeCategoryRules;

namespace PersonalFinance.Tests.Services;

/// <summary>
/// CategoryRuleService. The rule reads run as written against FakePostgrest, through
/// FakeCategoryRules, which applies the filters and ordering the service sends. The methods that only
/// delegate to MediatR run with no client. The fake does not check RLS or SQL.
/// </summary>
public class CategoryRuleServiceTests : IAsyncLifetime
{
    private readonly Mock<IMediator> _mediatorMock;
    private readonly Mock<ILogger<CategoryRuleService>> _loggerMock;
    private readonly Mock<ICategoryPresetService> _presetMock;
    private readonly CategoryRuleService _service;
    private FakePostgrest _fake = null!;
    private Supabase.Client _client = null!;

    public CategoryRuleServiceTests()
    {
        _mediatorMock = new Mock<IMediator>();
        _loggerMock = new Mock<ILogger<CategoryRuleService>>();
        _presetMock = new Mock<ICategoryPresetService>();
        _presetMock.Setup(p => p.GetAllAsync(It.IsAny<CancellationToken>())).ReturnsAsync([]);
        // Supabase.Client is a concrete class, so the tests that only exercise the MediatR-delegating methods pass null.
        // The tests that read rules use Service(), which is wired to FakePostgrest.
        _service = new CategoryRuleService(null!, _mediatorMock.Object, _loggerMock.Object, _presetMock.Object, Mock.Of<ICurrentUser>());
    }

    public async Task InitializeAsync()
    {
        _fake = await FakePostgrest.StartAsync();
        _client = await _fake.CreateClientAsync();
    }

    public async Task DisposeAsync() => await _fake.DisposeAsync();

    private CategoryRuleService Service() =>
        new(_client, _mediatorMock.Object, _loggerMock.Object, _presetMock.Object, new TestCaller());

    private static object HistoryRow(string? description, string? remarks, string flow, string category) =>
        new { description, remarks, flow, category };

    // ── CategorizeAsync ───────────────────────────────────────────────────────

    [Fact]
    public async Task CategorizeAsync_WithMatchingRule_ReturnsCorrectCategory()
    {
        // Arrange
        _fake.On("GET", "category_rules", Table(Row(1, "GROCERY", "Expense", "Food")));

        // Act
        var result = await Service().CategorizeAsync("GROCERY STORE PURCHASE", "Expense");

        // Assert
        Assert.Equal("Food", result);
        var query = Query(Assert.Single(_fake.Requests));
        Assert.Contains($"user_id=eq.{TestCaller.Id}", query);
        Assert.Contains("type=ilike.Expense", query);
        Assert.Contains("order=keyword_length.desc", query);
    }

    [Fact]
    public async Task CategorizeAsync_WithCaseInsensitiveMatch_ReturnsCorrectCategory()
    {
        // Arrange: stored in lower case, asked in upper case, with the type in a different case too.
        _fake.On("GET", "category_rules", Table(Row(1, "grocery", "Expense", "Food")));

        // Act
        var result = await Service().CategorizeAsync("GROCERY STORE", "EXPENSE");

        // Assert
        Assert.Equal("Food", result);
    }

    [Fact]
    public async Task CategorizeAsync_WithMultipleMatches_ReturnsLongestKeywordMatch()
    {
        // Arrange: both keywords occur in the description; "GROCERY STORE" (13 characters) beats "STORE" (5).
        _fake.On("GET", "category_rules", Table(
            Row(2, "STORE", "Expense", "Shopping"),
            Row(1, "GROCERY STORE", "Expense", "Food")));

        // Act
        var result = await Service().CategorizeAsync("GROCERY STORE PURCHASE", "Expense");

        // Assert
        Assert.Equal("Food", result);
    }

    [Fact]
    public async Task CategorizeAsync_WithNoMatch_ReturnsUntrackedCategory()
    {
        // Arrange
        _fake.On("GET", "category_rules", Table(Row(1, "GROCERY", "Expense", "Food")));

        // Act
        var result = await Service().CategorizeAsync("RESTAURANT BILL", "Expense");

        // Assert
        Assert.Equal("Untracked Category", result);
    }

    [Fact]
    public async Task CategorizeAsync_WithDifferentType_ReturnsUntrackedCategory()
    {
        // Arrange: the only SALARY rule is an Income rule, and the question is about an Expense.
        _fake.On("GET", "category_rules", Table(Row(1, "SALARY", "Income", "Salary")));

        // Act
        var result = await Service().CategorizeAsync("SALARY PAYMENT", "Expense");

        // Assert
        Assert.Equal("Untracked Category", result);
    }

    [Fact]
    public async Task CategorizeAsync_DatabaseError_ThrowsPostgrestException()
    {
        // Arrange
        _fake.On("GET", "category_rules", ServerError, 500);

        // Act / Assert
        await Assert.ThrowsAsync<PostgrestException>(() => Service().CategorizeAsync("GROCERY", "Expense"));
    }

    // ── GetAllAsync / GetByIdAsync ────────────────────────────────────────────

    [Fact]
    public async Task GetAllAsync_ReturnsAllRulesOrderedByKeywordLength()
    {
        // Arrange
        _fake.On("GET", "category_rules", Table(
            Row(2, "STORE", "Expense", "Shopping"),
            Row(3, "SALARY", "Income", "Salary", flow: "CR"),
            Row(1, "GROCERY STORE", "Expense", "Food")));

        // Act
        var result = await Service().GetAllAsync();

        // Assert
        Assert.NotNull(result);
        Assert.Equal(["GROCERY STORE", "SALARY", "STORE"], result.Select(r => r.Keyword));
        Assert.Equal([13, 6, 5], result.Select(r => r.KeywordLength));
        Assert.Equal("CR", result[1].Flow);
        var query = Query(Assert.Single(_fake.Requests));
        Assert.Contains($"user_id=eq.{TestCaller.Id}", query);
        Assert.Contains("order=keyword_length.desc", query);
    }

    [Fact]
    public async Task GetAllAsync_AnotherOwnersRulesAreNotReturned()
    {
        // Arrange
        var stranger = Guid.Parse("99999999-9999-9999-9999-999999999999");
        _fake.On("GET", "category_rules", Table(
            Row(1, "GROCERY", "Expense", "Food"),
            Row(2, "SECRET", "Expense", "Other", owner: stranger)));

        // Act
        var result = await Service().GetAllAsync();

        // Assert
        Assert.Equal("GROCERY", Assert.Single(result).Keyword);
    }

    [Fact]
    public async Task GetByIdAsync_WithExistingId_ReturnsRule()
    {
        // Arrange
        _fake.On("GET", "category_rules", Table(Row(1, "GROCERY", "Expense", "Food")));

        // Act
        var result = await Service().GetByIdAsync(1);

        // Assert
        // Reason: the skipped placeholder asserted Null for an existing id, which contradicts its own name
        // ("ReturnsRule"); with the rule present, the lookup must return it.
        Assert.NotNull(result);
        Assert.Equal("GROCERY", result.Keyword);
        var query = Query(Assert.Single(_fake.Requests));
        Assert.Contains("id=eq.1", query);
        Assert.Contains($"user_id=eq.{TestCaller.Id}", query);
    }

    [Fact]
    public async Task GetByIdAsync_WithNonExistingId_ReturnsNull()
    {
        // Arrange
        _fake.On("GET", "category_rules", Table(Row(1, "GROCERY", "Expense", "Food")));

        // Act
        var result = await Service().GetByIdAsync(999);

        // Assert
        Assert.Null(result);
    }

    // ── MediatR-delegating methods (no client) ────────────────────────────────

    [Fact]
    public async Task AddAsync_CallsMediatorAndReturnsDto()
    {
        // Arrange
        var inputDto = new CategoryRuleDto
        {
            Keyword = "TEST",
            Type = "Expense",
            Category = "Test Category",
            KeywordLength = 4
        };

        var createdEntity = new CategoryRule
        {
            Id = 1,
            Keyword = "TEST",
            Type = "Expense",
            Category = "Test Category"
        };

        _mediatorMock.Setup(m => m.Send(It.IsAny<CreateCategoryRuleCommand>(), default))
                   .ReturnsAsync(createdEntity);

        // Act
        var result = await _service.AddAsync(inputDto);

        // Assert
        Assert.Equal(1, result.Id);
        Assert.Equal("TEST", result.Keyword);
        _mediatorMock.Verify(m => m.Send(It.IsAny<CreateCategoryRuleCommand>(), default), Times.Once);
    }

    [Fact]
    public async Task UpdateAsync_WithExistingRule_CallsMediatorAndReturnsDto()
    {
        // Arrange
        var inputDto = new CategoryRuleDto
        {
            Id = 1,
            Keyword = "UPDATED",
            Type = "Expense",
            Category = "Updated Category",
            KeywordLength = 7
        };

        var updatedEntity = new CategoryRule
        {
            Id = 1,
            Keyword = "UPDATED",
            Type = "Expense",
            Category = "Updated Category"
        };

        _mediatorMock.Setup(m => m.Send(It.IsAny<UpdateCategoryRuleCommand>(), default))
                   .ReturnsAsync(updatedEntity);

        // Act
        var result = await _service.UpdateAsync(1, inputDto);

        // Assert
        Assert.NotNull(result);
        Assert.Equal("UPDATED", result.Keyword);
        _mediatorMock.Verify(m => m.Send(It.IsAny<UpdateCategoryRuleCommand>(), default), Times.Once);
    }

    [Fact]
    public async Task UpdateAsync_WithNonExistingRule_ReturnsNull()
    {
        // Arrange
        var inputDto = new CategoryRuleDto
        {
            Id = 999,
            Keyword = "TEST",
            Type = "Expense",
            Category = "Test Category",
            KeywordLength = 4
        };

        _mediatorMock.Setup(m => m.Send(It.IsAny<UpdateCategoryRuleCommand>(), default))
                   .ReturnsAsync((CategoryRule?)null);

        // Act
        var result = await _service.UpdateAsync(999, inputDto);

        // Assert
        Assert.Null(result);
        _mediatorMock.Verify(m => m.Send(It.IsAny<UpdateCategoryRuleCommand>(), default), Times.Once);
    }

    [Fact]
    public async Task DeleteAsync_CallsMediatorAndReturnsResult()
    {
        // Arrange
        _mediatorMock.Setup(m => m.Send(It.IsAny<DeleteCategoryRuleCommand>(), default))
                   .ReturnsAsync(true);

        // Act
        var result = await _service.DeleteAsync(1);

        // Assert
        Assert.True(result);
        _mediatorMock.Verify(m => m.Send(It.IsAny<DeleteCategoryRuleCommand>(), default), Times.Once);
    }

    [Fact]
    public async Task DeleteAllAsync_SendsTheResetCommandAndReturnsTrue()
    {
        // Arrange
        _mediatorMock.Setup(m => m.Send(It.IsAny<DeleteAllCategoryRulesCommand>(), default)).ReturnsAsync(106);

        // Act
        var result = await _service.DeleteAllAsync();

        // Assert
        Assert.True(result);
        _mediatorMock.Verify(m => m.Send(It.IsAny<DeleteAllCategoryRulesCommand>(), default), Times.Once);
    }

    // ── CategorizeBatchAsync ──────────────────────────────────────────────────

    [Fact]
    public async Task CategorizeBatchAsync_WhenSourceCategoryIsSet_PreservesIt()
    {
        // Arrange — all transactions have explicit categories; Supabase should never be called
        var transactions = new List<TransactionDto>
        {
            new() { Description = "Kopi Kenangan", Type = "Expense", Category = "Food & Drinks" },
            new() { Description = "Gaji Bulan Ini", Type = "Income",  Category = "Salary" },
        };

        // Act — Supabase client is null; if the guard fails it will throw NullReferenceException
        var result = await _service.CategorizeBatchAsync(transactions);

        // Assert
        Assert.Equal("Food & Drinks", result[0].Category);
        Assert.Equal("Salary",        result[1].Category);
    }

    [Fact]
    public async Task CategorizeBatchAsync_WhenCategoryIsUncategorized_StillNeedsCategorization()
    {
        // Arrange — "Uncategorized" is the default placeholder; it should NOT be preserved
        var transactions = new List<TransactionDto>
        {
            new() { Description = "Some Merchant", Type = "Expense", Category = "Uncategorized" },
        };

        // Act — Supabase is null so the call will throw, confirming we DID attempt categorization
        // (i.e., the guard correctly let this row through)
        var ex = await Record.ExceptionAsync(() => _service.CategorizeBatchAsync(transactions));
        Assert.NotNull(ex);
    }

    private static TransactionDto Uncategorized(string description, string type = "Expense", string flow = "DB", string? remarks = null) =>
        new() { Description = description, Remarks = remarks ?? "", Type = type, Flow = flow, Category = "Uncategorized" };

    private void StubHistory(params object[] rows) => _fake.On("GET", "transactions", Json(rows));

    [Fact]
    public async Task CategorizeBatchAsync_FiveRows_LoadsHistoryRulesAndPresetsOncePerBatch()
    {
        // Arrange: PERF-01. Rules are read once for the batch, not once per row.
        StubHistory();
        _fake.On("GET", "category_rules", Table(Row(1, "GOFOOD", "Expense", "Food")));
        var rows = new[] { "GOFOOD A", "GOFOOD B", "GOFOOD C", "GOFOOD D", "UNKNOWN E" }.Select(d => Uncategorized(d)).ToList();

        // Act
        await Service().CategorizeBatchAsync(rows);

        // Assert
        Assert.Single(_fake.RequestsTo("GET", "category_rules"));
        Assert.Single(_fake.RequestsTo("GET", "transactions"));
        _presetMock.Verify(p => p.GetAllAsync(It.IsAny<CancellationToken>()), Times.Once);
        Assert.Equal(["Food", "Food", "Food", "Food", "Uncategorized"], rows.Select(r => r.Category));
        var ruleQuery = Query(_fake.RequestsTo("GET", "category_rules").Single());
        Assert.Contains($"user_id=eq.{TestCaller.Id}", ruleQuery);
        Assert.Contains("order=keyword_length.desc", ruleQuery);
    }

    [Fact]
    public async Task CategorizeBatchAsync_SameDescriptionSeenBefore_ReusesItsCategoryIgnoringCaseAndSpacing()
    {
        // Arrange: layer 0, the history cache. Whitespace runs collapse and case is ignored on both sides.
        StubHistory(HistoryRow("Kopi   Kenangan", null, "DB", "Food & Drinks"));
        var rows = new List<TransactionDto> { Uncategorized("KOPI KENANGAN", flow: "db") };

        // Act
        await Service().CategorizeBatchAsync(rows);

        // Assert: resolved from history, so the rules and presets are never loaded.
        Assert.Equal("Food & Drinks", rows[0].Category);
        Assert.Empty(_fake.RequestsTo("GET", "category_rules"));
        _presetMock.Verify(p => p.GetAllAsync(It.IsAny<CancellationToken>()), Times.Never);
    }

    [Fact]
    public async Task CategorizeBatchAsync_SameRemarksSeenBefore_ReusesItsCategory()
    {
        // Arrange: layer 1, the bank's own text, when the description is new.
        StubHistory(HistoryRow("Old name", "TRSF E-BANKING DB 0612/FTSCY/WS95031 BUDI", "DB", "Transfer"));
        var rows = new List<TransactionDto> { Uncategorized("Some new name", remarks: "TRSF E-BANKING DB 0612/FTSCY/WS95031 BUDI") };

        // Act
        await Service().CategorizeBatchAsync(rows);

        // Assert
        Assert.Equal("Transfer", rows[0].Category);
    }

    [Fact]
    public async Task CategorizeBatchAsync_HistoryWithTheOtherFlow_DoesNotMatch()
    {
        // Arrange: "Gaji" was a credit (CR) before; this row is a debit (DB), so the history must not apply.
        StubHistory(HistoryRow("Gaji", null, "CR", "Salary"));
        _fake.On("GET", "category_rules", Table());
        var rows = new List<TransactionDto> { Uncategorized("Gaji", flow: "DB") };

        // Act
        await Service().CategorizeBatchAsync(rows);

        // Assert
        Assert.Equal("Uncategorized", rows[0].Category);
    }

    [Fact]
    public async Task CategorizeBatchAsync_HistoryRowsStillUncategorized_AreNotUsedAsAnAnswer()
    {
        // Arrange
        StubHistory(HistoryRow("Warung Bu Ani", null, "DB", "Uncategorized"));
        _fake.On("GET", "category_rules", Table());
        var rows = new List<TransactionDto> { Uncategorized("Warung Bu Ani") };

        // Act
        await Service().CategorizeBatchAsync(rows);

        // Assert
        Assert.Equal("Uncategorized", rows[0].Category);
    }

    [Fact]
    public async Task CategorizeBatchAsync_FlowSpecificRule_BeatsFlowAgnosticRuleOfTheSameKeyword()
    {
        // Arrange
        StubHistory();
        _fake.On("GET", "category_rules", Table(
            Row(1, "GOFOOD", "Expense", "Food"),
            Row(2, "GOFOOD", "Expense", "Dining", flow: "DB")));
        var rows = new List<TransactionDto> { Uncategorized("GOFOOD ORDER 123", flow: "DB") };

        // Act
        await Service().CategorizeBatchAsync(rows);

        // Assert
        Assert.Equal("Dining", rows[0].Category);
    }

    [Fact]
    public async Task CategorizeBatchAsync_RuleKeywordInRemarks_Matches()
    {
        // Arrange
        StubHistory();
        _fake.On("GET", "category_rules", Table(Row(1, "TOKOPEDIA", "Expense", "Shopping")));
        var rows = new List<TransactionDto> { Uncategorized("QR PAYMENT 0042", remarks: "Tokopedia  Order 8812") };

        // Act
        await Service().CategorizeBatchAsync(rows);

        // Assert
        Assert.Equal("Shopping", rows[0].Category);
    }

    [Fact]
    public async Task CategorizeBatchAsync_AssetTransferRule_OverridesTheRowsTypeToo()
    {
        // Arrange: an "Asset Transfer" rule applies to a row of any other type and changes its type.
        StubHistory();
        _fake.On("GET", "category_rules", Table(Row(1, "TABUNGAN", "Asset Transfer", "Savings Transfer")));
        var rows = new List<TransactionDto> { Uncategorized("SETOR TABUNGAN BERJANGKA") };

        // Act
        await Service().CategorizeBatchAsync(rows);

        // Assert
        Assert.Equal("Savings Transfer", rows[0].Category);
        Assert.Equal("Asset Transfer", rows[0].Type);
    }

    [Fact]
    public async Task CategorizeBatchAsync_RuleOfAnotherType_DoesNotApply()
    {
        // Arrange
        StubHistory();
        _fake.On("GET", "category_rules", Table(Row(1, "GAJI", "Income", "Salary")));
        var rows = new List<TransactionDto> { Uncategorized("GAJI BULAN INI", type: "Expense") };

        // Act
        await Service().CategorizeBatchAsync(rows);

        // Assert
        Assert.Equal("Uncategorized", rows[0].Category);
        Assert.Equal("Expense", rows[0].Type);
    }

    [Fact]
    public async Task CategorizeBatchAsync_NoUserRule_FallsBackToTheSharedPreset()
    {
        // Arrange: layer 2b.
        StubHistory();
        _fake.On("GET", "category_rules", Table());
        _presetMock.Setup(p => p.GetAllAsync(It.IsAny<CancellationToken>())).ReturnsAsync(
        [
            new CategoryPreset { Keyword = "INDOMARET", Category = "Groceries", Type = "Expense", Flow = "DB" },
            new CategoryPreset { Keyword = "GAJI", Category = "Salary", Type = "Income", Flow = "CR" },
        ]);
        var rows = new List<TransactionDto>
        {
            Uncategorized("INDOMARET CIPETE"),
            Uncategorized("GAJI BULAN INI", type: "Expense"),
        };

        // Act
        await Service().CategorizeBatchAsync(rows);

        // Assert: the Income preset does not apply to an Expense row.
        Assert.Equal("Groceries", rows[0].Category);
        Assert.Equal("Uncategorized", rows[1].Category);
    }

    [Fact]
    public async Task CategorizeBatchAsync_UserRuleAndPresetBothMatch_UserRuleWins()
    {
        // Arrange
        StubHistory();
        _fake.On("GET", "category_rules", Table(Row(1, "GOFOOD", "Expense", "My Food")));
        _presetMock.Setup(p => p.GetAllAsync(It.IsAny<CancellationToken>())).ReturnsAsync(
            [new CategoryPreset { Keyword = "GOFOOD", Category = "Food Delivery", Type = "Expense", Flow = "DB" }]);
        var rows = new List<TransactionDto> { Uncategorized("GOFOOD ORDER") };

        // Act
        await Service().CategorizeBatchAsync(rows);

        // Assert
        Assert.Equal("My Food", rows[0].Category);
    }

    [Fact]
    public async Task CategorizeBatchAsync_PresetOfAnotherFlow_IsOnlyUsedWhenTheRowHasNoBetterOne()
    {
        // Arrange: the flow-specific preset (DB) must come before the flow-agnostic one.
        StubHistory();
        _fake.On("GET", "category_rules", Table());
        _presetMock.Setup(p => p.GetAllAsync(It.IsAny<CancellationToken>())).ReturnsAsync(
        [
            new CategoryPreset { Keyword = "GRAB", Category = "Generic Transport", Type = "Expense", Flow = null },
            new CategoryPreset { Keyword = "GRAB", Category = "Ride Hailing", Type = "Expense", Flow = "DB" },
        ]);
        var rows = new List<TransactionDto> { Uncategorized("GRAB TRIP 9921") };

        // Act
        await Service().CategorizeBatchAsync(rows);

        // Assert
        Assert.Equal("Ride Hailing", rows[0].Category);
    }

    [Fact]
    public async Task CategorizeBatchAsync_MixedBatch_KeepsSourceCategoriesAndFillsTheRest()
    {
        // Arrange
        StubHistory();
        _fake.On("GET", "category_rules", Table(Row(1, "GOFOOD", "Expense", "Food")));
        var rows = new List<TransactionDto>
        {
            new() { Description = "Gaji", Type = "Income", Flow = "CR", Category = "Salary" },
            Uncategorized("GOFOOD ORDER"),
            new() { Description = "Blank category", Type = "Expense", Flow = "DB", Category = "" },
        };

        // Act
        await Service().CategorizeBatchAsync(rows);

        // Assert
        Assert.Equal("Salary", rows[0].Category);
        Assert.Equal("Food", rows[1].Category);
        Assert.Equal("", rows[2].Category);
    }

    // ── EnsureCategoryRulesAsync ──────────────────────────────────────────────

    [Fact]
    public async Task EnsureCategoryRulesAsync_AddsOnlyTheRulesThatDoNotExistYet()
    {
        // Arrange: GOFOOD exists (compared ignoring case); KOPI is new; a row with no category is skipped.
        _fake.On("GET", "category_rules", Table(Row(1, "GOFOOD", "Expense", "Food")));
        _mediatorMock.Setup(m => m.Send(It.IsAny<CreateCategoryRuleCommand>(), default))
            .ReturnsAsync(new CategoryRule { Id = 2, Keyword = "KOPI", Type = "Expense", Category = "Coffee" });
        var transactions = new List<TransactionDto>
        {
            new() { Category = "Food", CategoryRuleDto = new CategoryRuleDto { Keyword = "gofood", Type = "Expense", Category = "Food" } },
            new() { Category = "Coffee", CategoryRuleDto = new CategoryRuleDto { Keyword = "KOPI", Type = "Expense", Category = "Coffee" } },
            new() { Category = "", CategoryRuleDto = new CategoryRuleDto { Keyword = "SKIPPED", Type = "Expense", Category = "x" } },
            new() { Category = "Other", CategoryRuleDto = null },
        };

        // Act
        await Service().EnsureCategoryRulesAsync(transactions);

        // Assert
        _mediatorMock.Verify(m => m.Send(It.Is<CreateCategoryRuleCommand>(c => c.CategoryRule.Keyword == "KOPI"), default), Times.Once);
        _mediatorMock.Verify(m => m.Send(It.IsAny<CreateCategoryRuleCommand>(), default), Times.Once);
    }

    [Fact]
    public async Task EnsureCategoryRulesAsync_TwoRowsWithTheSameNewKeyword_AddsItOnce()
    {
        // Arrange
        _fake.On("GET", "category_rules", Table());
        _mediatorMock.Setup(m => m.Send(It.IsAny<CreateCategoryRuleCommand>(), default))
            .ReturnsAsync(new CategoryRule { Id = 5, Keyword = "KOPI", Type = "Expense", Category = "Coffee" });
        var transactions = new List<TransactionDto>
        {
            new() { Category = "Coffee", CategoryRuleDto = new CategoryRuleDto { Keyword = "KOPI", Type = "Expense", Category = "Coffee" } },
            new() { Category = "Coffee", CategoryRuleDto = new CategoryRuleDto { Keyword = "kopi", Type = "Expense", Category = "Coffee" } },
        };

        // Act
        await Service().EnsureCategoryRulesAsync(transactions);

        // Assert
        _mediatorMock.Verify(m => m.Send(It.IsAny<CreateCategoryRuleCommand>(), default), Times.Once);
    }
}
