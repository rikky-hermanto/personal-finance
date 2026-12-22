import { describe, expect, it } from 'vitest';
import type { TransactionDto } from '@/api/transactionsApi';
import type { VarianceDriver, VarianceExplainer } from '@/api/spendingAnalysisApi';
import type { QuestBoard, QuestCard } from '@/types/Journey';
import {
  cashflowQuests, coversSince, endsInRunningMonth, hasFullPreviousPeriod, insightBody, insightsState, insightTitle, largestPerPayee, notableDrivers,
  paymentsThisMonth, periodLabel, periodStart, trustedDrivers, withoutLeadingGap,
} from './overview';

const NBSP = '\u00a0';
const month = (label: string, expenses = 1) => ({ month: label, income: 0, expenses, net: -expenses });

let id = 0;
const tx = (date: string, description: string, amountIdr: number, category = 'Shopping'): TransactionDto => ({
  id: ++id, date: `${date}T00:00:00`, description, remarks: '', flow: 'DB', type: 'Expense', category, accountName: '',
  accountId: 'a', amountIdr, currency: 'IDR', exchangeRate: null, statementBalance: null, balance: 0, isDuplicate: false,
  categoryRuleDto: null,
});

const driver = (over: Partial<VarianceDriver> = {}): VarianceDriver => ({
  category: 'Health', currentMonthSpend: 2_100_000, trailingAvg: 900_000, usualToDate: 600_000, delta: 1_500_000, isOneOff: false, ...over,
});

const variance = (currentMonthTotal: number): VarianceExplainer => ({
  currentMonthTotal, trailingAvgTotal: 0, usualToDateTotal: 0, comparedThroughDay: 25, delta: 0, deltaPct: 0, drivers: [],
});

describe('period', () => {
  it('names one month in full and several as a range', () => {
    expect(periodLabel([month('Oct 26')], 'x')).toBe('October 2026');
    expect(periodLabel([month('Nov 25'), month('Dec 25'), month('Jan 26')], 'x')).toBe('Nov 2025 – Jan 2026');
  });

  it('falls back when the API label is not a month it knows', () => {
    expect(periodLabel([month('Okt 26')], 'Last 1 month')).toBe('Last 1 month');
    expect(periodLabel([], 'All Time')).toBe('All Time');
    expect(periodStart([month('Okt 26')])).toBeNull();
  });

  it('starts on the first day of the first month', () => {
    expect(periodStart([month('Aug 26'), month('Sep 26')])).toBe('2026-08-01');
  });
});

describe('withoutLeadingGap', () => {
  it('drops empty months before the data, never one inside it', () => {
    const months = [month('Jun 26', 0), month('Jul 26'), month('Aug 26', 0), month('Sep 26')];
    expect(withoutLeadingGap(months).map((m) => m.month)).toEqual(['Jul 26', 'Aug 26', 'Sep 26']);
  });

  it('keeps the newest month when nothing has income or spending', () => {
    expect(withoutLeadingGap([month('Sep 26', 0), month('Oct 26', 0)]).map((m) => m.month)).toEqual(['Oct 26']);
  });
});

describe('hasFullPreviousPeriod', () => {
  // Three months from November 2025: the period before it starts in August 2025.
  const months = [month('Nov 25'), month('Dec 25'), month('Jan 26')];

  it('needs data from the first month of the earlier period', () => {
    expect(hasFullPreviousPeriod(months, '2025-08-31T00:00:00')).toBe(true);
    expect(hasFullPreviousPeriod(months, '2025-09-01T00:00:00')).toBe(false);
    expect(hasFullPreviousPeriod(months, undefined)).toBe(false);
  });
});

describe('endsInRunningMonth', () => {
  const months = [month('Sep 26'), month('Oct 26')];

  it('is true until the last day of the month', () => {
    expect(endsInRunningMonth(months, new Date(2026, 9, 1))).toBe(true);
    expect(endsInRunningMonth(months, new Date(2026, 9, 30))).toBe(true);
    expect(endsInRunningMonth(months, new Date(2026, 9, 31))).toBe(false);
  });

  it('is false when the newest data is from an earlier month', () => {
    expect(endsInRunningMonth(months, new Date(2026, 10, 5))).toBe(false);
    expect(endsInRunningMonth(months, new Date(2027, 9, 5))).toBe(false);
  });
});

describe('trustedDrivers', () => {
  const drivers = [driver({ category: 'Up', delta: 900_000 }), driver({ category: 'Down', delta: -900_000 })];
  const today = new Date(2026, 9, 25);
  const names = (newest: string | undefined) => trustedDrivers(drivers, newest, today).shown.map((d) => d.category);

  it('does not call a missing statement a saving', () => {
    expect(names('2026-10-10T00:00:00Z')).toEqual(['Up']);
    expect(names('2026-10-21T00:00:00Z')).toEqual(['Up']); // four days behind
    expect(names(undefined)).toEqual(['Up']);
  });

  it('keeps both directions when the data is recent, and says how far it goes', () => {
    expect(names('2026-10-22T00:00:00Z')).toEqual(['Up', 'Down']);
    expect(trustedDrivers(drivers, '2026-10-22T00:00:00Z', today).behindSince).toBe('2026-10-22');
    expect(trustedDrivers(drivers, '2026-10-25T00:00:00Z', today).behindSince).toBeNull();
  });
});

describe('coversSince', () => {
  const items = [tx('2026-10-20', 'a', 1), tx('2026-08-01', 'b', 1)];

  it('is true when there is nothing more to load', () => {
    expect(coversSince({ items, total: 2 }, '2026-01-01')).toBe(true);
  });

  it('needs a row older than the start, because more rows can share the first day', () => {
    expect(coversSince({ items, total: 300 }, '2026-08-01')).toBe(false);
    expect(coversSince({ items, total: 300 }, '2026-08-02')).toBe(true);
    expect(coversSince({ items, total: 300 }, null)).toBe(false);
  });
});

describe('largestPerPayee', () => {
  it('gives each payee one line with its largest payment, whatever the reference number', () => {
    const rows = largestPerPayee(
      [
        tx('2026-10-01', 'KPR Apartment 10/2026', 7_200_000), tx('2026-09-01', 'KPR Apartment 09/2026', 7_100_000),
        tx('2026-10-05', 'Vet', 2_000_000), tx('2026-10-06', 'Bibit', 9_000_000, 'Mutual Fund'), tx('2026-07-31', 'Hotel', 8_000_000),
      ],
      '2026-08-01', ['mutual fund'], 5,
    );
    expect(rows.map((r) => [r.transaction.description, r.count])).toEqual([['KPR Apartment 10/2026', 2], ['Vet', 1]]);
  });

  it('keeps payments apart when the text has too few letters, and respects the limit', () => {
    const items = [tx('2026-10-01', '0012', 3), tx('2026-10-01', '0013', 2), tx('2026-10-01', '0014', 1)];
    expect(largestPerPayee(items, null, [], 2).map((r) => r.transaction.description)).toEqual(['0012', '0013']);
  });
});

describe('notableDrivers', () => {
  it('needs both Rp 200.000 and a fifth of the usual, and skips repayments', () => {
    const picked = notableDrivers([
      driver({ category: 'At both limits', usualToDate: 1_000_000, delta: -200_000 }),
      driver({ category: 'Too small', usualToDate: 100_000, delta: 199_999 }),
      driver({ category: 'Small share', usualToDate: 2_000_000, delta: 399_999 }),
      driver({ category: 'Loan', usualToDate: 0, delta: 5_000_000 }),
      driver({ category: 'Biggest', usualToDate: 0, delta: 900_000 }),
    ]);
    expect(picked.map((d) => d.category)).toEqual(['Biggest', 'At both limits']);
  });
});

describe('insightsState', () => {
  const full = [month('Jul 26'), month('Aug 26'), month('Sep 26'), month('Oct 26')];

  it('does not compare before this month has spending', () => {
    expect(insightsState(variance(0), full)).toBe('no-spending');
  });

  it('needs spending in each of the three earlier months', () => {
    expect(insightsState(variance(1), full)).toBe('ready');
    expect(insightsState(variance(1), [month('Jul 26', 0), ...full.slice(1)])).toBe('no-history');
    expect(insightsState(variance(1), full.slice(2))).toBe('no-history');
  });
});

describe('paymentsThisMonth', () => {
  const today = new Date(2026, 9, 25);
  const items = [tx('2026-10-28', 'later', 1), tx('2026-10-25', 'b', 1), tx('2026-10-01', 'a', 1), tx('2026-10-02', 'food', 1, 'Food'), tx('2026-09-30', 'c', 1)];

  it('keeps the category, from the 1st through the compared day', () => {
    expect(paymentsThisMonth({ items, total: 900 }, 'Shopping', today, 25)?.map((t) => t.description)).toEqual(['b', 'a']);
  });

  it('is null when the page may miss the start of the month', () => {
    expect(paymentsThisMonth({ items: items.slice(0, 3), total: 900 }, 'Shopping', today, 25)).toBeNull();
    expect(paymentsThisMonth(undefined, 'Shopping', today, 25)).toBeNull();
  });
});

describe('insight text', () => {
  it('says which way the difference goes', () => {
    expect(insightTitle(driver())).toBe(`Health is Rp${NBSP}1.500.000 above usual`);
    expect(insightTitle(driver({ delta: -250_000 }))).toBe(`Health is Rp${NBSP}250.000 below usual`);
  });

  it('names the payment when one explains more than 60% of the total', () => {
    const payments = [tx('2026-10-15', 'Vet clinic', 1_260_001), tx('2026-10-02', 'Pharmacy', 839_999)];
    expect(insightBody(driver(), payments)).toBe(
      `Most of it is one payment: Vet clinic, Rp${NBSP}1.260.001 on 15 Oct. You usually spend about Rp${NBSP}600.000 by now.`,
    );
    expect(insightBody(driver(), [tx('2026-10-15', 'Vet clinic', 1_260_000)])).toMatch(/^Rp.2\.100\.000 so far/);
  });

  it('explains a missing usual without claiming there was none', () => {
    expect(insightBody(driver({ usualToDate: 0 }), null)).toContain('You usually pay this later in the month.');
    expect(insightBody(driver({ usualToDate: 0, trailingAvg: 0 }), null)).toContain('no spending here in the last three months');
    expect(insightBody(driver({ currentMonthSpend: 0, delta: -600_000 }), [])).toMatch(/^Nothing recorded so far this month\./);
  });
});

describe('cashflowQuests', () => {
  const quest = (code: string, deeplink: string | null): QuestCard => ({ code, kind: 'discovery', title: code, why: '', progress: null, deeplink });

  it('puts the focus first and leaves out quests done elsewhere', () => {
    const focus = quest('b', '/cashflow/upload');
    const board = { focus, offers: [quest('a', '/cashflow/transactions'), focus, quest('c', '/assets/accounts'), quest('d', null)] } as QuestBoard;
    expect(cashflowQuests(board).map((q) => q.code)).toEqual(['b', 'a']);
  });
});
