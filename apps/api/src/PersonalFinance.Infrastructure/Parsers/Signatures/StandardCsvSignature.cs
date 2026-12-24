namespace PersonalFinance.Infrastructure.Parsers.Signatures;

public sealed class StandardCsvSignature : IBankSignature
{
    public string BankKey => BankKeys.Standard;

    public bool AppliesTo(string contentType) =>
        contentType.StartsWith("text/csv", StringComparison.OrdinalIgnoreCase);

    public bool Matches(BankProbeContext ctx) => ctx.CsvTokenizedLines.Any(IsHeader);

    /// <summary>Shared with DefaultCsvParser, so a file recognised here is read from the same header line.</summary>
    internal static bool IsHeader(HashSet<string> tokens) =>
        tokens.Contains("DATE") &&
        (tokens.Contains("ITEM") || tokens.Contains("DESCRIPTION")) &&
        tokens.Contains("AMOUNT");
}
