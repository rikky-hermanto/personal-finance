using System.Text;
using System.Text.RegularExpressions;
using PersonalFinance.Application.Services;

namespace PersonalFinance.Infrastructure.Parsers;

internal sealed record CsvRow(int Line, string[] Cells)
{
    public string Cell(int index) => index >= 0 && index < Cells.Length ? Cells[index].Trim() : string.Empty;
    public bool IsBlank => Cells.All(string.IsNullOrWhiteSpace);
}

/// <summary>
/// Splits a statement CSV into rows with their line numbers. Written by hand because CsvHelper, set up to
/// tolerate messy files, joins the rows after an unclosed quote into one cell without saying so.
/// Here that throws, and a quote inside an unquoted cell (Toko "ABC") is plain text.
/// </summary>
internal sealed record CsvStatement(IReadOnlyList<CsvRow> Preamble, CsvRow Header, IReadOnlyList<CsvRow> Rows)
{
    private static readonly Encoding StrictUtf8 = new UTF8Encoding(false, throwOnInvalidBytes: true);

    static CsvStatement() => Encoding.RegisterProvider(CodePagesEncodingProvider.Instance);

    /// <summary>UTF-8 when the bytes are valid UTF-8, otherwise Windows-1252, the two encodings UploadFileValidator lets in.</summary>
    public static async Task<string> ReadTextAsync(Stream stream)
    {
        using var buffer = new MemoryStream();
        await stream.CopyToAsync(buffer);
        var bytes = buffer.ToArray();
        try
        {
            return StrictUtf8.GetString(bytes).TrimStart('\uFEFF');
        }
        catch (DecoderFallbackException)
        {
            return Encoding.GetEncoding(1252).GetString(bytes);
        }
    }

    /// <summary>Finds the header in the first lines, as the bank signatures do, and splits what follows by its delimiter.</summary>
    public static async Task<CsvStatement> ReadAsync(Stream stream, Func<HashSet<string>, bool> isHeader)
    {
        var text = await ReadTextAsync(stream);
        var preamble = new List<CsvRow>();
        var start = 0;
        for (var line = 1; line <= BankProbeContextFactory.CsvScanLines && start < text.Length; line++)
        {
            var end = text.AsSpan(start).IndexOfAny('\r', '\n') is var i and >= 0 ? start + i : text.Length;
            var content = text[start..end];
            if (isHeader(CsvTokenizer.Tokenize(content)))
            {
                var records = Split(text, start, line, DetectDelimiter(content));
                var rows = records.Skip(1).Where(r => !r.IsBlank).ToList();
                foreach (var row in rows) RejectSwallowedRows(row, records[0].Cells.Length, DetectDelimiter(content));
                return new CsvStatement(preamble, records[0], rows);
            }
            preamble.Add(new CsvRow(line, content.Split(DetectDelimiter(content))));
            start = end + (end + 1 < text.Length && text[end] == '\r' && text[end + 1] == '\n' ? 2 : 1);
        }
        throw new StatementFormatException(StatementProblem.MissingHeader);
    }

    /// <summary>Extra filled cells mean a separator inside an unquoted value pushed the columns sideways.</summary>
    public static void RejectShiftedColumns(CsvRow row, int columns)
    {
        if (row.Cells.Skip(columns).Any(c => !string.IsNullOrWhiteSpace(c)))
            throw new StatementFormatException(StatementProblem.ColumnShift, row.Line);
    }

    private static char DetectDelimiter(string line) =>
        new[] { ',', ';', '\t' }.MaxBy(d => line.Count(c => c == d)); // the first wins a tie

    private static readonly Regex DateAtStart = new(
        @"^(?<quote>[' ]*""?)\d{1,4}(?:[/.\-]\d{1,2}(?:[/.\-]\d{1,4})?|[ \-][A-Za-z]{3,9}(?:[ \-]\d{2,4})?)[^,;\t""]{0,16}(?<next>.?)", RegexOptions.Compiled);

    /// <summary>
    /// A note may hold a line break. But when a quote is never closed, the next row's own quote closes it,
    /// and two transactions become one. The sign of that is a line inside the cell that starts like a row:
    /// a quoted date, or a date and then a separator. A whole row's worth of separators says the same.
    /// </summary>
    private static void RejectSwallowedRows(CsvRow row, int columns, char delimiter)
    {
        foreach (var cell in row.Cells.Where(c => c.AsSpan().IndexOfAny('\r', '\n') >= 0))
        {
            var startsLikeRow = cell.Split('\r', '\n').Skip(1).Select(l => DateAtStart.Match(l))
                .Any(m => m.Success && (m.Groups["quote"].Value.Contains('"') || m.Groups["next"].Value == delimiter.ToString()));
            if (startsLikeRow || cell.Count(c => c == delimiter) >= Math.Max(1, columns - 1))
                throw new StatementFormatException(StatementProblem.BrokenQuote, row.Line);
        }
    }

    private static List<CsvRow> Split(string text, int position, int line, char delimiter)
    {
        var records = new List<CsvRow>();
        var cells = new List<string>();
        var cell = new StringBuilder();
        var rowLine = line;

        while (position < text.Length)
        {
            // One cell per turn: quoted when its first character other than a space is a quote.
            var first = position;
            while (first < text.Length && text[first] == ' ') first++;
            if (first < text.Length && text[first] == '"')
                position = ReadQuoted(text, first + 1, delimiter, cell, ref line);

            while (position < text.Length && text[position] != delimiter && text[position] is not ('\r' or '\n'))
                cell.Append(text[position++]);

            cells.Add(cell.ToString());
            cell.Clear();

            if (position < text.Length && text[position] == delimiter)
            {
                position++;
                if (position < text.Length) continue;
                cells.Add(string.Empty); // the file ends on a separator
            }

            if (position < text.Length) position += IsCrLf(text, position) ? 2 : 1;
            records.Add(new CsvRow(rowLine, [.. cells]));
            cells.Clear();
            rowLine = ++line;
        }
        return records;
    }

    /// <summary>Appends the quoted value and returns the position after its closing quote.</summary>
    private static int ReadQuoted(string text, int position, char delimiter, StringBuilder cell, ref int line)
    {
        var openedOn = line;
        for (; position < text.Length; position++)
        {
            var c = text[position];
            if (c == '"')
            {
                if (position + 1 < text.Length && text[position + 1] == '"') position++; // "" is one quote
                else
                {
                    var next = position + 1;
                    while (next < text.Length && text[next] == ' ') next++;
                    if (next >= text.Length || text[next] == delimiter || text[next] is '\r' or '\n') return next;
                    // Anything else after it: a quote that was never escaped, so it belongs to the text.
                }
            }
            else if (c == '\n' || (c == '\r' && !IsCrLf(text, position))) line++;
            cell.Append(c);
        }
        throw new StatementFormatException(StatementProblem.BrokenQuote, openedOn);
    }

    private static bool IsCrLf(string text, int position) =>
        text[position] == '\r' && position + 1 < text.Length && text[position + 1] == '\n';
}
