import { useQuery } from '@tanstack/react-query';
import { getTransactionPage } from '@/api/transactionsApi';

/** The largest page the API returns (PERF-02). */
const PAGE_SIZE = 200;

/** One page of the newest expenses, shared by the largest payments and the details under each insight. */
export const useLatestExpenses = () =>
  useQuery({
    queryKey: ['transactions', 'latest-expenses'],
    queryFn: () => getTransactionPage({ type: 'Expense', pageSize: PAGE_SIZE, sortOrder: 'desc' }),
  });
