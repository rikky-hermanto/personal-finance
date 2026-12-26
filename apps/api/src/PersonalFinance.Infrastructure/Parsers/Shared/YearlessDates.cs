using PersonalFinance.Application.Services;

namespace PersonalFinance.Infrastructure.Parsers;

/// <summary>
/// Works out the year for statements that print only day and month (BCA). A December statement
/// imported in January belongs to last year, and one that runs over New Year spans two.
/// </summary>
internal static class YearlessDates
{
    // Without a clear gap in the calendar there is no telling where the statement starts.
    private const int SmallestGapDays = 120;
    private const int YearsBack = 8; // two leap years, so 29 February always finds one

    /// <summary>Year per date, in input order, from the statement period in the file.</summary>
    public static DateTime ResolveWithin(int day, int month, DateTime from, DateTime to, int line)
    {
        for (var year = to.Year; year >= from.Year; year--)
            if (ToDate(year, month, day) is { } date && date >= from && date <= to) return date;
        throw new StatementFormatException(StatementProblem.UnreadableDate, line);
    }

    /// <summary>
    /// The latest reading in which no date is in the future. The rows fill part of the calendar; the
    /// longest empty stretch, wrapping past December, is what lies outside the statement.
    /// </summary>
    public static Func<int, int, DateTime> Infer(IReadOnlyCollection<(int Day, int Month)> dates, DateTime today)
    {
        const int leapYear = 2000;
        var days = dates.Select(d => new DateTime(leapYear, d.Month, d.Day).DayOfYear).Distinct().Order().ToList();
        if (days.Count == 0) return (_, _) => throw new StatementFormatException(StatementProblem.MissingYear);

        var gaps = days.Select((d, i) => (Start: days[(i + 1) % days.Count], Length: (days[(i + 1) % days.Count] - d + 366) % 366)).ToList();
        var (first, longest) = days.Count == 1 ? (days[0], 366) : gaps.MaxBy(g => g.Length);
        if (longest < SmallestGapDays) throw new StatementFormatException(StatementProblem.MissingYear);

        // Dates from `first` to 31 December are in the opening year; any before it are in the next one.
        // One day of slack: Indonesia is already on tomorrow's date while UTC is on today's.
        for (var openingYear = today.Year; openingYear >= today.Year - YearsBack; openingYear--)
        {
            var year = openingYear;
            DateTime? Resolve(int day, int month) =>
                ToDate(new DateTime(leapYear, month, day).DayOfYear >= first ? year : year + 1, month, day);

            if (dates.All(d => Resolve(d.Day, d.Month) is { } date && date <= today.Date.AddDays(1)))
                return (day, month) => Resolve(day, month)!.Value;
        }
        throw new StatementFormatException(StatementProblem.MissingYear);
    }

    private static DateTime? ToDate(int year, int month, int day) =>
        day <= DateTime.DaysInMonth(year, month) ? new DateTime(year, month, day, 0, 0, 0, DateTimeKind.Utc) : null;
}
