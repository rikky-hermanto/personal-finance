import { useRef, useState } from 'react';
import { useQueries, useQueryClient } from '@tanstack/react-query';
import { getValuations } from '@/api/assetsApi';
import { AccountDetail } from '@/components/cashflow/accounts/AccountDetail';
import { AccountList } from '@/components/cashflow/accounts/AccountList';
import { ArrowLink } from '@/components/cashflow/accounts/ArrowLink';
import { CashflowPage } from '@/components/cashflow/CashflowPage';
import { LoadProblem } from '@/components/cashflow/LoadProblem';
import { Skeleton } from '@/components/ui/skeleton';
import { invalidateAccountQueries, useAccounts } from '@/hooks/use-accounts';
import { accountValue } from '@/lib/accounts';

// Scroll to the details only when they start below this share of the window (narrow layout).
const DETAIL_OUT_OF_VIEW = 0.6;

const AccountsTab = () => {
  const queryClient = useQueryClient();
  const { accounts: all, isLoading, valuationsLoading, error } = useAccounts();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const detailRef = useRef<HTMLDivElement>(null);

  // useAccounts falls back to the opening balance when a balance fails to load. Watching the same
  // cached queries lets this page say so instead of showing an old number as today's.
  const balanceQueries = useQueries({
    queries: all.map((a) => ({
      queryKey: ['account-valuations', a.id],
      queryFn: () => getValuations('account', a.id),
    })),
  });
  const failedIds = new Set(all.filter((a, i) => !a.latestValuation && balanceQueries[i]?.isError).map((a) => a.id));

  const retry = () => invalidateAccountQueries(queryClient);

  if (error) {
    return (
      <CashflowPage title="Bank Accounts">
        <LoadProblem message="Your accounts didn’t load." onRetry={retry} />
      </CashflowPage>
    );
  }

  if (isLoading || valuationsLoading) {
    return (
      <CashflowPage title="Bank Accounts">
        <div className="flex flex-wrap items-start gap-6" role="status" aria-label="Loading accounts">
          <Skeleton className="bg-secondary h-96 flex-[1_1_360px] rounded-lg" />
          <Skeleton className="bg-secondary h-[640px] flex-[999_1_480px] rounded-lg" />
        </div>
      </CashflowPage>
    );
  }

  const accounts = all.filter((a) => a.isActive).sort((a, b) => accountValue(b) - accountValue(a));
  const selected =
    accounts.find((a) => a.id === selectedId) ?? accounts.find((a) => a.includeInCashflow) ?? accounts[0];

  if (!selected) {
    return (
      <CashflowPage title="Bank Accounts">
        <p className="mb-4 text-sm text-muted-foreground">No accounts yet.</p>
        <ArrowLink to="/assets/accounts">Add one in Assets</ArrowLink>
      </CashflowPage>
    );
  }

  const select = (id: string) => {
    setSelectedId(id);
    requestAnimationFrame(() => {
      const detail = detailRef.current;
      if (detail && detail.getBoundingClientRect().top > window.innerHeight * DETAIL_OUT_OF_VIEW) {
        detail.scrollIntoView({ block: 'start' });
      }
    });
  };

  return (
    <CashflowPage title="Bank Accounts">
      <div className="flex flex-wrap items-start gap-6">
        <div className="min-w-0 flex-[1_1_360px]">
          <AccountList accounts={accounts} selectedId={selected.id} failedIds={failedIds} onSelect={select} />
        </div>
        <div ref={detailRef} className="min-w-0 flex-[999_1_480px]">
          <AccountDetail
            key={selected.id}
            account={selected}
            balanceFailed={failedIds.has(selected.id)}
            onRetryBalance={retry}
          />
        </div>
      </div>
    </CashflowPage>
  );
};

export default AccountsTab;
