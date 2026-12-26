import type { AccountBalance } from '@/api/accountsApi';
import type { VarianceExplainer } from '@/api/spendingAnalysisApi';
import type { PagedResult, TransactionDto } from '@/api/transactionsApi';
import type { Account } from '@/types/Account';
import type { CashflowStatement } from '@/types/CashflowStatement';
import type { DashboardData } from '@/types/Dashboard';
import type { ApiCall, FakeApi } from './fakeApi';

/** The day the samples are written for. Pass it to `page.clock.setFixedTime`. */
export const TODAY = new Date('2026-10-26T10:00:00+07:00');

/** react-query asks four times, with growing pauses, before a page may show an error. */
export const AFTER_RETRIES = { timeout: 25_000 };

/** Holds a response back until the test releases it, so a loading state can be checked without a race. */
export function gate() {
  let open = () => {};
  const opened = new Promise<void>((resolve) => { open = resolve; });
  return { opened, open: () => open() };
}

export const BANK: Account = {
  id: '00000000-0000-4000-8000-00000000000a',
  name: 'Sample Bank',
  accountType: 'bank',
  currency: 'IDR',
  openingBalance: 1_000_000,
  openingDate: '2026-01-01',
  isActive: true,
  includeInCashflow: true,
};
export const WALLET: Account = { ...BANK, id: '00000000-0000-4000-8000-00000000000b', name: 'Sample Wallet', openingBalance: 0 };

export const accountBalance = (account: Account, currentBalance: number, over: Partial<AccountBalance> = {}): AccountBalance => ({
  accountId: account.id,
  accountName: account.name,
  institutionName: 'Sample',
  currency: account.currency,
  openingBalance: account.openingBalance,
  currentBalance,
  asOf: '2026-10-25T00:00:00',
  ...over,
});

/** Two accounts with recent transactions, so "Up next" has nothing to ask about them. */
export function stubAccounts(api: FakeApi, balances = [accountBalance(BANK, 12_345_678), accountBalance(WALLET, 250_000)]) {
  return {
    accounts: api.get<Account[]>('/api/accounts', [BANK, WALLET]),
    balances: api.get<AccountBalance[]>('/api/accounts/balances', balances),
  };
}

let nextId = 1;
/** An expense from Sample Bank. Amounts are positive and `flow` gives the direction, as the API sends them. */
export const transaction = (over: Partial<TransactionDto> = {}): TransactionDto => ({
  id: nextId++,
  date: '2026-10-25T00:00:00',
  description: 'SAMPLE SHOP',
  remarks: '',
  flow: 'DB',
  type: 'Expense',
  category: 'Groceries',
  accountName: BANK.name,
  accountId: BANK.id,
  amountIdr: 50_000,
  currency: 'IDR',
  exchangeRate: null,
  statementBalance: null,
  balance: 0,
  isDuplicate: false,
  categoryRuleDto: null,
  ...over,
});

/** Filters, sorts and pages like GET /api/transactions, so the list shows what the request really asked for. */
export const transactionPage = (rows: TransactionDto[]) => ({ query }: ApiCall): PagedResult<TransactionDto> => {
  const wanted = (key: string, value: string) => !query.get(key) || query.get(key) === value;
  const search = query.get('search')?.toLowerCase() ?? '';
  const matching = rows
    .filter((row) => wanted('accountId', row.accountId) && wanted('category', row.category) && wanted('type', row.type))
    .filter((row) => row.description.toLowerCase().includes(search))
    .sort((a, b) => a.date.localeCompare(b.date) * (query.get('sortOrder') === 'asc' ? 1 : -1));
  const page = Number(query.get('page') ?? 1);
  const pageSize = Number(query.get('pageSize') ?? 50);
  return { items: matching.slice((page - 1) * pageSize, page * pageSize), total: matching.length, page, pageSize };
};

export const stubTransactions = (api: FakeApi, rows: TransactionDto[]) =>
  api.get<PagedResult<TransactionDto>>('/api/transactions', transactionPage(rows));

const EMPTY_STATEMENT: CashflowStatement = { periods: [], sections: [], grandTotals: {} };

/**
 * Two months, October still running. September: 10.000.000 in, 3.250.500 of groceries and 1.000.000 of
 * transport out, 2.000.000 invested, so net 3.749.500. October: 10.500.000 in, 4.000.000 and 750.250 out,
 * nothing invested, so net 5.749.750.
 */
export const statement = (): CashflowStatement => {
  const values = (oct: number, sep: number) => ({ 'Oct 26': oct, 'Sep 26': sep });
  return {
    periods: ['Oct 26', 'Sep 26'],
    sections: [
      {
        id: 'operating',
        label: 'OPERATING CASH FLOW',
        subsections: [
          {
            id: 'operating_income',
            label: 'Income',
            categories: [{ category: 'Salary', values: values(10_500_000, 10_000_000) }],
            totals: values(10_500_000, 10_000_000),
          },
          {
            id: 'operating_expense',
            label: 'Operating Expenses',
            categories: [
              { category: 'Transportation', values: values(-750_250, -1_000_000) },
              { category: 'Groceries', values: values(-4_000_000, -3_250_500) },
            ],
            totals: values(-4_750_250, -4_250_500),
          },
        ],
        totals: values(5_749_750, 5_749_500),
      },
      {
        id: 'investing',
        label: 'INVESTING CASH FLOW',
        subsections: [{
          id: 'investing_all',
          label: 'Investing Activities',
          categories: [{ category: 'Mutual Fund', values: values(0, -2_000_000) }],
          totals: values(0, -2_000_000),
        }],
        totals: values(0, -2_000_000),
      },
      {
        id: 'financing',
        label: 'FINANCING CASH FLOW',
        subsections: [{ id: 'financing_all', label: 'Financing Activities', categories: [], totals: values(0, 0) }],
        totals: values(0, 0),
      },
    ],
    grandTotals: values(5_749_750, 3_749_500),
  };
};

export const stubStatement = (api: FakeApi, data: CashflowStatement = EMPTY_STATEMENT) =>
  api.get<CashflowStatement>('/api/transactions/statement', data);

/** October 2026: 10.500.000,50 in and 4.750.250,25 out. */
export const dashboard = (over: Partial<DashboardData> = {}): DashboardData => ({
  summary: { totalIncome: 10_500_000.5, totalExpenses: 4_750_250.25, netWorth: 5_749_750.25, transactionCount: 42 },
  currentMonth: {
    month: 'October 2026',
    income: 10_500_000.5,
    expenses: 4_750_250.25,
    net: 5_749_750.25,
    incomeChangePercent: 5,
    expenseChangePercent: 11.8,
    netChangePercent: 0,
  },
  topCategories: [
    { category: 'Groceries', amount: 4_000_000, percentage: 84.2, transactionCount: 12 },
    { category: 'Transportation', amount: 750_250.25, percentage: 15.8, transactionCount: 1 },
  ],
  cashFlow: [{ month: 'Oct 26', income: 10_500_000.5, expenses: 4_750_250.25, net: 5_749_750.25 }],
  lastUpdated: '2026-10-26T03:00:00Z',
  dataThrough: 'October 2026',
  ...over,
});

/** What GET /aggregated answers for an owner without a single transaction. */
export const emptyDashboard = (): DashboardData => dashboard({
  summary: { totalIncome: 0, totalExpenses: 0, netWorth: 0, transactionCount: 0 },
  currentMonth: {
    month: 'October 2026', income: 0, expenses: 0, net: 0, incomeChangePercent: 0, expenseChangePercent: 0, netChangePercent: 0,
  },
  topCategories: [],
  cashFlow: [{ month: 'Oct 26', income: 0, expenses: 0, net: 0 }],
});

export const variance = (over: Partial<VarianceExplainer> = {}): VarianceExplainer => ({
  currentMonthTotal: 0,
  trailingAvgTotal: 0,
  usualToDateTotal: 0,
  comparedThroughDay: 26,
  delta: 0,
  deltaPct: 0,
  drivers: [],
  ...over,
});

export const stubVariance = (api: FakeApi, data = variance()) =>
  api.get<VarianceExplainer>('/api/spending-analysis/variance', data);
