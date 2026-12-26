import type { AccountBalance } from '@/api/accountsApi';
import { accountUpdatedAt, accountValue, daysSince, STALE_DAYS } from '@/lib/accounts';
import type { Account } from '@/types/Account';
import { localDay } from './accountActivity';
import { dayKey } from './dates';

export interface ShownBalance {
  value: number;
  /** What `value` is in. Transactions and recorded balances are rupiah; an opening balance is the account's own. */
  currency: string;
  /** `YYYY-MM-DD`: the last transaction or the last recorded balance, whichever is later. */
  updatedOn: string;
  stale: boolean;
  /** Nothing has happened since the account was opened: no transactions and no recorded balance. */
  isOpening: boolean;
  /** A balance the owner recorded after the last transaction that says something else. */
  newerRecorded: { value: number; day: string } | null;
}

const isStaleDay = (day: string, now: Date): boolean => daysSince(day, now) >= STALE_DAYS;

/**
 * An account in the cashflow is worth what its transactions say, the figure Overview shows. Any other
 * account is worth its latest recorded balance, as in Assets. Null when that figure did not load.
 */
export const shownBalance = (
  account: Account,
  ledger: AccountBalance | undefined,
  recordedFailed: boolean,
  now: Date = new Date(),
): ShownBalance | null => {
  const recordedOn = localDay(accountUpdatedAt(account));

  if (!account.includeInCashflow) {
    if (recordedFailed) return null;
    return {
      value: accountValue(account),
      currency: account.latestValuation ? 'IDR' : account.currency,
      updatedOn: recordedOn,
      stale: isStaleDay(recordedOn, now),
      isOpening: !account.latestValuation,
      newerRecorded: null,
    };
  }

  if (!ledger) return null;
  const lastDay = dayKey(ledger.asOf);
  const updatedOn = recordedOn > lastDay ? recordedOn : lastDay;
  const recorded = account.latestValuation;
  // Without transactions the API answers with the opening balance on the opening day.
  const hasTransactions = ledger.currentBalance !== ledger.openingBalance || lastDay !== dayKey(account.openingDate);
  return {
    value: ledger.currentBalance,
    currency: ledger.currency,
    updatedOn,
    stale: isStaleDay(updatedOn, now),
    isOpening: !recorded && !hasTransactions,
    newerRecorded:
      // A recorded balance is in rupiah, so it can only be compared with a rupiah account.
      ledger.currency === 'IDR' && recorded && recordedOn > lastDay && Math.round(recorded.valueIdr) !== Math.round(ledger.currentBalance)
        ? { value: recorded.valueIdr, day: recordedOn }
        : null,
  };
};
