import type { AccountBalance } from '@/api/accountsApi';
import type { BucketsResponse } from '@/api/bucketsApi';
import type { PagedResult, TransactionDto } from '@/api/transactionsApi';
import type { Account } from '@/types/Account';
import type { FakeApi } from './fakeApi';

/** Safe-to-Spend with no history yet, so nothing is due and nothing is planned. */
export const emptyBuckets = (over: Partial<BucketsResponse> = {}): BucketsResponse => ({
  monthsAvailable: 0,
  needsSetup: true,
  income: 0,
  committed: 0,
  futurePlanned: 0,
  medianFree: 0,
  softFloor: 0,
  freeBudget: 0,
  freeSpent: 0,
  last7DayFreeSpend: 0,
  day: 1,
  daysInMonth: 30,
  incomeArrivedThisMonth: 0,
  variableIncome: false,
  incomeVariancePct: 0,
  items: [],
  emergencyFund: { now: 0, target: 0, targetMonths: 3 },
  shortfall: null,
  incomeArrivedDate: null,
  biggestDriverCategory: null,
  biggestDriverAmount: 0,
  biggestDriverUsual: 0,
  watchCategories: [],
  ...over,
});

/**
 * Stubs what the right-hand panel asks for on every page: the activity streak on Journey, "Up next" elsewhere.
 * Both come back empty. Call it first; a stub added later for the same path wins.
 */
export function stubShell(api: FakeApi) {
  api.get<PagedResult<TransactionDto>>('/api/transactions', { items: [], total: 0, page: 1, pageSize: 1000 });
  api.get<Account[]>('/api/accounts', []);
  api.get<AccountBalance[]>('/api/accounts/balances', []);
  api.get<BucketsResponse>('/api/buckets', emptyBuckets());
}
