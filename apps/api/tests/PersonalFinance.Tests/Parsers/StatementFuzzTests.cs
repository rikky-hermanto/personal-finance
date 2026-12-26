using System.Globalization;
using System.Text;
using Microsoft.Extensions.Logging.Abstractions;
using Moq;
using PersonalFinance.Application.Dtos;
using PersonalFinance.Application.Interfaces;
using PersonalFinance.Application.Services;

namespace PersonalFinance.Tests.Parsers;

/// <summary>
/// Seeded fuzzing: made-up statements, written in the many styles banks and spreadsheets use, must come
/// back exactly. Then one row is damaged at random. The import may refuse the file, but it must never
/// crash another way, and never lose or change a row that was not touched. A failure prints the seed.
/// </summary>
public class StatementFuzzTests
{
    private sealed record Expected(DateTime Date, string Description, string Flow, decimal Amount, decimal Balance);

    private static readonly CultureInfo Indonesian = new("id-ID") { NumberFormat = { NumberGroupSeparator = ".", NumberDecimalSeparator = "," } };
    private static readonly string[] Merchants =
        ["KOPI KENANGAN", "TRSF E-BANKING DB 0102/FTSCY", "Toko \"ABC\"", "GOFOOD; JAKARTA", "Bakmi, Teh & Co", "TARIKAN ATM 01/02", "Café Åre", "BIAYA ADM 15.000"];

    private static List<Expected> Statement(Random random, DateTime from)
    {
        var balance = 0m;
        var date = from;
        return Enumerable.Range(0, random.Next(2, 12)).Select(i =>
        {
            date = date.AddDays(random.Next(0, 3));
            var amount = random.Next(3) switch
            {
                0 => random.Next(1, 2_000) * 1_000m,          // round thousands, where "50.000" goes wrong
                1 => random.Next(1, 999),
                _ => random.Next(1, 2_000_000_000) / 100m,
            };
            var flow = random.Next(2) == 0 ? "CR" : "DB";
            balance += flow == "CR" ? amount : -amount;        // may go below zero
            return new Expected(date, $"{Merchants[random.Next(Merchants.Length)]} #{i}", flow, amount, balance);
        }).ToList();
    }

    private static Func<decimal, string> MoneyStyle(int style) => style switch
    {
        0 => v => v.ToString("0.00", CultureInfo.InvariantCulture),
        1 => v => v.ToString("#,##0.00", CultureInfo.InvariantCulture),
        2 => v => v.ToString("#,##0.00", Indonesian),
        3 => v => v.ToString("0.00", Indonesian),
        4 => v => (v < 0 ? "-Rp" : "Rp") + Math.Abs(v).ToString("#,##0.00", Indonesian),
        5 => v => (v < 0 ? "-" : "") + "Rp. " + Math.Abs(v).ToString(v % 1 == 0 ? "#,##0" : "#,##0.00", Indonesian),
        _ => v => v < 0 ? $"({-v:0.00})".Replace(',', '.') : $" {v.ToString("#,##0.00", CultureInfo.InvariantCulture)} ",
    };

    private static string Cell(string value, char delimiter, bool quote) =>
        quote || value.Contains(delimiter) || value.Contains('"') ? $"\"{value.Replace("\"", "\"\"")}\"" : value;

    private static string[] StandardLines(List<Expected> rows, Random random, Func<DateTime, string> date)
    {
        var (delimiter, money, quote) = (",;\t"[random.Next(3)], MoneyStyle(random.Next(7)), random.Next(2) == 0);
        string Line(params string[] cells) => string.Join(delimiter, cells.Select(c => Cell(c, delimiter, quote)));
        return
        [
            Line("Date", "Item", "Flow", "Type", "Wallet", "Amount", "Amount (IDR)", "Currency", "Balance"),
            .. rows.Select(r => Line(date(r.Date), r.Description, r.Flow, r.Flow == "CR" ? "Income" : "Expense", "BCA", "",
                money(r.Amount), "IDR", money(r.Balance))),
        ];
    }

    private static string[] BcaLines(List<Expected> rows, Random random, bool withPeriod)
    {
        var (delimiter, money) = (",;"[random.Next(2)], MoneyStyle(random.Next(7)));
        string Line(params string[] cells) => string.Join(delimiter, cells.Select(c => Cell(c, delimiter, false)));
        return
        [
            Line("No. Rekening", "=", "'0000000000"),
            withPeriod ? Line("Periode", "=", $"{rows[0].Date:dd'/'MM'/'yyyy} - {rows[^1].Date:dd'/'MM'/'yyyy}") : Line("Nama", "=", "JOHN DOE"),
            Line("Tanggal", "Keterangan", "Cabang", "Jumlah", "", "Saldo"),
            .. rows.Select(r => Line($"'{r.Date:dd'/'MM}", r.Description, "'0000", money(r.Amount), r.Flow, money(r.Balance))),
            Line("Saldo Akhir", "=", money(rows[^1].Balance)),
        ];
    }

    private static Task<List<TransactionDto>> ParseAsync(bool bca, IEnumerable<string> lines, Random random, string? dateFormat = null)
    {
        var stream = new MemoryStream(new UTF8Encoding(random.Next(2) == 0).GetPreamble()
            .Concat(Encoding.UTF8.GetBytes(string.Join(random.Next(2) == 0 ? "\r\n" : "\n", lines))).ToArray());
        IBankStatementParser parser = bca
            ? new BcaCsvParser(Mock.Of<ICategoryRuleService>(), NullLogger<BcaCsvParser>.Instance)
            : new DefaultCsvParser(Mock.Of<ICategoryRuleService>(), NullLogger<DefaultCsvParser>.Instance);
        return parser.ParseAsync(stream, null, dateFormat);
    }

    private static Expected Read(TransactionDto t) => new(t.Date, t.Description, t.Flow, t.AmountIdr, t.StatementBalance ?? 0);

    [Fact]
    public async Task DefaultCsvParser_AnyKnownStyle_ComesBackExactly()
    {
        string[] formats = ["dd'/'MM'/'yyyy", "d'/'M'/'yyyy", "dd'-'MM'-'yyyy", "dd'.'MM'.'yyyy", "yyyy'-'MM'-'dd", "dd MMM yyyy", "d'/'M'/'yy H':'mm"];
        for (var seed = 0; seed < 1500; seed++)
        {
            var random = new Random(seed);
            var rows = Statement(random, new DateTime(random.Next(2020, 2026), random.Next(1, 13), random.Next(1, 28)));
            var format = formats[random.Next(formats.Length)];
            var lines = StandardLines(rows, random, d => d.ToString(format, CultureInfo.InvariantCulture));

            var parsed = await ParseAsync(false, lines, random, "DD/MM/YYYY");
            Assert.True(rows.SequenceEqual(parsed.Select(Read)), $"seed {seed}\n{string.Join('\n', lines)}");
        }
    }

    [Fact]
    public async Task BcaCsvParser_AnyKnownStyle_ComesBackExactly()
    {
        for (var seed = 0; seed < 1500; seed++)
        {
            var random = new Random(seed);
            // With no year in the file, only a statement from the last twelve months can be placed.
            var withPeriod = random.Next(2) == 0;
            var from = withPeriod ? new DateTime(random.Next(2020, 2026), random.Next(1, 13), random.Next(1, 28))
                : DateTime.UtcNow.Date.AddDays(-random.Next(40, 330));
            var rows = Statement(random, from);
            var lines = BcaLines(rows, random, withPeriod);

            var parsed = await ParseAsync(true, lines, random);
            Assert.True(rows.SequenceEqual(parsed.Select(Read)), $"seed {seed}\n{string.Join('\n', lines)}");
        }
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task CsvParsers_OneDamagedRow_NeverChangesTheOthers(bool bca)
    {
        const string noise = ",;\t\"'-.()0159ERpK \u00a0\ufffd";
        var (refused, read) = (0, 0);
        for (var seed = 0; seed < 6000; seed++)
        {
            var random = new Random(seed);
            var rows = Statement(random, new DateTime(2024, random.Next(1, 13), random.Next(1, 28)));
            var lines = bca ? BcaLines(rows, random, withPeriod: true)
                : StandardLines(rows, random, d => d.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture));
            var target = random.Next(rows.Count);
            ref var line = ref lines[target + (bca ? 3 : 1)];
            for (var edits = random.Next(1, 4); edits > 0 && line.Length > 0; edits--)
            {
                var at = random.Next(line.Length);
                line = random.Next(3) switch
                {
                    0 => line.Remove(at, 1),
                    1 => line.Insert(at, noise[random.Next(noise.Length)].ToString()),
                    _ => line[..at], // cut short
                };
            }

            try
            {
                var parsed = (await ParseAsync(bca, lines, random)).Select(Read).ToList();
                var untouched = rows.Where((_, i) => i != target).ToList();
                Assert.True(untouched.All(parsed.Contains) && parsed.Count <= rows.Count, $"seed {seed}\n{string.Join('\n', lines)}");
                read++;
            }
            catch (StatementFormatException)
            {
                refused++;
            }
        }
        // Both outcomes must be common, or the damage is not testing anything.
        Assert.True(refused > 500 && read > 500, $"refused {refused}, read {read}");
    }

    [Fact]
    public void CsvAmountParser_RandomText_ThrowsOnlyFormatExceptionAndTryParseNeverThrows()
    {
        const string alphabet = "0123456789.,-()'+ RpIDR$€eE\u00a0\u2212%";
        for (var seed = 0; seed < 20_000; seed++)
        {
            var random = new Random(seed);
            var text = string.Concat(Enumerable.Range(0, random.Next(0, 40)).Select(_ => alphabet[random.Next(alphabet.Length)]));
            if (!CsvAmountParser.TryParseSigned(text, out _)) Assert.Throws<FormatException>(() => CsvAmountParser.Parse(text));
            CsvAmountParser.AmbiguousSeparator(text);
            CsvAmountParser.ProvenDecimalSeparator(text);
        }
    }
}
