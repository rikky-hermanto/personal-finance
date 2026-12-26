import type { Page } from '@playwright/test';
import type { CashflowImportResult, TransactionDto } from '@/api/transactionsApi';
import { BANK, transaction } from './support/cashflow';
import { stubShell } from './support/shell';
import { expect, reply, test, type FakeApi } from './support/test';

const FILE = { name: 'sample-statement.csv', mimeType: 'text/csv', buffer: Buffer.from('Date,Description,Amount\n') };
const HASH = 'sample-file-hash';

const SALARY = transaction({ id: 0, date: '2026-10-01T00:00:00', description: 'SAMPLE PAYROLL', flow: 'CR', type: 'Income', category: 'Salary', amountIdr: 10_500_000.5, statementBalance: 11_500_000.5 });
const SHOP = transaction({ id: 0, date: '2026-10-05T00:00:00', description: 'SAMPLE SHOP', amountIdr: 75_250.25, statementBalance: 11_425_250.25 });
const TO_SAVINGS = transaction({ id: 0, date: '2026-10-06T00:00:00', description: 'TO SAVINGS', type: 'Transfer', category: 'Transfer', amountIdr: 1_000_000 });
const DUPLICATE = transaction({ id: 0, date: '2026-10-07T00:00:00', description: 'ALREADY SAVED', amountIdr: 20_000, isDuplicate: true });
const ZERO = transaction({ id: 0, date: '2026-10-08T00:00:00', description: 'ZERO FEE', amountIdr: 0 });

interface Submission {
  requestId: string;
  transactions: TransactionDto[];
  fileHash?: string;
  fileName?: string;
}

const stubImport = (api: FakeApi, transactions: TransactionDto[]) => ({
  preview: api.post('/api/transactions/upload-preview', { transactions, hash: HASH }),
  submit: api.post<CashflowImportResult>('/api/transactions/submit', ({ body }) => {
    const { length } = (body as Submission).transactions;
    return { insertedIds: Array.from({ length }, (_, i) => i + 1), insertedCount: length, duplicateCount: 0 };
  }),
});

const chooseFile = async (page: Page) => {
  await page.goto('/cashflow/upload');
  await page.locator('input[type="file"]').setInputFiles(FILE);
  await expect(page.getByText(FILE.name)).toBeVisible();
};

const processFile = (page: Page) => page.getByRole('button', { name: 'Process (1)' }).click();
const previewRow = (page: Page, description: string) => page.getByRole('row').filter({ hasText: description });
/** The label and its figure share one box in the summary row. */
const summary = (page: Page, label: string) => page.getByText(label, { exact: true }).locator('..');

test.describe('Import preview', () => {
  test.beforeEach(({ api }) => stubShell(api));

  test('shows exact amounts and sets duplicates and zero rows apart', async ({ page, api }) => {
    const { preview } = stubImport(api, [SALARY, SHOP, TO_SAVINGS, DUPLICATE, ZERO]);
    await chooseFile(page);
    await processFile(page);

    await expect(page.getByText('3 new transactions ready to import.')).toBeVisible();
    await expect(page.getByText('1 duplicates skipped.')).toBeVisible();
    await expect(page.getByText('1 zero-amount row skipped (nothing to record).')).toBeVisible();

    // A transfer is neither income nor an expense, but it does change the balance.
    await expect(summary(page, 'Income')).toHaveText('Income+Rp 10.500.000,50');
    await expect(summary(page, 'Expenses')).toHaveText('Expenses-Rp 75.250,25');
    await expect(summary(page, 'Net Balance')).toHaveText('Net Balance+Rp 9.424.750,25incl. transfers -Rp 1.000.000,00');

    await expect(previewRow(page, 'SAMPLE PAYROLL').getByRole('cell').nth(4)).toHaveText('10.500.000,50');
    await expect(previewRow(page, 'SAMPLE SHOP').getByRole('cell').nth(4)).toHaveText('(75.250,25)');
    await expect(previewRow(page, 'TO SAVINGS').getByRole('cell').nth(4)).toHaveText('(1.000.000,00)');

    await expect(page.getByRole('heading', { name: 'Duplicates (Already in DB: 1)' })).toBeVisible();
    await expect(page.getByText('ALREADY SAVED')).toBeVisible();
    await expect(previewRow(page, 'ALREADY SAVED')).toHaveCount(0);
    await expect(page.getByText('(20.000,00)')).toBeVisible();
    await expect(previewRow(page, 'ZERO FEE')).toHaveCount(0);

    expect(preview.calls).toHaveLength(1);
    expect(String(preview.calls[0].body)).toContain(`filename="${FILE.name}"`);
  });

  test('submits only the new rows, with their exact amounts and the file they came from', async ({ page, api }) => {
    const { submit } = stubImport(api, [SALARY, SHOP, TO_SAVINGS, DUPLICATE, ZERO]);
    await chooseFile(page);
    await processFile(page);
    await page.getByRole('button', { name: 'Submit (3 new)' }).click();

    await expect(page.getByText('Import complete')).toBeVisible();
    await expect(page.getByText('3 transactions imported.')).toBeVisible();

    expect(submit.calls).toHaveLength(1);
    const { requestId, transactions, fileHash, fileName } = submit.calls[0].body as Submission;
    expect(requestId).toMatch(/^[0-9a-f-]{36}$/);
    expect({ fileHash, fileName }).toEqual({ fileHash: HASH, fileName: FILE.name });
    expect(transactions.map(({ description, flow, type, amountIdr, statementBalance }) => ({ description, flow, type, amountIdr, statementBalance }))).toEqual([
      { description: 'SAMPLE PAYROLL', flow: 'CR', type: 'Income', amountIdr: 10_500_000.5, statementBalance: 11_500_000.5 },
      { description: 'SAMPLE SHOP', flow: 'DB', type: 'Expense', amountIdr: 75_250.25, statementBalance: 11_425_250.25 },
      { description: 'TO SAVINGS', flow: 'DB', type: 'Transfer', amountIdr: 1_000_000, statementBalance: null },
    ]);
    expect(transactions.every((t) => t.accountId === BANK.id && !t.isDuplicate && t.categoryRuleDto === null)).toBe(true);
  });

  test('warns when rows could not be read, and sends the date order Settings shows', async ({ page, api }) => {
    const preview = api.post('/api/transactions/upload-preview', { transactions: [SHOP], hash: HASH, unreadRows: 2 });
    await chooseFile(page);
    await processFile(page);

    await expect(page.getByRole('main').getByRole('alert')).toContainText('2 rows in the file could not be read and are not in this list.');
    expect(String(preview.calls[0].body)).toMatch(/name="dateFormat"\s+DD\/MM\/YYYY/);
  });

  test('keeps the decimals and the clock time when a row is edited', async ({ page, api }) => {
    const { submit } = stubImport(api, [{ ...SHOP, date: '2026-10-05T23:30:15Z' }]);
    await chooseFile(page);
    await processFile(page);

    const row = page.getByRole('row').nth(1);
    await expect(row.getByRole('cell').nth(1)).toHaveText(/^0?5 Okt 2026$/); // not 6 October
    await row.getByTitle('Edit').click();
    await expect(row.getByLabel('Amount')).toHaveValue('75250,25');
    await row.getByLabel('Amount').fill('');
    await row.getByLabel('Amount').pressSequentially('1234,5');
    await row.locator('input[type="date"]').fill('2026-10-04');
    await row.getByRole('button', { name: 'Save' }).click();
    await page.getByRole('button', { name: 'Submit (1 new)' }).click();

    await expect(page.getByText('Import complete')).toBeVisible();
    const [sent] = (submit.calls[0].body as Submission).transactions;
    expect([sent.amountIdr, sent.date]).toEqual([1234.5, '2026-10-04T23:30:15Z']);
  });

  test('imports several files one at a time without dropping the others', async ({ page, api }) => {
    const { preview } = stubImport(api, [SHOP]);
    await page.goto('/cashflow/upload');
    await page.locator('input[type="file"]').setInputFiles([FILE, { ...FILE, name: 'second.csv' }]);
    await page.getByRole('button', { name: 'Process first of 2' }).click();
    await page.getByRole('button', { name: 'Submit (1 new)' }).click();
    await page.getByRole('button', { name: 'Continue with second.csv (1 left)' }).click();
    await processFile(page);

    await expect(page.getByText('1 new transactions ready to import.')).toBeVisible();
    expect(String(preview.calls[1].body)).toContain('filename="second.csv"');
  });

  test('sends a category changed in the preview', async ({ page, api }) => {
    const { submit } = stubImport(api, [SHOP, TO_SAVINGS]);
    await chooseFile(page);
    await processFile(page);

    const row = page.getByRole('row').nth(1);
    await expect(row).toContainText('SAMPLE SHOP');
    await row.getByTitle('Edit').click();
    await row.getByRole('button', { name: 'Groceries' }).click();
    await page.getByRole('option', { name: 'Shopping', exact: true }).click();
    await row.getByRole('button', { name: 'Save' }).click();
    await expect(row.getByRole('cell').nth(3)).toHaveText('Shopping');
    await page.getByRole('button', { name: 'Submit (2 new)' }).click();

    await expect(page.getByText('Import complete')).toBeVisible();
    const { transactions } = submit.calls[0].body as Submission;
    expect(transactions.map((t) => [t.category, t.amountIdr])).toEqual([['Shopping', 75_250.25], ['Transfer', 1_000_000]]);
  });

  test('blocks the submit until a row with a missing category is fixed', async ({ page, api }) => {
    const { submit } = stubImport(api, [SALARY, { ...SHOP, category: '' }]);
    await chooseFile(page);
    await processFile(page);

    const alert = page.getByRole('main').getByRole('alert');
    await expect(alert).toContainText('1 row needs fixing before you can submit');
    await expect(alert.getByRole('listitem')).toContainText('Row 2');
    await expect(alert.getByRole('listitem')).toContainText('missing category');
    await expect(page.getByRole('button', { name: 'Submit (2 new)' })).toBeDisabled();

    await alert.getByRole('button', { name: 'Fix' }).click();
    const row = page.getByRole('row').nth(1);
    await row.getByRole('cell').nth(3).getByRole('button').first().click();
    await page.getByRole('option', { name: 'Shopping', exact: true }).click();
    await row.getByRole('button', { name: 'Save' }).click();

    await expect(alert).toContainText('All rows fixed');
    await page.getByRole('button', { name: 'Submit (2 new)' }).click();
    await expect(page.getByText('Import complete')).toBeVisible();
    expect((submit.calls[0].body as Submission).transactions.map((t) => t.category)).toEqual(['Salary', 'Shopping']);
  });

  test('offers nothing to submit when every row is a duplicate', async ({ page, api }) => {
    stubImport(api, [DUPLICATE]);
    await chooseFile(page);
    await processFile(page);

    await expect(page.getByText('0 new transactions ready to import.')).toBeVisible();
    await expect(page.getByText('ALREADY SAVED')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Submit (0 new)' })).toBeDisabled();
  });

  test('shows why a file could not be read, and lets the user try again', async ({ page, api }) => {
    const message = 'Bank format not recognised. Supported: BCA, NeoBank, Superbank, Wise.';
    api.post('/api/transactions/upload-preview', reply(400, { message }));
    await chooseFile(page);
    await processFile(page);

    await expect(page.getByText(message, { exact: true })).toBeVisible();
    await expect(page.getByText(FILE.name)).toBeVisible();

    stubImport(api, [SHOP]);
    await processFile(page);
    await expect(page.getByText('1 new transactions ready to import.')).toBeVisible();
    await expect(page.getByText(message)).toHaveCount(0);
  });

  test('says when a file was imported before', async ({ page, api }) => {
    api.post('/api/transactions/upload-preview', reply(409, { message: 'This file has already been processed.', hash: HASH }));
    await chooseFile(page);
    await processFile(page);

    await expect(page.getByText('This file has already been processed.', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Submit/ })).toHaveCount(0);
  });

  test('a failed submit keeps the rows, and the retry reuses the request id so nothing is saved twice', async ({ page, api }) => {
    stubImport(api, [SHOP]);
    const failed = api.post('/api/transactions/submit', reply(503, { code: 'retry_import' }));
    await chooseFile(page);
    await processFile(page);
    const submitButton = page.getByRole('button', { name: 'Submit (1 new)' });
    await submitButton.click();

    await expect(page.getByText('Failed to submit transactions')).toBeVisible();
    await expect(previewRow(page, 'SAMPLE SHOP')).toBeVisible();

    const { submit } = stubImport(api, [SHOP]);
    await submitButton.click();
    await expect(page.getByText('1 transaction imported.')).toBeVisible();
    expect((submit.calls[0].body as Submission).requestId).toBe((failed.calls[0].body as Submission).requestId);
  });
});
