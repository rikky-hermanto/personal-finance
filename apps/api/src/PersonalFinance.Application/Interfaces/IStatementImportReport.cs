namespace PersonalFinance.Application.Interfaces;

/// <summary>
/// Collects what one upload could not read, for the preview to show. Used for PDFs and screenshots,
/// which the user cannot correct and upload again; a CSV problem throws StatementFormatException instead.
/// </summary>
public interface IStatementImportReport
{
    /// <summary>Lines that looked like transactions and were left out of the result.</summary>
    int UnreadRows { get; }

    void AddUnreadRows(int count);
}
