import type { Page } from '@playwright/test';
import type { TransactionDto } from '@/api/transactionsApi';
import type { DashboardData } from '@/types/Dashboard';
import { accountBalance, AFTER_RETRIES, BANK, dashboard, emptyDashboard, gate, statement, stubAccounts, stubStatement, stubTransactions, stubVariance, transaction, TODAY, variance, WALLET } from './support/cashflow';
import { questBoard, stubJourney } from './support/journey';
import { stubShell } from './support/shell';
import { expect, reply, test, type FakeApi } from './support/test';

const AGGREGATED = '/api/transactions/aggregated';

const stubOverview = (api: FakeApi, data: DashboardData, rows: TransactionDto[] = [transaction()]) => {
  stubTransactions(api, rows);
  return api.get<DashboardData>(AGGREGATED, data);
};

/** The card the "Net Cashflow" heading belongs to. */
const netCard = (page: Page) =>
  page.locator('.pf-card').filter({ has: page.getByRole('heading', { name: 'Net Cashflow' }) });
const topSpending = (page: Page) => page.getByRole('region', { name: 'Top spending' });

test.describe('Cashflow overview', () => {
  test.beforeEach(async ({ page, api }) => {
    await page.clock.setFixedTime(TODAY);
    stubShell(api);
    stubAccounts(api);
    stubStatement(api);
    stubVariance(api);
    stubJourney(api, { board: questBoard({ offers: [] }) });
  });

  test('shows the exact balance, net, income, expenses and top spending', async ({ page, api }) => {
    const request = stubOverview(api, dashboard());
    await page.goto('/cashflow/overview');

    // 12.345.678 + 250.000
    await expect(page.getByRole('button', { name: /^Balance/ })).toHaveText('BalanceRp 12.595.678');
    await expect(page.getByText('Data through October 2026')).toBeVisible();
    await expect(netCard(page).getByText('+Rp 5.749.750,25', { exact: true })).toBeVisible();
    await expect(netCard(page).getByText('+Rp 10.500.000,50', { exact: true })).toBeVisible();
    await expect(netCard(page).getByText('-Rp 4.750.250,25', { exact: true })).toBeVisible();
    // 5.749.750,25 / 10.500.000,50
    await expect(netCard(page).getByText('54.8%', { exact: true })).toBeVisible();

    await expect(topSpending(page).getByRole('listitem')).toHaveText([
      'GroceriesRp 4.000.00084% of spending · 12 transactions',
      'TransportationRp 750.25016% of spending · 1 transaction',
    ]);
    expect(request.calls.map((call) => call.query.get('months'))).toContain('1');
  });

  test('keeps another currency out of the rupiah total', async ({ page, api }) => {
    stubOverview(api, dashboard());
    const dollars = { ...WALLET, name: 'Sample USD', currency: 'USD' };
    stubAccounts(api, [accountBalance(BANK, 12_345_678), accountBalance(dollars, 1_000.5)]);
    await page.goto('/cashflow/overview');

    await page.getByRole('button', { name: /^Balance/ }).click();
    const list = page.getByRole('dialog', { name: 'Balance by account' });
    await expect(page.getByRole('button', { name: /^Balance/ })).toHaveText('BalanceRp 12.345.678');
    await expect(list.getByRole('listitem')).toHaveText(['Sample Bankas of 25 Oct 2026Rp 12.345.678', 'Sample USDas of 25 Oct 2026USD 1.000,5']);
    await expect(list).toContainText('The total leaves out 1 account in another currency.');
  });

  test('switches the period', async ({ page, api }) => {
    const quarter = dashboard({
      currentMonth: { ...dashboard().currentMonth, income: 30_000_000, expenses: 36_000_000, net: -6_000_000 },
      cashFlow: [
        { month: 'Aug 26', income: 10_000_000, expenses: 11_000_000, net: -1_000_000 },
        { month: 'Sep 26', income: 10_000_000, expenses: 12_000_000, net: -2_000_000 },
        { month: 'Oct 26', income: 10_000_000, expenses: 13_000_000, net: -3_000_000 },
      ],
    });
    stubOverview(api, dashboard());
    api.get<DashboardData>(AGGREGATED, ({ query }) => (query.get('months') === '3' ? quarter : dashboard()));
    await page.goto('/cashflow/overview');
    await expect(netCard(page).getByText('October 2026')).toBeVisible();

    await page.getByRole('button', { name: '3M', exact: true }).click();
    await expect(netCard(page).getByText('Aug 2026 – Oct 2026')).toBeVisible();
    await expect(netCard(page).getByText('-Rp 6.000.000,00', { exact: true })).toBeVisible();
    await expect(netCard(page).getByRole('button', { name: /^Avg income/ })).toHaveText('Avg incomeRp 10.000.000,00');
    await expect(netCard(page).getByRole('button', { name: /^Avg spend/ })).toHaveText('Avg spendRp 12.000.000,00');
  });

  test('lists the largest payments without investments', async ({ page, api }) => {
    stubStatement(api, statement());
    stubOverview(api, dashboard(), [
      transaction({ date: '2026-10-03T00:00:00', description: 'RENT', category: 'Household', amountIdr: 3_000_000 }),
      transaction({ date: '2026-10-04T00:00:00', description: 'FUND BUY', category: 'Mutual Fund', amountIdr: 9_000_000 }),
      transaction({ date: '2026-10-05T00:00:00', description: 'SHOP 01', amountIdr: 400_000 }),
      transaction({ date: '2026-10-12T00:00:00', description: 'SHOP 02', amountIdr: 600_500 }),
      transaction({ date: '2026-09-30T00:00:00', description: 'LAST MONTH', amountIdr: 8_000_000 }),
    ]);
    await page.goto('/cashflow/overview');
    await topSpending(page).getByRole('button', { name: 'Transactions', exact: true }).click();

    await expect(topSpending(page).getByRole('listitem')).toHaveText([
      'RENTRp 3.000.000Household · 3 Oct',
      'SHOP 02Rp 600.500Groceries · 12 Oct · largest of 2',
    ]);
  });

  test('names a category well above its usual', async ({ page, api }) => {
    const month = (name: string) => ({ month: name, income: 10_000_000, expenses: 1_000_000, net: 9_000_000 });
    stubOverview(
      api,
      dashboard({ cashFlow: ['Jul 26', 'Aug 26', 'Sep 26', 'Oct 26'].map(month) }),
      [transaction({ date: '2026-10-25T00:00:00', description: 'NEW LAPTOP', category: 'Shopping', amountIdr: 9_000_000 })],
    );
    stubVariance(api, variance({
      currentMonthTotal: 9_000_000,
      drivers: [{ category: 'Shopping', currentMonthSpend: 9_000_000, trailingAvg: 1_600_000, usualToDate: 1_500_000, delta: 7_500_000, isOneOff: true }],
    }));
    await page.goto('/cashflow/overview');

    const insights = page.getByRole('region', { name: 'Worth a look' });
    await expect(insights.getByText('Shopping is Rp 7.500.000 above usual')).toBeVisible();
    await expect(insights.getByText('It is one payment: NEW LAPTOP, Rp 9.000.000 on 25 Oct. You usually spend about Rp 1.500.000 by now.')).toBeVisible();
  });

  test('shows a loading state without any amount, then the figures', async ({ page, api }) => {
    const answer = gate();
    stubOverview(api, dashboard());
    api.get<DashboardData>(AGGREGATED, async () => {
      await answer.opened;
      return dashboard();
    });
    await page.goto('/cashflow/overview');

    await expect(page.getByRole('button', { name: /^Balance/ })).toBeVisible();
    await expect(page.locator('.pf-card.animate-pulse')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Net Cashflow' })).toHaveCount(0);
    await expect(page.getByText(/^No transactions yet/)).toHaveCount(0);
    answer.open();
    await expect(netCard(page).getByText('+Rp 5.749.750,25', { exact: true })).toBeVisible();
  });

  test('invites an upload when there are no transactions', async ({ page, api }) => {
    stubOverview(api, emptyDashboard(), []);
    stubShell(api);
    await page.goto('/cashflow/overview');

    await expect(page.getByText(/^No transactions yet\. Upload a bank statement/)).toBeVisible();
    await expect(page.getByText('No accounts yet')).toBeVisible();
    await expect(page.getByText(/^Data through/)).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Net Cashflow' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Upload statement' })).toHaveAttribute('href', '/cashflow/upload');
  });

  test('shows an API error with a retry that recovers', async ({ page, api }) => {
    test.slow();
    stubOverview(api, dashboard());
    api.get(AGGREGATED, reply(500, { Message: 'An unexpected error occurred.' }));
    await page.goto('/cashflow/overview');

    const alert = page.getByRole('alert').filter({ hasText: 'your cashflow for this period' });
    await expect(alert).toContainText('Could not load your cashflow for this period.', AFTER_RETRIES);
    await expect(page.getByText(/^No transactions yet/)).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Net Cashflow' })).toHaveCount(0);

    stubOverview(api, dashboard());
    await alert.getByRole('button', { name: 'Try again' }).click();
    await expect(netCard(page).getByText('+Rp 5.749.750,25', { exact: true })).toBeVisible();
    await expect(alert).toHaveCount(0);
  });

  test('a balance that did not load is not shown as zero', async ({ page, api }) => {
    test.slow();
    stubOverview(api, dashboard());
    api.get('/api/accounts/balances', reply(500));
    await page.goto('/cashflow/overview');

    await expect(page.getByText('Balance unavailable')).toBeVisible(AFTER_RETRIES);
    await expect(page.getByRole('button', { name: /^Balance/ })).toHaveCount(0);
  });
});
