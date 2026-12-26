namespace PersonalFinance.Application.Services;

/// <summary>Why a statement could not be read without guessing.</summary>
public enum StatementProblem
{
    MissingHeader,
    DuplicateColumn,
    ColumnShift,
    BrokenQuote,
    UnreadableAmount,
    UnreadableBalance,
    UnreadableDate,
    MissingDate,
    MissingYear,
    AmbiguousDateOrder,
    MixedDateOrder,
    PendingRow,
    UnknownFlow,
    DirectionUnclear,
    ForeignCurrency,
}

/// <summary>
/// A statement holds a value that can only be imported by guessing. The parsers throw this instead of
/// dropping the row or picking a reading, because a wrong amount or date looks like a normal one.
/// <see cref="UserMessage"/> is fixed text plus a line number: it never repeats what the file says,
/// so it is safe to return to the client (ERR-01).
/// </summary>
public sealed class StatementFormatException(StatementProblem problem, int? line = null)
    : FormatException($"Statement not readable: {problem}, line {line?.ToString() ?? "n/a"}.")
{
    public StatementProblem Problem { get; } = problem;

    /// <summary>1-based physical line in the uploaded file, when the problem is on one line.</summary>
    public int? Line { get; } = line;

    public string UserMessage =>
        (Line is { } n ? $"Line {n}: " : string.Empty) + Describe(Problem) + " Nothing was imported.";

    private static string Describe(StatementProblem problem) => problem switch
    {
        StatementProblem.MissingHeader => "The column headings were not found near the top of the file.",
        StatementProblem.DuplicateColumn => "Two columns share the same heading, so it is unclear which one to use.",
        StatementProblem.ColumnShift => "This row has more columns than the headings. An amount or description with a separator in it may need quotes.",
        StatementProblem.BrokenQuote => "A quotation mark is opened and never closed, so the rows after it cannot be told apart.",
        StatementProblem.UnreadableAmount => "The amount is not a clear number.",
        StatementProblem.UnreadableBalance => "The balance is not a clear number.",
        StatementProblem.UnreadableDate => "The date could not be read.",
        StatementProblem.MissingDate => "This row has an amount but no date.",
        StatementProblem.MissingYear => "The dates have no year, and the file does not show which year they belong to.",
        StatementProblem.AmbiguousDateOrder => "The dates could be day first or month first. Choose the date format in Settings, Regional, then upload again.",
        StatementProblem.MixedDateOrder => "This date uses a different day and month order from the rest of the file.",
        StatementProblem.PendingRow => "This transaction is still pending at the bank. Download the statement again once it has a date.",
        StatementProblem.UnknownFlow => "The debit or credit marker was not recognised. Use DB or CR.",
        StatementProblem.DirectionUnclear => "It is unclear whether this money came in or went out. Add a Flow column with DB or CR.",
        StatementProblem.ForeignCurrency => "This amount is not in rupiah and has no clear exchange rate. Fill in the Amount (IDR) column.",
        _ => "The file could not be read.",
    };
}
