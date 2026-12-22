using PersonalFinance.Application.Dtos;
using PersonalFinance.Domain.Entities;

namespace PersonalFinance.Application.Services;

/// <summary>
/// "Am I spending more than usual?" — pure, so any day of the month can be tested.
/// The month so far is compared with the same days of the three months before it. Comparing it with
/// whole months would show "less than usual" for most of every month.
/// </summary>
public static class VarianceCalculator
{
    private const int TrailingMonthCount = 3;

    /// <param name="spending">Spending rows only: no income, no saving or investing.</param>
    /// <param name="today">The day the comparison runs through.</param>
    public static VarianceExplainerDto Compute(IReadOnlyCollection<Transaction> spending, DateTime today)
    {
        var monthStart = new DateTime(today.Year, today.Month, 1);
        var daysInMonth = DateTime.DaysInMonth(today.Year, today.Month);

        // On the last day of a short month the month is complete, so it is compared with complete
        // months: 28 February must not drop the 29th to 31st of the months before it.
        var throughDay = today.Day == daysInMonth ? 31 : today.Day;

        var current = spending.Where(t => t.Date >= monthStart && t.Date < today.Date.AddDays(1)).ToList();
        var trailing = Enumerable.Range(1, TrailingMonthCount)
            .Select(back => monthStart.AddMonths(-back))
            .Select(m => spending.Where(t => t.Date.Year == m.Year && t.Date.Month == m.Month).ToList())
            .ToList();

        var drivers = current.Concat(trailing.SelectMany(m => m))
            .Select(t => t.Category)
            .Distinct()
            .Select(category =>
            {
                var spent = Sum(current, category);
                var fullMonths = trailing.Select(m => Sum(m, category)).ToList();
                var usualToDate = trailing.Average(m => Sum(m.Where(t => t.Date.Day <= throughDay), category));
                return new VarianceDriverDto(
                    category,
                    Math.Round(spent, 0),
                    Math.Round(fullMonths.Average(), 0),
                    Math.Round(spent - usualToDate, 0),
                    // Whole months: a bill that usually lands later in the month is not a one-off.
                    fullMonths.Count(m => m > 0) <= 1,
                    Math.Round(usualToDate, 0));
            })
            // A category usually paid later this month has no difference yet, but its monthly average is
            // still needed (Macro Lab builds the household basket from it).
            .Where(d => d.Delta != 0 || d.TrailingAvg > 0)
            .OrderByDescending(d => Math.Abs(d.Delta))
            .ToList();

        var currentTotal = current.Sum(t => t.AmountIdr);
        var usualTotal = trailing.Average(m => m.Where(t => t.Date.Day <= throughDay).Sum(t => t.AmountIdr));
        var delta = currentTotal - usualTotal;

        return new VarianceExplainerDto(
            Math.Round(currentTotal, 0),
            Math.Round(trailing.Average(m => m.Sum(t => t.AmountIdr)), 0),
            Math.Round(delta, 0),
            usualTotal != 0 ? Math.Round(delta / usualTotal * 100m, 1) : 0m,
            drivers,
            Math.Round(usualTotal, 0),
            today.Day);
    }

    private static decimal Sum(IEnumerable<Transaction> rows, string category) =>
        rows.Where(t => t.Category == category).Sum(t => t.AmountIdr);
}
