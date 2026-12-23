import type { Page } from '@playwright/test';
import type { PagedResult, TransactionDto } from '@/api/transactionsApi';
import { AFTER_RETRIES, BANK, gate, statement, stubAccounts, stubStatement, stubTransactions, transaction, transactionPage, TODAY, WALLET } from './support/cashflow';
import { stubShell } from './support/shell';
import { expect, reply, test } from './support/test';

const ROWS = [
  transaction({ date: '2026-10-25T00:00:00', description: 'SAMPLE PAYROLL', flow: 'CR', type: 'Income', category: 'Salary', amountIdr: 10_500_000 }),
  transaction({ date: '2026-10-25T00:00:00', description: 'SAMPLE SHOP', amountIdr: 1_250_500 }),
  transaction({ date: '2026-10-25T00:00:00', description: 'TOP UP WALLET', type: 'Transfer', category: 'Transfer', amountIdr: 500_000 }),
  transaction({ date: '2026-10-24T00:00:00', description: 'TAXI RIDE', category: 'Transportation', amountIdr: 45_000, accountId: WALLET.id, accountName: WALLET.name }),
];

const dayGroup = (page: Page, heading: string) =>
  page.getByRole('rowgroup').filter({ has: page.getByRole('rowheader', { name: heading, exact: true }) });
const descriptions = (page: Page) => page.locator('main table tbody p[title]');
/** Scoped to the list: the sidebar has a "Net …" entry of its own. */
const dayNets = (page: Page) => page.locator('main table').getByText(/^Net /);
const choose = async (page: Page, filter: string, option: string) => {
  await page.getByRole('combobox', { name: filter }).click();
  await page.getByRole('option', { name: option, exact: true }).click();
};

test.describe('Transactions', () => {
  // Wide enough for the account column beside the side panels.
  test.use({ viewport: { width: 1600, height: 900 } });

  test.beforeEach(async ({ page, api }) => {
    await page.clock.setFixedTime(TODAY);
    stubShell(api);
    stubAccounts(api);
    stubStatement(api, statement());
  });

  test('groups rows by day with signed amounts and a daily net without transfers', async ({ page, api }) => {
    stubTransactions(api, ROWS);
    await page.goto('/cashflow/transactions');

    await expect(page.getByText('4 transactions, 24 Oct 2026 to 25 Oct 2026')).toBeVisible();
    await expect(page.getByRole('rowheader')).toHaveText(['Sun, 25 Oct 2026', 'Sat, 24 Oct 2026']);

    const sunday = dayGroup(page, 'Sun, 25 Oct 2026').getByRole('row');
    await expect(sunday).toHaveCount(4);
    // 10.500.000 - 1.250.500; the 500.000 transfer stays out.
    await expect(sunday.nth(0).getByRole('cell').last()).toHaveText('Net +Rp 9.249.500');
    await expect(sunday.nth(1).getByRole('cell')).toHaveText(['SAMPLE PAYROLLSample Bank', 'Salary', 'Sample Bank', '+Rp 10.500.000']);
    await expect(sunday.nth(2).getByRole('cell').last()).toHaveText('−Rp 1.250.500');
    await expect(sunday.nth(3).getByRole('cell').last()).toHaveText('−Rp 500.000');

    // One movement needs no net: it would repeat the amount.
    const saturday = dayGroup(page, 'Sat, 24 Oct 2026').getByRole('row');
    await expect(saturday).toHaveCount(2);
    await expect(saturday.nth(0).getByRole('cell').last()).toHaveText('');
    await expect(saturday.nth(1).getByRole('cell').last()).toHaveText('−Rp 45.000');
  });

  test('filters by account, category and type, and clears them together', async ({ page, api }) => {
    const list = stubTransactions(api, ROWS);
    await page.goto('/cashflow/transactions');
    await expect(descriptions(page)).toHaveCount(4);

    await choose(page, 'Account', BANK.name);
    await expect(descriptions(page)).toHaveText(['SAMPLE PAYROLL', 'SAMPLE SHOP', 'TOP UP WALLET']);
    // A filtered day may miss rows, so it must not claim a net.
    await expect(dayNets(page)).toHaveCount(0);

    await choose(page, 'Type', 'Expense');
    await expect(descriptions(page)).toHaveText(['SAMPLE SHOP']);
    await choose(page, 'Category', 'Groceries');
    await expect(page.getByText('1 transaction', { exact: true })).toBeVisible();
    await expect.poll(() => Object.fromEntries(list.calls.at(-1)!.query)).toEqual({
      page: '1', pageSize: '50', sortOrder: 'desc', accountId: BANK.id, category: 'Groceries', type: 'Expense',
    });

    await page.getByRole('button', { name: 'Clear filters' }).click();
    await expect(descriptions(page)).toHaveCount(4);
    await expect(page.getByText('Net +Rp 9.249.500')).toBeVisible();
  });

  test('searches descriptions', async ({ page, api }) => {
    const list = stubTransactions(api, ROWS);
    await page.goto('/cashflow/transactions');
    await expect(descriptions(page)).toHaveCount(4);

    await page.getByRole('searchbox', { name: 'Search descriptions' }).fill('taxi');
    await expect(descriptions(page)).toHaveText(['TAXI RIDE']);
    expect(list.calls.at(-1)!.query.get('search')).toBe('taxi');

    await page.getByRole('searchbox', { name: 'Search descriptions' }).fill('nothing like this');
    await expect(page.getByRole('heading', { name: 'No transactions match' })).toBeVisible();
    await expect(page.getByText('0 transactions', { exact: true })).toBeVisible();
  });

  test('opens with the account and category from the link', async ({ page, api }) => {
    stubTransactions(api, ROWS);
    await page.goto(`/cashflow/transactions?account=${WALLET.id}&category=Transportation`);

    await expect(descriptions(page)).toHaveText(['TAXI RIDE']);
    await expect(page.getByRole('combobox', { name: 'Account' })).toHaveText(WALLET.name);
    await expect(page.getByRole('combobox', { name: 'Category' })).toHaveText('Transportation');
  });

  test('switches to the oldest day first', async ({ page, api }) => {
    stubTransactions(api, ROWS);
    await page.goto('/cashflow/transactions');
    await page.getByRole('button', { name: 'Newest first' }).click();

    await expect(page.getByRole('rowheader')).toHaveText(['Sat, 24 Oct 2026', 'Sun, 25 Oct 2026']);
    await expect(page.getByText('4 transactions, 24 Oct 2026 to 25 Oct 2026')).toBeVisible();
  });

  test('loads the next page on scroll and only then nets a day split across pages', async ({ page, api }) => {
    // Ids fall with the order, so page 1 ends inside 20 Oct: 49 rows on 21 Oct, then 1 of its 11.
    const rows = [
      ...Array.from({ length: 49 }, (_, i) => transaction({ date: '2026-10-21T00:00:00', description: `DAY ONE ${i}`, amountIdr: 1_000 })),
      ...Array.from({ length: 11 }, (_, i) => transaction({ date: '2026-10-20T00:00:00', description: `DAY TWO ${i}`, amountIdr: 2_000 })),
    ];
    const second = gate();
    const serve = transactionPage(rows);
    api.get<PagedResult<TransactionDto>>('/api/transactions', async (call) => {
      if (call.query.get('page') === '2') await second.opened;
      return serve(call);
    });
    await page.goto('/cashflow/transactions');

    await expect(descriptions(page)).toHaveCount(50);
    await expect(page.getByText('Net −Rp 49.000')).toBeVisible();
    await descriptions(page).last().scrollIntoViewIfNeeded();
    await expect(page.getByText('Loading more…')).toBeVisible();
    await expect(dayNets(page)).toHaveCount(1);

    second.open();
    await expect(descriptions(page)).toHaveCount(60);
    await expect(dayGroup(page, 'Tue, 20 Oct 2026').getByRole('row').first().getByRole('cell').last()).toHaveText('Net −Rp 22.000');
  });

  test('shows a loading state, then the rows', async ({ page, api }) => {
    const answer = gate();
    const serve = transactionPage(ROWS);
    api.get<PagedResult<TransactionDto>>('/api/transactions', async (call) => {
      await answer.opened;
      return serve(call);
    });
    await page.goto('/cashflow/transactions');

    await expect(page.getByText('Loading transactions…')).toBeAttached();
    await expect(page.getByText('No transactions yet')).toHaveCount(0);
    answer.open();
    await expect(descriptions(page)).toHaveCount(4);
    await expect(page.getByText('Loading transactions…')).toHaveCount(0);
  });

  test('invites an upload when there are no transactions', async ({ page, api }) => {
    stubTransactions(api, []);
    await page.goto('/cashflow/transactions');

    await expect(page.getByRole('heading', { name: 'No transactions yet' })).toBeVisible();
    await expect(page.getByText('0 transactions', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Upload statement' }).last().click();
    await expect(page).toHaveURL(/\/cashflow\/upload$/);
  });

  for (const [name, answer] of [
    ['an API error', reply(500, { Message: 'An unexpected error occurred.' })],
    // The API answers -1 with no rows when it could not count them.
    ['an uncounted answer', reply(200, { items: [], total: -1, page: 1, pageSize: 50 })],
  ] as const) {
    test(`shows ${name} as a failure, not as an empty list, and recovers`, async ({ page, api }) => {
      test.slow();
      api.get('/api/transactions', answer);
      await page.goto('/cashflow/transactions');

      const alert = page.getByRole('main').getByRole('alert');
      await expect(alert).toContainText('Transactions did not load', AFTER_RETRIES);
      await expect(page.getByText('No transactions yet')).toHaveCount(0);
      await expect(page.getByText('0 transactions', { exact: true })).toHaveCount(0);

      stubTransactions(api, ROWS);
      await alert.getByRole('button', { name: 'Try again' }).click();
      await expect(descriptions(page)).toHaveCount(4);
      await expect(alert).toHaveCount(0);
    });
  }
});
