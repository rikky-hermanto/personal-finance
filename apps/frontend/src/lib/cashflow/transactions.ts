import type { PagedResult, TransactionDto } from '@/api/transactionsApi';
import type { CashflowStatement } from '@/types/CashflowStatement';
import { dayKey } from './dates';
import { movementTone } from './money';

export const TRANSACTIONS_PAGE_SIZE = 50;

// Source: max_rows in supabase/config.toml. The API asks the database for an "estimated" count,
// which is exact up to this many rows and only the query planner's guess above it.
export const EXACT_COUNT_LIMIT = 1000;

// The API matches the stored type exactly, capitals included. These are the values an
// import through the app stores (TransactionPreview). Older rows and category rules can hold others,
// such as "Asset Transfer", which join the list once a loaded row has them.
export const IMPORTED_TYPES = ['Income', 'Expense', 'Transfer'] as const;

type TransactionPage = PagedResult<TransactionDto>;
type Movement = Pick<TransactionDto, 'amountIdr' | 'flow' | 'type'>;

export interface DayGroup {
  day: string;
  rows: TransactionDto[];
}

/** Trusts the total only while it is exact: past the limit a full page always means "try the next one". */
export const nextTransactionPage = (last: TransactionPage): number | undefined => {
  if (last.items.length < last.pageSize) return undefined;
  const isLast = last.total <= EXACT_COUNT_LIMIT && last.page * last.pageSize >= last.total;
  return isLast ? undefined : last.page + 1;
};

/** Pages are read by position, so a row added in between can come back twice. */
export const uniqueRows = (pages: TransactionPage[]): TransactionDto[] => [
  ...new Map(pages.flatMap((page) => page.items).map((row) => [row.id, row])).values(),
];

/**
 * True when every matching row is loaded. A short last page proves it. An empty one does not when the
 * total is a guess, because the API returns nothing past that total even if more rows exist.
 */
export const isWholeList = (pages: TransactionPage[]): boolean => {
  const last = pages[pages.length - 1];
  if (!last || nextTransactionPage(last) !== undefined) return false;
  return last.items.length > 0 || last.total <= EXACT_COUNT_LIMIT;
};

/** Rows arrive sorted by date, so one day is always one run. */
export const groupByDay = (rows: TransactionDto[]): DayGroup[] => {
  const groups: DayGroup[] = [];
  for (const row of rows) {
    const day = dayKey(row.date);
    const current = groups[groups.length - 1];
    if (current?.day === day) current.rows.push(row);
    else groups.push({ day, rows: [row] });
  }
  return groups;
};

/** Money in less money out, without transfers. Null when there are not two movements to add up. */
export const dayNet = (rows: Movement[]): number | null => {
  const movements = rows.filter((row) => movementTone(row.type, row.flow) !== 'neutral');
  if (movements.length < 2) return null;
  // Whole cents, so the sum has no floating point error.
  const cents = movements.reduce((sum, row) => sum + Math.round(signedAmount(row) * 100), 0);
  return cents / 100;
};

/** The API sends amounts without a sign; the flow says which way the money went. */
export const signedAmount = ({ amountIdr, flow }: Pick<Movement, 'amountIdr' | 'flow'>): number =>
  flow === 'CR' ? amountIdr : -amountIdr;

/** `1 transaction`, `512 transactions`, `about 1.240 transactions` */
export const transactionCount = (total: number, isExact = total <= EXACT_COUNT_LIMIT): string =>
  `${isExact ? '' : 'about '}${total.toLocaleString('id-ID')} transaction${total === 1 ? '' : 's'}`;

/** Every category that has transactions: a whole-history statement lists each of them once or twice. */
export const statementCategories = (statement: CashflowStatement): string[] =>
  statement.sections.flatMap((section) =>
    section.subsections.flatMap((subsection) => subsection.categories.map((entry) => entry.category)));

/** Drops blanks and repeats, and sorts by name. */
export const filterOptions = (...values: string[]): string[] =>
  [...new Set(values.filter((value) => value.trim() !== ''))].sort((a, b) => a.localeCompare(b));
