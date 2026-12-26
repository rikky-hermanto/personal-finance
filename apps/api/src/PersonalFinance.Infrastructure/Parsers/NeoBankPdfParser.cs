using UglyToad.PdfPig;
using PersonalFinance.Application.Dtos;
using PersonalFinance.Application.Interfaces;
using PersonalFinance.Infrastructure.Parsers;
using System.Globalization;
using System.Text.RegularExpressions;
using Microsoft.Extensions.Logging;

public class NeoBankPdfParser : IBankStatementParser
{
    // The month can be English or Indonesian (Mei, Agu, Okt, Des); StatementDates knows both.
    private const string DatePattern = @"\d{2} [A-Za-z]{3,9} \d{4}";
    // PDF text can lose its spaces, so a date may follow the previous balance directly: "5.250.000,0002 Apr 2025".
    private static readonly Regex EntryStartRegex = new($"(?={DatePattern})", RegexOptions.Compiled);
    private static readonly Regex DateTimeRegex = new($@"^(?<date>{DatePattern})(?:\s*(?<time>\d{{2}}:\d{{2}}:\d{{2}}))?", RegexOptions.Compiled);

    // The mutation and the balance are neighbours: "-45.500,00 5.204.500,00". Both must be complete, so
    // that "45,500.00" never reads as 45,50.
    private const string Number = @"(?:\d{1,3}(?:\.\d{3})+|\d+),\d{2}";
    private const string Mark = @"(?:Rp\.?|IDR|[-+\u2212\u2013]|\s)*";
    private static readonly Regex MutationAndBalanceRegex = new(
        $@"(?<sign>{Mark})(?<![\d.,])(?<mutation>{Number})(?<bsign>{Mark})(?<balance>{Number})(?!\d)", RegexOptions.Compiled);
    private static readonly Regex OpeningOrTotalRegex = new(@"\b(?:saldo\s+(?:awal|akhir)|total)\b", RegexOptions.Compiled | RegexOptions.IgnoreCase);
    private static readonly Regex TableFurnitureRegex = new(@"\b(?:saldo|mutasi|periode|halaman|page|total)\b", RegexOptions.Compiled | RegexOptions.IgnoreCase);
    private static readonly Regex DigitsRegex = new(@"\d[.,]\d{2}", RegexOptions.Compiled);

    private static readonly NumberFormatInfo IndonesianNumbers = new() { NumberGroupSeparator = ".", NumberDecimalSeparator = "," };

    private readonly ICategoryRuleService _categoryRuleService;
    private readonly ILogger<NeoBankPdfParser> _logger;
    private readonly IStatementImportReport _report;

    public NeoBankPdfParser(ICategoryRuleService categoryRuleService, ILogger<NeoBankPdfParser> logger, IStatementImportReport report)
    {
        _categoryRuleService = categoryRuleService;
        _logger = logger;
        _report = report;
    }

    public async Task<List<TransactionDto>> ParseAsync(Stream fileStream, string? password = null, string? dateFormat = null)
    {
        _logger.LogInformation("Starting PDF parse for NeoBank.");
        var transactions = new List<TransactionDto>();
        var unread = 0;
        decimal? previousBalance = null;

        foreach (var entry in ReadEntries(fileStream, password))
        {
            if (ReadEntry(entry, previousBalance) is { } transaction)
            {
                transactions.Add(transaction);
                previousBalance = transaction.StatementBalance;
                continue;
            }

            previousBalance = null; // the next row no longer follows on from the last one read
            // The period line, the print date, an opening or total line: a date, but not a transaction.
            if (!DigitsRegex.IsMatch(entry) || OpeningOrTotalRegex.IsMatch(entry)) continue;
            unread++;
            // The entry text stays out of the log: it is a line of someone's bank statement.
            _logger.LogWarning("NeoBank entry {Number} looks like a transaction but could not be read.", transactions.Count + unread);
        }
        _report.AddUnreadRows(unread);

        await _categoryRuleService.CategorizeBatchAsync(transactions);

        _logger.LogInformation("NeoBank PDF parsing complete. Parsed {Count} transactions, {Unread} unread.", transactions.Count, unread);
        return transactions;
    }

    /// <summary>The statement text cut at every date, each piece starting with one.</summary>
    private static List<string> ReadEntries(Stream fileStream, string? password)
    {
        using var pdf = password == null
            ? PdfDocument.Open(fileStream)
            : PdfDocument.Open(fileStream, new ParsingOptions { Password = password });
        var text = string.Join(" ", pdf.GetPages().Select(p => p.Text).Where(t => !string.IsNullOrWhiteSpace(t))
            .SelectMany(t => t.Split('\n')).Select(l => l.Trim()));

        var entries = new List<string>();
        foreach (var piece in EntryStartRegex.Split(text).Select(s => s.Trim()))
        {
            var start = DateTimeRegex.Match(piece);
            if (!start.Success) continue;

            // "10 Apr 2025 09:00:00 Tagihan" + "01 Mar 2025 PLN -1.000,00 4.000,00" is one row whose
            // description mentions a date. Only a row that has a time and no money yet can be cut like that.
            if (entries.Count > 0 && !start.Groups["time"].Success && DateTimeRegex.Match(entries[^1]) is { } before &&
                before.Groups["time"].Success && !DigitsRegex.IsMatch(entries[^1]) && !TableFurnitureRegex.IsMatch(entries[^1]))
                entries[^1] += " " + piece;
            else
                entries.Add(piece);
        }
        return entries;
    }

    /// <summary>Reads "date [time] description mutation balance"; null when any part is not clear.</summary>
    private static TransactionDto? ReadEntry(string entry, decimal? previousBalance)
    {
        var start = DateTimeRegex.Match(entry);
        var when = start.Groups["time"].Success ? $"{start.Groups["date"].Value} {start.Groups["time"].Value}" : start.Groups["date"].Value;
        if (StatementDates.Read(when, DateOrder.DayFirst) is not { } date) return null;

        var candidates = new List<(Match Match, decimal Amount, decimal Balance)>();
        for (var m = MutationAndBalanceRegex.Match(entry, start.Length); m.Success;
             m = MutationAndBalanceRegex.Match(entry, m.Groups["mutation"].Index + m.Groups["mutation"].Length))
            candidates.Add((m, Signed(m, "mutation", "sign"), Signed(m, "balance", "bsign")));
        if (candidates.Count == 0) return null;

        // The first pair is the row's own. Later ones come from what follows the last row of a page, such
        // as the totals. A pair that continues the running balance beats both.
        var fit = candidates.FindIndex(c => previousBalance is { } p && p + c.Amount == c.Balance);
        // Three numbers in a row with nothing to check them against: no telling which is the mutation.
        if (fit < 0 && candidates.Count > 1 && candidates[1].Match.Groups["mutation"].Index == candidates[0].Match.Groups["balance"].Index) return null;
        var (match, amount, balance) = candidates[Math.Max(fit, 0)];

        var description = entry[start.Length..match.Index].Trim();
        if (fit < 0 && previousBalance is { } previous && balance != previous)
        {
            // The running balance also settles the direction when the sign was lost in the PDF text, and the
            // amount when the description ends in a digit: "TOKO 12" and "5.000,00" arrive as "TOKO 125.000,00".
            var change = balance - previous;
            var printed = match.Groups["mutation"].Value;
            var expected = Math.Abs(change).ToString("#,##0.00", IndonesianNumbers);
            if (printed == expected) amount = change;
            else if (match.Groups["sign"].Value.Trim().Length == 0 && printed.EndsWith(expected, StringComparison.Ordinal))
                (amount, description) = (change, entry[start.Length..(match.Groups["mutation"].Index + printed.Length - expected.Length)].Trim());
        }

        var flow = amount > 0 ? FlowReader.Credit : FlowReader.Debit;
        return new TransactionDto
        {
            Date = date,
            Description = description,
            Remarks = "",
            Flow = flow,
            Type = amount > 0 ? "Income" : "Expense",
            Category = "Uncategorized",
            AccountName = "NeoBank",
            AmountIdr = Math.Abs(amount),
            Currency = "IDR",
            ExchangeRate = null,
            StatementBalance = balance,
            Balance = balance
        };
    }

    private static decimal Signed(Match match, string number, string sign)
    {
        var value = decimal.Parse(match.Groups[number].Value.Replace(".", "").Replace(',', '.'), NumberStyles.AllowDecimalPoint, CultureInfo.InvariantCulture);
        return match.Groups[sign].Value.Any(c => c is '-' or '\u2212' or '\u2013') ? -value : value;
    }
}
