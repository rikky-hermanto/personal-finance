import type { CashflowStatement, CashflowStatementCategory } from '@/types/CashflowStatement';
import { formatDayShort } from './dates';
import { sumRupiah } from './sum';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_PER_QUARTER = 3;

/** Months counted from year 0, so ranges are plain subtraction. */
const monthIndex = (date: string): number => Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1;
const monthName = (index: number): string => MONTHS[index % 12];
const daysInMonth = (index: number): number => new Date(Date.UTC(Math.floor(index / 12), (index % 12) + 1, 0)).getUTCDate();

/** The API names periods "Oct 26" or "Q4 2026". */
const periodMonths = (period: string): number[] => {
  const quarter = /^Q([1-4]) (\d{4})$/.exec(period);
  if (quarter) {
    const first = Number(quarter[2]) * 12 + (Number(quarter[1]) - 1) * MONTHS_PER_QUARTER;
    return [first, first + 1, first + 2];
  }
  const month = /^([A-Z][a-z]{2}) (\d{2})$/.exec(period);
  const at = month ? MONTHS.indexOf(month[1]) : -1;
  return month && at >= 0 ? [(2000 + Number(month[2])) * 12 + at] : [];
};

/** First month the API reads for a range. Same rule as DashboardService.GetCashflowStatementAsync. */
const rangeStart = (range: number, lastMonth: number, firstDay?: string): number => {
  if (range === -1) return firstDay ? monthIndex(firstDay) : -Infinity;
  if (range === 0) return lastMonth - (lastMonth % 12);
  return lastMonth - range + 1;
};

export interface StatementColumn {
  /** The API's own key, for looking values up. */
  key: string;
  label: string;
  /** What an incomplete column really covers: "1–25 Oct", "Aug–Sep only". Empty when it is complete. */
  note: string;
}

interface ColumnInput {
  /** Newest first, as the API returns them. */
  periods: string[];
  range: number;
  /** Date of the latest transaction; without it no column can be checked. */
  lastDay?: string;
  /** Date of the earliest transaction; only "All Time" needs it. */
  firstDay?: string;
}

/** Oldest first, each labelled when it covers only part of its month or quarter. */
export const statementColumns = ({ periods, range, lastDay, firstDay }: ColumnInput): StatementColumn[] =>
  [...periods].reverse().map((key) => {
    const months = periodMonths(key);
    const label = months.length === 1 ? `${monthName(months[0])} ${Math.floor(months[0] / 12)}` : key;
    if (!lastDay || months.length === 0) return { key, label, note: '' };

    const last = monthIndex(lastDay);
    const start = rangeStart(range, last, firstDay);
    const covered = months.filter((month) => month >= start && month <= last);
    if (covered.length === 0) return { key, label, note: '' };

    const from = monthName(covered[0]);
    const to = covered[covered.length - 1];
    if (to === last && Number(lastDay.slice(8, 10)) < daysInMonth(last)) {
      return { key, label, note: `${covered.length > 1 ? from : '1'}–${formatDayShort(lastDay)}` };
    }
    if (covered.length < months.length) {
      return { key, label, note: `${covered.length > 1 ? `${from}–${monthName(to)}` : from} only` };
    }
    return { key, label, note: '' };
  });

export const rowTotal = (values: Record<string, number>, columns: StatementColumn[]): number =>
  sumRupiah(columns.map((column) => values[column.key] ?? 0));

export interface StatementGroup {
  id: string;
  label: string;
  totals: Record<string, number>;
  categories: CashflowStatementCategory[];
}

export interface StatementBlock {
  id: string;
  label: string;
  totals: Record<string, number>;
  groups: StatementGroup[];
}

const LABELS: Record<string, string> = {
  operating: 'Operating',
  investing: 'Investing',
  financing: 'Financing',
  operating_income: 'Income',
  operating_expense: 'Living expenses',
};
const labelOf = (id: string, fallback: string): string => LABELS[id] ?? fallback;

/** Sections that have something in them, income before expenses, the largest categories first. */
export const statementBlocks = (statement: CashflowStatement, columns: StatementColumn[]): StatementBlock[] => {
  const size = (category: CashflowStatementCategory) => Math.abs(rowTotal(category.values, columns));
  return statement.sections
    .map((section) => ({
      id: section.id,
      label: labelOf(section.id, section.label),
      totals: section.totals,
      groups: section.subsections
        .filter((sub) => sub.categories.length > 0)
        .sort((a, b) => Number(b.id === 'operating_income') - Number(a.id === 'operating_income'))
        .map((sub) => ({
          id: sub.id,
          label: labelOf(sub.id, sub.label),
          totals: sub.totals,
          categories: [...sub.categories].sort((a, b) => size(b) - size(a)),
        })),
    }))
    .filter((section) => section.groups.length > 0);
};
