using System.Text;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Moq;
using PersonalFinance.Api.Controllers;
using PersonalFinance.Application.Dtos;
using PersonalFinance.Application.Interfaces;

namespace PersonalFinance.Tests.Settings;

/// <summary>
/// CategoryRulesController: one test per action, with a mocked ICategoryRuleService, plus the CSV
/// export and import paths. A rule that is not found comes back as null or false and maps to 404.
/// </summary>
public sealed class CategoryRulesControllerTests
{
    private readonly Mock<ICategoryRuleService> _rules = new();

    private CategoryRulesController Controller() => new(_rules.Object)
    {
        ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext() },
    };

    private static CategoryRuleDto Dto(int id = 1, string keyword = "GOFOOD", string type = "Expense", string category = "Food", string? flow = "DB") =>
        new() { Id = id, Keyword = keyword, Type = type, Category = category, KeywordLength = keyword.Length, Flow = flow };

    private static T Ok<T>(IActionResult result) => Assert.IsAssignableFrom<T>(Assert.IsType<OkObjectResult>(result).Value);

    private static IFormFile Csv(string content, string name = "rules.csv")
    {
        var bytes = Encoding.UTF8.GetBytes(content);
        return new FormFile(new MemoryStream(bytes), 0, bytes.Length, "file", name);
    }

    // ── CRUD ──────────────────────────────────────────────────────────────────

    [Fact]
    public async Task GetAll_ReturnsEveryRuleWithItsFlowAndKeywordLength()
    {
        // Arrange
        _rules.Setup(r => r.GetAllAsync()).ReturnsAsync([Dto(1, "GROCERY STORE"), Dto(2, "STORE", flow: null)]);

        // Act
        var dtos = Ok<List<CategoryRuleDto>>(await Controller().GetAll());

        // Assert
        Assert.Equal(["GROCERY STORE", "STORE"], dtos.Select(d => d.Keyword));
        Assert.Equal([13, 5], dtos.Select(d => d.KeywordLength));
        Assert.Equal(["DB", null], dtos.Select(d => d.Flow));
    }

    [Fact]
    public async Task Add_SendsTheRuleToTheServiceAndReturnsTheCreatedOne()
    {
        // Arrange
        _rules.Setup(r => r.AddAsync(It.Is<CategoryRuleDto>(d => d.Keyword == "GOFOOD"))).ReturnsAsync(Dto(7));

        // Act
        var dto = Ok<CategoryRuleDto>(await Controller().Add(Dto(0)));

        // Assert
        Assert.Equal(7, dto.Id);
        Assert.Equal("Food", dto.Category);
    }

    [Fact]
    public async Task Update_Found_ReturnsTheUpdatedRule()
    {
        // Arrange
        _rules.Setup(r => r.UpdateAsync(7, It.IsAny<CategoryRuleDto>())).ReturnsAsync(Dto(7, category: "Dining"));

        // Act
        var dto = Ok<CategoryRuleDto>(await Controller().Update(7, Dto(7, category: "Dining")));

        // Assert
        Assert.Equal("Dining", dto.Category);
    }

    [Fact]
    public async Task Update_NotFound_Returns404()
    {
        // Arrange
        _rules.Setup(r => r.UpdateAsync(It.IsAny<int>(), It.IsAny<CategoryRuleDto>())).ReturnsAsync((CategoryRuleDto?)null);

        // Act
        var result = await Controller().Update(999, Dto(999));

        // Assert
        Assert.IsType<NotFoundResult>(result);
    }

    [Theory]
    [InlineData(true, typeof(OkResult))]
    [InlineData(false, typeof(NotFoundResult))]
    public async Task Delete_MapsTheServiceResult(bool deleted, Type expected)
    {
        // Arrange
        _rules.Setup(r => r.DeleteAsync(7)).ReturnsAsync(deleted);

        // Act
        var result = await Controller().Delete(7);

        // Assert
        Assert.IsType(expected, result);
    }

    [Fact]
    public async Task ResetAllRules_DeletesEveryRuleAndSaysSo()
    {
        // Arrange
        _rules.Setup(r => r.DeleteAllAsync()).ReturnsAsync(true);

        // Act
        var body = Ok<object>(await Controller().ResetAllRules());

        // Assert
        _rules.Verify(r => r.DeleteAllAsync(), Times.Once);
        Assert.Equal("All rules deleted successfully", body.GetType().GetProperty("message")!.GetValue(body));
    }

    // ── CSV export ────────────────────────────────────────────────────────────

    [Fact]
    public async Task ExportCsv_WritesAHeaderAndOneLinePerRule()
    {
        // Arrange
        _rules.Setup(r => r.GetAllAsync()).ReturnsAsync([Dto(1, "GOFOOD"), Dto(2, "TOKO, BARU", "Expense", "Shopping")]);

        // Act
        var result = Assert.IsType<FileStreamResult>(await Controller().ExportCsv());

        // Assert
        Assert.Equal("text/csv", result.ContentType);
        Assert.Matches(@"^category-rules-\d{4}-\d{2}-\d{2}\.csv$", result.FileDownloadName);
        var lines = new StreamReader(result.FileStream).ReadToEnd().Split('\n', StringSplitOptions.RemoveEmptyEntries).Select(l => l.TrimEnd('\r')).ToList();
        // A keyword with a comma is quoted, so it stays one field.
        Assert.Equal(["Keyword,Type,Category", "GOFOOD,Expense,Food", "\"TOKO, BARU\",Expense,Shopping"], lines);
    }

    [Fact]
    public async Task ExportCsv_NoRules_WritesOnlyTheHeader()
    {
        // Arrange
        _rules.Setup(r => r.GetAllAsync()).ReturnsAsync([]);

        // Act
        var result = Assert.IsType<FileStreamResult>(await Controller().ExportCsv());

        // Assert
        Assert.Equal("Keyword,Type,Category", new StreamReader(result.FileStream).ReadToEnd().Trim());
    }

    // ── CSV import ────────────────────────────────────────────────────────────

    [Fact]
    public async Task ImportCsv_CommaFile_AddsEachCompleteRowAndSkipsIncompleteOnes()
    {
        // Arrange: three rows; the third has no category, so it is skipped.
        var csv = "Keyword,Type,Category\nGOFOOD,Expense,Food\nGAJI,Income,Salary\nORPHAN,Expense,\n";
        _rules.Setup(r => r.AddAsync(It.IsAny<CategoryRuleDto>())).ReturnsAsync(Dto(1));

        // Act
        var body = Ok<object>(await Controller().ImportCsv(Csv(csv)));

        // Assert
        Assert.Equal(2, body.GetType().GetProperty("added")!.GetValue(body));
        _rules.Verify(r => r.AddAsync(It.Is<CategoryRuleDto>(d => d.Keyword == "GOFOOD" && d.Type == "Expense" && d.Category == "Food")), Times.Once);
        _rules.Verify(r => r.AddAsync(It.Is<CategoryRuleDto>(d => d.Keyword == "GAJI" && d.Type == "Income" && d.Category == "Salary")), Times.Once);
        _rules.Verify(r => r.AddAsync(It.Is<CategoryRuleDto>(d => d.Keyword == "ORPHAN")), Times.Never);
    }

    [Theory]
    [InlineData(";")]
    [InlineData("\t")]
    public async Task ImportCsv_SemicolonOrTabFile_DetectsTheDelimiter(string delimiter)
    {
        // Arrange
        var csv = string.Join(delimiter, "Keyword", "Type", "Category") + "\n" + string.Join(delimiter, "GOFOOD", "Expense", "Food") + "\n";
        _rules.Setup(r => r.AddAsync(It.IsAny<CategoryRuleDto>())).ReturnsAsync(Dto(1));

        // Act
        var body = Ok<object>(await Controller().ImportCsv(Csv(csv)));

        // Assert
        Assert.Equal(1, body.GetType().GetProperty("added")!.GetValue(body));
        _rules.Verify(r => r.AddAsync(It.Is<CategoryRuleDto>(d => d.Keyword == "GOFOOD" && d.Category == "Food")), Times.Once);
    }

    [Fact]
    public async Task ImportCsv_HeaderOnly_AddsNothing()
    {
        // Arrange / Act
        var body = Ok<object>(await Controller().ImportCsv(Csv("Keyword,Type,Category\n")));

        // Assert
        Assert.Equal(0, body.GetType().GetProperty("added")!.GetValue(body));
        _rules.Verify(r => r.AddAsync(It.IsAny<CategoryRuleDto>()), Times.Never);
    }

    [Fact]
    public async Task ImportCsv_EmptyFile_ReturnsBadRequest()
    {
        // Arrange / Act
        var result = await Controller().ImportCsv(Csv(""));

        // Assert
        Assert.IsType<BadRequestObjectResult>(result);
        _rules.Verify(r => r.AddAsync(It.IsAny<CategoryRuleDto>()), Times.Never);
    }

    [Fact]
    public async Task ImportCsv_NoFile_ReturnsBadRequest()
    {
        // Arrange / Act
        var result = await Controller().ImportCsv(null!);

        // Assert
        Assert.IsType<BadRequestObjectResult>(result);
    }
}
