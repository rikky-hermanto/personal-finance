import { useEffect, useRef } from 'react';
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocation } from 'react-router-dom';
import { getAccountBalances, getAccounts, getInstitutions } from '@/api/accountsApi';
import { getValuations } from '@/api/assetsApi';
import { getBuckets } from '@/api/bucketsApi';
import type { AccountView } from '@/hooks/use-accounts';
import { todayIso } from '@/lib/accounts';
import { accountsToCheck, staleAccounts, upcomingBills } from '@/lib/cashflow/upNext';

// The panel is on every page, so it reuses what other pages loaded and asks again only after this long.
const STALE_TIME = 5 * 60_000;

// Pages where transactions are added, changed or deleted without refreshing these queries.
const TRANSACTION_EDITORS = ['/cashflow/upload', '/cashflow/transactions', '/settings/data'];

/** Everything the Up next panel shows. Query keys are the ones the Accounts and Cashflow pages use. */
export const useUpNext = () => {
  const queryClient = useQueryClient();
  const { pathname } = useLocation();
  const previousPath = useRef(pathname);
  const now = new Date();

  useEffect(() => {
    const left = previousPath.current;
    previousPath.current = pathname;
    if (left === pathname || !TRANSACTION_EDITORS.includes(left)) return;
    queryClient.invalidateQueries({ queryKey: ['account-balances'] });
    queryClient.invalidateQueries({ queryKey: ['buckets'] });
  }, [pathname, queryClient]);

  const accounts = useQuery({ queryKey: ['accounts'], queryFn: getAccounts, staleTime: STALE_TIME });
  const balances = useQuery({ queryKey: ['account-balances'], queryFn: getAccountBalances, staleTime: STALE_TIME });
  const buckets = useQuery({ queryKey: ['buckets'], queryFn: getBuckets, staleTime: STALE_TIME });

  // GET /api/accounts has no recorded balance, so it is read per account, but only where it can matter.
  const candidates = accounts.data && balances.data ? accountsToCheck(accounts.data, balances.data, now) : [];
  const valuations = useQueries({
    queries: candidates.map((account) => ({
      queryKey: ['account-valuations', account.id],
      queryFn: () => getValuations('account', account.id),
      staleTime: STALE_TIME,
    })),
  });

  // An account whose history did not load is left out: its age is unknown, not old.
  const known: AccountView[] = candidates.flatMap((account, i) => {
    const history = valuations[i]?.data;
    return history ? [{ ...account, latestValuation: account.latestValuation ?? history[0] }] : [];
  });
  const stale = staleAccounts(known, balances.data ?? [], now);

  // Only the balance check-in needs the bank's name and logo.
  const institutions = useQuery({
    queryKey: ['institutions'],
    queryFn: getInstitutions,
    staleTime: STALE_TIME,
    enabled: stale.byHand.length > 0,
  });
  const byHand = stale.byHand.map((entry) => ({
    ...entry,
    account: { ...entry.account, institution: institutions.data?.find((i) => i.id === entry.account.institutionId) },
  }));

  const accountQueries = [accounts, balances, ...valuations];
  const failed = accountQueries.filter((query) => query.isError && !query.data);
  return {
    byHand,
    byStatement: stale.byStatement,
    bills: upcomingBills(buckets.data?.items ?? [], todayIso(now)),
    isLoading: buckets.isLoading || accountQueries.some((query) => query.isLoading),
    accountsFailed: failed.length > 0,
    billsFailed: buckets.isError && !buckets.data,
    retry: () => {
      failed.forEach((query) => void query.refetch());
      if (buckets.isError) void buckets.refetch();
    },
  };
};
