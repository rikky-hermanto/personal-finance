import { describe, expect, it } from 'vitest';
import type { AccountBalance } from '@/api/accountsApi';
import type { Account } from '@/types/Account';
import { shownBalance } from './accountBalance';

const NOW = new Date(2026, 9, 25, 10);

const account = (extra: Partial<Account> = {}): Account => ({
  id: 'a', name: 'BCA', accountType: 'checking', currency: 'IDR', openingBalance: 18_000_000, openingDate: '2025-10-31',
  isActive: true, includeInCashflow: true, ...extra,
});
const recorded = (valueIdr: number, valuedAt: string): Partial<Account> => ({
  latestValuation: {
    id: 'v', subjectType: 'account', subjectId: 'a', valueNative: valueIdr, currency: 'IDR', fxRateToIdr: 1, valueIdr, source: 'manual', valuedAt,
  },
});
const ledger = (currentBalance: number, asOf: string): AccountBalance => ({
  accountId: 'a', accountName: 'BCA', institutionName: '', currency: 'IDR', openingBalance: 18_000_000, currentBalance, asOf,
});

describe('shownBalance, account in the cashflow', () => {
  it('keeps a foreign balance in its own currency and does not compare it with a rupiah one', () => {
    const usd = { ...ledger(1_500, '2026-10-01T00:00:00'), currency: 'USD' };
    const owned = account({ currency: 'USD', ...recorded(24_000_000, '2026-10-20T02:00:00Z') });
    expect(shownBalance(owned, usd, false, NOW)).toMatchObject({ value: 1_500, currency: 'USD', newerRecorded: null });
  });

  it('shows the ledger balance without a warning when only an opening balance was entered', () => {
    expect(shownBalance(account(), ledger(52_487_000, '2026-10-25T00:00:00'), false, NOW)).toEqual({
      value: 52_487_000, currency: 'IDR', updatedOn: '2026-10-25', stale: false, isOpening: false, newerRecorded: null,
    });
  });

  it('ignores a recorded balance from before or on the day of the last transaction', () => {
    for (const day of ['2026-10-02', '2026-10-20']) {
      expect(shownBalance(account(recorded(1, day)), ledger(5, '2026-10-20'), false, NOW)).toMatchObject({
        value: 5, updatedOn: '2026-10-20', newerRecorded: null,
      });
    }
  });

  it('mentions a newer recorded balance only when it differs, and counts it as an update', () => {
    const old = ledger(5_000, '2026-08-01');
    expect(shownBalance(account(recorded(7_000, '2026-10-20')), old, false, NOW)).toMatchObject({
      value: 5_000, updatedOn: '2026-10-20', stale: false, newerRecorded: { value: 7_000, day: '2026-10-20' },
    });
    expect(shownBalance(account(recorded(5_000, '2026-10-20')), old, false, NOW)?.newerRecorded).toBeNull();
  });

  it('is stale from 30 days', () => {
    // 25 Sep to 25 Oct is 30 days.
    expect(shownBalance(account(), ledger(5, '2026-09-25'), false, NOW)?.stale).toBe(true);
    expect(shownBalance(account(), ledger(5, '2026-09-26'), false, NOW)?.stale).toBe(false);
  });

  it('knows an account where nothing has happened', () => {
    expect(shownBalance(account(), ledger(18_000_000, '2025-10-31'), false, NOW)?.isOpening).toBe(true);
  });

  it('never falls back to the opening balance', () => {
    expect(shownBalance(account(), undefined, false, NOW)).toBeNull();
  });
});

describe('shownBalance, balance only', () => {
  const only = { includeInCashflow: false };

  it('shows the recorded balance, or the opening one', () => {
    expect(shownBalance(account({ ...only, ...recorded(9_000, '2026-10-01') }), undefined, false, NOW)).toMatchObject({
      value: 9_000, updatedOn: '2026-10-01', stale: false, isOpening: false,
    });
    expect(shownBalance(account(only), undefined, false, NOW)).toMatchObject({ value: 18_000_000, stale: true, isOpening: true });
  });

  it('has no figure when the recorded balance did not load', () => {
    expect(shownBalance(account(only), undefined, true, NOW)).toBeNull();
  });
});
