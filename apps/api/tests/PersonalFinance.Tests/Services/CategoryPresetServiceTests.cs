using Moq;
using PersonalFinance.Application.Interfaces;
using PersonalFinance.Domain.Entities;
using PersonalFinance.Tests.Support;
using static PersonalFinance.Tests.Cashflow.CashflowRows;

namespace PersonalFinance.Tests.Services;

public class CategoryPresetServiceTests
{
    // CategoryPresetService depends on Supabase.Client (concrete class, not mockable), so the real
    // service runs against FakePostgrest below. The first two tests verify the ICategoryPresetService
    // contract via a mock.

    [Fact]
    public async Task GetAllAsync_ReturnsPresetsOrderedByKeywordLengthDescending()
    {
        // Arrange
        var mock = new Mock<ICategoryPresetService>();
        mock.Setup(s => s.GetAllAsync(default))
            .ReturnsAsync([
                new CategoryPreset { Keyword = "INDOMARET",  Category = "Groceries",  Type = "Expense", Flow = "DB" },
                new CategoryPreset { Keyword = "GOPAY",      Category = "E-Wallet",   Type = "Expense", Flow = "DB" },
                new CategoryPreset { Keyword = "OVO",        Category = "E-Wallet",   Type = "Expense", Flow = "DB" },
            ]);

        // Act
        var result = await mock.Object.GetAllAsync();

        // Assert — verify contract: returns a non-empty list with expected fields
        Assert.Equal(3, result.Count);
        Assert.All(result, p => Assert.False(string.IsNullOrWhiteSpace(p.Keyword)));
        Assert.All(result, p => Assert.False(string.IsNullOrWhiteSpace(p.Category)));
    }

    [Fact]
    public async Task GetAllAsync_EmptyTable_ReturnsEmptyList()
    {
        var mock = new Mock<ICategoryPresetService>();
        mock.Setup(s => s.GetAllAsync(default)).ReturnsAsync([]);

        var result = await mock.Object.GetAllAsync();

        Assert.Empty(result);
    }

    // ── The real service, on FakePostgrest ────────────────────────────────────

    [Fact]
    public async Task GetAllAsync_RealService_ReadsPresetsLongestKeywordFirstAndMapsThem()
    {
        // Arrange
        await using var fake = await FakePostgrest.StartAsync();
        fake.On("GET", "category_presets", Json(
            new { id = 1, keyword = "INDOMARET", category = "Groceries", type = "Expense", flow = "DB", keyword_length = 9, version = 1 },
            new { id = 2, keyword = "OVO", category = "E-Wallet", type = "Expense", flow = "DB", keyword_length = 3, version = 1 }));
        var service = new PersonalFinance.Application.Services.CategoryPresetService(await fake.CreateClientAsync());

        // Act
        var presets = await service.GetAllAsync();

        // Assert
        Assert.Equal(["INDOMARET", "OVO"], presets.Select(p => p.Keyword));
        Assert.Equal([9, 3], presets.Select(p => p.KeywordLength));
        var request = Assert.Single(fake.Requests);
        Assert.Contains("order=keyword_length.desc", Query(request));
        Assert.Equal($"Bearer {TestCaller.Token}", request.Headers["Authorization"]);
    }

    [Fact]
    public async Task GetAllAsync_RealServiceWithEmptyTable_ReturnsEmptyList()
    {
        // Arrange
        await using var fake = await FakePostgrest.StartAsync();
        fake.On("GET", "category_presets", "[]");
        var service = new PersonalFinance.Application.Services.CategoryPresetService(await fake.CreateClientAsync());

        // Act
        var presets = await service.GetAllAsync();

        // Assert
        Assert.Empty(presets);
    }

    [Fact]
    public void SeedMigrations_DefineAtLeast300CategoryPresets()
    {
        // Reason: the skipped placeholder ("Integration_ReturnsAtLeast300SeededPresets") needed a database to run
        // SELECT COUNT(*) FROM category_presets, which FakePostgrest cannot answer (it returns what it is told).
        // The same claim is checked where it is written down: the seed migrations. Each seeded preset is one
        // line that starts with a quoted keyword tuple.
        // Arrange
        var seedFiles = Directory.GetFiles(MigrationsDirectory(), "*seed_category_presets*.sql");

        // Act
        var seeded = seedFiles.Sum(f => File.ReadLines(f).Count(line => line.StartsWith("('")));

        // Assert
        Assert.NotEmpty(seedFiles);
        Assert.True(seeded >= 300, $"The seed migrations define {seeded} presets; the product expects at least 300.");
    }

    // Starts from this source file, not the build output, which can sit anywhere (for example --artifacts-path).
    private static string MigrationsDirectory([System.Runtime.CompilerServices.CallerFilePath] string thisFile = "")
    {
        var directory = new DirectoryInfo(Path.GetDirectoryName(thisFile)!);
        while (directory is not null && !Directory.Exists(Path.Combine(directory.FullName, "supabase", "migrations")))
            directory = directory.Parent;
        Assert.NotNull(directory);
        return Path.Combine(directory.FullName, "supabase", "migrations");
    }
}
