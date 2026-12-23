import { describe, expect, it } from 'vitest';
import type { AccountBalance } from '@/api/accountsApi';
import type { CommittedItem } from '@/api/bucketsApi';
import type { Account } from '@/types/Account';
import { accountsToCheck, dueDay, fitRows, formatMonthDay, staleAccounts, upcomingBills } from './upNext';

const bill = (key: string, due: string, extra: Partial<CommittedItem> = {}): CommittedItem => ({
  key, name: key, amount: 100_000, due, source: 'BCA', certain: true, paid: false, note: null, ...extra,
});
const dates = (items: CommittedItem[], today: string) =>
  upcomingBills(items, today).map((b) => `${b.name} ${b.date}${b.late ? ' late' : ''}`);

describe('API days', () => {
  it('reads the day of "MMM d" and rejects everything else', () => {
    expect(dueDay('Sep 15')).toBe(15);
    expect(dueDay('Oct 1')).toBe(1);
    expect(dueDay('recurring')).toBeNull();
    expect(dueDay('')).toBeNull();
    expect(dueDay('Foo 15')).toBeNull();
    expect(dueDay('Sep 32')).toBeNull();
  });

  it('writes the day first', () => {
    expect(formatMonthDay('Sep 15')).toBe('15 Sep');
    expect(formatMonthDay('recurring')).toBe('recurring');
  });
});

describe('upcomingBills', () => {
  it('lists unpaid bills past their day, then those within seven days', () => {
    const items = [bill('internet', 'Sep 28'), bill('card', 'Sep 20'), bill('today', 'Sep 25')];
    expect(dates(items, '2026-10-25')).toEqual(['card 2026-10-20 late', 'today 2026-10-25', 'internet 2026-10-28']);
  });

  it('takes a paid bill again only when next month is within seven days', () => {
    const items = [bill('rent', 'Oct 1', { paid: true }), bill('power', 'Oct 2', { paid: true }), bill('gym', 'Oct 28', { paid: true })];
    expect(dates(items, '2026-10-25')).toEqual(['rent 2026-11-01']);
  });

  it('shows a missed bill and its next one together', () => {
    expect(dates([bill('rent', 'Sep 1')], '2026-10-25')).toEqual(['rent 2026-10-01 late', 'rent 2026-11-01']);
  });

  it('crosses the end of the year', () => {
    expect(dates([bill('rent', 'Dec 3', { paid: true })], '2026-12-28')).toEqual(['rent 2027-01-03']);
  });

  it('moves day 31 to the last day of a shorter month', () => {
    expect(dates([bill('loan', 'Jan 31')], '2027-02-25')).toEqual(['loan 2027-02-28']);
    expect(dates([bill('loan', 'Jan 31')], '2028-02-25')).toEqual(['loan 2028-02-29']);
  });

  it('skips bills without a day', () => {
    expect(dates([bill('tokens', 'recurring')], '2026-10-25')).toEqual([]);
  });

  it('marks amounts that vary', () => {
    const [first] = upcomingBills([bill('card', 'Sep 28', { certain: false })], '2026-10-25');
    expect(first.approximate).toBe(true);
  });
});

describe('fitRows', () => {
  // Two late bills and four coming ones.
  const bills = upcomingBills(
    [bill('a', 'Sep 10'), bill('b', 'Sep 12'), bill('c', 'Sep 26'), bill('d', 'Sep 27'), bill('e', 'Sep 28'), bill('f', 'Sep 29')],
    '2026-10-25',
  );

  it('shows five rows at most, late ones first', () => {
    const rows = fitRows(bills, 1);
    expect(rows.late.map((b) => b.name)).toEqual(['a', 'b']);
    expect(rows.soon.map((b) => b.name)).toEqual(['c', 'd']);
    expect(rows.hidden).toBe(2);
  });

  it('hides nothing when everything fits', () => {
    expect(fitRows(bills.slice(0, 3), 2).hidden).toBe(0);
  });
});

describe('staleAccounts', () => {
  const now = new Date(2026, 9, 25, 10); // 25 Oct 2026
  const account = (id: string, openingDate: string, valuedAt?: string, isActive = true): Account => ({
    id, name: id, accountType: 'savings', currency: 'IDR', openingBalance: 1_000, openingDate, isActive, includeInCashflow: true,
    latestValuation: valuedAt
      ? { id: 1, subjectType: 'account', subjectId: id, valueNative: 1, currency: 'IDR', fxRateToIdr: 1, valueIdr: 1, source: 'manual', valuedAt } as unknown as Account['latestValuation']
      : undefined,
  });
  const balance = (accountId: string, asOf: string, currentBalance: number): AccountBalance => ({
    accountId, accountName: accountId, institutionName: '', currency: 'IDR', openingBalance: 1_000, currentBalance, asOf,
  });
  const names = (list: { account: Account; updatedOn: string }[]) => list.map((e) => `${e.account.id} ${e.updatedOn}`);

  it('is stale after 30 days, not after 29', () => {
    // 25 Sep to 25 Oct is 30 days; 26 Sep is 29.
    const result = staleAccounts([account('old', '2026-09-25'), account('new', '2026-09-26')], [], now);
    expect(names(result.byHand)).toEqual(['old 2026-09-25']);
  });

  it('separates accounts fed by statements and puts the oldest first', () => {
    const accounts = [account('bca', '2026-01-01'), account('gopay', '2026-08-02'), account('binance', '2026-05-14')];
    const result = staleAccounts(accounts, [balance('bca', '2026-09-10T00:00:00', 5_000)], now);
    expect(names(result.byHand)).toEqual(['binance 2026-05-14', 'gopay 2026-08-02']);
    expect(names(result.byStatement)).toEqual(['bca 2026-09-10']);
  });

  it('does not ask for a statement when the last transaction is recent, and needs no balance history for it', () => {
    const accounts = [account('bca', '2026-01-01')];
    const balances = [balance('bca', '2026-10-24T00:00:00', 5_000)];
    expect(accountsToCheck(accounts, balances, now)).toEqual([]);
    expect(staleAccounts(accounts, balances, now)).toEqual({ byHand: [], byStatement: [] });
  });

  it('treats an account without transactions as kept by hand', () => {
    const result = staleAccounts([account('neo', '2026-03-01')], [balance('neo', '2026-03-01T00:00:00', 1_000)], now);
    expect(names(result.byHand)).toEqual(['neo 2026-03-01']);
  });

  it('goes by the recorded balance when there is one, and ignores closed accounts', () => {
    const accounts = [account('bibit', '2026-01-01', '2026-10-20T05:00:00Z'), account('closed', '2025-01-01', undefined, false)];
    expect(staleAccounts(accounts, [], now)).toEqual({ byHand: [], byStatement: [] });
  });
});
