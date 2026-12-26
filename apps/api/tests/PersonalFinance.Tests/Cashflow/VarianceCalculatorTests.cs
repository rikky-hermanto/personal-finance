using PersonalFinance.Application.Dtos;
using PersonalFinance.Application.Services;
using PersonalFinance.Domain.Entities;

namespace PersonalFinance.Tests.Cashflow;

/// <summary>Which days are compared, with totals worked out by hand. Months: July, August, September against October 2026.</summary>
public sealed class VarianceCalculatorTests
{
    private static Transaction Tx(string date, string category, decimal amount) =>
        new() { Date = DateTime.Parse(date), Category = category, AmountIdr = amount, Type = "Expense" };

    [Fact]
    public void Compute_MidMonth_ComparesTheSameDaysOnly()
    {
        // Food: 300 by the 10th in each earlier month, then 600 more on the 20th.
        var rows = new List<Transaction> { Tx("2026-10-05", "Food", 300m) };
        foreach (var month in new[] { "07", "08", "09" })
        {
            rows.Add(Tx($"2026-{month}-10", "Food", 300m));
            rows.Add(Tx($"2026-{month}-20", "Food", 600m));
        }

        var dto = VarianceCalculator.Compute(rows, new DateTime(2026, 10, 10));

        // 300 so far against 300 by the 10th: no difference. Against whole months it would be -600.
        Assert.Equal((300m, 300m, 0m, 0m), (dto.CurrentMonthTotal, dto.UsualToDateTotal, dto.Delta, dto.DeltaPct));
        Assert.Equal(900m, dto.TrailingAvgTotal);
        Assert.Equal(10, dto.ComparedThroughDay);
        // The driver stays although its delta is 0, because Macro Lab reads its monthly average.
        Assert.Equal(new VarianceDriverDto("Food", 300m, 900m, 0m, false, 300m), Assert.Single(dto.Drivers));
    }

    [Fact]
    public void Compute_BillUsuallyPaidLaterInTheMonth_IsNotAOneOffWhenPaidEarly()
    {
        List<Transaction> rows =
        [
            Tx("2026-10-05", "Rent", 100m),
            Tx("2026-09-28", "Rent", 100m), Tx("2026-08-28", "Rent", 100m), Tx("2026-07-28", "Rent", 100m),
        ];

        var driver = Assert.Single(VarianceCalculator.Compute(rows, new DateTime(2026, 10, 10)).Drivers);

        Assert.Equal((100m, 0m, false), (driver.Delta, driver.UsualToDate, driver.IsOneOff));
    }

    [Fact]
    public void Compute_CategoryNeverSpentBefore_IsAOneOff()
    {
        List<Transaction> rows = [Tx("2026-10-05", "Medical", 500m)];

        var dto = VarianceCalculator.Compute(rows, new DateTime(2026, 10, 10));

        Assert.True(Assert.Single(dto.Drivers).IsOneOff);
        Assert.Equal((500m, 0m), (dto.Delta, dto.DeltaPct)); // nothing to divide by
    }

    [Fact]
    public void Compute_LastDayOfAShortMonth_ComparesWholeMonths()
    {
        // February 2026 has 28 days; January's spending on the 31st still counts.
        List<Transaction> rows = [Tx("2026-02-28", "Food", 90m), Tx("2026-01-31", "Food", 90m)];

        var dto = VarianceCalculator.Compute(rows, new DateTime(2026, 2, 28));

        Assert.Equal(30m, dto.UsualToDateTotal); // 90 over three months
        Assert.Equal(28, dto.ComparedThroughDay);
    }

    [Fact]
    public void Compute_NoRows_ReturnsZeros()
    {
        var dto = VarianceCalculator.Compute([], new DateTime(2026, 10, 10));

        Assert.Equal((0m, 0m, 0m, 0m), (dto.CurrentMonthTotal, dto.TrailingAvgTotal, dto.UsualToDateTotal, dto.Delta));
        Assert.Empty(dto.Drivers);
    }
}
