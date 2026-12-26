import { describe, expect, it } from 'vitest';
import type { PagedResult, TransactionDto } from '@/api/transactionsApi';
import {
  dayNet, filterOptions, groupByDay, isWholeList, nextTransactionPage, signedAmount, statementCategories,
  transactionCount, uniqueRows,
} from './transactions';

const row = (id: number, changes: Partial<TransactionDto> = {}): TransactionDto => ({
  id, date: '2026-10-25T00:00:00', description: `Row ${id}`, remarks: '', flow: 'DB', type: 'Expense', category: 'Groceries',
  accountName: 'BCA', accountId: 'a', amountIdr: 1000, currency: 'IDR', exchangeRate: null, statementBalance: null,
  balance: 0, isDuplicate: false, categoryRuleDto: null, ...changes,
});
const page = (number: number, ids: number[], total: number, pageSize = 2): PagedResult<TransactionDto> => ({
  items: ids.map((id) => row(id)), total, page: number, pageSize,
});

describe('paging', () => {
  it('asks for more until an exact total is reached', () => {
    expect(nextTransactionPage(page(1, [1, 2], 3))).toBe(2);
    expect(nextTransactionPage(page(2, [3], 3))).toBeUndefined();
    expect(nextTransactionPage(page(2, [3, 4], 4))).toBeUndefined();
  });

  it('does not stop at a total that is only an estimate', () => {
    expect(nextTransactionPage(page(501, [1, 2], 1001))).toBe(502);
  });

  it('calls the list whole only when that is certain', () => {
    expect(isWholeList([])).toBe(false);
    expect(isWholeList([page(1, [1, 2], 3)])).toBe(false);
    expect(isWholeList([page(1, [1, 2], 3), page(2, [3], 3)])).toBe(true);
    expect(isWholeList([page(1, [], 0)])).toBe(true);
    expect(isWholeList([page(600, [1, 2], 1200), page(601, [3], 1200)])).toBe(true);
    expect(isWholeList([page(600, [1, 2], 1200), page(601, [], 1200)])).toBe(false);
  });

  it('keeps one copy of a row that two pages return', () => {
    expect(uniqueRows([page(1, [1, 2], 4), page(2, [2, 3], 4)]).map((r) => r.id)).toEqual([1, 2, 3]);
  });
});

describe('days', () => {
  it('groups neighbouring rows by calendar day', () => {
    const groups = groupByDay([
      row(1, { date: '2026-10-25T21:15:00' }), row(2, { date: '2026-10-25T00:00:00' }), row(3, { date: '2026-10-24T09:00:00' }),
    ]);
    expect(groups.map((g) => [g.day, g.rows.length])).toEqual([['2026-10-25', 2], ['2026-10-24', 1]]);
  });

  it('nets money in against money out and leaves transfers out', () => {
    // 5.000 in − 1.200,25 out; the 9.000 transfer is ignored.
    expect(dayNet([
      row(1, { flow: 'CR', type: 'Income', amountIdr: 5000 }),
      row(2, { amountIdr: 1200.25 }),
      row(3, { type: 'Asset Transfer', amountIdr: 9000 }),
    ])).toBe(3799.75);
  });

  it('adds decimals without floating point error', () => {
    expect(dayNet([row(1, { flow: 'CR', type: 'Income', amountIdr: 0.1 }), row(2, { flow: 'CR', type: 'Income', amountIdr: 0.2 })])).toBe(0.3);
  });

  it('has no net for a single movement', () => {
    expect(dayNet([row(1), row(2, { type: 'Asset Transfer' })])).toBeNull();
  });
});

describe('labels and options', () => {
  it('signs an amount by its flow', () => {
    expect(signedAmount({ amountIdr: 500, flow: 'CR' })).toBe(500);
    expect(signedAmount({ amountIdr: 500, flow: 'DB' })).toBe(-500);
  });

  it('says "about" when the count is an estimate', () => {
    expect(transactionCount(1)).toBe('1 transaction');
    expect(transactionCount(1000)).toBe('1.000 transactions');
    expect(transactionCount(1240)).toBe('about 1.240 transactions');
    expect(transactionCount(1240, true)).toBe('1.240 transactions');
  });

  it('collects categories from every statement section', () => {
    const section = (id: string, ...names: string[]) => ({
      id, label: id, totals: {},
      subsections: [{ id, label: id, totals: {}, categories: names.map((category) => ({ category, values: {} })) }],
    });
    const statement = { periods: [], grandTotals: {}, sections: [section('operating', 'Salary', 'Gift'), section('investing', 'Gold')] };
    expect(statementCategories(statement)).toEqual(['Salary', 'Gift', 'Gold']);
  });

  it('sorts options and drops blanks and repeats', () => {
    expect(filterOptions('Travel', '', 'Bill', 'Travel')).toEqual(['Bill', 'Travel']);
  });
});
