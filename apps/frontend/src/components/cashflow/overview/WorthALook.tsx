import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, ChevronUp, TrendingDown, TrendingUp, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import { getVarianceExplainer, type VarianceDriver } from '@/api/spendingAnalysisApi';
import { getDashboardData, type TransactionDto } from '@/api/transactionsApi';
import { Skeleton } from '@/components/ui/skeleton';
import { formatDayShort } from '@/lib/cashflow/dates';
import { formatRp } from '@/lib/cashflow/money';
import { insightBody, insightsState, insightTitle, notableDrivers, paymentsThisMonth, trustedDrivers } from '@/lib/cashflow/overview';
import { cn } from '@/lib/utils';
import { CardGrid } from './CardGrid';
import { LoadError } from './LoadError';
import { useLatestExpenses } from './useLatestExpenses';

/** One row of the grid. */
const VISIBLE = 3;
/** This month and the three the API compares it with. */
const COMPARED_MONTHS = 4;

const TEXT_BUTTON =
  'inline-flex items-center gap-1 rounded-md font-medium text-foreground hover:opacity-70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

const Note = ({ children }: { children: string }) => (
  <p className="mt-2 max-w-prose text-sm leading-relaxed text-muted-foreground">{children}</p>
);

export const WorthALook = () => (
  <section aria-label="Worth a look">
    <h3 className="text-lg font-semibold text-foreground">Worth a look</h3>
    <Insights />
  </section>
);

const Insights = () => {
  const [dismissed, setDismissed] = useState<string[]>([]);
  const [showAll, setShowAll] = useState(false);

  // The key Spend Pulse uses, so both tabs read the same answer.
  const variance = useQuery({ queryKey: ['variance-explainer'], queryFn: () => getVarianceExplainer() });
  const months = useQuery({
    queryKey: ['dashboard', 'overview', COMPARED_MONTHS],
    queryFn: () => getDashboardData(undefined, undefined, undefined, COMPARED_MONTHS),
  });
  const latest = useLatestExpenses();

  if (variance.isError || months.isError) {
    return (
      <div className="mt-2">
        <LoadError
          what="the comparison with your usual spending"
          onRetry={() => {
            if (variance.isError) void variance.refetch();
            if (months.isError) void months.refetch();
          }}
        />
      </div>
    );
  }
  if (!variance.data || !months.data || latest.isLoading) {
    return (
      <div aria-busy="true" className="mt-6">
        <CardGrid>
          {Array.from({ length: VISIBLE }, (_, i) => (
            <li key={i}><Skeleton className="h-20" /></li>
          ))}
        </CardGrid>
      </div>
    );
  }

  const today = new Date();
  const state = insightsState(variance.data, months.data.cashFlow);
  if (state === 'no-spending') {
    return <Note>{`No spending recorded for ${today.toLocaleDateString('en-US', { month: 'long' })} yet. The comparison with your usual starts once a statement for this month is in.`}</Note>;
  }
  if (state === 'no-history') {
    return <Note>Nothing to compare yet. This needs spending in each of the last three months, so it appears once those statements are in.</Note>;
  }

  const { shown: notable, behindSince } = trustedDrivers(notableDrivers(variance.data.drivers), latest.data?.items[0]?.date, today);
  const lag = behindSince ? `Your latest expense is from ${formatDayShort(behindSince)}, so spending after that is not counted yet.` : null;
  const left = notable.filter((d) => !dismissed.includes(d.category));
  if (notable.length === 0) return <Note>{`Nothing stands out this month. Loan and credit card payments are not checked here.${lag ? ` ${lag}` : ''}`}</Note>;
  if (left.length === 0) return <Note>You have been through everything for this month.</Note>;

  return (
    <>
      <p className="mt-1 text-sm text-muted-foreground">This month so far, against the same days in the last three months</p>
      {lag && <p className="mt-1 max-w-prose text-sm text-muted-foreground">{lag}</p>}
      <div className="mt-6">
        <CardGrid>
          {(showAll ? left : left.slice(0, VISIBLE)).map((driver) => (
            <InsightItem
              key={driver.category}
              driver={driver}
              payments={paymentsThisMonth(latest.data, driver.category, today, variance.data.comparedThroughDay)}
              onDismiss={() => setDismissed((all) => [...all, driver.category])}
            />
          ))}
        </CardGrid>
      </div>
      {left.length > VISIBLE && (
        <button type="button" aria-expanded={showAll} onClick={() => setShowAll((all) => !all)} className={cn(TEXT_BUTTON, 'mt-6 text-sm')}>
          {showAll ? 'Show fewer' : `Show all ${left.length}`}
          {showAll ? <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" /> : <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />}
        </button>
      )}
    </>
  );
};

interface InsightItemProps {
  driver: VarianceDriver;
  /** Null when the list could not be loaded in full. */
  payments: TransactionDto[] | null;
  onDismiss: () => void;
}

const InsightItem = ({ driver, payments, onDismiss }: InsightItemProps) => {
  const [open, setOpen] = useState(false);
  const title = insightTitle(driver);
  const above = driver.delta > 0;
  const Icon = above ? TrendingUp : TrendingDown;

  return (
    <li className="flex items-start gap-3">
      <span aria-hidden="true" className={cn('flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg bg-secondary', above ? 'text-expense' : 'text-income')}>
        <Icon className="h-4 w-4" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-foreground">{title}</p>
        <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{insightBody(driver, payments)}</p>
        {payments === null && driver.currentMonthSpend > 0 && (
          <Link to={`/cashflow/transactions?category=${encodeURIComponent(driver.category)}`} className={cn(TEXT_BUTTON, 'mt-2 text-xs')}>
            See transactions
          </Link>
        )}
        {payments !== null && payments.length > 0 && (
          <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className={cn(TEXT_BUTTON, 'mt-2 text-xs')}>
            {open ? 'Hide' : 'See'} {payments.length} transaction{payments.length === 1 ? '' : 's'}
            {open ? <ChevronUp className="h-3 w-3" aria-hidden="true" /> : <ChevronDown className="h-3 w-3" aria-hidden="true" />}
          </button>
        )}
        {open && payments && (
          <ul className="mt-2 flex flex-col gap-2 rounded-lg bg-secondary/50 p-4">
            {payments.map((t) => (
              <li key={t.id} className="flex items-baseline gap-4 text-xs">
                <span className="w-12 flex-shrink-0 text-muted-foreground">{formatDayShort(t.date)}</span>
                <span className="min-w-0 flex-1 truncate text-foreground" title={t.description}>{t.description}</span>
                <span className="whitespace-nowrap font-mono tabular-nums text-foreground">{formatRp(t.amountIdr)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
      <button
        type="button"
        onClick={onDismiss}
        aria-label={`Dismiss: ${title}`}
        className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-foreground/5 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <X className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
    </li>
  );
};
