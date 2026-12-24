using PersonalFinance.Application.Services;

namespace PersonalFinance.Infrastructure.Parsers;

/// <summary>Turns the debit and credit markers banks use into the stored "DB" or "CR".</summary>
internal static class FlowReader
{
    public const string Debit = "DB";
    public const string Credit = "CR";

    /// <summary>Null when the marker is not one we know.</summary>
    public static string? Normalize(string? marker) => marker?.Trim(' ', '"', '\'', '.').ToUpperInvariant() switch
    {
        "DB" or "D" or "DR" or "DEBIT" or "DEBET" or "OUT" or "KELUAR" => Debit,
        "CR" or "C" or "K" or "CREDIT" or "KREDIT" or "IN" or "MASUK" => Credit,
        _ => null,
    };

    /// <summary>Reads the marker and refuses a credit with a minus sign: one of the two is wrong.</summary>
    public static string Read(string marker, decimal signedAmount, int line)
    {
        var flow = Normalize(marker) ?? throw new StatementFormatException(StatementProblem.UnknownFlow, line);
        if (flow == Credit && signedAmount < 0) throw new StatementFormatException(StatementProblem.DirectionUnclear, line);
        return flow;
    }
}
