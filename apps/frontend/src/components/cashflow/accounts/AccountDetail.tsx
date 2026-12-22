import { useQuery } from '@tanstack/react-query';
import { getAccountBalances } from '@/api/accountsApi';
import { getTransactionPage, type TransactionDto } from '@/api/transactionsApi';
import { CategoryTile } from '@/components/cashflow/CategoryTile';
import { LoadProblem } from '@/components/cashflow/LoadProblem';
import { useDataRange } from '@/components/cashflow/useDataRange';
import { Skeleton } from '@/components/ui/skeleton';
import type { AccountView } from '@/hooks/use-accounts';
import { accountUpdatedAt, accountValue, isStale } from '@/lib/accounts';
import { localDay, monthEndBalances, monthKey, monthMovements, type Movement } from '@/lib/cashflow/accountActivity';
import { formatDay } from '@/lib/cashflow/dates';
import { formatRp, formatSignedRp, movementTone, TONE_TEXT } from '@/lib/cashflow/money';
import { cn } from '@/lib/utils';
import { ArrowLink } from './ArrowLink';
import { MonthEndChart } from './MonthEndChart';

// The most rows GET /api/transactions returns at once (PERF-02). One page is enough for the figures
// here; a month that doesn't fit in it is left out rather than added up from part of its rows.
const PAGE_SIZE = 200;
// Display choice: a year of bars still fits a narrow window.
const MAX_MONTH_ENDS = 12;
// Display choice: a glance at the account; the Transactions tab has the rest.
const LATEST_COUNT = 6;

const monthName = (month: string): string =>
  new Date(`${month}-01T00:00:00Z`).toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' });

const MovementFigure = ({ label, movement, tone }: { label: string; movement: Movement; tone: 'in' | 'out' }) => (
  <div>
    <p className="text-xs text-muted-foreground">{label}</p>
    <p className={cn('mt-1 whitespace-nowrap font-data text-base', movement.total === 0 ? 'text-foreground' : TONE_TEXT[tone])}>
      {formatRp(movement.total)}
    </p>
    {movement.transfers > 0 && (
      <p className="mt-1 text-xs text-muted-foreground">
        {movement.transfers === movement.total ? 'All of it transfers' : `${formatRp(movement.transfers)} of it transfers`}
      </p>
    )}
  </div>
);

const LatestTransactions = ({ rows }: { rows: TransactionDto[] }) => (
  <>
    <h4 className="mt-8 text-sm font-semibold text-foreground">Latest transactions</h4>
    <ul className="mt-2">
      {rows.slice(0, LATEST_COUNT).map((row) => (
        <li key={row.id} className="flex items-center gap-3 py-2">
          <CategoryTile category={row.category} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm text-foreground" title={row.description}>{row.description}</p>
            <p className="text-xs text-muted-foreground">{row.category || 'No category'}, {formatDay(row.date)}</p>
          </div>
          <span className={cn('whitespace-nowrap font-data text-sm', TONE_TEXT[movementTone(row.type, row.flow)])}>
            {formatSignedRp(row.flow === 'CR' ? row.amountIdr : -row.amountIdr)}
          </span>
        </li>
      ))}
    </ul>
  </>
);

const Activity = ({ account, balanceFailed }: { account: AccountView; balanceFailed: boolean }) => {
  const { lastDay, isLoading: rangeLoading, isError: rangeFailed, refetch: refetchRange } = useDataRange();
  const page = useQuery({
    queryKey: ['transactions', 'account-latest', account.id],
    queryFn: () => getTransactionPage({ accountId: account.id, pageSize: PAGE_SIZE, sortOrder: 'desc' }),
  });
  // Same key as the balance on Overview, so both show the same answer.
  const balances = useQuery({
    queryKey: ['account-balances'],
    queryFn: getAccountBalances,
    enabled: account.includeInCashflow,
  });

  if (page.isLoading || rangeLoading) return <Skeleton className="bg-secondary mt-6 h-64 rounded-lg" aria-label="Loading transactions" />;
  if (page.isError || rangeFailed) {
    return (
      <LoadProblem
        className="mt-6"
        message="This account’s transactions didn’t load."
        onRetry={() => { void page.refetch(); refetchRange(); }}
      />
    );
  }

  const rows = page.data?.items ?? [];
  if (rows.length === 0 || !lastDay) {
    return (
      <div className="mt-8 max-w-md">
        <p className="text-sm leading-relaxed text-muted-foreground">
          No transactions here. The balance is one you entered by hand, so it only changes when you update it.
        </p>
        <div className="mt-4"><ArrowLink to="/assets/accounts">Update balance in Assets</ArrowLink></div>
      </div>
    );
  }

  const loaded = { rows, loadedAll: rows.length < PAGE_SIZE };
  const month = monthKey(lastDay);
  const movements = monthMovements(loaded, month);

  // The API adds rupiah transactions to an opening balance in the account's own currency,
  // so its balance only means something for rupiah accounts.
  const balance = account.currency === 'IDR' ? balances.data?.find((b) => b.accountId === account.id) : undefined;
  const ends = balance
    ? monthEndBalances({
        ...loaded,
        currentBalance: balance.currentBalance,
        openingDate: account.openingDate,
        lastMonth: month,
        maxMonths: MAX_MONTH_ENDS,
      })
    : [];
  const differs = !balanceFailed && balance !== undefined && Math.round(balance.currentBalance) !== Math.round(accountValue(account));

  return (
    <>
      {differs && (
        <div className="mt-4 max-w-prose">
          <p className="text-sm leading-relaxed text-muted-foreground">
            The opening balance plus your transactions comes to{' '}
            <span className="whitespace-nowrap font-data text-foreground">{formatRp(balance.currentBalance)}</span> on{' '}
            {formatDay(balance.asOf)}. The balance above only changes when you update it.
          </p>
          <div className="mt-2"><ArrowLink to="/assets/accounts">Update balance in Assets</ArrowLink></div>
        </div>
      )}

      {movements === null ? (
        <p className="mt-6 text-sm text-muted-foreground">
          {monthName(month)} has too many transactions to add up here. The statement has the full month.
        </p>
      ) : movements.count === 0 ? (
        <p className="mt-6 text-sm text-muted-foreground">
          No transactions in {monthName(month)}. The last one was on {formatDay(rows[0].date)}.
        </p>
      ) : (
        <div className="mt-6 flex flex-wrap gap-x-12 gap-y-4">
          <MovementFigure label={`In, ${monthName(month)}`} movement={movements.in} tone="in" />
          <MovementFigure label={`Out, ${monthName(month)}`} movement={movements.out} tone="out" />
        </div>
      )}

      {balances.isLoading && <Skeleton className="bg-secondary mt-8 h-44 rounded-lg" aria-label="Loading balances" />}
      {balances.isError && (
        <LoadProblem className="mt-8" message="Month-end balances didn’t load." onRetry={() => void balances.refetch()} />
      )}
      {ends.length > 0 && <div className="mt-8"><MonthEndChart ends={ends} lastDay={lastDay} /></div>}

      <LatestTransactions rows={rows} />
      <div className="mt-4 flex flex-wrap gap-x-6 gap-y-2">
        <ArrowLink to={`/cashflow/transactions?account=${encodeURIComponent(account.id)}`}>All transactions</ArrowLink>
        <ArrowLink to={`/cashflow/statement?account=${encodeURIComponent(account.id)}`}>Statement</ArrowLink>
      </div>
    </>
  );
};

interface AccountDetailProps {
  account: AccountView;
  balanceFailed: boolean;
  onRetryBalance: () => void;
}

export const AccountDetail = ({ account, balanceFailed, onRetryBalance }: AccountDetailProps) => {
  const stale = isStale(account);
  const place = account.institution?.name;
  return (
    <section className="pf-card p-6" aria-label={account.name}>
      <h3 className="text-sm text-muted-foreground">
        <span className="font-medium text-foreground">{account.name}</span>
        {place && place !== account.name && `, ${place}`}
      </h3>
      {balanceFailed ? (
        <LoadProblem className="mt-2" message="This balance didn’t load." onRetry={onRetryBalance} />
      ) : (
        <>
          <p className="mt-2 whitespace-nowrap font-data text-4xl font-semibold leading-none tracking-tight text-foreground">
            {formatRp(accountValue(account))}
          </p>
          <p className={cn('mt-2 text-sm', stale ? 'font-medium text-expense' : 'text-muted-foreground')}>
            {account.latestValuation ? (stale ? 'Last updated' : 'Updated') : 'Opening balance from'}{' '}
            {formatDay(localDay(accountUpdatedAt(account)))}
          </p>
        </>
      )}
      <Activity account={account} balanceFailed={balanceFailed} />
    </section>
  );
};
