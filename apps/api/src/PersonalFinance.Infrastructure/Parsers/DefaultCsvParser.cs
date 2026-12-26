using System.Globalization;
using System.Text.RegularExpressions;
using PersonalFinance.Application.Dtos;
using PersonalFinance.Application.Interfaces;
using PersonalFinance.Application.Services;
using PersonalFinance.Infrastructure.Parsers;
using PersonalFinance.Infrastructure.Parsers.Signatures;
using Microsoft.Extensions.Logging;

/// <summary>
/// Reads the app's own CSV layout and close variants. A row that can only be read by guessing throws
/// StatementFormatException with its line number; no row with money in it is dropped silently.
/// </summary>
public class DefaultCsvParser : IBankStatementParser
{
    private static readonly Regex SummaryLabel = new(
        @"^\W*(?:grand\s*|sub\s*-?)?(?:total|saldo|balance|opening|closing|ending|jumlah|summary)\b",
        RegexOptions.Compiled | RegexOptions.IgnoreCase);
    private static readonly Regex OpeningBalance = new(@"^\s*initial\s+balance\s*$", RegexOptions.Compiled | RegexOptions.IgnoreCase);
    private static readonly Regex GroupStart = new(@"^[^\d.,]*[1-9]\d{0,2}$", RegexOptions.Compiled);
    private static readonly Regex GroupRest = new(@"^\d{3}(?!\d)", RegexOptions.Compiled);
    private static readonly char[] ForeignSymbols = ['$', '€', '£', '¥'];

    private readonly ICategoryRuleService _categoryRuleService;
    private readonly ILogger<DefaultCsvParser> _logger;

    public DefaultCsvParser(ICategoryRuleService categoryRuleService, ILogger<DefaultCsvParser> logger)
    {
        _categoryRuleService = categoryRuleService;
        _logger = logger;
    }

    public async Task<List<TransactionDto>> ParseAsync(Stream fileStream, string? password = null, string? dateFormat = null)
    {
        _logger.LogInformation("Starting default CSV parsing.");
        var csv = await CsvStatement.ReadAsync(fileStream, StandardCsvSignature.IsHeader);
        var columns = Columns.From(csv.Header);
        foreach (var row in csv.Rows)
        {
            CsvStatement.RejectShiftedColumns(row, csv.Header.Cells.Length);
            RejectSplitThousands(row, csv.Header.Cells.Length, columns);
        }

        var idrAmounts = new MoneyColumn(csv.Rows.Select(r => r.Cell(columns.AmountIdr)), StatementProblem.UnreadableAmount);
        var amounts = new MoneyColumn(csv.Rows.Select(r => r.Cell(columns.Amount)), StatementProblem.UnreadableAmount);
        var balances = new MoneyColumn(csv.Rows.Select(r => r.Cell(columns.Balance)), StatementProblem.UnreadableBalance);

        var rows = csv.Rows.Where(r => IsTransaction(r, columns)).ToList();
        var order = StatementDates.ResolveOrder(
            rows.Select(r => (r.Line, r.Cell(columns.Date))).ToList(), StatementDates.OrderOf(dateFormat));

        var read = rows.Select(row => (Row: row, Amount: ReadAmount(row, columns, idrAmounts, amounts))).ToList();
        // When some amounts carry a minus, the file marks direction by sign, so its other amounts are money in.
        var signed = read.Any(r => r.Amount.Value < 0);

        var transactions = new List<TransactionDto>(read.Count);
        foreach (var (row, amount) in read)
        {
            var date = StatementDates.Read(row.Cell(columns.Date), order)
                ?? throw new StatementFormatException(StatementProblem.UnreadableDate, row.Line);
            var (description, remarks) = Describe(row, columns);
            var flow = ReadFlow(row, columns, amount.Value, signed);
            var type = row.Cell(columns.Type);
            // The preview counts an "Initial Balance" row apart by its label, so its blank type is left alone.
            if (type.Length == 0 && !OpeningBalance.IsMatch(description))
                type = TransactionTypeClassifier.Classify(description, flow);
            var balance = balances.ReadOptional(row.Cell(columns.Balance), row.Line);

            transactions.Add(new TransactionDto
            {
                Date = date,
                Description = description,
                Remarks = remarks,
                Flow = flow,
                Type = type,
                Category = OrDefault(row.Cell(columns.Category), "Uncategorized"),
                AccountName = OrDefault(row.Cell(columns.Account), "-"),
                AmountIdr = Math.Abs(amount.Value),
                Currency = amount.Currency,
                ExchangeRate = amount.Rate,
                StatementBalance = balance,
                Balance = balance ?? 0
            });
        }

        await _categoryRuleService.CategorizeBatchAsync(transactions);

        _logger.LogInformation("Default CSV parsing complete. Parsed {Count} transactions.", transactions.Count);
        return transactions;
    }

    /// <summary>False for notes, disclaimers and total lines. A row with an amount but no usable date throws.</summary>
    private static bool IsTransaction(CsvRow row, Columns columns)
    {
        var date = row.Cell(columns.Date);
        if (date.Length > 0 && Enum.GetValues<DateOrder>().Any(o => StatementDates.Read(date, o) is not null)) return true;

        var hasMoney = new[] { columns.AmountIdr, columns.Amount }
            .Any(c => !CsvAmountParser.TryParse(row.Cell(c), out var amount) || amount != 0);
        if (!hasMoney || SummaryLabel.IsMatch(date)) return false;
        if (date.Length > 0) throw new StatementFormatException(StatementProblem.UnreadableDate, row.Line);

        // Undated: a total line has a label and no direction. Anything else is a transaction missing its date.
        var isTotal = row.Cell(columns.Flow).Length == 0 &&
                      (SummaryLabel.IsMatch(Describe(row, columns).Description) || Describe(row, columns).Description.Length == 0);
        return isTotal ? false : throw new StatementFormatException(StatementProblem.MissingDate, row.Line);
    }

    /// <summary>
    /// "50,000" without quotes in a comma file is two cells, 50 and 000. When the row does not end in extra
    /// text, only its width shows it: too many or too few cells, and an amount followed by three digits.
    /// </summary>
    private static void RejectSplitThousands(CsvRow row, int width, Columns columns)
    {
        if (row.Cells.Length == width) return;
        foreach (var column in new[] { columns.Amount, columns.AmountIdr }.Where(c => c >= 0))
            if (GroupStart.IsMatch(row.Cell(column)) && GroupRest.IsMatch(row.Cell(column + 1)))
                throw new StatementFormatException(StatementProblem.ColumnShift, row.Line);
    }

    private static (string Description, string Remarks) Describe(CsvRow row, Columns columns)
    {
        // Prefer Item (merchant name) or Description over Remarks (transaction details)
        var item = OrDefault(row.Cell(columns.Item), row.Cell(columns.Description));
        var remarks = row.Cell(columns.Remarks);
        return item.Length > 0 ? (item, remarks) : (remarks, string.Empty);
    }

    private readonly record struct RowAmount(decimal Value, string Currency, decimal? Rate);

    /// <summary>The rupiah amount: the IDR column, or the original amount times its rate.</summary>
    private static RowAmount ReadAmount(CsvRow row, Columns columns, MoneyColumn idrAmounts, MoneyColumn amounts)
    {
        var line = row.Line;
        var currencyCell = row.Cell(columns.Currency);
        var currency = currencyCell.TrimEnd('.').ToUpperInvariant() is "" or "RP" or "RUPIAH" ? "IDR" : currencyCell.ToUpperInvariant();
        if (currency.Length != 3 || !currency.All(char.IsAsciiLetterUpper))
            throw new StatementFormatException(currency.Any(char.IsAsciiDigit) ? StatementProblem.ColumnShift : StatementProblem.ForeignCurrency, line);

        // "15.800" is a normal rupiah rate and "108.345" a normal yen one, so a rate that reads two ways is no rate.
        var rateCell = row.Cell(columns.Rate);
        decimal? rate = CsvAmountParser.AmbiguousSeparator(rateCell) is null &&
                        CsvAmountParser.TryParse(rateCell, out var r) && r > 0 ? r : null;

        if (row.Cell(columns.AmountIdr) is { Length: > 0 } idr && idr.IndexOfAny(ForeignSymbols) < 0)
            return new(idrAmounts.ReadSigned(row.Cell(columns.AmountIdr), line), currency, rate);

        var original = amounts.ReadSigned(row.Cell(columns.Amount), line);
        var isForeign = currency != "IDR" || (rateCell.Length > 0 && rate != 1) ||
                        (row.Cell(columns.Amount) + row.Cell(columns.AmountIdr)).IndexOfAny(ForeignSymbols) >= 0;
        if (!isForeign || (original == 0 && row.Cell(columns.AmountIdr).Length == 0)) return new(original, currency, rate);
        // Wise prints the rate of the exchange it made, so a USD to EUR rate says nothing about rupiah.
        var rateIsForAnotherCurrency = row.Cell(columns.ExchangeTo) is { Length: > 0 } to && !to.Equals("IDR", StringComparison.OrdinalIgnoreCase);
        if (rate is null || rateIsForAnotherCurrency || currencyCell.Length > 0 && currency == "IDR")
            throw new StatementFormatException(StatementProblem.ForeignCurrency, line);
        return new(Math.Round(original * rate.Value, 2), currency, rate);
    }

    private static string ReadFlow(CsvRow row, Columns columns, decimal amount, bool signed)
    {
        var marker = row.Cell(columns.Flow);
        if (marker.Length > 0) return FlowReader.Read(marker, amount, row.Line);
        if (amount == 0) return FlowReader.Debit; // moves no money; the preview sets it aside
        var bySign = !signed ? null : amount < 0 ? FlowReader.Debit : FlowReader.Credit;
        var byType = row.Cell(columns.Type).ToUpperInvariant() switch
        {
            "INCOME" => FlowReader.Credit,
            "EXPENSE" => FlowReader.Debit,
            _ => null,
        };
        // One refund written as -10,000 makes the file look signed, while its plain amounts still follow the type.
        if (bySign is not null && byType is not null && bySign != byType)
            throw new StatementFormatException(StatementProblem.DirectionUnclear, row.Line);
        return bySign ?? byType ?? throw new StatementFormatException(StatementProblem.DirectionUnclear, row.Line);
    }

    private static string OrDefault(string value, string fallback) => value.Length == 0 ? fallback : value;

    /// <summary>Column positions by heading; -1 when the file has no such column.</summary>
    private sealed record Columns(int Date, int Item, int Description, int Remarks, int Flow, int Type, int Category,
        int Account, int Amount, int AmountIdr, int Currency, int Rate, int ExchangeTo, int Balance)
    {
        public static Columns From(CsvRow header)
        {
            var names = header.Cells.Select(Normalize).ToList();

            int Find(params string[] headings)
            {
                foreach (var heading in headings)
                {
                    var matches = names.Count(n => n == heading);
                    if (matches > 1) throw new StatementFormatException(StatementProblem.DuplicateColumn, header.Line);
                    if (matches == 1) return names.IndexOf(heading);
                }
                return -1;
            }

            return new Columns(
                Date: Find("DATE"), Item: Find("ITEM"), Description: Find("DESCRIPTION"), Remarks: Find("REMARKS"),
                Flow: Find("FLOW"), Type: Find("TYPE"), Category: Find("CATEGORY"),
                Account: Find("WALLET", "BANKACCOUNT", "BANK", "ACCOUNT"),
                Amount: Find("AMOUNT"), AmountIdr: Find("AMOUNTIDR"), Currency: Find("CURRENCY"),
                Rate: Find("EXCRATE", "EXCHANGERATE"), ExchangeTo: Find("EXCHANGETO"),
                Balance: Find("BALANCE", "RUNNINGBALANCE", "STATEMENTBALANCE", "BANKRUNNINGBALANCE"));
        }

        // Letters and digits only: "Exc.\nRate", "Amount (IDR)" and headings with non-breaking spaces all match.
        private static string Normalize(string heading) =>
            string.Concat(heading.Where(char.IsLetterOrDigit)).ToUpper(CultureInfo.InvariantCulture);
    }
}
