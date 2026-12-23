public record SafeToSpendDto(
    decimal Amount,
    string Status,
    int DaysRemaining,
    decimal IncomeBaseline,
    decimal CommittedBillsRemaining,
    decimal SavingsGoal,
    decimal AlreadySpent
);

/// <param name="TrailingAvg">Average of the three whole months before this one.</param>
/// <param name="Delta">This month so far minus <paramref name="UsualToDate"/>.</param>
/// <param name="UsualToDate">Average of the same days of the three months before this one.</param>
public record VarianceDriverDto(
    string Category,
    decimal CurrentMonthSpend,
    decimal TrailingAvg,
    decimal Delta,
    bool IsOneOff,
    decimal UsualToDate
);

/// <param name="TrailingAvgTotal">Average of the three whole months before this one.</param>
/// <param name="Delta">This month so far minus <paramref name="UsualToDateTotal"/>.</param>
/// <param name="ComparedThroughDay">Day of the month both sides run through.</param>
public record VarianceExplainerDto(
    decimal CurrentMonthTotal,
    decimal TrailingAvgTotal,
    decimal Delta,
    decimal DeltaPct,
    List<VarianceDriverDto> Drivers,
    decimal UsualToDateTotal,
    int ComparedThroughDay
);
