using System.Globalization;
using System.Text.RegularExpressions;
using PersonalFinance.Application.Services;

namespace PersonalFinance.Infrastructure.Parsers;

internal enum DateOrder { DayFirst, MonthFirst, YearFirst }

/// <summary>
/// Reads statement dates as the clock time printed on the statement, marked UTC (see StatementDate).
/// Numeric dates such as 05/01/2024 are read in one order for the whole file, never row by row.
/// </summary>
internal static class StatementDates
{
    private const int EarliestYear = 1990; // older than any statement a bank can export; catches 01/01/0024 and 1900 serials

    private const string Time =
        @"(?:[T ,]+(?<h>\d{1,2})[:.](?<mi>\d{2})(?:[:.](?<s>\d{2})(?:[.,]\d+)?)?\s*(?<ap>[AaPp]\.?[Mm]\.?)?\s*(?:Z|WIB|WITA|WIT|UTC|GMT|[+-]\d{2}:?\d{2})?)?$";

    private static readonly Regex Numeric = new(@"^(?<a>\d{1,4})(?<sep>[/.\-])(?<b>\d{1,2})\k<sep>(?<c>\d{1,4})" + Time, RegexOptions.Compiled);
    private static readonly Regex DayNameYear = new(@"^(?<d>\d{1,2})[ \-/]*(?<m>[A-Za-z]{3,})\.?[ \-/,]*(?<y>\d{4}|\d{2})" + Time, RegexOptions.Compiled);
    private static readonly Regex NameDayYear = new(@"^(?<m>[A-Za-z]{3,})\.? +(?<d>\d{1,2}),? +(?<y>\d{4})" + Time, RegexOptions.Compiled);
    private static readonly Regex YearNameDay = new(@"^(?<y>\d{4})[ \-](?<m>[A-Za-z]{3,})\.?[ \-](?<d>\d{1,2})" + Time, RegexOptions.Compiled);

    private static readonly string[][] MonthNames =
    [
        ["january", "januari"], ["february", "februari", "pebruari"], ["march", "maret"], ["april"], ["may", "mei"],
        ["june", "juni"], ["july", "juli"], ["august", "agustus", "agt", "ags"], ["september"],
        ["october", "oktober"], ["november", "nopember"], ["december", "desember"],
    ];

    /// <summary>1 to 12 for an English or Indonesian month name or its short form, otherwise 0.</summary>
    public static int MonthNumber(string name) => name.Length < 3
        ? 0
        : 1 + Array.FindIndex(MonthNames, names => names.Any(n => n.StartsWith(name, StringComparison.OrdinalIgnoreCase)));

    /// <summary>The order named by a setting such as "DD/MM/YYYY", or null when it names none.</summary>
    public static DateOrder? OrderOf(string? format) => format?.Trim().ToUpperInvariant() is not { Length: > 0 } f
        ? null
        : f[0] switch { 'D' => DateOrder.DayFirst, 'M' => DateOrder.MonthFirst, 'Y' => DateOrder.YearFirst, _ => null };

    /// <summary>
    /// The one order that reads every date in the file. A date such as 25/01/2024 settles it; otherwise the
    /// user's setting does. With neither, the file is refused rather than guessed.
    /// </summary>
    public static DateOrder ResolveOrder(IReadOnlyList<(int Line, string Text)> dates, DateOrder? preferred)
    {
        var undecided = dates.Where(d => Read(d.Text, DateOrder.DayFirst) != Read(d.Text, DateOrder.MonthFirst) ||
                                         Read(d.Text, DateOrder.DayFirst) != Read(d.Text, DateOrder.YearFirst)).ToList();
        if (undecided.Count == 0) return preferred ?? DateOrder.DayFirst; // every date reads the same way, or not at all

        var possible = Enum.GetValues<DateOrder>().Where(o => undecided.All(d => Read(d.Text, o) is not null)).ToList();
        if (possible.Count == 0)
        {
            // Name the first line the earlier ones rule out.
            var left = Enum.GetValues<DateOrder>().ToList();
            var culprit = undecided.First(d => (left = left.Where(o => Read(d.Text, o) is not null).ToList()).Count == 0);
            throw new StatementFormatException(StatementProblem.MixedDateOrder, culprit.Line);
        }
        if (possible.Count == 1) return possible[0];

        DateOrder? chosen = preferred is { } p && possible.Contains(p) ? p
            : undecided.Any(d => Numeric.Match(d.Text).Groups["ap"].Success) && possible.Contains(DateOrder.MonthFirst) ? DateOrder.MonthFirst
            : possible.All(o => undecided.All(d => Read(d.Text, o) == Read(d.Text, possible[0]))) ? possible[0]
            : null;

        // 24-03-15 reads as 2015 or 2024 depending on which end is the year. A statement is
        // normally recent, so a chosen reading that is years older than another one is not safe.
        if (chosen is null || possible.Any(o => (o == DateOrder.YearFirst) != (chosen == DateOrder.YearFirst) &&
                                                undecided.Max(d => Read(d.Text, o)) > undecided.Max(d => Read(d.Text, chosen.Value))))
            throw new StatementFormatException(StatementProblem.AmbiguousDateOrder, undecided[0].Line);
        return chosen.Value;
    }

    /// <summary>Null when the text is not a complete, real date in this order.</summary>
    public static DateTime? Read(string text, DateOrder order)
    {
        text = text.Trim(' ', '"', '\'');
        foreach (var named in new[] { DayNameYear, NameDayYear, YearNameDay })
            if (named.Match(text) is { Success: true } n)
                return Build(FullYear(n.Groups["y"].Value), MonthNumber(n.Groups["m"].Value), Int(n.Groups["d"]), n);

        if (Numeric.Match(text) is not { Success: true } m) return null;
        var (a, b, c) = (m.Groups["a"], m.Groups["b"], m.Groups["c"]);
        if (a.Length == 4) return c.Length <= 2 ? Build(Int(a), Int(b), Int(c), m) : null; // 2024-01-05 has one reading
        if (a.Length > 2) return null;
        return order switch
        {
            DateOrder.DayFirst => Build(FullYear(c.Value), Int(b), Int(a), m),
            DateOrder.MonthFirst => Build(FullYear(c.Value), Int(a), Int(b), m),
            // A two-digit year first is only ever written with dashes: 24-01-05.
            _ => a.Length == 2 && c.Length == 2 && m.Groups["sep"].Value == "-" ? Build(FullYear(a.Value), Int(b), Int(c), m) : null,
        };
    }

    private static int Int(Group g) => int.Parse(g.ValueSpan, NumberStyles.None, CultureInfo.InvariantCulture);

    private static int FullYear(string year) => year.Length switch
    {
        4 => int.Parse(year, CultureInfo.InvariantCulture),
        2 => 2000 + int.Parse(year, CultureInfo.InvariantCulture),
        _ => 0,
    };

    private static DateTime? Build(int year, int month, int day, Match time)
    {
        if (year < EarliestYear || year > DateTime.UtcNow.Year + 1 || month is < 1 or > 12) return null;
        if (day < 1 || day > DateTime.DaysInMonth(year, month)) return null;
        var date = new DateTime(year, month, day, 0, 0, 0, DateTimeKind.Utc);
        if (!time.Groups["h"].Success) return date;

        var (hour, minute) = (Int(time.Groups["h"]), Int(time.Groups["mi"]));
        var second = time.Groups["s"].Success ? Int(time.Groups["s"]) : 0;
        if (time.Groups["ap"].Success)
        {
            if (hour is < 1 or > 12) return null;
            hour = hour % 12 + (time.Groups["ap"].Value[0] is 'P' or 'p' ? 12 : 0);
        }
        return hour > 23 || minute > 59 || second > 59 ? null : date.Add(new TimeSpan(hour, minute, second));
    }
}
