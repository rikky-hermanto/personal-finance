import type { TransactionDto } from '@/api/transactionsApi';
import { CategoryTile } from '@/components/cashflow/CategoryTile';
import { formatDayHeading } from '@/lib/cashflow/dates';
import { formatSignedRp, movementTone, TONE_TEXT } from '@/lib/cashflow/money';
import { dayNet, groupByDay, signedAmount } from '@/lib/cashflow/transactions';
import { cn } from '@/lib/utils';

interface TransactionListProps {
  rows: TransactionDto[];
  /** Off when one account is selected: every row would repeat it. */
  showAccount: boolean;
  /** Off while a filter is active: a day would then add up only the rows that match. */
  showDayNet: boolean;
  /** Whether the last day shown has all its rows, or continues on a page not loaded yet. */
  lastDayComplete: boolean;
}

// The list sits between two side panels, so it adapts to its own width, not the window's.
const ACCOUNT_COLUMN = '[@container_(max-width:760px)]:hidden';
const DAY_CELL = 'sticky top-0 z-[5] border-b border-border bg-card px-2 pb-2 pt-6';

const TransactionRow = ({ transaction, showAccount }: { transaction: TransactionDto; showAccount: boolean }) => {
  const tone = movementTone(transaction.type, transaction.flow);
  const description = transaction.description || transaction.remarks || 'No description';
  const account = transaction.accountName || 'No account';
  return (
    <tr className="transition-colors hover:bg-foreground/[0.03] motion-reduce:transition-none">
      <td className="py-2 pr-2">
        <div className="flex items-center gap-3">
          <CategoryTile category={transaction.category} />
          <div className="min-w-0">
            <p className="truncate text-sm text-foreground" title={description}>{description}</p>
            {showAccount && (
              <p className="hidden truncate text-xs text-muted-foreground [@container_(max-width:760px)]:block">{account}</p>
            )}
          </div>
        </div>
      </td>
      <td className="truncate p-2 text-sm text-muted-foreground" title={transaction.category}>{transaction.category}</td>
      {showAccount && <td className={cn('truncate p-2 text-sm text-muted-foreground', ACCOUNT_COLUMN)} title={account}>{account}</td>}
      <td className={cn('whitespace-nowrap py-2 pl-2 text-right font-data text-sm', TONE_TEXT[tone], tone !== 'neutral' && 'font-medium')}>
        {formatSignedRp(signedAmount(transaction))}
      </td>
    </tr>
  );
};

export const TransactionList = ({ rows, showAccount, showDayNet, lastDayComplete }: TransactionListProps) => {
  const days = groupByDay(rows);
  return (
    <div className="[container-type:inline-size]">
      <table className="w-full table-fixed border-separate border-spacing-0">
        <colgroup>
          <col />
          <col className="w-[20%] [@container_(min-width:561px)_and_(max-width:760px)]:w-44 [@container_(max-width:560px)]:w-[120px]" />
          {showAccount && <col className={cn('w-[16%]', ACCOUNT_COLUMN)} />}
          <col className="w-40 [@container_(max-width:560px)]:w-32" />
        </colgroup>
        <thead className="sr-only">
          <tr>
            <th scope="col">Description</th>
            <th scope="col">Category</th>
            {showAccount && <th scope="col" className={ACCOUNT_COLUMN}>Account</th>}
            <th scope="col">Amount</th>
          </tr>
        </thead>
        {days.map(({ day, rows: dayRows }, index) => {
          const isComplete = index < days.length - 1 || lastDayComplete;
          const net = showDayNet && isComplete ? dayNet(dayRows) : null;
          return (
            <tbody key={day}>
              <tr>
                <th scope="rowgroup" colSpan={2} className={cn(DAY_CELL, 'whitespace-nowrap pl-0 text-left text-sm font-semibold text-foreground')}>
                  {formatDayHeading(day)}
                </th>
                {showAccount && <td className={cn(DAY_CELL, ACCOUNT_COLUMN)} />}
                <td className={cn(DAY_CELL, 'whitespace-nowrap pr-0 text-right font-data text-xs text-muted-foreground')}>
                  {net !== null && `Net ${formatSignedRp(net)}`}
                </td>
              </tr>
              {dayRows.map((row) => <TransactionRow key={row.id} transaction={row} showAccount={showAccount} />)}
            </tbody>
          );
        })}
      </table>
    </div>
  );
};
