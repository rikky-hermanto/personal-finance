import type { Page } from '@playwright/test';
import type { CashflowStatement } from '@/types/CashflowStatement';
import { AFTER_RETRIES, BANK, gate, statement, stubAccounts, stubStatement, stubTransactions, transaction, TODAY } from './support/cashflow';
import { stubShell } from './support/shell';
import { expect, reply, test } from './support/test';

const table = (page: Page) => page.getByRole('region', { name: 'Cash flow statement' });
const amounts = (page: Page, row: string) =>
  table(page).getByRole('row').filter({ has: page.getByRole('rowheader', { name: row, exact: true }) }).getByRole('cell');

test.describe('Cash flow statement', () => {
  test.beforeEach(async ({ page, api }) => {
    await page.clock.setFixedTime(TODAY);
    stubShell(api);
    stubAccounts(api);
    stubTransactions(api, [transaction({ date: '2026-10-25T00:00:00' })]);
  });

  test('shows exact amounts per month, a total, and which month is still running', async ({ page, api }) => {
    const request = stubStatement(api, statement());
    await page.goto('/cashflow/statement');

    // Oldest first, although the API sends the newest first.
    await expect(table(page).getByRole('columnheader')).toHaveText(['Amounts in rupiah', 'Sep 2026', 'Oct 20261–25 Oct', 'Total']);
    const expected: Record<string, string[]> = {
      Operating: ['5.749.500', '5.749.750', '11.499.250'],
      Income: ['10.000.000', '10.500.000', '20.500.000'],
      Salary: ['10.000.000', '10.500.000', '20.500.000'],
      'Living expenses': ['−4.250.500', '−4.750.250', '−9.000.750'],
      Groceries: ['−3.250.500', '−4.000.000', '−7.250.500'],
      Transportation: ['−1.000.000', '−750.250', '−1.750.250'],
      Investing: ['−2.000.000', '–', '−2.000.000'],
      'Mutual Fund': ['−2.000.000', '–', '−2.000.000'],
      'Net cash change': ['3.749.500', '5.749.750', '9.499.250'],
    };
    for (const [row, cells] of Object.entries(expected)) await expect(amounts(page, row), row).toHaveText(cells);
    // A section with nothing in it is left out.
    await expect(table(page).getByText('Financing')).toHaveCount(0);
    expect(Object.fromEntries(request.calls[0].query)).toEqual({ months: '6', groupBy: 'monthly' });
  });

  test('folds a section but keeps its total', async ({ page, api }) => {
    stubStatement(api, statement());
    await page.goto('/cashflow/statement');
    await page.getByRole('button', { name: 'Operating' }).click();

    await expect(table(page).getByRole('rowheader', { name: 'Groceries' })).toHaveCount(0);
    await expect(amounts(page, 'Operating')).toHaveText(['5.749.500', '5.749.750', '11.499.250']);
  });

  test('asks for the chosen period, grouping and account', async ({ page, api }) => {
    const request = stubStatement(api, statement());
    await page.goto('/cashflow/statement');
    await expect(table(page)).toBeVisible();
    const lastQuery = () => Object.fromEntries(request.calls.at(-1)!.query);

    await page.getByRole('button', { name: '3M', exact: true }).click();
    await expect.poll(lastQuery).toEqual({ months: '3', groupBy: 'monthly' });
    await page.getByRole('button', { name: 'Quarterly' }).click();
    await expect.poll(lastQuery).toEqual({ months: '3', groupBy: 'quarterly' });
    await page.getByRole('combobox', { name: 'Account' }).click();
    await page.getByRole('option', { name: BANK.name, exact: true }).click();
    await expect.poll(lastQuery).toEqual({ months: '3', groupBy: 'quarterly', accountId: BANK.id });
  });

  test('shows a loading state, then the table', async ({ page, api }) => {
    const answer = gate();
    api.get<CashflowStatement>('/api/transactions/statement', async () => {
      await answer.opened;
      return statement();
    });
    await page.goto('/cashflow/statement');

    await expect(page.getByRole('status', { name: 'Loading statement' })).toBeVisible();
    await expect(table(page)).toHaveCount(0);
    answer.open();
    await expect(table(page)).toBeVisible();
    await expect(page.getByRole('status', { name: 'Loading statement' })).toHaveCount(0);
  });

  test('says when a period, or one account in it, has no transactions', async ({ page, api }) => {
    stubStatement(api);
    await page.goto('/cashflow/statement');
    await expect(page.getByText('No transactions in this period.', { exact: true })).toBeVisible();
    await expect(table(page)).toHaveCount(0);

    await page.goto(`/cashflow/statement?account=${BANK.id}`);
    await expect(page.getByText('No transactions in this account in this period.', { exact: true })).toBeVisible();
  });

  test('shows an API error with a retry that recovers', async ({ page, api }) => {
    test.slow();
    api.get('/api/transactions/statement', reply(500, { Message: 'An unexpected error occurred.' }));
    await page.goto('/cashflow/statement');

    const alert = page.getByRole('main').getByRole('alert');
    await expect(alert).toContainText('The statement didn’t load.', AFTER_RETRIES);
    await expect(page.getByText(/No transactions in this/)).toHaveCount(0);

    stubStatement(api, statement());
    await alert.getByRole('button', { name: 'Try again' }).click();
    await expect(amounts(page, 'Net cash change')).toHaveText(['3.749.500', '5.749.750', '9.499.250']);
    await expect(alert).toHaveCount(0);
  });
});
