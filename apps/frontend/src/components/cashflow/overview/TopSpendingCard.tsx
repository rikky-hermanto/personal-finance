import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import { getCashflowStatement } from '@/api/transactionsApi';
import { CategoryTile } from '@/components/cashflow/CategoryTile';
import { Skeleton } from '@/components/ui/skeleton';
import { formatDay, formatDayShort } from '@/lib/cashflow/dates';
import { formatRp } from '@/lib/cashflow/money';
import { coversSince, largestPerPayee } from '@/lib/cashflow/overview';
import { cn } from '@/lib/utils';
import type { DashboardTopCategory } from '@/types/Dashboard';
import { LoadError } from './LoadError';
import { useLatestExpenses } from './useLatestExpenses';

/** The API returns five categories, so the payments match. */
const ROW_COUNT = 5;

const TABS = [
  { id: 'categories', label: 'Categories' },
  { id: 'transactions', label: 'Transactions' },
] as const;

type TabId = (typeof TABS)[number]['id'];

interface TopSpendingCardProps {
  categories: DashboardTopCategory[];
  /** The API's `months` value for the selected period. */
  range: number;
  label: string;
  /** First day of the period, or null when unknown. */
  start: string | null;
}

export const TopSpendingCard = ({ categories, range, label, start }: TopSpendingCardProps) => {
  const [tab, setTab] = useState<TabId>('categories');
  return (
    <section aria-label="Top spending" className="pf-card p-6">
      <h3 className="text-base font-semibold text-foreground">Top spending</h3>
      <div role="group" aria-label="Show top spending by" className="mt-4 flex rounded-lg bg-secondary/70 p-1">
        {TABS.map(({ id, label: name }) => (
          <button
            key={id}
            type="button"
            aria-pressed={tab === id}
            onClick={() => setTab(id)}
            className={cn(
              'h-8 flex-1 rounded-md text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              tab === id ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {name}
          </button>
        ))}
      </div>
      {tab === 'categories' ? (
        <CategoryRows categories={categories} label={label} />
      ) : (
        <PaymentRows range={range} label={label} start={start} />
      )}
      <Link
        to="/cashflow/transactions"
        className="mt-6 inline-flex items-center gap-1 rounded-md text-xs font-medium text-foreground hover:opacity-70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        All transactions <ArrowRight className="h-3 w-3" aria-hidden="true" />
      </Link>
    </section>
  );
};

const Scope = ({ children }: { children: string }) => <p className="mt-4 text-xs text-muted-foreground">{children}</p>;

const Nothing = () => <p className="mt-4 text-sm text-muted-foreground">No spending in this period.</p>;

interface RowProps {
  category: string;
  name: string;
  amount: number;
  note: string;
  /** Bar length as a percentage of the largest row. */
  share?: number;
}

const Row = ({ category, name, amount, note, share }: RowProps) => (
  <li className="flex items-start gap-3">
    <CategoryTile category={category} />
    <div className="min-w-0 flex-1">
      <div className="flex items-baseline justify-between gap-4">
        <span className="truncate text-sm text-foreground" title={name}>{name}</span>
        <span className="whitespace-nowrap font-mono text-sm tabular-nums text-foreground">{formatRp(amount)}</span>
      </div>
      <p className="mt-1 text-xs text-muted-foreground">{note}</p>
      {share !== undefined && (
        <div aria-hidden="true" className="mt-2 h-1 rounded-full bg-foreground/[0.06]">
          <div className="h-full rounded-full bg-foreground/50" style={{ width: `${share}%` }} />
        </div>
      )}
    </div>
  </li>
);

const CategoryRows = ({ categories, label }: Pick<TopSpendingCardProps, 'categories' | 'label'>) => (
  <>
    <Scope>{label}</Scope>
    {categories.length === 0 ? (
      <Nothing />
    ) : (
      <ul className="mt-4 flex flex-col gap-4">
        {categories.map((c) => (
          <Row
            key={c.category}
            category={c.category}
            name={c.category}
            amount={c.amount}
            note={`${c.percentage.toFixed(0)}% of spending · ${c.transactionCount} transaction${c.transactionCount === 1 ? '' : 's'}`}
            share={(c.amount / categories[0].amount) * 100}
          />
        ))}
      </ul>
    )}
  </>
);

/** Investing is an expense row in the ledger but not spending. The statement says which categories those are. */
const useInvestingCategories = (range: number) =>
  useQuery({
    queryKey: ['dashboard', 'investing-categories', range],
    queryFn: async () => {
      const { sections } = await getCashflowStatement(range);
      return sections
        .filter((s) => s.id === 'investing')
        .flatMap((s) => s.subsections.flatMap((sub) => sub.categories.map((c) => c.category)));
    },
  });

const PaymentRows = ({ range, label, start }: Pick<TopSpendingCardProps, 'range' | 'label' | 'start'>) => {
  const latest = useLatestExpenses();
  const investing = useInvestingCategories(range);

  if (latest.isError || investing.isError) {
    return (
      <div className="mt-4">
        <LoadError
          what="the largest payments"
          onRetry={() => {
            if (latest.isError) void latest.refetch();
            if (investing.isError) void investing.refetch();
          }}
        />
      </div>
    );
  }
  if (!latest.data || !investing.data) {
    return (
      <div aria-busy="true" className="mt-4 flex flex-col gap-4">
        {Array.from({ length: ROW_COUNT }, (_, i) => <Skeleton key={i} className="h-10" />)}
      </div>
    );
  }

  const { items } = latest.data;
  const rows = largestPerPayee(items, start, investing.data, ROW_COUNT);
  // The API cannot sort by amount, so a long period is only partly loaded. Say which part.
  const scope = coversSince(latest.data, start)
    ? label
    : `From your latest ${items.length} expenses, since ${formatDay(items[items.length - 1].date)}`;

  return (
    <>
      <Scope>{scope}</Scope>
      {rows.length === 0 ? (
        <Nothing />
      ) : (
        <ul className="mt-4 flex flex-col gap-4">
          {rows.map(({ transaction: t, count }) => (
            <Row
              key={t.id}
              category={t.category ?? ''}
              name={t.description}
              amount={t.amountIdr}
              note={[t.category || 'No category', formatDayShort(t.date), count > 1 && `largest of ${count}`].filter(Boolean).join(' · ')}
            />
          ))}
        </ul>
      )}
    </>
  );
};
