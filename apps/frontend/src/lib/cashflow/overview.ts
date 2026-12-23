/** Rules behind the Overview tab: which period is on screen, which payments lead it, and what is worth a look. */
import type { TransactionDto } from '@/api/transactionsApi';
import type { VarianceDriver, VarianceExplainer } from '@/api/spendingAnalysisApi';
import type { DashboardCashFlow } from '@/types/Dashboard';
import type { QuestBoard, QuestCard } from '@/types/Journey';
import { dayKey, formatDayShort } from './dates';
import { formatRp } from './money';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

interface Month {
  year: number;
  /** 1 to 12 */
  month: number;
}

/** The API labels each month `Oct 26`. Null when it does not, so callers fall back instead of guessing a date. */
const parseMonth = (label: string | undefined): Month | null => {
  const match = /^([A-Za-z]{3}) (\d{2})$/.exec(label ?? '');
  const index = match ? MONTHS.findIndex((name) => name.startsWith(match[1])) : -1;
  return match && index >= 0 ? { year: 2000 + Number(match[2]), month: index + 1 } : null;
};

const shortMonth = ({ year, month }: Month): string => `${MONTHS[month - 1].slice(0, 3)} ${year}`;

/** `October 2026` for one month, `Aug 2026 – Oct 2026` for several. */
export const periodLabel = (months: DashboardCashFlow[], fallback: string): string => {
  const first = parseMonth(months[0]?.month);
  const last = parseMonth(months[months.length - 1]?.month);
  if (!first || !last) return fallback;
  return months.length === 1 ? `${MONTHS[last.month - 1]} ${last.year}` : `${shortMonth(first)} – ${shortMonth(last)}`;
};

/** First day of the period as `2026-08-01`. */
export const periodStart = (months: DashboardCashFlow[]): string | null => {
  const first = parseMonth(months[0]?.month);
  return first ? `${first.year}-${String(first.month).padStart(2, '0')}-01` : null;
};

/**
 * The period without the empty months before the first statement. They hold no data, so counting them
 * would lower the averages. An empty month later on stays: it is part of the period.
 */
export const withoutLeadingGap = (months: DashboardCashFlow[]): DashboardCashFlow[] => {
  const first = months.findIndex((m) => m.income !== 0 || m.expenses !== 0);
  return first < 0 ? months.slice(-1) : months.slice(first);
};

/** True when transactions go back to the first month of the equally long period before this one. */
export const hasFullPreviousPeriod = (months: DashboardCashFlow[], oldestDate: string | undefined): boolean => {
  const first = parseMonth(months[0]?.month);
  if (!first || !oldestDate) return false;
  const [year, month] = dayKey(oldestDate).split('-').map(Number);
  return year * 12 + month <= first.year * 12 + first.month - months.length;
};

/**
 * True while the period's last month is still running. Its change would set a few days against a whole
 * month, which reads as a drop that never happened.
 */
export const endsInRunningMonth = (months: DashboardCashFlow[], today: Date): boolean => {
  const last = parseMonth(months[months.length - 1]?.month);
  if (!last || last.year !== today.getFullYear() || last.month !== today.getMonth() + 1) return false;
  return today.getDate() < new Date(last.year, last.month, 0).getDate();
};

/** The newest expenses, as one page from the API. */
export interface LatestExpenses {
  items: TransactionDto[];
  /** How many expenses exist in all. */
  total: number;
}

/** True when the page holds every expense since `start`. The page is newest first, so an older row proves it. */
export const coversSince = ({ items, total }: LatestExpenses, start: string | null): boolean => {
  if (items.length >= total) return true;
  const oldest = items[items.length - 1];
  return start !== null && oldest !== undefined && dayKey(oldest.date) < start;
};

export interface LargestPayment {
  transaction: TransactionDto;
  /** Payments to the same payee in the period, this one included. */
  count: number;
}

/** Statement text carries dates and reference numbers, so digits and symbols do not separate two payees. */
const payeeKey = (description: string): string => {
  const letters = description.toLowerCase().replace(/[^\p{L}]+/gu, ' ').trim();
  // Source: SpendingAnalysisService.DetectCommittedBills, which needs three letters to tell payees apart.
  return letters.length >= 3 ? letters : description;
};

/** The largest payment to each payee, so a monthly instalment takes one line instead of the whole list. */
export const largestPerPayee = (
  items: TransactionDto[],
  start: string | null,
  excludedCategories: string[],
  limit: number,
): LargestPayment[] => {
  const excluded = new Set(excludedCategories.map((name) => name.toLowerCase()));
  const byPayee = new Map<string, LargestPayment>();
  items
    .filter((t) => (start === null || dayKey(t.date) >= start) && !excluded.has((t.category ?? '').toLowerCase()))
    .sort((a, b) => b.amountIdr - a.amountIdr)
    .forEach((transaction) => {
      const key = payeeKey(transaction.description);
      const seen = byPayee.get(key);
      if (seen) seen.count += 1;
      else byPayee.set(key, { transaction, count: 1 });
    });
  return [...byPayee.values()].slice(0, limit);
};

// Source: the approved Cashflow v2 design (PF-161). A smaller difference is ordinary month-to-month noise.
const MIN_DIFFERENCE_IDR = 200_000;
const MIN_DIFFERENCE_SHARE = 0.2;
// Source: the approved Cashflow v2 design (PF-161). Above this share, one payment explains the total.
const SINGLE_PAYMENT_SHARE = 0.6;
// Repayments of money already spent, on a schedule: there is nothing to act on this month.
const REPAYMENT_CATEGORIES = ['Loan', 'Credit Card'];

/** Categories far enough from their usual to mention, largest difference first. */
export const notableDrivers = (drivers: VarianceDriver[]): VarianceDriver[] =>
  drivers
    .filter((d) => !REPAYMENT_CATEGORIES.includes(d.category))
    .filter((d) => Math.abs(d.delta) >= MIN_DIFFERENCE_IDR && Math.abs(d.delta) >= d.usualToDate * MIN_DIFFERENCE_SHARE)
    .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));

// Display choice: a day or two without spending is normal; longer more likely means a statement is missing.
const MAX_DAYS_BEHIND = 3;

/**
 * Splits off "below usual" when the newest expense is too old to tell saving from a missing statement.
 * `behindSince` is that expense's day when it is before today, for the page to mention.
 */
export const trustedDrivers = (
  drivers: VarianceDriver[],
  newestExpense: string | undefined,
  today: Date,
): { shown: VarianceDriver[]; behindSince: string | null } => {
  const now = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  const daysBehind = newestExpense ? Math.round((now - Date.parse(dayKey(newestExpense))) / 86_400_000) : Infinity;
  return {
    shown: daysBehind > MAX_DAYS_BEHIND ? drivers.filter((d) => d.delta > 0) : drivers,
    behindSince: newestExpense && daysBehind > 0 ? dayKey(newestExpense) : null,
  };
};

export type InsightsState = 'no-spending' | 'no-history' | 'ready';

/** `lastFourMonths` is this month and the three before it, the months the API averages. */
export const insightsState = (variance: VarianceExplainer, lastFourMonths: DashboardCashFlow[]): InsightsState => {
  if (variance.currentMonthTotal <= 0) return 'no-spending';
  // The API divides by three even when a month is empty, which would make ordinary spending look high.
  const earlier = lastFourMonths.slice(0, -1);
  return earlier.length === 3 && earlier.every((m) => m.expenses > 0) ? 'ready' : 'no-history';
};

/**
 * The payments behind a category's figure this month, newest first.
 * Null when the page of expenses does not reach back to the 1st, so no partial list is shown as the whole.
 */
export const paymentsThisMonth = (
  latest: LatestExpenses | undefined,
  category: string,
  today: Date,
  throughDay: number,
): TransactionDto[] | null => {
  const month = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
  if (!latest || !coversSince(latest, `${month}-01`)) return null;
  const end = `${month}-${String(throughDay).padStart(2, '0')}`;
  return latest.items.filter((t) => t.category === category && dayKey(t.date) >= `${month}-01` && dayKey(t.date) <= end);
};

export const insightTitle = ({ category, delta }: VarianceDriver): string =>
  `${category} is ${formatRp(Math.abs(delta))} ${delta > 0 ? 'above' : 'below'} usual`;

const usualSentence = ({ usualToDate, trailingAvg }: VarianceDriver): string => {
  if (usualToDate > 0) return `You usually spend about ${formatRp(usualToDate)} by now.`;
  return trailingAvg > 0
    ? 'You usually pay this later in the month.'
    : 'You had no spending here in the last three months.';
};

export const insightBody = (driver: VarianceDriver, payments: TransactionDto[] | null): string => {
  const { currentMonthSpend, delta } = driver;
  const usual = usualSentence(driver);
  if (currentMonthSpend <= 0) return `Nothing recorded so far this month. ${usual}`;
  const top = [...(payments ?? [])].sort((a, b) => b.amountIdr - a.amountIdr)[0];
  if (delta > 0 && top && top.amountIdr > currentMonthSpend * SINGLE_PAYMENT_SHARE) {
    const lead = payments?.length === 1 ? 'It is one payment' : 'Most of it is one payment';
    return `${lead}: ${top.description}, ${formatRp(top.amountIdr)} on ${formatDayShort(top.date)}. ${usual}`;
  }
  return `${formatRp(currentMonthSpend)} so far this month. ${usual}`;
};

/** The quests on the Journey board that are done in Cashflow, the chosen one first. */
export const cashflowQuests = (board: QuestBoard): QuestCard[] => {
  const all = board.focus ? [board.focus, ...board.offers.filter((q) => q.code !== board.focus?.code)] : board.offers;
  return all.filter((q) => q.deeplink?.startsWith('/cashflow'));
};
