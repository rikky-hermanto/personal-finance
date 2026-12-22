import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { getAccounts } from '@/api/accountsApi';
import { getCashflowStatement } from '@/api/transactionsApi';
import { CashflowPage } from '@/components/cashflow/CashflowPage';
import { LoadProblem } from '@/components/cashflow/LoadProblem';
import { PillGroup } from '@/components/cashflow/PillGroup';
import { useDataRange } from '@/components/cashflow/useDataRange';
import CashflowStatementTable from '@/components/CashflowStatementTable';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { useLocalStorage } from '@/hooks/use-local-storage';
import { PERIODS } from '@/lib/cashflow/periods';
import { statementColumns } from '@/lib/cashflow/statement';
import { cn } from '@/lib/utils';

type GroupBy = 'monthly' | 'quarterly';

const ALL_TIME = -1;
const ALL_ACCOUNTS = 'all';

const StatementTab = () => {
  const [params, setParams] = useSearchParams();
  const [range, setRange] = useLocalStorage<number>('pf_statement_range', 6);
  const [groupBy, setGroupBy] = useLocalStorage<GroupBy>('pf_statement_groupby', 'monthly');
  const columnsBy: GroupBy = range === ALL_TIME ? 'quarterly' : groupBy;

  const accountsQuery = useQuery({ queryKey: ['accounts'], queryFn: getAccounts });
  const requested = params.get('account');
  // An id that isn't one of the owner's accounts means all accounts, which is also what the filter shows.
  const known = accountsQuery.data?.some((a) => a.id === requested);
  const accountId = requested && (known || !accountsQuery.data) ? requested : undefined;
  const options = (accountsQuery.data ?? []).filter((a) => (a.isActive && a.includeInCashflow) || a.id === accountId);

  const statement = useQuery({
    queryKey: ['transactions', 'statement', range, columnsBy, accountId ?? ALL_ACCOUNTS],
    queryFn: () => getCashflowStatement(range, accountId, columnsBy),
    enabled: !requested || !accountsQuery.isLoading,
  });
  const dataRange = useDataRange({ needFirstDay: range === ALL_TIME });

  const selectAccount = (id: string) =>
    setParams((current) => {
      const next = new URLSearchParams(current);
      if (id === ALL_ACCOUNTS) next.delete('account');
      else next.set('account', id);
      return next;
    }, { replace: true });

  const content = () => {
    if (statement.isError) {
      return <LoadProblem className="mt-12" message="The statement didn’t load." onRetry={() => void statement.refetch()} />;
    }
    if (!statement.data || dataRange.isLoading) {
      return <Skeleton className="bg-secondary mt-6 h-96 rounded-lg" role="status" aria-label="Loading statement" />;
    }
    if (!statement.data.sections.some((s) => s.subsections.some((sub) => sub.categories.length > 0))) {
      return (
        <p className="mt-12 text-sm text-muted-foreground">
          {accountId ? 'No transactions in this account in this period.' : 'No transactions in this period.'}
        </p>
      );
    }
    const columns = statementColumns({
      periods: statement.data.periods,
      range,
      lastDay: dataRange.lastDay,
      firstDay: dataRange.firstDay,
    });
    return (
      <>
        {dataRange.isError && (
          <LoadProblem
            className="mt-6"
            message="We couldn’t check which columns are complete, so the first and last may cover only part of their period."
            onRetry={dataRange.refetch}
          />
        )}
        <div className="mt-6"><CashflowStatementTable statement={statement.data} columns={columns} /></div>
      </>
    );
  };

  return (
    <CashflowPage title="Cash flow statement">
      <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-4">
        <div className="flex flex-wrap items-center gap-4">
          <Select value={accountId ?? ALL_ACCOUNTS} onValueChange={selectAccount} disabled={!accountsQuery.data}>
            <SelectTrigger
              aria-label="Account"
              className={cn('h-9 w-48 border-border bg-transparent focus:ring-ring', accountId && 'border-foreground/50 font-medium')}
            >
              <SelectValue placeholder="One account" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL_ACCOUNTS}>All accounts</SelectItem>
              {options.map((a) => <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>)}
            </SelectContent>
          </Select>
          <PillGroup
            label="Columns"
            value={columnsBy}
            onChange={(value: GroupBy) => setGroupBy(value)}
            options={[
              { value: 'monthly', label: 'Monthly', disabled: range === ALL_TIME },
              { value: 'quarterly', label: 'Quarterly' },
            ]}
          />
        </div>
        <PillGroup label="Period" value={range} onChange={(value: number) => setRange(value)} options={PERIODS} />
      </div>
      {accountsQuery.isError && (
        <LoadProblem className="mt-4" message="Your accounts didn’t load, so you can’t filter by account." onRetry={() => void accountsQuery.refetch()} />
      )}
      {range === ALL_TIME && (
        <p className="mt-2 text-xs text-muted-foreground">
          All Time is shown by quarter only, because monthly columns would be too wide.
        </p>
      )}
      {content()}
    </CashflowPage>
  );
};

export default StatementTab;
