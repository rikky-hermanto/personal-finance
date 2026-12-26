using PersonalFinance.Application.Constants;
using PersonalFinance.Application.Dtos;
using PersonalFinance.Application.Services;
using PersonalFinance.Domain.Entities;
using Microsoft.Extensions.Logging;
using System.Text.RegularExpressions;
using static Supabase.Postgrest.Constants;
using PersonalFinance.Application.Interfaces;

public class SpendingAnalysisService : ISpendingAnalysisService
{
    private readonly Supabase.Client _supabase;
    private readonly ILogger<SpendingAnalysisService> _logger;
    private readonly ICurrentUser _caller;

    public SpendingAnalysisService(Supabase.Client supabase, ILogger<SpendingAnalysisService> logger, ICurrentUser caller)
    {
        _supabase = supabase;
        _logger = logger;
        _caller = caller;
    }

    public async Task<SafeToSpendDto> GetSafeToSpendAsync(Guid? accountId = null)
    {
        var today = DateTime.Today;
        var currentMonthStart = new DateTime(today.Year, today.Month, 1);
        var fetchStart = currentMonthStart.AddMonths(-3);

        _logger.LogInformation("Computing safe-to-spend for accountId={AccountId}", accountId);

        var transactions = await FetchTransactionsAsync(fetchStart, today, accountId);

        var currentMonthTxs = transactions.Where(t => t.Date >= currentMonthStart).ToList();
        var trailingTxs = transactions.Where(t => t.Date < currentMonthStart).ToList();

        // Income baseline: average monthly income over last 3 complete months
        var trailingMonths = Enumerable.Range(1, 3).Select(i => currentMonthStart.AddMonths(-i)).ToList();
        var incomeBaseline = trailingMonths
            .Select(m => trailingTxs
                .Where(t => t.Date.Year == m.Year && t.Date.Month == m.Month && t.Type.Equals("Income", StringComparison.OrdinalIgnoreCase))
                .Sum(t => t.AmountIdr))
            .DefaultIfEmpty(0m)
            .Average();

        // Already spent: this month's spending. Money moved to saving or investing is not spending
        // (scoring-rubric.md "Spending vs saving"); it is accounted for once, in the savings goal.
        var alreadySpent = currentMonthTxs
            .Where(IsSpending)
            .Sum(t => t.AmountIdr);

        // Committed bills: recurring spending not yet charged this month. A recurring investment
        // debit is a savings goal, not a bill.
        var committedBills = DetectCommittedBills(trailingTxs, currentMonthTxs, trailingMonths);

        // Median (not mean) monthly outflow to Investing-section categories — what the user usually
        // sets aside. If this month's investing already exceeds that, set aside the larger actual
        // amount instead. Either way it is subtracted once: it never also counts as spent.
        var usualSavings = DetectSavingsGoal(trailingTxs, trailingMonths);
        var investedThisMonth = currentMonthTxs
            .Where(t => t.Type.Equals("Expense", StringComparison.OrdinalIgnoreCase) && IsInvesting(t))
            .Sum(t => t.AmountIdr);
        var savingsGoal = Math.Max(usualSavings, investedThisMonth);

        var daysRemaining = DateTime.DaysInMonth(today.Year, today.Month) - today.Day + 1;
        var numerator = incomeBaseline - committedBills - savingsGoal - alreadySpent;
        var amount = daysRemaining > 0 ? numerator / daysRemaining : 0m;
        var status = amount > 0 ? "ok" : amount >= -500_000m ? "warning" : "danger";

        _logger.LogInformation(
            "Safe-to-spend: {Amount} ({Status}) | baseline={Baseline} committed={Committed} spent={Spent} days={Days}",
            amount, status, incomeBaseline, committedBills, alreadySpent, daysRemaining);

        return new SafeToSpendDto(
            Math.Round(amount, 0),
            status,
            daysRemaining,
            Math.Round(incomeBaseline, 0),
            Math.Round(committedBills, 0),
            savingsGoal,
            Math.Round(alreadySpent, 0));
    }

    public async Task<VarianceExplainerDto> GetVarianceExplainerAsync(Guid? accountId = null)
    {
        var today = DateTime.Today;
        var currentMonthStart = new DateTime(today.Year, today.Month, 1);
        var fetchStart = currentMonthStart.AddMonths(-3);

        _logger.LogInformation("Computing variance explainer for accountId={AccountId}", accountId);

        var transactions = await FetchTransactionsAsync(fetchStart, today, accountId);

        // Investment purchases are not spending, so they are never variance drivers.
        var result = VarianceCalculator.Compute(transactions.Where(IsSpending).ToList(), today);

        _logger.LogInformation(
            "Variance: current={Current} usualToDate={UsualToDate} delta={Delta} ({DeltaPct}%) through day {Day}",
            result.CurrentMonthTotal, result.UsualToDateTotal, result.Delta, result.DeltaPct, result.ComparedThroughDay);

        return result;
    }

    /// <summary>
    /// Every row from the first day through the whole last day. Stored dates are the statement's own
    /// clock time marked UTC (see StatementDate), so both bounds are UTC midnights and the upper one is
    /// the day after. A local midnight would drop today's rows on a host ahead of UTC.
    /// </summary>
    private async Task<List<Transaction>> FetchTransactionsAsync(DateTime firstDay, DateTime lastDay, Guid? accountId)
    {
        var all = new List<Transaction>();
        int pageSize = 1000;
        int offset = 0;
        bool hasMore = true;

        while (hasMore)
        {
            var query = _supabase.From<Transaction>()
                .Filter("user_id", Operator.Equals, _caller.UserId.ToString())
                .Filter("date", Operator.GreaterThanOrEqual, DateTime.SpecifyKind(firstDay, DateTimeKind.Utc))
                .Filter("date", Operator.LessThan, DateTime.SpecifyKind(lastDay.AddDays(1), DateTimeKind.Utc))
                .Order("date", Ordering.Descending)
                .Range(offset, offset + pageSize - 1);

            if (accountId.HasValue)
                query = query.Filter("account_id", Operator.Equals, accountId.Value.ToString());

            var result = await query.Get();
            foreach (var t in result.Models) t.Date = StatementDate.FromSdk(t.Date);
            all.AddRange(result.Models);

            if (result.Models.Count < pageSize) hasMore = false;
            else offset += pageSize;
        }

        return all;
    }

    private static decimal DetectCommittedBills(
        List<Transaction> trailingTxs,
        List<Transaction> currentMonthTxs,
        List<DateTime> trailingMonths)
    {
        var trailingExpenses = trailingTxs
            .Where(IsSpending)
            .ToList();

        var currentNormalizedKeys = currentMonthTxs
            .Where(IsSpending)
            .Select(t => NormalizeDescription(t.Description))
            .ToHashSet();

        return trailingExpenses
            .GroupBy(t => NormalizeDescription(t.Description))
            .Where(g => g.Key.Length >= 3)
            .Where(g => trailingMonths.Count(m => g.Any(t => t.Date.Year == m.Year && t.Date.Month == m.Month)) >= 2)
            .Where(g => !currentNormalizedKeys.Contains(g.Key))
            .Sum(g => g.Average(t => t.AmountIdr));
    }

    private static string NormalizeDescription(string description)
    {
        var lower = description.ToLowerInvariant();
        var noDigits = Regex.Replace(lower, @"\d+", " ");
        var noSpecial = Regex.Replace(noDigits, @"[^a-z\s]", " ");
        return Regex.Replace(noSpecial, @"\s+", " ").Trim();
    }

    private static readonly HashSet<string> InvestingCategories = CashflowSectionMapping.CategoryToSection
        .Where(kv => kv.Value == CashflowSection.Investing)
        .Select(kv => kv.Key)
        .ToHashSet(StringComparer.OrdinalIgnoreCase);

    private static bool IsInvesting(Transaction t) => InvestingCategories.Contains(t.Category ?? string.Empty);

    /// <summary>Expense rows outside the Investing section (scoring-rubric.md "Spending vs saving").</summary>
    private static bool IsSpending(Transaction t) =>
        t.Type.Equals("Expense", StringComparison.OrdinalIgnoreCase) && !IsInvesting(t);

    private static decimal DetectSavingsGoal(List<Transaction> trailingTxs, List<DateTime> trailingMonths)
    {
        var monthlyTotals = trailingMonths
            .Select(m => trailingTxs
                .Where(t => t.Date.Year == m.Year && t.Date.Month == m.Month)
                .Where(t => t.Type.Equals("Expense", StringComparison.OrdinalIgnoreCase))
                .Where(IsInvesting)
                .Sum(t => t.AmountIdr))
            .ToList();

        if (monthlyTotals.Count == 0) return 0m;
        var sorted = monthlyTotals.OrderBy(v => v).ToList();
        var mid = sorted.Count / 2;
        return sorted.Count % 2 == 0 ? (sorted[mid - 1] + sorted[mid]) / 2m : sorted[mid];
    }
}
