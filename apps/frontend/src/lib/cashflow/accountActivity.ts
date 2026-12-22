import { todayIso } from '@/lib/accounts';
import { dayKey } from './dates';
import { sumRupiah } from './sum';

export interface ActivityRow {
  date: string;
  flow: string;
  type: string;
  amountIdr: number;
}

interface Loaded {
  /** One account's latest transactions, newest first. */
  rows: ActivityRow[];
  /** False when the account has older transactions that were not downloaded. */
  loadedAll: boolean;
}

/** `2026-10` */
export const monthKey = (date: string): string => date.slice(0, 7);

const shiftMonth = (month: string, by: number): string => {
  const index = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + by;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;
};

/** A balance's date as the owner saw it. Balances are saved with a UTC time, which can fall on the day before. */
export const localDay = (date: string): string =>
  /T.*(Z|[+-]\d{2}:\d{2})$/.test(date) ? todayIso(new Date(date)) : dayKey(date);

export interface Movement {
  total: number;
  /** The part whose type is a transfer (stored as "Asset Transfer"). The API does not say whose account is on the other side. */
  transfers: number;
}

export interface MonthMovements {
  count: number;
  in: Movement;
  out: Movement;
}

/** "Asset Transfer", or "Asset Trar" in rows imported from the owner's old spreadsheet. */
const isTransfer = (type: string): boolean => /transfer|trar/i.test(type);

/** Money in and out during a month, or null when not every row of that month was downloaded. */
export const monthMovements = ({ rows, loadedAll }: Loaded, month: string): MonthMovements | null => {
  const oldest = rows[rows.length - 1];
  if (!loadedAll && (!oldest || monthKey(oldest.date) >= month)) return null;

  const inMonth = rows.filter((row) => monthKey(row.date) === month);
  const side = (flow: string): Movement => {
    const own = inMonth.filter((row) => row.flow === flow);
    return {
      total: sumRupiah(own.map((row) => row.amountIdr)),
      transfers: sumRupiah(own.filter((row) => isTransfer(row.type)).map((row) => row.amountIdr)),
    };
  };
  return { count: inMonth.length, in: side('CR'), out: side('DB') };
};

export interface MonthEnd {
  month: string;
  balance: number;
}

interface MonthEndInput extends Loaded {
  /** The API's balance after every transaction. */
  currentBalance: number;
  openingDate: string;
  /** The latest month with data in any account. */
  lastMonth: string;
  maxMonths: number;
}

/**
 * Month-end balances, oldest first, found by undoing movements from today's balance backwards.
 * Exact because the API's current balance is the opening balance plus every CR minus every DB row of the
 * account, and rows come newest first, so every month back to the oldest downloaded row is complete.
 * The rows' own `balance` is not used: it runs across all accounts and leaves out opening balances.
 */
export const monthEndBalances = ({ rows, currentBalance, openingDate, lastMonth, maxMonths }: MonthEndInput): MonthEnd[] => {
  const oldest = rows[rows.length - 1];
  if (!oldest) return [];
  const start = [monthKey(oldest.date), monthKey(openingDate), shiftMonth(lastMonth, 1 - maxMonths)].sort()[2];

  const ends: MonthEnd[] = [];
  let balance = currentBalance;
  for (let month = lastMonth; month >= start; month = shiftMonth(month, -1)) {
    ends.unshift({ month, balance });
    const undone = rows
      .filter((row) => monthKey(row.date) === month)
      // Only CR and DB count, as in GET /api/accounts/balances.
      .map((row) => (row.flow === 'CR' ? -row.amountIdr : row.flow === 'DB' ? row.amountIdr : 0));
    balance = sumRupiah([balance, ...undone]);
  }
  return ends;
};
