import { describe, expect, it } from 'vitest';
import { type ActivityRow, localDay, monthEndBalances, monthMovements } from './accountActivity';

const row = (date: string, flow: string, amountIdr: number, type = flow === 'CR' ? 'Income' : 'Expense'): ActivityRow => ({
  date: `${date}T00:00:00`, flow, amountIdr, type,
});

// Newest first, like the API.
const rows = [
  row('2026-10-20', 'DB', 300),
  row('2026-10-05', 'DB', 200, 'Asset Transfer'),
  row('2026-10-01', 'CR', 1000),
  row('2026-08-15', 'DB', 50),
  row('2026-07-02', 'CR', 400),
];

describe('monthMovements', () => {
  it('adds each direction and says how much was transfers', () => {
    expect(monthMovements({ rows, loadedAll: true }, '2026-10')).toEqual({
      count: 3,
      in: { total: 1000, transfers: 0 },
      out: { total: 500, transfers: 200 },
    });
  });

  it('counts nothing in a month without rows', () => {
    expect(monthMovements({ rows, loadedAll: true }, '2026-09')?.count).toBe(0);
  });

  it('gives no figure when part of the month may be missing', () => {
    const october = rows.slice(0, 3);
    expect(monthMovements({ rows: october, loadedAll: false }, '2026-10')).toBeNull();
    expect(monthMovements({ rows: rows.slice(0, 4), loadedAll: false }, '2026-10')?.out.total).toBe(500);
    expect(monthMovements({ rows: october, loadedAll: true }, '2026-10')?.out.total).toBe(500);
  });
});

describe('monthEndBalances', () => {
  const input = { rows, loadedAll: true, currentBalance: 1850, openingDate: '2026-01-01', lastMonth: '2026-10', maxMonths: 12 };

  it('undoes movements from the current balance', () => {
    // Oct 1850; Sep = 1850 - 1000 + 200 + 300 = 1350; Aug = 1350; Jul = 1350 + 50 = 1400.
    expect(monthEndBalances(input)).toEqual([
      { month: '2026-07', balance: 1400 },
      { month: '2026-08', balance: 1350 },
      { month: '2026-09', balance: 1350 },
      { month: '2026-10', balance: 1850 },
    ]);
  });

  it('stops at the opening month and at the most months asked for', () => {
    expect(monthEndBalances({ ...input, openingDate: '2026-08-31' }).map((e) => e.month)).toEqual(['2026-08', '2026-09', '2026-10']);
    expect(monthEndBalances({ ...input, maxMonths: 2 }).map((e) => e.month)).toEqual(['2026-09', '2026-10']);
  });

  it('crosses a year and carries the balance to the latest month with data', () => {
    const december = [row('2025-12-10', 'CR', 100)];
    expect(monthEndBalances({ ...input, rows: december, currentBalance: 100, openingDate: '2025-01-01', lastMonth: '2026-01' })).toEqual([
      { month: '2025-12', balance: 100 },
      { month: '2026-01', balance: 100 },
    ]);
  });

  it('has nothing to show without transactions', () => {
    expect(monthEndBalances({ ...input, rows: [] })).toEqual([]);
  });
});

describe('localDay', () => {
  it('leaves calendar dates alone and reads saved times in local time', () => {
    expect(localDay('2026-10-25')).toBe('2026-10-25');
    expect(localDay('2026-10-25T00:00:00')).toBe('2026-10-25');
    const saved = new Date(2026, 9, 25, 6, 30);
    expect(localDay(saved.toISOString())).toBe('2026-10-25');
  });
});
