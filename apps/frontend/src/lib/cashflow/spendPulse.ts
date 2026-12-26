import type { AccountBalance } from '@/api/accountsApi';
import type { BucketsResponse } from '@/api/bucketsApi';
import type { VarianceExplainer } from '@/api/spendingAnalysisApi';

// The API sends the numbers and the page picks the state, so these must match
// apps/api/src/PersonalFinance.Application/Constants/BucketDefaults.cs.
export const FORECAST_DAY = 26;
export const FORECAST_PACE_WINDOW_DAYS = 7;
export const MIN_MONTHS_FOR_DAILY = 2;
export const MONTH_CLOSE_WINDOW_DAYS = 2;
/** The API compares with this many earlier months (VarianceCalculator.TrailingMonthCount, BucketsService). */
export const TRAILING_MONTHS = 3;

export type PlanState =
  | 'learning' | 'setup' | 'daily' | 'daily-variable' | 'forecast' | 'exhausted' | 'shortfall' | 'close';

/** Days after today. The last day of the month still counts as one, so nothing is divided by zero. */
export const daysToGo = (data: Pick<BucketsResponse, 'day' | 'daysInMonth'>): number =>
  Math.max(1, data.daysInMonth - data.day);

export const recentDailySpend = (data: Pick<BucketsResponse, 'last7DayFreeSpend'>): number =>
  data.last7DayFreeSpend / FORECAST_PACE_WINDOW_DAYS;

/** How far over Free the month ends if the last seven days repeat. Negative when it fits. */
export const projectedOver = (data: BucketsResponse): number =>
  recentDailySpend(data) * daysToGo(data) - (data.freeBudget - data.freeSpent);

export const selectPlanState = (data: BucketsResponse, options: { skipClose?: boolean } = {}): PlanState => {
  if (data.shortfall) return 'shortfall';
  if (!options.skipClose && data.day <= MONTH_CLOSE_WINDOW_DAYS && data.monthsAvailable >= MIN_MONTHS_FOR_DAILY) return 'close';
  if (data.needsSetup) return 'setup';
  if (data.monthsAvailable < MIN_MONTHS_FOR_DAILY) return 'learning';
  if (data.freeBudget - data.freeSpent <= 0) return 'exhausted';
  if (data.variableIncome) return 'daily-variable';
  if (data.day >= FORECAST_DAY && projectedOver(data) > 0) return 'forecast';
  return 'daily';
};

// Display rounding, always down, so spending the figure every day never overspends:
// to Rp 1.000, or to Rp 100 when the figure itself is under Rp 10.000.
const ROUNDING_STEP = 1_000;
const SMALL_ROUNDING_STEP = 100;
const SMALL_FIGURE = 10_000;

export const dailyFigure = (left: number, days: number): number => {
  const perDay = left / days;
  const step = perDay < SMALL_FIGURE ? SMALL_ROUNDING_STEP : ROUNDING_STEP;
  return Math.max(0, Math.floor(perDay / step) * step);
};

/** `1st`, `2nd`, `3rd`, `11th`, `22nd` */
export const ordinal = (day: number): string => {
  const teen = day % 100 >= 11 && day % 100 <= 13;
  const suffix = teen ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[day % 10] ?? 'th';
  return `${day}${suffix}`;
};

export type Comparison = 'no-history' | 'no-spending' | 'more' | 'less' | 'same';

/**
 * What the comparison may say. The API always averages over three months, so with fewer months of
 * transactions "usual" is too low; and a month with nothing in it yet is missing data, not saving.
 */
export const compareWithUsual = (data: VarianceExplainer, monthsAvailable: number | undefined): Comparison => {
  const tooFewMonths = monthsAvailable !== undefined && monthsAvailable < TRAILING_MONTHS;
  if (tooFewMonths || data.trailingAvgTotal === 0) return 'no-history';
  if (data.currentMonthTotal === 0) return 'no-spending';
  if (data.delta === 0) return 'same';
  return data.delta > 0 ? 'more' : 'less';
};

/**
 * The day of the newest transaction in any account, or null when no balance has moved. Statements arrive
 * late, so "less than usual" may only mean that the last days are not imported yet.
 */
export const latestTransactionDay = (balances: AccountBalance[]): string | null =>
  balances
    .filter((balance) => balance.currentBalance !== balance.openingBalance)
    .map((balance) => balance.asOf.slice(0, 10))
    .sort()
    .at(-1) ?? null;
