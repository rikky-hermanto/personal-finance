import { describe, expect, it } from 'vitest';
import type { AccountBalance } from '@/api/accountsApi';
import type { BucketsResponse } from '@/api/bucketsApi';
import type { VarianceExplainer } from '@/api/spendingAnalysisApi';
import { compareWithUsual, dailyFigure, latestTransactionDay, ordinal, projectedOver, selectPlanState } from './spendPulse';

const plan = (extra: Partial<BucketsResponse> = {}): BucketsResponse => ({
  monthsAvailable: 3, needsSetup: false, income: 10_000_000, committed: 4_000_000, futurePlanned: 1_000_000, medianFree: 5_000_000,
  softFloor: 4_000_000, freeBudget: 5_000_000, freeSpent: 4_000_000, last7DayFreeSpend: 700_000, day: 20, daysInMonth: 31,
  incomeArrivedThisMonth: 10_000_000, variableIncome: false, incomeVariancePct: 0, items: [],
  emergencyFund: { now: 0, target: 12_000_000, targetMonths: 3 }, shortfall: null, incomeArrivedDate: null,
  biggestDriverCategory: null, biggestDriverAmount: 0, biggestDriverUsual: 0, watchCategories: [], ...extra,
});

describe('selectPlanState', () => {
  const shortfall = { tiers: [], stoppedAtTier: 'Free', shortBy: 1 };
  it.each<[string, Partial<BucketsResponse>]>([
    ['daily', {}],
    ['shortfall', { shortfall, day: 1 }],
    ['close', { day: 2 }],
    ['daily', { day: 3 }],
    ['setup', { needsSetup: true }],
    ['learning', { monthsAvailable: 1, day: 1 }],
    ['exhausted', { freeSpent: 5_000_000 }],
    ['daily-variable', { variableIncome: true }],
    // Rp 100.000 a day for 5 days fits in 1.000.000 but not in 400.000.
    ['daily', { day: 26 }],
    ['forecast', { day: 26, freeSpent: 4_600_000 }],
    ['daily', { day: 25, freeSpent: 4_600_000 }],
  ])('is %s for %o', (state, extra) => {
    expect(selectPlanState(plan(extra))).toBe(state);
  });

  it('leaves the month close once dismissed', () => {
    expect(selectPlanState(plan({ day: 1 }), { skipClose: true })).toBe('daily');
  });

  it('projects the last seven days over the days to go', () => {
    expect(projectedOver(plan({ day: 26, freeSpent: 4_600_000 }))).toBe(100_000);
  });
});

describe('dailyFigure', () => {
  it('rounds down to a thousand, or a hundred for small figures', () => {
    expect(dailyFigure(1_000_000, 6)).toBe(166_000); // 166.666
    expect(dailyFigure(50_000, 6)).toBe(8_300); // 8.333
    expect(dailyFigure(300, 6)).toBe(0);
  });
});

describe('ordinal', () => {
  it('handles the teens', () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 31].map(ordinal)).toEqual(
      ['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '23rd', '31st'],
    );
  });
});

describe('compareWithUsual', () => {
  const variance = (extra: Partial<VarianceExplainer> = {}): VarianceExplainer => ({
    currentMonthTotal: 900, trailingAvgTotal: 1_500, usualToDateTotal: 1_000, comparedThroughDay: 25, delta: -100, deltaPct: -10, drivers: [], ...extra,
  });

  it('says less, more or the same', () => {
    expect(compareWithUsual(variance(), 3)).toBe('less');
    expect(compareWithUsual(variance({ delta: 100 }), 3)).toBe('more');
    expect(compareWithUsual(variance({ delta: 0 }), 3)).toBe('same');
  });

  it('never calls an empty month less than usual', () => {
    expect(compareWithUsual(variance({ currentMonthTotal: 0, delta: -1_000 }), 3)).toBe('no-spending');
  });

  it('needs three earlier months', () => {
    expect(compareWithUsual(variance(), 2)).toBe('no-history');
    expect(compareWithUsual(variance({ trailingAvgTotal: 0 }), undefined)).toBe('no-history');
    expect(compareWithUsual(variance(), undefined)).toBe('less');
  });
});

describe('latestTransactionDay', () => {
  const balance = (asOf: string, currentBalance: number) => ({ asOf, currentBalance, openingBalance: 10 }) as AccountBalance;

  it('ignores accounts that never moved', () => {
    expect(latestTransactionDay([balance('2026-10-12T08:00:00', 5), balance('2026-10-20T00:00:00', 10), balance('2026-09-30T00:00:00', 7)])).toBe('2026-10-12');
    expect(latestTransactionDay([balance('2026-10-20T00:00:00', 10)])).toBeNull();
  });
});
