using PersonalFinance.Application.Interfaces;

namespace PersonalFinance.Application.Services;

/// <summary>Registered per request, so one upload never sees another upload's count.</summary>
public sealed class StatementImportReport : IStatementImportReport
{
    public int UnreadRows { get; private set; }

    public void AddUnreadRows(int count) => UnreadRows += Math.Max(0, count);
}
