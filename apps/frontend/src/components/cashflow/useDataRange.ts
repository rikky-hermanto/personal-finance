import { useQuery } from '@tanstack/react-query';
import { getTransactionPage } from '@/api/transactionsApi';

/** The dates the data runs between. The keys sit under 'transactions' so an upload or an edit refreshes them. */
export const useDataRange = ({ needFirstDay = false } = {}) => {
  const last = useQuery({
    queryKey: ['transactions', 'last-day'],
    queryFn: () => getTransactionPage({ pageSize: 1, sortOrder: 'desc' }),
  });
  const first = useQuery({
    queryKey: ['transactions', 'first-day'],
    queryFn: () => getTransactionPage({ pageSize: 1, sortOrder: 'asc' }),
    enabled: needFirstDay,
  });
  return {
    lastDay: last.data?.items[0]?.date,
    firstDay: first.data?.items[0]?.date,
    isLoading: last.isLoading || first.isLoading,
    isError: last.isError || (needFirstDay && first.isError),
    refetch: () => {
      void last.refetch();
      if (needFirstDay) void first.refetch();
    },
  };
};
