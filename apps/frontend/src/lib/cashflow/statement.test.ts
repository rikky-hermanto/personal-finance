import { describe, expect, it } from 'vitest';
import type { CashflowStatement } from '@/types/CashflowStatement';
import { rowTotal, statementBlocks, statementColumns } from './statement';

const notes = (input: Parameters<typeof statementColumns>[0]) => statementColumns(input).map((c) => [c.label, c.note]);

describe('statementColumns', () => {
  it('puts the oldest month first and marks the month that is still running', () => {
    expect(notes({ periods: ['Oct 26', 'Sep 26'], range: 2, lastDay: '2026-10-25T00:00:00' })).toEqual([
      ['Sep 2026', ''],
      ['Oct 2026', '1–25 Oct'],
    ]);
  });

  it('marks quarters that hold only some of their months', () => {
    // Six months to October: May to October.
    expect(notes({ periods: ['Q4 2026', 'Q3 2026', 'Q2 2026'], range: 6, lastDay: '2026-10-25' })).toEqual([
      ['Q2 2026', 'May–Jun only'],
      ['Q3 2026', ''],
      ['Q4 2026', '1–25 Oct'],
    ]);
  });

  it('keeps a quarter marked when its month is finished but the quarter is not', () => {
    expect(notes({ periods: ['Q4 2026'], range: 1, lastDay: '2026-10-31' })).toEqual([['Q4 2026', 'Oct only']]);
  });

  it('shows how far a whole quarter has run', () => {
    expect(notes({ periods: ['Q3 2026'], range: 3, lastDay: '2026-09-12' })).toEqual([['Q3 2026', 'Jul–12 Sep']]);
  });

  it('has nothing to mark when the data ends on the last day, leap years included', () => {
    expect(notes({ periods: ['Feb 28'], range: 1, lastDay: '2028-02-29' })).toEqual([['Feb 2028', '']]);
    expect(notes({ periods: ['Feb 28'], range: 1, lastDay: '2028-02-28' })).toEqual([['Feb 2028', '1–28 Feb']]);
  });

  it('starts this year in January, across a quarter boundary', () => {
    expect(notes({ periods: ['Q2 2026', 'Q1 2026'], range: 0, lastDay: '2026-04-30' })).toEqual([
      ['Q1 2026', ''],
      ['Q2 2026', 'Apr only'],
    ]);
  });

  it('uses the first transaction for All Time', () => {
    const periods = ['Q1 2026', 'Q4 2025'];
    expect(notes({ periods, range: -1, lastDay: '2026-03-31', firstDay: '2025-11-08' })).toEqual([
      ['Q4 2025', 'Nov–Dec only'],
      ['Q1 2026', ''],
    ]);
  });

  it('claims nothing without the last day', () => {
    expect(notes({ periods: ['Oct 26'], range: 1 })).toEqual([['Oct 2026', '']]);
  });
});

describe('statement rows', () => {
  const columns = statementColumns({ periods: ['Oct 26', 'Sep 26'], range: 2, lastDay: '2026-10-31' });

  it('adds a row across its columns without float drift', () => {
    expect(rowTotal({ 'Sep 26': 0.1, 'Oct 26': 0.2 }, columns)).toBe(0.3);
    expect(rowTotal({ 'Oct 26': -500 }, columns)).toBe(-500);
  });

  it('puts income first, larger categories first, and drops empty sections', () => {
    const totals = { 'Sep 26': 0, 'Oct 26': 0 };
    const category = (name: string, sep: number, oct: number) => ({ category: name, values: { 'Sep 26': sep, 'Oct 26': oct } });
    const statement: CashflowStatement = {
      periods: ['Oct 26', 'Sep 26'],
      grandTotals: totals,
      sections: [
        {
          id: 'operating', label: 'OPERATING CASH FLOW', totals,
          subsections: [
            { id: 'operating_expense', label: 'Operating Expenses', totals, categories: [category('Bill', -10, -10), category('Food', -5, -90)] },
            { id: 'operating_income', label: 'Income', totals, categories: [category('Salary', 100, 100)] },
          ],
        },
        { id: 'investing', label: 'INVESTING CASH FLOW', totals, subsections: [{ id: 'investing_all', label: 'x', totals, categories: [] }] },
      ],
    };
    const blocks = statementBlocks(statement, columns);
    expect(blocks.map((b) => b.label)).toEqual(['Operating']);
    expect(blocks[0].groups.map((g) => g.label)).toEqual(['Income', 'Living expenses']);
    expect(blocks[0].groups[1].categories.map((c) => c.category)).toEqual(['Food', 'Bill']);
  });
});
