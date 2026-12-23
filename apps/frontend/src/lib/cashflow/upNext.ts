import type { AccountBalance } from '@/api/accountsApi';
import type { CommittedItem } from '@/api/bucketsApi';
import { accountUpdatedAt, daysSince, STALE_DAYS, todayIso } from '@/lib/accounts';
import type { Account } from '@/types/Account';

// Product choices for the panel (approved Cashflow v2 design, PF-161), not financial limits.
export const LOOK_AHEAD_DAYS = 7;
export const MAX_ROWS = 5;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** The buckets API writes days as "Sep 15" (C# "MMM d"). Anything else, such as "recurring", has no day. */
const parseMonthDay = (value: string): { month: string; day: number } | null => {
  const match = /^([A-Z][a-z]{2}) (\d{1,2})$/.exec(value.trim());
  if (!match || !MONTHS.includes(match[1])) return null;
  const day = Number(match[2]);
  return day >= 1 && day <= 31 ? { month: match[1], day } : null;
};

/** `Sep 15` becomes `15 Sep`, like every other date on the page. */
export const formatMonthDay = (value: string): string => {
  const parsed = parseMonthDay(value);
  return parsed ? `${parsed.day} ${parsed.month}` : value;
};

/** `due` is the date of the last payment, so only its day of the month says when the next one is expected. */
export const dueDay = (due: string): number | null => parseMonthDay(due)?.day ?? null;

const iso = (date: Date): string => date.toISOString().slice(0, 10);

/** The given day in the month `offset` months after `today`; day 31 becomes the last day of a shorter month. */
const dayInMonth = (today: string, offset: number, day: number): string => {
  const [year, month] = today.split('-').map(Number);
  const lastDay = new Date(Date.UTC(year, month + offset, 0)).getUTCDate();
  return iso(new Date(Date.UTC(year, month - 1 + offset, Math.min(day, lastDay))));
};

const addDays = (today: string, days: number): string => {
  const [year, month, day] = today.split('-').map(Number);
  return iso(new Date(Date.UTC(year, month - 1, day + days)));
};

export interface UpNextBill {
  id: string;
  name: string;
  /** `YYYY-MM-DD` */
  date: string;
  amount: number;
  /** The amount changes from month to month, so it is only an estimate. */
  approximate: boolean;
  /** The day has passed and no payment was seen. */
  late: boolean;
}

/** Bills past their day this month, then the ones due within the look-ahead, next month's early ones included. */
export const upcomingBills = (items: CommittedItem[], today: string): UpNextBill[] => {
  const end = addDays(today, LOOK_AHEAD_DAYS);
  const bills: UpNextBill[] = [];
  for (const item of items) {
    const day = dueDay(item.due);
    if (day === null) continue;
    const add = (date: string) => bills.push({
      id: `${item.key}|${date}`,
      name: item.name,
      date,
      amount: item.amount,
      approximate: !item.certain,
      late: date < today,
    });
    const thisMonth = dayInMonth(today, 0, day);
    if (!item.paid && thisMonth <= end) add(thisMonth);
    const nextMonth = dayInMonth(today, 1, day);
    if (nextMonth <= end) add(nextMonth);
  }
  return bills.sort((a, b) => a.date.localeCompare(b.date) || b.amount - a.amount);
};

/** An account with no transactions reports its opening balance, dated on its opening day. */
const hasTransactions = (balance: AccountBalance, openingDate: string): boolean =>
  balance.currentBalance !== balance.openingBalance || balance.asOf.slice(0, 10) !== openingDate.slice(0, 10);

const isRecent = (date: string, now: Date): boolean => daysSince(date, now) < STALE_DAYS;

/**
 * Accounts that could be out of date, before their recorded balances are known. An account with recent
 * transactions cannot be, so its balance history does not have to be loaded.
 */
export const accountsToCheck = <T extends Account>(accounts: T[], balances: AccountBalance[], now: Date): T[] => {
  const byId = new Map(balances.map((balance) => [balance.accountId, balance]));
  return accounts.filter((account) => {
    const balance = byId.get(account.id);
    const recent = balance && hasTransactions(balance, account.openingDate) && isRecent(balance.asOf.slice(0, 10), now);
    return account.isActive && !recent;
  });
};

export interface StaleAccount<T extends Account> {
  account: T;
  /** `YYYY-MM-DD`: the last recorded balance or the last transaction, whichever is later. */
  updatedOn: string;
}

export interface StaleAccounts<T extends Account> {
  /** Balances the owner types in. */
  byHand: StaleAccount<T>[];
  /** Accounts whose transactions come from statements. */
  byStatement: StaleAccount<T>[];
}

/** The same 30-day rule as Assets, plus: a recent transaction also counts as an update. Oldest first. */
export const staleAccounts = <T extends Account>(accounts: T[], balances: AccountBalance[], now: Date): StaleAccounts<T> => {
  const byId = new Map(balances.map((balance) => [balance.accountId, balance]));
  const result: StaleAccounts<T> = { byHand: [], byStatement: [] };
  for (const account of accountsToCheck(accounts, balances, now)) {
    const recorded = accountUpdatedAt(account);
    if (isRecent(recorded, now)) continue;
    // A timestamp is a moment, so read its day in local time; a plain date already is a day.
    const recordedOn = recorded.length > 10 ? todayIso(new Date(recorded)) : recorded;
    const balance = byId.get(account.id);
    if (balance && hasTransactions(balance, account.openingDate)) {
      const lastTransaction = balance.asOf.slice(0, 10);
      result.byStatement.push({ account, updatedOn: lastTransaction > recordedOn ? lastTransaction : recordedOn });
    } else {
      result.byHand.push({ account, updatedOn: recordedOn });
    }
  }
  const oldestFirst = (a: StaleAccount<T>, b: StaleAccount<T>) => a.updatedOn.localeCompare(b.updatedOn);
  result.byHand.sort(oldestFirst);
  result.byStatement.sort(oldestFirst);
  return result;
};

export interface UpNextRows {
  late: UpNextBill[];
  soon: UpNextBill[];
  /** Bills that did not fit. */
  hidden: number;
}

/** Fits the bills into the rows the account tasks leave free. Late bills go first. */
export const fitRows = (bills: UpNextBill[], taskCount: number): UpNextRows => {
  const room = Math.max(0, MAX_ROWS - taskCount);
  const late = bills.filter((bill) => bill.late).slice(0, room);
  const soon = bills.filter((bill) => !bill.late).slice(0, room - late.length);
  return { late, soon, hidden: bills.length - late.length - soon.length };
};
