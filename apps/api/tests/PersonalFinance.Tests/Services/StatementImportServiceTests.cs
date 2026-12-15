using Microsoft.Extensions.Logging.Abstractions;
using Moq;
using PersonalFinance.Application.Dtos;
using PersonalFinance.Application.Interfaces;

namespace PersonalFinance.Tests.Services;

/// <summary>
/// StatementImportService picks the parser for a bank code and hands it the stream, password and
/// date format unchanged. An unknown bank is a NotSupportedException (ERR-03).
/// </summary>
public class StatementImportServiceTests
{
    private static List<TransactionDto> Rows() =>
        [new() { Description = "GOFOOD", AmountIdr = 85_000.50m, Flow = "DB" }];

    private static (StatementImportService Service, Mock<IBankStatementParser> Bca, Mock<IBankStatementParser> NeoBank) Build()
    {
        var bca = new Mock<IBankStatementParser>();
        var neo = new Mock<IBankStatementParser>();
        var service = new StatementImportService(
            new Dictionary<string, IBankStatementParser> { ["BCA"] = bca.Object, ["NeoBank"] = neo.Object },
            NullLogger<StatementImportService>.Instance);
        return (service, bca, neo);
    }

    [Fact]
    public async Task ImportAsync_KnownBank_PassesStreamPasswordAndDateFormatToItsParser()
    {
        // Arrange
        var (service, bca, neo) = Build();
        using var stream = new MemoryStream([1, 2, 3]);
        bca.Setup(p => p.ParseAsync(stream, "secret", "dd/MM/yyyy")).ReturnsAsync(Rows());

        // Act
        var result = await service.ImportAsync(stream, "BCA", "secret", "dd/MM/yyyy");

        // Assert
        Assert.Equal(85_000.50m, Assert.Single(result).AmountIdr);
        bca.Verify(p => p.ParseAsync(stream, "secret", "dd/MM/yyyy"), Times.Once);
        neo.VerifyNoOtherCalls();
    }

    [Theory]
    [InlineData("bca")]
    [InlineData("Bca")]
    [InlineData("BCA")]
    public async Task ImportAsync_BankCodeInAnyCase_FindsTheSameParser(string code)
    {
        // Arrange
        var (service, bca, _) = Build();
        bca.Setup(p => p.ParseAsync(It.IsAny<Stream>(), null, null)).ReturnsAsync(Rows());

        // Act
        var result = await service.ImportAsync(new MemoryStream(), code);

        // Assert
        Assert.Single(result);
    }

    [Fact]
    public async Task ImportAsync_UnknownBank_ThrowsNotSupportedAndCallsNoParser()
    {
        // Arrange
        var (service, bca, neo) = Build();

        // Act
        var failure = await Assert.ThrowsAsync<NotSupportedException>(() => service.ImportAsync(new MemoryStream(), "Mandiri"));

        // Assert
        Assert.Equal("Bank 'Mandiri' is not supported.", failure.Message);
        bca.VerifyNoOtherCalls();
        neo.VerifyNoOtherCalls();
    }

    [Fact]
    public async Task ImportAsync_ParserThrows_PropagatesTheException()
    {
        // Arrange
        var (service, bca, _) = Build();
        bca.Setup(p => p.ParseAsync(It.IsAny<Stream>(), null, null)).ThrowsAsync(new InvalidDataException("BCA CSV header not found"));

        // Act / Assert
        await Assert.ThrowsAsync<InvalidDataException>(() => service.ImportAsync(new MemoryStream(), "BCA"));
    }

    [Fact]
    public async Task ImportAsync_ParsersChangedAfterConstruction_DoesNotAffectTheService()
    {
        // Arrange: the service copies the map, so a caller mutating its dictionary later changes nothing.
        var bca = new Mock<IBankStatementParser>();
        bca.Setup(p => p.ParseAsync(It.IsAny<Stream>(), null, null)).ReturnsAsync(Rows());
        var map = new Dictionary<string, IBankStatementParser> { ["BCA"] = bca.Object };
        var service = new StatementImportService(map, NullLogger<StatementImportService>.Instance);
        map.Clear();

        // Act
        var result = await service.ImportAsync(new MemoryStream(), "BCA");

        // Assert
        Assert.Single(result);
    }
}
