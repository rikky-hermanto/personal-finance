import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { Link } from 'react-router-dom';
import { getAccountBalances } from '@/api/accountsApi';
import { getBuckets } from '@/api/bucketsApi';
import { getVarianceExplainer, type VarianceDriver, type VarianceExplainer } from '@/api/spendingAnalysisApi';
import { CategoryTile } from '@/components/cashflow/CategoryTile';
import { Skeleton } from '@/components/ui/skeleton';
import { todayIso } from '@/lib/accounts';
import { formatDayShort } from '@/lib/cashflow/dates';
import { formatRp, formatSignedRp } from '@/lib/cashflow/money';
import { compareWithUsual, latestTransactionDay, TRAILING_MONTHS } from '@/lib/cashflow/spendPulse';
import { cn } from '@/lib/utils';

const VISIBLE_DRIVERS = 6;
const FOCUS = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';
const TEXT = 'mt-2 max-w-prose text-sm leading-relaxed text-muted-foreground';

const monthName = (offset: number): string => {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth() + offset, 1).toLocaleDateString('en-US', { month: 'short' });
};

const VarianceExplainerCard = () => {
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['variance-explainer'],
    queryFn: () => getVarianceExplainer(),
    staleTime: 60_000,
  });
  // The same request as the card beside this one: only it says how many earlier months have transactions.
  const buckets = useQuery({ queryKey: ['buckets'], queryFn: getBuckets, staleTime: 60_000 });
  const balances = useQuery({ queryKey: ['account-balances'], queryFn: getAccountBalances, staleTime: 60_000 });

  return (
    <section className="pf-card p-6" aria-label="Compared with usual">
      <h3 className="text-sm font-normal text-muted-foreground">Compared with usual</h3>
      {isLoading || buckets.isLoading ? (
        <div role="status" aria-label="Loading the comparison" className="mt-3 space-y-4">
          <Skeleton className="bg-foreground/10 h-8 w-56" />
          <Skeleton className="bg-foreground/10 h-4 w-full max-w-md" />
          {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="bg-foreground/10 h-10 w-full" />)}
        </div>
      ) : !data ? (
        <div role="alert">
          <p className={TEXT}>Could not load this comparison.</p>
          <button type="button" onClick={() => refetch()} className={cn('mt-2 rounded-md text-sm font-medium text-foreground hover:opacity-70', FOCUS)}>Try again</button>
        </div>
      ) : (
        <>
          <Result data={data} monthsAvailable={buckets.data?.monthsAvailable} latestDay={latestTransactionDay(balances.data ?? [])} />
          {buckets.isError && !buckets.data && (
            <p className="mt-4 text-xs text-muted-foreground">
              Could not check that all three earlier months have transactions. If one is missing, your usual reads too low.
            </p>
          )}
          {isError && <p role="alert" className="mt-4 text-xs text-muted-foreground">Could not refresh. These are the last figures loaded.</p>}
        </>
      )}
    </section>
  );
};

interface ResultProps {
  data: VarianceExplainer;
  monthsAvailable?: number;
  latestDay: string | null;
}

const Result = ({ data, monthsAvailable, latestDay }: ResultProps) => {
  const [showAll, setShowAll] = useState(false);
  const comparison = compareWithUsual(data, monthsAvailable);
  if (comparison === 'no-history') return <p className={TEXT}>This needs three earlier months of transactions.</p>;

  const today = `${todayIso().slice(0, 8)}${String(data.comparedThroughDay).padStart(2, '0')}`;
  const earlierMonths = `${monthName(-TRAILING_MONTHS)}–${monthName(-1)}`;
  // On the last day of a month the API compares with whole months.
  const monthIsOver = data.comparedThroughDay === new Date(Number(today.slice(0, 4)), Number(today.slice(5, 7)), 0).getDate();
  const usual = (
    <>{monthIsOver ? 'The whole months of ' : 'By the same day in '}<span className="whitespace-nowrap">{earlierMonths}</span> {monthIsOver ? 'were' : 'it was'} {formatRp(data.usualToDateTotal)} on average.</>
  );
  if (comparison === 'no-spending') {
    return (
      <>
        <p className="mt-2 text-2xl font-semibold leading-tight tracking-tight text-foreground">No spending yet this month</p>
        <p className={TEXT}>There is nothing to compare until this month has transactions. {usual}</p>
      </>
    );
  }

  // The API also returns categories with no difference, for their monthly average.
  const changed = data.drivers.filter((driver) => driver.delta !== 0);
  const drivers = showAll ? changed : changed.slice(0, VISIBLE_DRIVERS);

  return (
    <>
      {comparison === 'same' ? (
        <p className="mt-2 text-2xl font-semibold leading-tight tracking-tight text-foreground">Same as usual</p>
      ) : (
        <p className={cn('mt-2 text-2xl font-semibold leading-tight tracking-tight', comparison === 'more' ? 'text-expense' : 'text-income')}>
          <span className="font-data">{formatRp(Math.abs(data.delta))}</span> {comparison}
        </p>
      )}
      <p className={TEXT}>
        {formatRp(data.currentMonthTotal)} spent by {formatDayShort(today)}. {usual} Loan and card payments count as spending here.
      </p>
      {comparison === 'less' && latestDay && latestDay < today && (
        <p className={TEXT}>Your latest transaction is from {formatDayShort(latestDay)}, so spending after that is not counted yet.</p>
      )}
      {changed.length === 0 ? (
        <p className="mt-6 text-sm text-muted-foreground">Every category is the same as usual.</p>
      ) : (
        <ul className="-mx-2 mt-6 flex flex-col gap-1">
          {drivers.map((driver) => <DriverRow key={driver.category} driver={driver} />)}
        </ul>
      )}
      {changed.length > VISIBLE_DRIVERS && (
        <button
          type="button"
          onClick={() => setShowAll((value) => !value)}
          aria-expanded={showAll}
          className={cn('mt-4 inline-flex items-center gap-1 rounded-md text-sm font-medium text-foreground hover:opacity-70', FOCUS)}
        >
          {showAll ? 'Show fewer' : `Show all ${changed.length}`}
          {showAll ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
        </button>
      )}
    </>
  );
};

const DriverRow = ({ driver }: { driver: VarianceDriver }) => (
  <li>
    <Link
      to={`/cashflow/transactions?category=${encodeURIComponent(driver.category)}`}
      aria-label={`${driver.category}, ${formatSignedRp(driver.delta)} against usual. Open transactions`}
      className={cn('flex w-full items-center gap-3 rounded-lg p-2 hover:bg-foreground/5', FOCUS)}
    >
      <CategoryTile category={driver.category} />
      <span className="min-w-0 flex-1">
        <span className="block text-sm text-foreground">{driver.category}</span>
        <span className="mt-1 block text-xs text-muted-foreground">
          {formatRp(driver.currentMonthSpend)}, usually {formatRp(driver.usualToDate)}
        </span>
        {driver.isOneOff && driver.currentMonthSpend > 0 && (
          <span className="mt-1 block text-xs text-muted-foreground">Looks like a one-off</span>
        )}
      </span>
      <span className={cn('whitespace-nowrap font-data text-sm font-medium', driver.delta > 0 ? 'text-expense' : 'text-income')}>
        {formatSignedRp(driver.delta)}
      </span>
    </Link>
  </li>
);

export default VarianceExplainerCard;
