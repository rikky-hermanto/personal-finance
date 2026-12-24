using System.Globalization;
using System.Text.RegularExpressions;

/// <summary>
/// Reads money written the Indonesian way (1.234,56), the US way (1,234.56) or plainly (1234.56).
/// Anything else throws: scientific notation has already lost digits, and misplaced separators
/// mean the cell is not the number it looks like.
/// </summary>
public static class CsvAmountParser
{
    // Groups of three with one kind of separator, then optional decimals with the other kind.
    private static readonly Regex Grouped = new(
        @"^(?<lead>\d{1,3})(?<sep>[.,' ])(?<rest>\d{3}(?:\k<sep>\d{3})*)(?:(?!\k<sep>)[.,](?<dec>\d+))?$", RegexOptions.Compiled);
    private static readonly Regex Plain = new(@"^(?<int>\d*)(?:(?<sep>[.,])(?<dec>\d+))?$", RegexOptions.Compiled);
    private static readonly Regex LeadingCurrency = new(@"^(?:Rp\.?|IDR|\$|€|£)\s*", RegexOptions.Compiled | RegexOptions.IgnoreCase);
    private static readonly Regex TrailingCurrency = new(@"\s*(?:Rp\.?|IDR|\$|€|£)$", RegexOptions.Compiled | RegexOptions.IgnoreCase);

    /// <summary>The size of the amount. The flow column carries the direction. Blank is 0.</summary>
    public static decimal Parse(string? amountString) => Math.Abs(ParseSigned(amountString));

    /// <summary>The amount with its sign: a minus on either side, or accounting parentheses. Blank and "-" are 0.</summary>
    public static decimal ParseSigned(string? amountString)
    {
        if (string.IsNullOrWhiteSpace(amountString)) return 0;

        var (digits, negative) = Strip(amountString);
        if (digits.Length == 0 && amountString.Any(c => c is '-' or '\u2212' or '\u2013')) return 0; // accounting format for zero

        var normalized = Normalize(digits);
        if (normalized is not null &&
            decimal.TryParse(normalized, NumberStyles.AllowDecimalPoint, CultureInfo.InvariantCulture, out var amount))
            return negative ? -amount : amount;

        throw new FormatException("Unable to parse amount.");
    }

    public static bool TryParse(string? amountString, out decimal amount)
    {
        var parsed = TryParseSigned(amountString, out amount);
        amount = Math.Abs(amount);
        return parsed;
    }

    public static bool TryParseSigned(string? amountString, out decimal amount)
    {
        try
        {
            amount = ParseSigned(amountString);
            return true;
        }
        catch (FormatException)
        {
            amount = 0;
            return false;
        }
    }

    /// <summary>
    /// The separator in a value such as "50.000", which is fifty thousand if it groups digits and fifty
    /// if it marks decimals. Null when the value reads only one way. Rupiah has no three-digit
    /// decimals, so <see cref="Parse"/> takes the grouping reading.
    /// </summary>
    public static char? AmbiguousSeparator(string? amountString)
    {
        var match = Grouped.Match(Strip(amountString ?? string.Empty).Digits);
        return match.Success && match.Groups["rest"].Length == 3 && !match.Groups["dec"].Success &&
               match.Groups["sep"].ValueSpan[0] is '.' or ',' && match.Groups["lead"].ValueSpan[0] != '0'
            ? match.Groups["sep"].ValueSpan[0]
            : null;
    }

    /// <summary>The character this value can only be using as its decimal mark, or null.</summary>
    public static char? ProvenDecimalSeparator(string? amountString)
    {
        var digits = Strip(amountString ?? string.Empty).Digits;
        if (AmbiguousSeparator(digits) is not null) return null;
        var match = Grouped.Match(digits);
        if (match.Success && match.Groups["dec"].Success) return digits[match.Groups["dec"].Index - 1];
        match = Plain.Match(digits);
        return match.Success && match.Groups["dec"].Success ? match.Groups["sep"].ValueSpan[0] : null;
    }

    private static string? Normalize(string digits)
    {
        var grouped = Grouped.Match(digits);
        // "0.500" is half, not five hundred: a group never starts with zero.
        if (grouped.Success && grouped.Groups["lead"].ValueSpan[0] != '0')
        {
            var whole = grouped.Groups["lead"].Value + string.Concat(grouped.Groups["rest"].Value.Where(char.IsAsciiDigit));
            return grouped.Groups["dec"].Success ? $"{whole}.{grouped.Groups["dec"].Value}" : whole;
        }

        var plain = Plain.Match(digits);
        if (!plain.Success || digits.Length == 0) return null;
        return plain.Groups["dec"].Success ? $"0{plain.Groups["int"].Value}.{plain.Groups["dec"].Value}" : digits;
    }

    /// <summary>Takes off everything around the digits: currency, sign, parentheses, Excel's text mark and the ",-" ending.</summary>
    private static (string Digits, bool Negative) Strip(string input)
    {
        // Every Unicode space (non-breaking ones included) becomes a plain one, so "1 000" groups the same way.
        var s = string.Concat(input.Select(c => char.IsWhiteSpace(c) ? ' ' : c is '\u2212' or '\u2013' ? '-' : c)).Trim();
        var negative = false;
        for (var previous = string.Empty; previous != s;)
        {
            previous = s;
            s = LeadingCurrency.Replace(s, string.Empty);
            s = TrailingCurrency.Replace(s, string.Empty).Trim();
            if (s.StartsWith('(') && s.EndsWith(')')) (s, negative) = (s[1..^1].Trim(), true);
            else if (s.EndsWith(",-", StringComparison.Ordinal)) s = s[..^2]; // "50.000,-" is a round price, not a debit
            else if (s.StartsWith('-')) (s, negative) = (s[1..].Trim(), true);
            else if (s.EndsWith('-')) (s, negative) = (s[..^1].Trim(), true);
            else if (s.StartsWith('+') || s.StartsWith('\'')) s = s[1..].Trim();
        }
        return (s, negative);
    }
}
