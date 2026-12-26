import { useQuery } from '@tanstack/react-query';
import { Upload } from 'lucide-react';
import { Link } from 'react-router-dom';
import { getDashboardData, getTransactionPage } from '@/api/transactionsApi';
import { CashflowPage } from '@/components/cashflow/CashflowPage';
import { PillGroup } from '@/components/cashflow/PillGroup';
import { ActiveQuests } from '@/components/cashflow/overview/ActiveQuests';
import { LoadError } from '@/components/cashflow/overview/LoadError';
import { TopSpendingCard } from '@/components/cashflow/overview/TopSpendingCard';
import { WorthALook } from '@/components/cashflow/overview/WorthALook';
import CurrentBalanceStrip from '@/components/dashboard/CurrentBalanceStrip';
import NetCashflowCard from '@/components/dashboard/widgets/NetCashflowCard';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useLocalStorage } from '@/hooks/use-local-storage';
import { endsInRunningMonth, hasFullPreviousPeriod, periodLabel, periodStart, withoutLeadingGap } from '@/lib/cashflow/overview';
import { PERIODS } from '@/lib/cashflow/periods';

const OverviewTab = () => {
  const [range, setRange] = useLocalStorage<number>('pf_overview_range', 1);
  const [chartExpanded, setChartExpanded] = useLocalStorage<boolean>('pf_overview_chart_open', true);

  // Under 'dashboard', which the Transactions and Settings tabs already refresh after a change.
  const { data, isError, refetch } = useQuery({
    queryKey: ['dashboard', 'overview', range],
    queryFn: () => getDashboardData(undefined, undefined, undefined, range),
  });

  // Every period ends at the newest transaction, so an empty one means there are none at all.
  const isEmpty = data?.summary.transactionCount === 0;
  const months = data ? withoutLeadingGap(data.cashFlow) : [];
  const label = data ? periodLabel(months, data.currentMonth.month) : '';

  // A change against a period that was only partly recorded, or from one that is not over, never happened.
  const { data: oldest } = useQuery({
    queryKey: ['transactions', 'oldest'],
    queryFn: () => getTransactionPage({ pageSize: 1, sortOrder: 'asc' }),
  });
  const canCompare = data !== undefined
    && hasFullPreviousPeriod(data.cashFlow, oldest?.items[0]?.date)
    && !endsInRunningMonth(data.cashFlow, new Date());

  return (
    <CashflowPage title="Overview">
      <div className="flex flex-wrap items-start justify-between gap-x-8 gap-y-4">
        <div>
          <CurrentBalanceStrip />
          {data && !isEmpty && <p className="mt-1 text-xs text-muted-foreground">Data through {data.dataThrough}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <PillGroup label="Period" options={PERIODS} value={range} onChange={(value: number) => setRange(value)} />
          <Button asChild size="sm" className="h-8 gap-2 px-3 text-xs font-medium">
            <Link to="/cashflow/upload">
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              Upload statement
            </Link>
          </Button>
        </div>
      </div>

      {isEmpty ? (
        <p className="mt-8 max-w-prose text-sm leading-relaxed text-muted-foreground">
          No transactions yet. Upload a bank statement and your income, spending and top categories appear here.
        </p>
      ) : (
        <>
          <div className="mt-8">
            {isError && !data ? (
              <div className="pf-card p-6">
                <LoadError what="your cashflow for this period" onRetry={() => void refetch()} />
              </div>
            ) : (
              <div className="flex flex-wrap items-start gap-6">
                <div className="min-w-0 flex-[999_1_480px]">
                  <NetCashflowCard
                    data={data?.currentMonth ?? null}
                    isLoading={!data}
                    periodLabel={label}
                    showChange={canCompare}
                    sparklineData={months.map((m) => m.net)}
                    chartData={months}
                    chartExpanded={chartExpanded}
                    onToggleChart={() => setChartExpanded(!chartExpanded)}
                  />
                </div>
                <div className="min-w-0 flex-[1_1_360px]">
                  {data ? (
                    <TopSpendingCard categories={data.topCategories} range={range} label={label} start={periodStart(months)} />
                  ) : (
                    <Skeleton className="h-96" />
                  )}
                </div>
              </div>
            )}
          </div>
          <div className="mt-12">
            <WorthALook />
          </div>
        </>
      )}
      <div className="mt-12">
        <ActiveQuests />
      </div>
    </CashflowPage>
  );
};

export default OverviewTab;
