using Microsoft.Extensions.Logging.Abstractions;
using Moq;
using PersonalFinance.Application.Dtos;
using PersonalFinance.Application.Interfaces;
using PersonalFinance.Application.Services;
using PersonalFinance.Infrastructure.Parsers;
using UglyToad.PdfPig.Content;
using UglyToad.PdfPig.Core;
using UglyToad.PdfPig.Fonts.Standard14Fonts;
using UglyToad.PdfPig.Writer;

namespace PersonalFinance.Tests.Cashflow;

/// <summary>
/// Deterministic parsers (THINK-01), so every expected value is exact and read straight off the
/// fixture line. Fixtures are sanitized and made up; no real statement is used.
/// </summary>
public sealed class StatementParserTests
{
    // ── NeoBankPdfParser ──────────────────────────────────────────────────────

    private readonly StatementImportReport _report = new();

    private static readonly string FixturePath =
        Path.Combine(AppContext.BaseDirectory, "Fixtures", "NeoBank", "neobank_statement_sanitized.txt");

    /// <summary>Writes the text lines into a one-page PDF so the parser reads it through PdfPig.</summary>
    private static MemoryStream Pdf(IEnumerable<string> lines)
    {
        var builder = new PdfDocumentBuilder();
        var page = builder.AddPage(PageSize.A4);
        var font = builder.AddStandard14Font(Standard14Font.Helvetica);
        var y = 800d;
        foreach (var line in lines)
        {
            page.AddText(line + " ", 8, new PdfPoint(20, y), font);
            y -= 12;
        }
        return new MemoryStream(builder.Build());
    }

    private (NeoBankPdfParser Parser, Mock<ICategoryRuleService> Rules) NeoBank()
    {
        var rules = new Mock<ICategoryRuleService>();
        rules.Setup(r => r.CategorizeBatchAsync(It.IsAny<List<TransactionDto>>()))
            .ReturnsAsync((List<TransactionDto> rows) => rows);
        return (new NeoBankPdfParser(rules.Object, NullLogger<NeoBankPdfParser>.Instance, _report), rules);
    }

    [Fact]
    public async Task NeoBankPdfParser_SanitizedStatement_ParsesEachEntryExactlyAndSkipsNoise()
    {
        // Arrange: 4 real entries; the period line, the header, a bad month and a line without a
        // balance are skipped. Balances reconcile from an opening 250,000.00:
        // +5,000,000.00 = 5,250,000.00; −45,500.00 = 5,204,500.00; +1,234.56 = 5,205,734.56;
        // −1,000,000.50 = 4,205,734.06.
        var (parser, rules) = NeoBank();
        await using var pdf = Pdf(File.ReadAllLines(FixturePath));

        // Act
        var rows = await parser.ParseAsync(pdf);

        // Assert
        Assert.Equal(
        [
            new DateTime(2025, 4, 1, 3, 9, 22, DateTimeKind.Utc),
            new DateTime(2025, 4, 2, 12, 30, 0, DateTimeKind.Utc),
            new DateTime(2025, 4, 3, 0, 0, 0, DateTimeKind.Utc),
            new DateTime(2025, 4, 15, 23, 59, 59, DateTimeKind.Utc),
        ], rows.Select(r => r.Date));
        Assert.Equal(["Transfer Masuk BI-FAST", "QRIS KOPI KENANGAN", "Bunga Tabungan", "Pembayaran Tagihan PLN"],
            rows.Select(r => r.Description));
        Assert.Equal([5_000_000.00m, 45_500.00m, 1_234.56m, 1_000_000.50m], rows.Select(r => r.AmountIdr));
        Assert.Equal(["CR", "DB", "CR", "DB"], rows.Select(r => r.Flow));
        Assert.Equal(["Income", "Expense", "Income", "Expense"], rows.Select(r => r.Type));
        Assert.Equal([5_250_000.00m, 5_204_500.00m, 5_205_734.56m, 4_205_734.06m], rows.Select(r => r.StatementBalance));
        Assert.All(rows, r => Assert.Equal(("NeoBank", "IDR", "Uncategorized"), (r.AccountName, r.Currency, r.Category)));
        // Credits minus debits equals the balance movement: 5,001,234.56 − 1,045,500.50 = 3,955,734.06
        Assert.Equal(4_205_734.06m - 250_000.00m,
            rows.Where(r => r.Flow == "CR").Sum(r => r.AmountIdr) - rows.Where(r => r.Flow == "DB").Sum(r => r.AmountIdr));
        // The bad month and the line without a balance carry money, so the preview must mention them.
        Assert.Equal(2, _report.UnreadRows);
        // PERF-01: categorized once for the whole statement.
        rules.Verify(r => r.CategorizeBatchAsync(It.Is<List<TransactionDto>>(l => l.Count == 4)), Times.Once);
    }

    [Fact]
    public async Task NeoBankPdfParser_CreditWhoseAmountEndsTheBalance_KeepsDescriptionClean()
    {
        // Arrange: 1,000,000.00 + 100,000.00 = 1,100,000.00. The balance text "1.100.000,00" ends with
        // the amount text "100.000,00".
        var (parser, _) = NeoBank();
        await using var pdf = Pdf(["21 Apr 2025 09:00:00 Refund Tokopedia 100.000,00 1.100.000,00"]);

        // Act
        var row = Assert.Single(await parser.ParseAsync(pdf));

        // Assert
        Assert.Equal(100_000.00m, row.AmountIdr);
        Assert.Equal(1_100_000.00m, row.StatementBalance);
        Assert.Equal("Refund Tokopedia", row.Description);
    }

    [Fact]
    public async Task NeoBankPdfParser_IndonesianMonths_AreNotDropped() // May, August, October and December used to vanish
    {
        // Arrange
        var (parser, _) = NeoBank();
        await using var pdf = Pdf(["05 Mei 2025 A 1,00 1,00", "05 Agu 2025 B 1,00 2,00", "05 Okt 2025 C 1,00 3,00", "05 Desember 2025 D 1,00 4,00"]);

        // Act
        var rows = await parser.ParseAsync(pdf);

        // Assert
        Assert.Equal([5, 8, 10, 12], rows.Select(r => r.Date.Month));
        Assert.Equal(0, _report.UnreadRows);
    }

    [Fact]
    public async Task NeoBankPdfParser_TotalsAfterTheLastRow_DoNotReplaceItsAmount()
    {
        // Arrange: the last two numbers in the text used to be taken as the last row's amount and balance
        var (parser, _) = NeoBank();
        await using var pdf = Pdf(["01 Apr 2025 Gaji 1.000,00 1.000,00", "Total Kredit 77.000,00 88.000,00"]);

        // Act
        var row = Assert.Single(await parser.ParseAsync(pdf));

        // Assert
        Assert.Equal((1_000m, 1_000m, "Gaji"), (row.AmountIdr, row.StatementBalance, row.Description));
    }

    [Theory]
    [InlineData("- 1.000,00 4.000,00")]    // the minus used to be left in the description, making this income
    [InlineData("-Rp1.000,00 Rp4.000,00")]
    [InlineData("\u20131.000,00 4.000,00")]
    [InlineData("1.000,00 4.000,00")]      // no sign at all: the running balance fell, so it is a debit
    public async Task NeoBankPdfParser_DebitSignInAnyStyle_StaysADebit(string amounts)
    {
        // Arrange
        var (parser, _) = NeoBank();
        await using var pdf = Pdf(["01 Apr 2025 Gaji 5.000,00 5.000,00", "02 Apr 2025 Kopi " + amounts]);

        // Act
        var row = (await parser.ParseAsync(pdf))[1];

        // Assert
        Assert.Equal(("DB", "Expense", 1_000m, 4_000m, "Kopi"), (row.Flow, row.Type, row.AmountIdr, row.StatementBalance, row.Description));
    }

    [Theory]
    [InlineData("02 Apr 2025 TOKO 125.000,00 15.000,00", "TOKO 12", "CR", 5_000)] // used to import as 125,000
    [InlineData("02 Apr 2025 TOKO 91.000,00 9.000,00", "TOKO 9", "DB", 1_000)]
    [InlineData("02 Apr 2025 TOKO 125.000,00 135.000,00", "TOKO", "CR", 125_000)]
    public async Task NeoBankPdfParser_DescriptionEndsInADigit_UsesTheRunningBalance(string line, string description, string flow, decimal amount)
    {
        // Arrange: PDF text has no space between the columns
        var (parser, _) = NeoBank();
        await using var pdf = Pdf(["01 Apr 2025 Gaji 10.000,00 10.000,00", line]);

        // Act
        var row = (await parser.ParseAsync(pdf))[1];

        // Assert
        Assert.Equal((description, flow, amount), (row.Description, row.Flow, row.AmountIdr));
    }

    [Fact]
    public async Task NeoBankPdfParser_DateAndAmountInTheDescription_KeepTheRowsOwn()
    {
        // Arrange: the first row used to take 1 March, the second the 10.000,00 from its text
        var (parser, _) = NeoBank();
        await using var pdf = Pdf(["10 Apr 2025 09:00:00 Tagihan 01 Mar 2025 PLN 9.000,00 9.000,00", "11 Apr 2025 Voucher 10.000,00 -500,00 8.500,00"]);

        // Act
        var rows = await parser.ParseAsync(pdf);

        // Assert
        Assert.Equal([(new DateTime(2025, 4, 10, 9, 0, 0), "Tagihan 01 Mar 2025 PLN", 9_000m), (new DateTime(2025, 4, 11), "Voucher 10.000,00", 500m)],
            rows.Select(r => (r.Date, r.Description, r.AmountIdr)));
        Assert.Equal("DB", rows[1].Flow);
    }

    [Theory]
    [InlineData("01 Apr 2025 Gaji 45,500.00 145,500.00")]          // used to import as 45.50
    [InlineData("01 Apr 2025 QRIS 12345.500,00 100.000,00")]       // digits run together: used to import as 12,345,500
    [InlineData("01 Apr 2025 Voucher 10.000,00 500,00 8.500,00")]  // three numbers and no earlier balance to check
    public async Task NeoBankPdfParser_UnclearNumbers_AreReportedNotGuessed(string line)
    {
        // Arrange
        var (parser, _) = NeoBank();
        await using var pdf = Pdf([line]);

        // Act + Assert
        Assert.Empty(await parser.ParseAsync(pdf));
        Assert.Equal(1, _report.UnreadRows);
    }

    [Fact]
    public async Task NeoBankPdfParser_RandomStatements_ComeBackExactly()
    {
        var id = new System.Globalization.CultureInfo("id-ID") { NumberFormat = { NumberGroupSeparator = ".", NumberDecimalSeparator = "," } };
        string[] months = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
        for (var seed = 0; seed < 150; seed++)
        {
            // Arrange: spaces between the columns may be missing, as they are in some PDFs
            var random = new Random(seed);
            var (balance, gap, minus) = (random.Next(0, 5_000_000) + 0.25m, random.Next(2) == 0 ? " " : "", random.Next(2) == 0 ? "-" : "-Rp");
            var date = new DateTime(2025, random.Next(1, 13), 1, 8, 30, 15);
            var expected = Enumerable.Range(0, random.Next(1, 15)).Select(i =>
            {
                date = date.AddDays(random.Next(0, 3)).AddMinutes(i);
                var amount = random.Next(1, 900_000_000) / 100m * (random.Next(2) == 0 ? 1 : -1);
                balance += amount;
                return (Date: date, Description: $"QRIS TOKO {(char)('A' + i)}", Amount: amount, Balance: balance);
            }).ToList();
            await using var pdf = Pdf(expected.Select(e => $"{e.Date:dd} {months[e.Date.Month - 1]} {e.Date:yyyy HH':'mm':'ss} {e.Description} " +
                (e.Amount < 0 ? minus : "") + Math.Abs(e.Amount).ToString("#,##0.00", id) + gap + e.Balance.ToString("#,##0.00", id))
                .Append("Total 1.000,00 2.000,00"));

            // Act
            var rows = await NeoBank().Parser.ParseAsync(pdf);

            // Assert
            Assert.True(expected.SequenceEqual(rows.Select(r => (r.Date, r.Description, r.Flow == "CR" ? r.AmountIdr : -r.AmountIdr, r.StatementBalance!.Value))),
                $"seed {seed}");
        }
        Assert.Equal(0, _report.UnreadRows);
    }

    [Fact]
    public async Task NeoBankPdfParser_NoEntries_ReturnsEmptyAndStillCallsCategorizerOnce()
    {
        // Arrange
        var (parser, rules) = NeoBank();
        await using var pdf = Pdf(["NEO BANK - REKENING KORAN", "Tidak ada transaksi"]);

        // Act
        var rows = await parser.ParseAsync(pdf);

        // Assert
        Assert.Empty(rows);
        rules.Verify(r => r.CategorizeBatchAsync(It.IsAny<List<TransactionDto>>()), Times.Once);
    }
}
