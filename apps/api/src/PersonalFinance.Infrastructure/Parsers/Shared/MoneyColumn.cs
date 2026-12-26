using PersonalFinance.Application.Services;

namespace PersonalFinance.Infrastructure.Parsers;

/// <summary>
/// Reads the cells of one money column together. "50.000" alone is fifty thousand, but beside
/// "1234.50", where the dot marks decimals, it could be either, so that cell is refused.
/// </summary>
internal sealed class MoneyColumn
{
    private readonly HashSet<char> _provenDecimalSeparators;
    private readonly StatementProblem _problem;

    public MoneyColumn(IEnumerable<string?> cells, StatementProblem problem)
    {
        _provenDecimalSeparators = cells.Select(CsvAmountParser.ProvenDecimalSeparator).OfType<char>().ToHashSet();
        _problem = problem;
    }

    public decimal ReadSigned(string? cell, int line)
    {
        if (CsvAmountParser.AmbiguousSeparator(cell) is { } separator && _provenDecimalSeparators.Contains(separator))
            throw new StatementFormatException(_problem, line);
        return CsvAmountParser.TryParseSigned(cell, out var amount) ? amount : throw new StatementFormatException(_problem, line);
    }

    /// <summary>A blank or "-" cell is null: "no balance" and "balance of zero" are different answers for duplicate matching.</summary>
    public decimal? ReadOptional(string? cell, int line) =>
        string.IsNullOrWhiteSpace(cell) || cell.Trim() is "-" ? null : ReadSigned(cell, line);
}
