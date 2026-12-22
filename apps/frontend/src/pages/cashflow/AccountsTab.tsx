import { useRef, useState } from 'react';
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { getAccountBalances } from '@/api/accountsApi';
import { getValuations } from '@/api/assetsApi';
import { AccountDetail } from '@/components/cashflow/accounts/AccountDetail';
import { AccountList, type AccountRow } from '@/components/cashflow/accounts/AccountList';
import { ArrowLink } from '@/components/cashflow/accounts/ArrowLink';
import { CashflowPage } from '@/components/cashflow/CashflowPage';
import { LoadProblem } from '@/components/cashflow/LoadProblem';
import { Skeleton } from '@/components/ui/skeleton';
import { invalidateAccountQueries, useAccounts } from '@/hooks/use-accounts';
import { shownBalance } from '@/lib/cashflow/accountBalance';

// Scroll to the details only when they start below this share of the window (narrow layout).
const DETAIL_OUT_OF_VIEW = 0.6;

const AccountsTab = () => {
  const queryClient = useQueryClient();
  const { accounts: all, isLoading, valuationsLoading, error } = useAccounts();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const detailRef = useRef<HTMLDivElement>(null);

  // Same key as the balance on Overview, so both show the same answer.
  const ledger = useQuery({ queryKey: ['account-balances'], queryFn: getAccountBalances });

  // useAccounts falls back to the opening balance when a balance fails to load. Watching the same
  // cached queries lets this page say so instead of showing an old number as today's.
  const recordedQueries = useQueries({
    queries: all.map((a) => ({
      queryKey: ['account-valuations', a.id],
      queryFn: () => getValuations('account', a.id),
    })),
  });
  const recordedFailedIds = new Set(all.filter((a, i) => !a.latestValuation && recordedQueries[i]?.isError).map((a) => a.id));

  const retry = () => invalidateAccountQueries(queryClient);

  if (error) {
    return (
      <CashflowPage title="Bank Accounts">
        <LoadProblem message="Your accounts didn’t load." onRetry={retry} />
      </CashflowPage>
    );
  }

  if (isLoading || valuationsLoading || ledger.isLoading) {
    return (
      <CashflowPage title="Bank Accounts">
        <div className="flex flex-wrap items-start gap-6" role="status" aria-label="Loading accounts">
          <Skeleton className="bg-secondary h-96 flex-[1_1_360px] rounded-lg" />
          <Skeleton className="bg-secondary h-[640px] flex-[999_1_480px] rounded-lg" />
        </div>
      </CashflowPage>
    );
  }

  const rows: AccountRow[] = all
    .filter((a) => a.isActive)
    .map((account) => ({
      account,
      balance: shownBalance(account, ledger.data?.find((b) => b.accountId === account.id), recordedFailedIds.has(account.id)),
    }))
    .sort((a, b) => (b.balance?.value ?? -Infinity) - (a.balance?.value ?? -Infinity) || 0);
  const selected = rows.find((r) => r.account.id === selectedId) ?? rows.find((r) => r.account.includeInCashflow) ?? rows[0];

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
          <AccountList rows={rows} selectedId={selected.account.id} onSelect={select} />
        </div>
        <div ref={detailRef} className="min-w-0 flex-[999_1_480px]">
          <AccountDetail
            key={selected.account.id}
            account={selected.account}
            balance={selected.balance}
            recordedFailed={recordedFailedIds.has(selected.account.id)}
            onRetryBalance={retry}
          />
        </div>
      </div>
    </CashflowPage>
  );
};

export default AccountsTab;
