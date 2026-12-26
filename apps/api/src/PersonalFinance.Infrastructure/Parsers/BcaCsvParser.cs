using System.Text.RegularExpressions;
using PersonalFinance.Application.Dtos;
using PersonalFinance.Application.Interfaces;
using PersonalFinance.Application.Services;
using PersonalFinance.Infrastructure.Parsers;
using Microsoft.Extensions.Logging;

/// <summary>
/// Reads a BCA mutation CSV. Every row between the header and the end of the file is either a
/// transaction, a blank line or a known total line; anything else throws StatementFormatException.
/// </summary>
public class BcaCsvParser : IBankStatementParser
{
    private static readonly Regex FooterLabel = new(@"^(?:saldo|kredit|debet|debit|mutasi|total)\b[^\d]*$", RegexOptions.Compiled | RegexOptions.IgnoreCase);
    private static readonly Regex DayAndMonth = new(@"^(?<d>\d{1,2})[/\-](?<m>\d{1,2})$", RegexOptions.Compiled);
    private static readonly Regex DayAndMonthName = new(@"^(?<d>\d{1,2})[ \-](?<m>[A-Za-z]{3,})$", RegexOptions.Compiled);
    private static readonly Regex FullDate = new(@"\d{1,2}/\d{1,2}/\d{4}", RegexOptions.Compiled);
    private static readonly Regex AmountWithFlow = new(@"^(?<amount>.*\d.*?)\s*(?<flow>CR|DB)$", RegexOptions.Compiled | RegexOptions.IgnoreCase);

    private readonly ICategoryRuleService _categoryRuleService;
    private readonly ILogger<BcaCsvParser> _logger;
    private readonly TimeProvider _clock;

    public BcaCsvParser(ICategoryRuleService categoryRuleService, ILogger<BcaCsvParser> logger, TimeProvider? clock = null)
    {
        _categoryRuleService = categoryRuleService;
        _logger = logger;
        _clock = clock ?? TimeProvider.System;
    }

    private sealed record Entry(int Line, string Date, string Description, string Amount, string Flow, string Balance);

    public async Task<List<TransactionDto>> ParseAsync(Stream fileStream, string? password = null, string? dateFormat = null)
    {
        _logger.LogInformation("Starting BCA CSV parsing.");
        var csv = await CsvStatement.ReadAsync(fileStream, tokens =>
            tokens.Contains("TANGGAL") && tokens.Contains("KETERANGAN") && tokens.Contains("JUMLAH") && tokens.Contains("SALDO"));

        RejectForeignCurrency(csv.Preamble);
        var entries = ReadEntries(csv);
        var toDate = DateReader(entries, StatementPeriod(csv.Preamble));

        // One convention for both columns: BCA writes the amount and the balance the same way.
        var cells = entries.SelectMany(e => new[] { e.Amount, e.Balance }).ToList();
        var amounts = new MoneyColumn(cells, StatementProblem.UnreadableAmount);
        var balances = new MoneyColumn(cells, StatementProblem.UnreadableBalance);

        var transactions = new List<TransactionDto>(entries.Count);
        foreach (var entry in entries)
        {
            if (string.IsNullOrWhiteSpace(entry.Amount)) throw new StatementFormatException(StatementProblem.UnreadableAmount, entry.Line);
            var amount = amounts.ReadSigned(entry.Amount, entry.Line);
            var flow = FlowReader.Read(entry.Flow, amount, entry.Line);
            var balance = balances.ReadOptional(entry.Balance, entry.Line);

            transactions.Add(new TransactionDto
            {
                Date = toDate(entry),
                Description = entry.Description,
                Remarks = "",
                Flow = flow,
                Type = TransactionTypeClassifier.Classify(entry.Description, flow),
                Category = "Uncategorized",
                AccountName = "BCA",
                AmountIdr = Math.Abs(amount),
                Currency = "IDR",
                ExchangeRate = null,
                StatementBalance = balance,
                Balance = balance ?? 0
            });
        }

        await _categoryRuleService.CategorizeBatchAsync(transactions);

        _logger.LogInformation("BCA CSV parsing complete. Parsed {Count} transactions.", transactions.Count);
        return transactions;
    }

    private static List<Entry> ReadEntries(CsvStatement csv)
    {
        var headings = csv.Header.Cells.Select(c => c.Trim('"', ' ', '\'').ToUpperInvariant()).ToList();
        int Find(string heading) => headings.IndexOf(heading) is var i and >= 0
            ? i
            : throw new StatementFormatException(StatementProblem.MissingHeader, csv.Header.Line);
        int date = Find("TANGGAL"), description = Find("KETERANGAN"), amount = Find("JUMLAH"), balance = Find("SALDO");

        var entries = new List<Entry>();
        foreach (var row in csv.Rows)
        {
            var dateText = row.Cell(date).Trim('\'', ' ', '"');
            if (FooterLabel.IsMatch(dateText)) continue;
            if (dateText.Length == 0)
            {
                if (row.Cell(amount).Length == 0) continue; // a wrapped description, no money on it
                throw new StatementFormatException(StatementProblem.MissingDate, row.Line);
            }

            // BCA puts CR or DB in an unnamed column after the amount. Some copies leave that column
            // out of the header, which moves the balance one to the right, or write "1,000.00 CR".
            var (amountText, flowText, balanceAt, width) = (row.Cell(amount), row.Cell(amount + 1), balance, headings.Count);
            if (AmountWithFlow.Match(amountText) is { Success: true } joined)
                (amountText, flowText) = (joined.Groups["amount"].Value, joined.Groups["flow"].Value);
            else if (balance == amount + 1 && FlowReader.Normalize(flowText) is not null)
                (balanceAt, width) = (balance + 1, width + 1);

            CsvStatement.RejectShiftedColumns(row, width);
            entries.Add(new Entry(row.Line, dateText, row.Cell(description).Trim('\'', ' ', '"'), amountText, flowText, row.Cell(balanceAt)));
        }
        return entries;
    }

    private Func<Entry, DateTime> DateReader(List<Entry> entries, (DateTime From, DateTime To)? period)
    {
        var yearless = new Dictionary<int, (int Day, int Month)>();
        foreach (var entry in entries)
        {
            if (entry.Date.StartsWith("PEND", StringComparison.OrdinalIgnoreCase))
                throw new StatementFormatException(StatementProblem.PendingRow, entry.Line);
            if (ReadDayAndMonth(entry.Date) is { } dayAndMonth) yearless[entry.Line] = dayAndMonth;
        }

        var infer = period is null && yearless.Count > 0
            ? YearlessDates.Infer(yearless.Values, _clock.GetUtcNow().UtcDateTime)
            : null;

        return entry => yearless.TryGetValue(entry.Line, out var d)
            ? period is { } p ? YearlessDates.ResolveWithin(d.Day, d.Month, p.From, p.To, entry.Line) : infer!(d.Day, d.Month)
            : StatementDates.Read(entry.Date, DateOrder.DayFirst) ?? throw new StatementFormatException(StatementProblem.UnreadableDate, entry.Line);
    }

    private static (int Day, int Month)? ReadDayAndMonth(string text)
    {
        int month;
        if (DayAndMonth.Match(text) is { Success: true } numeric) month = int.Parse(numeric.Groups["m"].ValueSpan);
        else if (DayAndMonthName.Match(text) is { Success: true } named)
            (numeric, month) = (named, StatementDates.MonthNumber(named.Groups["m"].Value));
        else return null;

        var day = int.Parse(numeric.Groups["d"].ValueSpan);
        return month is >= 1 and <= 12 && day >= 1 && day <= DateTime.DaysInMonth(2000, month) ? (day, month) : null;
    }

    /// <summary>The "Periode" line above the table, when the export has one. It settles the year.</summary>
    private static (DateTime From, DateTime To)? StatementPeriod(IEnumerable<CsvRow> preamble)
    {
        foreach (var row in preamble.Where(r => Label(r).StartsWith("PERIOD", StringComparison.Ordinal)))
        {
            var dates = FullDate.Matches(string.Join(' ', row.Cells))
                .Select(m => StatementDates.Read(m.Value, DateOrder.DayFirst)).OfType<DateTime>().ToList();
            if (dates.Count == 2 && dates[0] <= dates[1]) return (dates[0], dates[1]);
        }
        return null;
    }

    private static void RejectForeignCurrency(IEnumerable<CsvRow> preamble)
    {
        foreach (var row in preamble.Where(r => Label(r).Contains("MATA UANG", StringComparison.Ordinal)))
        {
            var currency = row.Cells.Skip(1).Select(c => c.Trim(' ', '"', '\'', '=', ':')).LastOrDefault(c => c.Length > 0);
            if (currency is not null && currency.ToUpperInvariant() is not ("IDR" or "RP" or "RUPIAH"))
                throw new StatementFormatException(StatementProblem.ForeignCurrency, row.Line);
        }
    }

    private static string Label(CsvRow row) => row.Cell(0).Trim('"', ' ').ToUpperInvariant();
}
