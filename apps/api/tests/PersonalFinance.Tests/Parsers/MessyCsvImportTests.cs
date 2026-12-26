using System.Text;
using Microsoft.Extensions.Logging.Abstractions;
using Moq;
using PersonalFinance.Application.Dtos;
using PersonalFinance.Application.Interfaces;
using PersonalFinance.Application.Services;

namespace PersonalFinance.Tests.Parsers;

/// <summary>
/// Regressions found by fuzzing the CSV importers. Each input used to crash the import or, worse,
/// give a wrong amount, date or direction that looked normal. All data is made up.
/// </summary>
public class MessyCsvImportTests
{
    private const string Header = "Date,Item,Remarks,Flow,Type,Category,Wallet,Amount,Exc. Rate,Amount (IDR),Currency,Balance\n";
    private const string BcaHeader = "Tanggal,Keterangan,Cabang,Jumlah,,Saldo\n";

    private sealed class FixedClock(DateTime utcNow) : TimeProvider
    {
        public override DateTimeOffset GetUtcNow() => new(utcNow, TimeSpan.Zero);
    }

    private static Stream Bytes(string text, Encoding? encoding = null) =>
        new MemoryStream((encoding ?? new UTF8Encoding(false)).GetBytes(text));

    private static Task<List<TransactionDto>> Standard(string csv, string? dateFormat = null) =>
        new DefaultCsvParser(Mock.Of<ICategoryRuleService>(), NullLogger<DefaultCsvParser>.Instance).ParseAsync(Bytes(csv), null, dateFormat);

    private static Task<List<TransactionDto>> Bca(string csv, string today = "2026-03-15") =>
        new BcaCsvParser(Mock.Of<ICategoryRuleService>(), NullLogger<BcaCsvParser>.Instance,
            new FixedClock(DateTime.SpecifyKind(DateTime.Parse(today), DateTimeKind.Utc))).ParseAsync(Bytes(csv));

    private static async Task AssertRefusedAsync(Task<List<TransactionDto>> parse, StatementProblem problem, int? line)
    {
        var error = await Assert.ThrowsAsync<StatementFormatException>(() => parse);
        Assert.Equal((problem, line), (error.Problem, error.Line));
    }

    private static string Row(string date = "2024-01-05", string item = "KOPI", string flow = "DB", string type = "Expense",
        string amount = "", string rate = "", string idr = "1000", string currency = "IDR", string balance = "") =>
        $"{date},{item},,{flow},{type},Food,BCA,{amount},{rate},{idr},{currency},{balance}\n";

    // ── Standard CSV: dates ───────────────────────────────────────────────────

    [Theory]
    [InlineData("1/11/2024", "2024-11-01")]      // used to become 11 January: "dd" needs two digits, so month-first won
    [InlineData("05.01.2024", "2024-01-05")]     // used to become 1 May
    [InlineData("05-01-24", "2024-01-05")]       // used to become 24 January 2005
    [InlineData("05/01/24 9:30", "2024-01-05 09:30")]
    [InlineData("05 Mei 2024", "2024-05-05")]    // Indonesian months used to crash the import
    [InlineData("17-Agu-24", "2024-08-17")]
    [InlineData("1 Desember 2024", "2024-12-01")]
    [InlineData("2024-01-05T02:00:00+07:00", "2024-01-05 02:00")] // used to move to 4 January 19:00
    public async Task DefaultCsvParser_DayFirstSetting_ReadsTheStatementsOwnDate(string text, string expected)
    {
        var row = Assert.Single(await Standard(Header + Row(date: text), "DD/MM/YYYY"));
        Assert.Equal(DateTime.Parse(expected), row.Date);
        Assert.Equal(DateTimeKind.Utc, row.Date.Kind);
    }

    [Theory]
    [InlineData("DD/MM/YYYY", "02/01/2024", "01/25/2024", "2024-02-01")] // the file is month first, whatever the setting
    [InlineData("MM/DD/YYYY", "02/01/2024", "25/01/2024", "2024-01-02")]
    [InlineData(null, "02/01/2024", "25/01/2024", "2024-01-02")]
    public async Task DefaultCsvParser_OneDateProvesTheOrder_AppliesItToEveryRow(string? setting, string first, string proof, string expected)
    {
        var rows = await Standard(Header + Row(date: first) + Row(date: proof), setting);
        Assert.Equal(DateTime.Parse(expected), rows[0].Date);
        Assert.Equal(new DateTime(2024, 1, 25), rows[1].Date);
    }

    [Fact]
    public Task DefaultCsvParser_OrderUnknown_RefusesInsteadOfGuessing() =>
        AssertRefusedAsync(Standard(Header + Row(date: "05/01/2024")), StatementProblem.AmbiguousDateOrder, 2);

    [Fact]
    public Task DefaultCsvParser_YearAtEitherEnd_RefusesInsteadOfGuessing() =>
        AssertRefusedAsync(Standard(Header + Row(date: "24-03-15"), "DD/MM/YYYY"), StatementProblem.AmbiguousDateOrder, 2); // 2015 or 2024

    [Fact]
    public Task DefaultCsvParser_TwoOrdersInOneFile_NamesTheRow() =>
        AssertRefusedAsync(Standard(Header + Row(date: "25/01/2024") + Row(date: "01/26/2024")), StatementProblem.MixedDateOrder, 3);

    [Theory]
    [InlineData("10:30")]        // used to become today
    [InlineData("1/11")]         // used to take the current year
    [InlineData("45292")]        // an Excel serial number
    [InlineData("30/02/2024")]
    [InlineData("01/01/0024")]
    public Task DefaultCsvParser_IncompleteDate_NamesTheRow(string date) =>
        AssertRefusedAsync(Standard(Header + Row() + Row(date: date), "DD/MM/YYYY"), StatementProblem.UnreadableDate, 3);

    // ── Standard CSV: amounts, currency and balance ───────────────────────────

    [Theory]
    [InlineData("50.000", 50_000)]        // used to import as 50
    [InlineData("1.500.000", 1_500_000)]  // used to crash
    [InlineData("Rp. 50.000", 50_000)]
    [InlineData("Rp50.000,-", 50_000)]
    [InlineData("1\u00a0000\u00a0000", 1_000_000)]
    public async Task DefaultCsvParser_IndonesianAmount_IsReadInFull(string amount, decimal expected)
    {
        var row = Assert.Single(await Standard(Header.Replace(',', ';') + Row(idr: amount.Replace(',', '¤')).Replace(',', ';').Replace('¤', ',')));
        Assert.Equal(expected, row.AmountIdr);
    }

    [Fact]
    public Task DefaultCsvParser_SameColumnUsesTheDotForDecimals_RefusesTheUnclearAmount() =>
        AssertRefusedAsync(Standard(Header + Row(idr: "1234.50") + Row(idr: "50.000")), StatementProblem.UnreadableAmount, 3);

    [Fact]
    public Task DefaultCsvParser_ScientificNotation_IsRefused() => // Excel shows 1234567890123 as 1.23457E+12: digits are gone
        AssertRefusedAsync(Standard(Header + Row(idr: "1.23457E+12")), StatementProblem.UnreadableAmount, 2);

    [Fact]
    public Task DefaultCsvParser_UnquotedThousandsCommas_AreRefused() => // used to import 1,000,000 as 1
        AssertRefusedAsync(Standard(Header + Row(idr: "1,000,000")), StatementProblem.ColumnShift, 2);

    [Theory]
    [InlineData("Date,Description,Amount,Balance\n2024-01-05,KOPI,-50,000,\n")] // the last cell is blank, so nothing spills over
    [InlineData(Header + "2024-01-05,KOPI,,DB,Expense,Food,BCA,1,500,250\n")]    // used to import 1,500,250 as 250
    public Task DefaultCsvParser_UnquotedThousandsInARowOfAnotherWidth_AreRefused(string csv) =>
        AssertRefusedAsync(Standard(csv), StatementProblem.ColumnShift, 2);

    [Fact]
    public async Task DefaultCsvParser_SeparatorAtTheEndOfEveryRow_IsNotAShift() =>
        Assert.Equal((1_000m, 49_000m), Assert.Single((await Standard("Date,Description,Amount,Balance\n2024-01-05,KOPI,-1000,49000,\n"))
            .Select(r => (r.AmountIdr, r.StatementBalance!.Value))));

    [Fact]
    public async Task DefaultCsvParser_BlankIdrColumn_UsesTheAmountColumn() // used to be 0, then skipped as an empty row
    {
        var row = Assert.Single(await Standard(Header + Row(amount: "50000", idr: "")));
        Assert.Equal(50_000m, row.AmountIdr);
    }

    [Fact]
    public async Task DefaultCsvParser_ForeignAmountWithRate_IsConverted()
    {
        var row = Assert.Single(await Standard(Header + Row(amount: "50.25", rate: "15800", idr: "", currency: "USD")));
        Assert.Equal((793_950m, "USD", 15_800m), (row.AmountIdr, row.Currency, row.ExchangeRate)); // 50.25 × 15,800
    }

    [Theory]
    [InlineData("50", "", "USD")]          // used to import 50 dollars as 50 rupiah
    [InlineData("50", "108.345", "JPY")]   // 108 or 108,345 rupiah per yen
    [InlineData("50", "15800", "IDR")]     // a rate on a rupiah row: one of the two is wrong
    [InlineData("$50", "", "")]
    [InlineData("$50", "", "IDR")]
    public Task DefaultCsvParser_ForeignAmountWithoutClearRate_IsRefused(string amount, string rate, string currency) =>
        AssertRefusedAsync(Standard(Header + Row(amount: amount, rate: rate, idr: "", currency: currency)), StatementProblem.ForeignCurrency, 2);

    [Fact]
    public async Task DefaultCsvParser_WiseRate_IsUsedOnlyWhenItLeadsToRupiah()
    {
        const string wise = "Date,Amount,Currency,Description,Exchange From,Exchange To,Exchange Rate\n2024-01-05,-50.25,USD,CAFE,USD,";
        await AssertRefusedAsync(Standard(wise + "EUR,0.92\n"), StatementProblem.ForeignCurrency, 2); // was stored as 46 rupiah
        Assert.Equal(793_950m, Assert.Single(await Standard(wise + "IDR,15800\n")).AmountIdr);
    }

    [Fact]
    public Task DefaultCsvParser_DollarSignInTheRupiahColumn_IsRefused() =>
        AssertRefusedAsync(Standard(Header + Row(idr: "$50")), StatementProblem.ForeignCurrency, 2);

    [Fact]
    public async Task DefaultCsvParser_OverdrawnBalance_KeepsItsSign()
    {
        var rows = await Standard(Header + Row(balance: "-50000") + Row(balance: "(75000)") + Row(balance: "-") + Row(balance: ""));
        Assert.Equal([-50_000m, -75_000m, null, null], rows.Select(r => r.StatementBalance));
    }

    [Fact]
    public Task DefaultCsvParser_UnreadableBalance_IsRefused() => // a missing balance makes the duplicate check match more rows
        AssertRefusedAsync(Standard(Header + Row(balance: "abc")), StatementProblem.UnreadableBalance, 2);

    // ── Standard CSV: direction ───────────────────────────────────────────────

    [Fact]
    public async Task DefaultCsvParser_SignedAmountsWithoutFlow_UsesTheSign() // salary used to import as an expense
    {
        var rows = await Standard("Date,Description,Amount\n2024-01-05,SALARY,5000000\n2024-01-06,KOPI,-25000\n");
        Assert.Equal([("SALARY", "CR", "Income", 5_000_000m), ("KOPI", "DB", "Expense", 25_000m)],
            rows.Select(r => (r.Description, r.Flow, r.Type, r.AmountIdr)));
    }

    [Theory]
    [InlineData("KOPI,Expense,25000\n2024-01-06,REFUND,Expense,-10000")] // the refund turned KOPI into income
    [InlineData("GAJI,Income,-5000000")]
    public Task DefaultCsvParser_TypeAndSignDisagree_IsRefused(string rows) =>
        AssertRefusedAsync(Standard($"Date,Description,Type,Amount\n2024-01-05,{rows}\n"), StatementProblem.DirectionUnclear, 2);

    [Fact]
    public async Task DefaultCsvParser_TypeAndSignAgree_UsesBoth()
    {
        var rows = await Standard("Date,Description,Type,Amount\n2024-01-05,GAJI,Income,5000000\n2024-01-06,KOPI,Expense,-25000\n");
        Assert.Equal(["CR", "DB"], rows.Select(r => r.Flow));
    }

    [Fact]
    public Task DefaultCsvParser_NothingShowsTheDirection_IsRefused() =>
        AssertRefusedAsync(Standard("Date,Description,Amount\n2024-01-05,SALARY,5000000\n"), StatementProblem.DirectionUnclear, 2);

    [Fact]
    public Task DefaultCsvParser_CreditWithMinus_IsRefused() =>
        AssertRefusedAsync(Standard(Header + Row(flow: "CR", idr: "-1000")), StatementProblem.DirectionUnclear, 2);

    [Theory]
    [InlineData("cr", "CR")]
    [InlineData("Credit", "CR")]
    [InlineData("K", "CR")]
    [InlineData("Debet", "DB")]
    [InlineData("d", "DB")]
    public async Task DefaultCsvParser_FlowInOtherWords_IsNormalized(string marker, string expected) =>
        Assert.Equal(expected, Assert.Single(await Standard(Header + Row(flow: marker))).Flow);

    [Fact]
    public Task DefaultCsvParser_UnknownFlow_IsRefused() =>
        AssertRefusedAsync(Standard(Header + Row(flow: "X")), StatementProblem.UnknownFlow, 2);

    // ── Standard CSV: file structure ──────────────────────────────────────────

    [Fact]
    public async Task DefaultCsvParser_LinesAboveTheHeader_AreSkipped() // used to return no rows and no error
    {
        var row = Assert.Single(await Standard("sep=,\nAccount statement\n\n" + Header + Row()));
        Assert.Equal(("KOPI", 1_000m), (row.Description, row.AmountIdr));
    }

    [Fact]
    public Task DefaultCsvParser_UnclosedQuote_NamesTheLineItOpensOn() => // used to swallow every later row
        AssertRefusedAsync(Standard(Header + Row() + Row(item: "\"KOPI") + Row()), StatementProblem.BrokenQuote, 3);

    [Fact]
    public Task DefaultCsvParser_TwoStrayQuotesAroundRows_IsRefused() =>
        AssertRefusedAsync(Standard(Header + Row(item: "\"KOPI") + Row() + Row(item: "TEH\"")), StatementProblem.BrokenQuote, 2);

    [Theory]
    [InlineData("2024-01-05,\"KOPI\n2024-01-06,\"TEH, manis\",,DB,Expense,Food,BCA,,,2000,IDR,\n")] // the next row's quote closes it
    [InlineData("2024-01-05,\"KOPI\n\"2024-01-06\",\"TEH\",,DB,Expense,Food,BCA,,,2000,IDR,\n")]
    public Task DefaultCsvParser_QuoteClosedByTheNextRow_RefusesInsteadOfMergingTwoRows(string rows) =>
        AssertRefusedAsync(Standard(Header + rows), StatementProblem.BrokenQuote, 2);

    [Fact]
    public async Task DefaultCsvParser_NoteWithADateOnItsOwnLine_IsKept() =>
        Assert.Equal("Rent\n05/01/2024", Assert.Single(await Standard(Header + Row(item: "\"Rent\n05/01/2024\""))).Description);

    [Fact]
    public async Task DefaultCsvParser_QuotesAndLineBreaksInText_AreKept()
    {
        var rows = await Standard(Header + Row(item: "Toko \"ABC\"") + Row(item: "\"Kopi, teh \"\"X\"\"\r\nJakarta\"") + Row(item: "LAST"));
        Assert.Equal(["Toko \"ABC\"", "Kopi, teh \"X\"\r\nJakarta", "LAST"], rows.Select(r => r.Description));
        Assert.All(rows, r => Assert.Equal(1_000m, r.AmountIdr));
    }

    [Fact]
    public Task DefaultCsvParser_ErrorAfterMultiLineCell_CountsPhysicalLines() =>
        AssertRefusedAsync(Standard(Header + Row(item: "\"two\nlines\"") + "\n" + Row(flow: "X")), StatementProblem.UnknownFlow, 5);

    [Fact]
    public Task DefaultCsvParser_RowWithoutDate_IsRefused() => // used to be dropped
        AssertRefusedAsync(Standard(Header + Row() + Row(date: "")), StatementProblem.MissingDate, 3);

    [Fact]
    public async Task DefaultCsvParser_TotalsAndNotes_AreNotTransactions()
    {
        var rows = await Standard(Header + Row() + ",Total,,,,,,,,99000,,\n" + "Total,,,,,,,,,99000,,\n" + "Generated 5 Jan 2024 by the bank,,,\n");
        Assert.Single(rows);
    }

    [Fact]
    public Task DefaultCsvParser_TwoAmountColumns_IsRefused() => // the last one used to win
        AssertRefusedAsync(Standard("Date,Item,Flow,Amount,Amount\n2024-01-05,KOPI,DB,1000,99\n"), StatementProblem.DuplicateColumn, 1);

    [Fact]
    public async Task DefaultCsvParser_Windows1252File_KeepsAccents()
    {
        var parser = new DefaultCsvParser(Mock.Of<ICategoryRuleService>(), NullLogger<DefaultCsvParser>.Instance);
        var row = Assert.Single(await parser.ParseAsync(Bytes(Header + Row(item: "Café"), Encoding.Latin1)));
        Assert.Equal("Café", row.Description);
    }

    // ── BCA: years ────────────────────────────────────────────────────────────

    [Theory]
    [InlineData("2026-01-10", "30/12,02/01", "2025-12-30,2026-01-02")] // December used to land eleven months in the future
    [InlineData("2026-01-10", "01/01,31/01", "2025-01-01,2025-01-31")] // one statement, one year, even though 1 January 2026 has passed
    [InlineData("2026-03-15", "29/02,01/03", "2024-02-29,2024-03-01")] // used to crash outside leap years
    [InlineData("2026-03-15", "14/03,16/03", "2026-03-14,2026-03-16")] // already tomorrow in Jakarta
    public async Task BcaCsvParser_DatesWithoutYear_TakeTheLatestPossibleYear(string today, string dates, string expected)
    {
        var rows = await Bca(BcaHeader + string.Concat(dates.Split(',').Select(d => $"'{d},X,'0000,1000.00,CR,5000.00\n")), today);
        Assert.Equal(expected.Split(',').Select(DateTime.Parse), rows.Select(r => r.Date));
        Assert.All(rows, r => Assert.Equal(DateTimeKind.Utc, r.Date.Kind));
    }

    [Fact]
    public async Task BcaCsvParser_PeriodLine_SettlesTheYear()
    {
        var rows = await Bca("Periode,=,15/12/2023 - 14/01/2024\n" + BcaHeader + "'20/12,X,'0000,1.00,CR,1.00\n'10/01,Y,'0000,1.00,CR,2.00\n");
        Assert.Equal([new DateTime(2023, 12, 20), new DateTime(2024, 1, 10)], rows.Select(r => r.Date));
    }

    [Fact]
    public Task BcaCsvParser_DateOutsideThePeriod_IsRefused() =>
        AssertRefusedAsync(Bca("Periode,=,01/02/2024 - 29/02/2024\n" + BcaHeader + "'20/03,X,'0000,1.00,CR,1.00\n"), StatementProblem.UnreadableDate, 3);

    [Fact]
    public Task BcaCsvParser_DatesFillTheWholeYear_RefusesInsteadOfGuessing() =>
        AssertRefusedAsync(Bca(BcaHeader + string.Concat(Enumerable.Range(1, 12).Select(m => $"'15/{m:00},X,'0000,1.00,CR,1.00\n"))),
            StatementProblem.MissingYear, null);

    // ── BCA: rows ─────────────────────────────────────────────────────────────

    [Fact]
    public async Task BcaCsvParser_BlankRowInTheMiddle_KeepsTheRowsAfterIt() // they used to be lost without a word
    {
        var rows = await Bca(BcaHeader + "'01/02,X,'0000,1000.00,CR,5000.00\n,,,,,\n'02/02,Y,'0000,1000.00,CR,6000.00\nSaldo Akhir,=,6000.00\n");
        Assert.Equal(["X", "Y"], rows.Select(r => r.Description));
    }

    [Theory]
    [InlineData("'02/02,Y,'0000,#####,CR,6000.00", StatementProblem.UnreadableAmount)] // these rows used to be dropped
    [InlineData("'02/02,Y,'0000,,CR,6000.00", StatementProblem.UnreadableAmount)]
    [InlineData("'02/02,Y,'0000,1000.00", StatementProblem.UnknownFlow)]
    [InlineData("'02/02,Y,'0000,500,000.00,CR,6000.00", StatementProblem.ColumnShift)]
    [InlineData("'02/02,Y,'0000,1000.00,CR,6,000.00", StatementProblem.ColumnShift)]
    [InlineData("'02/02,Y,'0000,1000.00,CR,abc", StatementProblem.UnreadableBalance)]
    [InlineData("'02/02,\"Y,'0000,1000.00,CR,6000.00", StatementProblem.BrokenQuote)]
    [InlineData("PEND,Y,'0000,1000.00,DB,6000.00", StatementProblem.PendingRow)]
    [InlineData("'32/02,Y,'0000,1000.00,DB,6000.00", StatementProblem.UnreadableDate)]
    [InlineData(",Y,'0000,1000.00,DB,6000.00", StatementProblem.MissingDate)]
    public Task BcaCsvParser_DamagedRow_IsNamedNotDropped(string row, StatementProblem problem) =>
        AssertRefusedAsync(Bca(BcaHeader + "'01/02,X,'0000,1000.00,CR,5000.00\n" + row + "\n'03/02,Z,'0000,1000.00,CR,7000.00\n"), problem, 3);

    [Theory]
    [InlineData("Tanggal;Keterangan;Cabang;Jumlah;;Saldo\n'01/02;X;'0000;500.000;CR;1.500.000\n")]      // amount used to be 500
    [InlineData("Tanggal;Keterangan;Cabang;Jumlah;Saldo\n'01/02;X;'0000;500.000,00;CR;1.500.000,00\n")]  // balance used to be lost
    [InlineData("Tanggal;Keterangan;Cabang;Jumlah;Saldo\n'01/02;X;'0000;500,000.00 CR;1,500,000.00\n")]  // row used to be dropped
    public async Task BcaCsvParser_LayoutVariants_ReadTheSameRow(string csv)
    {
        var row = Assert.Single(await Bca(csv));
        Assert.Equal((500_000m, "CR", 1_500_000m), (row.AmountIdr, row.Flow, row.StatementBalance));
    }

    [Fact]
    public Task BcaCsvParser_DollarAccount_IsRefused() => // dollars used to be stored as rupiah
        AssertRefusedAsync(Bca("Mata Uang,=,USD\n" + BcaHeader + "'01/02,X,'0000,1000.00,CR,5000.00\n"), StatementProblem.ForeignCurrency, 1);

    [Fact]
    public void UserMessage_AnyProblem_HasTextAndNeverTheProblemName()
    {
        foreach (var problem in Enum.GetValues<StatementProblem>())
        {
            var message = new StatementFormatException(problem, 7).UserMessage;
            Assert.StartsWith("Line 7: ", message);
            Assert.EndsWith("Nothing was imported.", message);
            Assert.DoesNotContain("The file could not be read.", message); // the fallback for an undescribed problem
        }
    }
}
