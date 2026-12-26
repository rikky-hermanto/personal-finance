import { Fragment, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { amountTone, formatRpCell, TONE_TEXT } from '@/lib/cashflow/money';
import { rowTotal, statementBlocks, type StatementColumn } from '@/lib/cashflow/statement';
import { cn } from '@/lib/utils';
import type { CashflowStatement } from '@/types/CashflowStatement';

interface CashflowStatementTableProps {
  statement: CashflowStatement;
  columns: StatementColumn[];
}

const CELL = 'whitespace-nowrap py-2 pl-6 align-baseline text-right';
// Stays in view while the periods scroll, so it needs the page's own background.
const FIRST = 'sticky align-baseline left-0 z-10 min-w-[232px] whitespace-nowrap bg-card py-2 pl-0 pr-2 text-left';

const CashflowStatementTable = ({ statement, columns }: CashflowStatementTableProps) => {
  const [closed, setClosed] = useState<Record<string, boolean>>({});
  const blocks = statementBlocks(statement, columns);
  const hasTotal = columns.length > 1;

  const cells = (values: Record<string, number>, className?: string, strong = false) => {
    const cell = (key: string, amount: number, extra?: string) => (
      <td key={key} className={cn(CELL, 'font-data text-sm', strong && 'font-semibold', TONE_TEXT[amountTone(amount)], extra, className)}>
        {formatRpCell(amount)}
      </td>
    );
    return (
      <>
        {columns.map((column) => cell(column.key, values[column.key] ?? 0))}
        {hasTotal && cell('total', rowTotal(values, columns), 'pl-8')}
      </>
    );
  };

  return (
    <div
      role="region"
      aria-label="Cash flow statement"
      tabIndex={0}
      className="overflow-x-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <table className="w-full border-separate border-spacing-0">
        <thead>
          <tr>
            <th scope="col" className={cn(FIRST, 'align-bottom text-xs font-normal text-muted-foreground')}>Amounts in rupiah</th>
            {columns.map((column) => (
              <th key={column.key} scope="col" className={cn(CELL, 'align-bottom text-sm font-medium text-foreground')}>
                {column.label}
                {column.note && <span className="block text-xs font-normal text-muted-foreground">{column.note}</span>}
              </th>
            ))}
            {hasTotal && <th scope="col" className={cn(CELL, 'pl-8 align-bottom text-sm font-medium text-foreground')}>Total</th>}
          </tr>
        </thead>
        <tbody>
          {blocks.map((block) => {
            const open = !closed[block.id];
            const Chevron = open ? ChevronDown : ChevronRight;
            const nested = block.groups.length > 1;
            return (
              <Fragment key={block.id}>
                <tr>
                  <th scope="row" className={cn(FIRST, 'border-b border-border pt-6')}>
                    <button
                      type="button"
                      aria-expanded={open}
                      onClick={() => setClosed((state) => ({ ...state, [block.id]: open }))}
                      className="inline-flex items-baseline gap-2 rounded-md text-sm font-semibold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                    >
                      <Chevron className="h-4 w-4 self-center text-muted-foreground" aria-hidden="true" />
                      {block.label}
                    </button>
                  </th>
                  {cells(block.totals, 'border-b border-border pt-6', true)}
                </tr>
                {open && block.groups.map((group) => (
                  <Fragment key={group.id}>
                    {nested && (
                      <tr>
                        <th scope="row" className={cn(FIRST, 'pl-6 text-sm font-medium text-foreground')}>{group.label}</th>
                        {cells(group.totals, undefined, true)}
                      </tr>
                    )}
                    {group.categories.map((category) => (
                      <tr key={category.category} className="group">
                        <th
                          scope="row"
                          className={cn(FIRST, 'text-sm font-normal text-muted-foreground group-hover:text-foreground', nested ? 'pl-12' : 'pl-6')}
                        >
                          {category.category || 'No category'}
                        </th>
                        {cells(category.values, 'group-hover:bg-foreground/[0.03]')}
                      </tr>
                    ))}
                  </Fragment>
                ))}
              </Fragment>
            );
          })}
          <tr aria-hidden="true"><td className="h-4" colSpan={columns.length + (hasTotal ? 2 : 1)} /></tr>
          <tr>
            <th scope="row" className={cn(FIRST, 'border-t-2 border-foreground/30 py-4 text-base font-semibold text-foreground')}>
              Net cash change
            </th>
            {cells(statement.grandTotals, 'border-t-2 border-foreground/30 py-4', true)}
          </tr>
        </tbody>
      </table>
    </div>
  );
};

export default CashflowStatementTable;
