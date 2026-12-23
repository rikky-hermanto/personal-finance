import type { NetWorthPoint, NetWorthSummary } from '@/api/netWorthApi';
import type { VarianceExplainer } from '@/api/spendingAnalysisApi';
import type { DashboardData } from '@/types/Dashboard';
import type { GoalPage } from '@/types/Goal';
import { stubJourney } from './support/journey';
import { stubShell } from './support/shell';
import { expect, test, type FakeApi } from './support/test';

const noTransactions: DashboardData = {
  summary: { totalIncome: 0, totalExpenses: 0, netWorth: 0, transactionCount: 0 },
  currentMonth: { month: '2026-10', income: 0, expenses: 0, net: 0, incomeChangePercent: 0, expenseChangePercent: 0, netChangePercent: 0 },
  topCategories: [],
  cashFlow: [],
  lastUpdated: '2026-10-05T05:00:00Z',
  dataThrough: '',
};
const noGoals: GoalPage = {
  items: [],
  total: 0,
  page: 1,
  pageSize: 50,
  foundation: {
    state: 'not_evaluated', spendRatio: null, coverMonthsAfterEarmarks: null, earmarkedInSavings: '0', currentDti: null, failing: [], missing: [],
  },
  summary: null,
};

/** An account with nothing recorded, for every page the sidebar leads to. */
function stubEmptyAccount(api: FakeApi) {
  stubShell(api);
  stubJourney(api);
  api.get<DashboardData>('/api/transactions/aggregated', noTransactions);
  api.get<VarianceExplainer>('/api/spending-analysis/variance', {
    currentMonthTotal: 0, trailingAvgTotal: 0, usualToDateTotal: 0, comparedThroughDay: 1, delta: 0, deltaPct: 0, drivers: [],
  });
  api.get<NetWorthSummary>('/api/networth/current', { netWorthIdr: 0, assetsIdr: 0, liabilitiesIdr: 0, liquidIdr: 0 });
  api.get<NetWorthPoint[]>('/api/networth/history', []);
  api.get('/api/accounts/institutions', []);
  api.get('/api/assets', []);
  api.get('/api/assets/holdings', []);
  api.get('/api/liabilities', []);
  api.get('/api/investments/setups', []);
  api.get<GoalPage>('/api/goals', noGoals);
}

test.beforeEach(({ api }) => stubEmptyAccount(api));

const destinations = [
  { button: 'Cashflow', path: '/cashflow/overview', heading: 'Cashflow' },
  { button: 'Net Worth', path: '/assets/overview', heading: 'Assets' },
  { button: 'Investments', path: '/investment/overview', heading: 'Investments' },
  { button: 'Big Purchases', path: '/big-purchases/plans', heading: 'Big Purchases' },
  { button: 'Settings', path: '/settings/appearance', heading: 'Settings' },
  { button: 'Journey', path: '/journey', heading: 'Your Financial Journey' },
];

test('the sidebar opens every live module, without errors in the console', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  await page.goto('/journey');

  for (const { button, path, heading } of destinations) {
    await test.step(button, async () => {
      await page.getByRole('button', { name: button, exact: true }).click();
      await expect(page).toHaveURL(path);
      await expect(page.getByRole('heading', { name: heading, level: 1, exact: true })).toBeVisible();
    });
  }
  expect(errors).toEqual([]);
});

test('modules that are not live yet are marked soon and cannot be opened', async ({ page }) => {
  await page.goto('/journey');
  const soon = page.getByRole('button', { name: /soon$/ });
  await expect(soon).toHaveText([
    'Goalssoon', 'Budgetingsoon', 'Recurringsoon', 'Emergency Fundsoon', 'Insurancesoon', 'Debtsoon',
    'FIRE Calculatorsoon', 'Passive Incomesoon', 'Estate Planningsoon', 'Successionsoon', 'Tax Planningsoon',
  ]);
  for (const button of await soon.all()) await expect(button).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Dashboard' })).toHaveCount(0); // replaced by Journey
});

for (const { from, to, heading } of [
  { from: '/', to: '/journey', heading: 'Your Financial Journey' },
  { from: '/dashboard', to: '/journey', heading: 'Your Financial Journey' },
  { from: '/upload', to: '/cashflow/upload', heading: 'Upload Transactions' },
  { from: '/transactions', to: '/cashflow/transactions', heading: 'Cashflow' },
  { from: '/categories', to: '/settings/categories', heading: 'Settings' },
]) {
  test(`${from} redirects to ${to}`, async ({ page, api }) => {
    api.get('/api/transactions/statement', { periods: [], sections: [], grandTotals: {} });
    api.get('/api/categoryrules', []);
    await page.goto(from);
    await expect(page).toHaveURL(to);
    await expect(page.getByRole('heading', { name: heading, level: 1, exact: true })).toBeVisible();
  });
}

test('an unknown address shows the not-found page', async ({ page }) => {
  await page.goto('/no-such-page');
  await expect(page.getByRole('heading', { name: '404' })).toBeVisible();
});

test('signing out returns to the login page', async ({ page, api }) => {
  const logout = api.supabase('POST', '/auth/v1/logout', null);
  await page.goto('/journey');
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL('/login');
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  expect(logout.calls).toHaveLength(1);

  await page.goto('/journey');
  await expect(page).toHaveURL('/login');
});
