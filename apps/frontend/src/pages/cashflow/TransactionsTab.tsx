import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, FileDown, MoreHorizontal, Trash2, Upload } from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { getAccounts } from '@/api/accountsApi';
import { exportTransactionsCsv, getCashflowStatement, getTransactionPage, type TransactionQuery } from '@/api/transactionsApi';
import { CashflowPage } from '@/components/cashflow/CashflowPage';
import { DeleteAllTransactionsDialog } from '@/components/cashflow/DeleteAllTransactionsDialog';
import { TransactionFilters, type TransactionFilterValues } from '@/components/cashflow/TransactionFilters';
import { TransactionList } from '@/components/cashflow/TransactionList';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/hooks/use-toast';
import { useRealtimeTransactions } from '@/hooks/useRealtimeTransactions';
import { formatDay } from '@/lib/cashflow/dates';
import {
  filterOptions, IMPORTED_TYPES, isWholeList, nextTransactionPage, statementCategories, transactionCount,
  TRANSACTIONS_PAGE_SIZE, uniqueRows,
} from '@/lib/cashflow/transactions';

const SEARCH_DELAY_MS = 300;
// An import inserts many rows at once; announce them together.
const NEW_ROWS_DELAY_MS = 1000;
const OPTIONS_STALE_MS = 5 * 60_000;
const ALL_TIME = -1;

const fetchPage = async (query: TransactionQuery) => {
  const page = await getTransactionPage(query);
  // The API reports -1, with no rows, when it could not count them. That is a failure, not an empty list.
  if (page.total < 0) throw new Error('Transactions could not be counted');
  return page;
};

/** Refreshes the page when transactions arrive from another tab or device. */
const useNewTransactions = () => {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const pendingCount = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const onInsert = useCallback(() => {
    pendingCount.current += 1;
    if (timer.current) return;
    timer.current = setTimeout(() => {
      toast({ title: 'New transactions', description: `${transactionCount(pendingCount.current, true)} added` });
      void queryClient.invalidateQueries();
      pendingCount.current = 0;
      timer.current = null;
    }, NEW_ROWS_DELAY_MS);
  }, [queryClient, toast]);

  useRealtimeTransactions(onInsert);
};

const useDebounced = (value: string, delay: number): string => {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(id);
  }, [value, delay]);
  return debounced;
};

const TransactionsTab = () => {
  useNewTransactions();
  const navigate = useNavigate();
  const { toast } = useToast();
  const [deleteOpen, setDeleteOpen] = useState(false);

  // Other tabs link here with these two set, so the URL is where they live.
  const [params, setParams] = useSearchParams();
  const account = params.get('account') ?? '';
  const category = params.get('category') ?? '';
  const [search, setSearch] = useState('');
  const [type, setType] = useState('');
  const [newestFirst, setNewestFirst] = useState(true);
  const debouncedSearch = useDebounced(search.trim(), SEARCH_DELAY_MS);
  // Clearing applies at once; only typing waits.
  const appliedSearch = search.trim() === '' ? '' : debouncedSearch;
  const isFiltered = Boolean(account || category || type || appliedSearch);

  const changeFilters = (changes: Partial<TransactionFilterValues>) => {
    if (changes.search !== undefined) setSearch(changes.search);
    if (changes.type !== undefined) setType(changes.type);
    if (changes.account === undefined && changes.category === undefined) return;
    setParams((current) => {
      const next = new URLSearchParams(current);
      for (const key of ['account', 'category'] as const) {
        if (changes[key] === undefined) continue;
        if (changes[key]) next.set(key, changes[key]);
        else next.delete(key);
      }
      return next;
    }, { replace: true });
  };
  const clearFilters = () => changeFilters({ search: '', account: '', category: '', type: '' });

  const query: TransactionQuery = {
    accountId: account || undefined,
    category: category || undefined,
    type: type || undefined,
    search: appliedSearch || undefined,
    sortOrder: newestFirst ? 'desc' : 'asc',
  };
  const list = useInfiniteQuery({
    queryKey: ['transactions', 'list', query],
    queryFn: ({ pageParam }) => fetchPage({ ...query, page: pageParam, pageSize: TRANSACTIONS_PAGE_SIZE }),
    initialPageParam: 1,
    getNextPageParam: nextTransactionPage,
  });
  const { fetchNextPage, hasNextPage, isFetching, isFetchNextPageError } = list;
  const pages = useMemo(() => list.data?.pages ?? [], [list.data]);
  const rows = useMemo(() => uniqueRows(pages), [pages]);
  const isWhole = isWholeList(pages);
  // Different totals mean rows were added or removed between two pages, so a day could be missing some.
  const isConsistent = pages.every((page) => page.total === pages[0].total);
  const total = pages[pages.length - 1]?.total ?? 0;

  // The list starts at one end of the history; this reads the date at the other end.
  const otherEnd = useQuery({
    queryKey: ['transactions', 'other-end', query.sortOrder],
    queryFn: () => fetchPage({ pageSize: 1, sortOrder: newestFirst ? 'asc' : 'desc' }),
    enabled: !isFiltered && rows.length > 0,
  });
  const ends = [rows[0]?.date, otherEnd.data?.items[0]?.date];
  const [oldest, newest] = newestFirst ? [ends[1], ends[0]] : ends;

  const accounts = useQuery({ queryKey: ['accounts'], queryFn: getAccounts });
  const accountOptions = (accounts.data ?? []).map(({ id, name }) => ({ value: id, label: name }));
  if (account && !accountOptions.some((option) => option.value === account)) {
    const label = accounts.isPending ? 'Loading…' : accounts.isError ? 'Name did not load' : 'Unknown account';
    accountOptions.push({ value: account, label });
  }

  // No endpoint lists the categories in use, but a statement of the whole history names every one of them.
  const usedCategories = useQuery({
    queryKey: ['transactions', 'categories'],
    queryFn: async () => statementCategories(await getCashflowStatement(ALL_TIME)),
    staleTime: OPTIONS_STALE_MS,
  });
  const categoryOptions = filterOptions(...(usedCategories.data ?? []), ...rows.map((row) => row.category), category);

  // Types outside the importer's own are only known once a row shows them; keep them after filtering.
  const [seenTypes, setSeenTypes] = useState<string[]>([]);
  useEffect(() => {
    setSeenTypes((seen) => {
      const next = filterOptions(...seen, ...rows.map((row) => row.type));
      return next.length === seen.length ? seen : next;
    });
  }, [rows]);
  const typeOptions = [...IMPORTED_TYPES, ...seenTypes.filter((name) => !IMPORTED_TYPES.some((known) => known === name))];

  const sentinel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = sentinel.current;
    if (!element || !hasNextPage || isFetching || isFetchNextPageError) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) void fetchNextPage();
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [fetchNextPage, hasNextPage, isFetching, isFetchNextPageError]);

  const exportAll = () => {
    exportTransactionsCsv().catch(() => toast({
      title: 'Export failed',
      description: 'Please try again after checking your session.',
      variant: 'destructive',
    }));
  };

  const SortIcon = newestFirst ? ArrowDown : ArrowUp;
  const countText = isWhole ? transactionCount(rows.length, true) : transactionCount(total);

  return (
    <CashflowPage title="Transactions">
      <div className="flex flex-wrap items-center gap-2">
        <TransactionFilters
          values={{ search, account, category, type }}
          onChange={changeFilters}
          accounts={accountOptions}
          accountsFailed={accounts.isError}
          categories={categoryOptions}
          types={typeOptions}
        />
        <div className="ml-auto flex items-center gap-2">
          <Button size="sm" className="h-9" onClick={() => navigate('/cashflow/upload')}>
            <Upload className="mr-2 h-4 w-4" />
            Upload statement
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="sm" className="h-9 w-9 p-0" aria-label="More actions">
                <MoreHorizontal className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuItem className="gap-2" onSelect={exportAll}>
                <FileDown className="h-4 w-4" />
                Export all as CSV
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                className="gap-2 text-expense focus:bg-destructive/10 focus:text-expense"
                onSelect={() => setDeleteOpen(true)}
              >
                <Trash2 className="h-4 w-4" />
                Delete all transactions…
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      <div className="mt-6 flex min-h-8 flex-wrap items-center justify-between gap-x-6 gap-y-2 text-sm text-muted-foreground">
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
          <p aria-live="polite">
            {list.isSuccess && (
              <>
                <span className="inline-block font-medium text-foreground first-letter:uppercase">{countText}</span>
                {!isFiltered && oldest && newest && `, ${formatDay(oldest)} to ${formatDay(newest)}`}
              </>
            )}
          </p>
          {isFiltered && (
            <button
              type="button"
              onClick={clearFilters}
              className="rounded-md font-medium text-foreground underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Clear filters
            </button>
          )}
        </div>
        <Button
          variant="ghost"
          size="sm"
          className="-mr-2 h-8 gap-2 px-2 font-normal"
          onClick={() => setNewestFirst((current) => !current)}
        >
          <SortIcon className="h-3.5 w-3.5" />
          {newestFirst ? 'Newest first' : 'Oldest first'}
        </Button>
      </div>

      {list.isPending && (
        <div role="status" className="mt-8 space-y-4">
          <span className="sr-only">Loading transactions…</span>
          {Array.from({ length: 8 }, (_, index) => <Skeleton key={index} className="h-8 w-full bg-secondary" />)}
        </div>
      )}

      {list.isError && rows.length === 0 && (
        <div role="alert" className="mt-12 max-w-md">
          <h3 className="font-semibold">Transactions did not load</h3>
          <p className="mt-2 text-sm text-muted-foreground">Check the connection and try again.</p>
          <Button variant="outline" size="sm" className="mt-4 h-9" onClick={() => void list.refetch()}>Try again</Button>
        </div>
      )}

      {list.isSuccess && rows.length === 0 && (
        <div className="mt-12 max-w-md">
          <h3 className="font-semibold">{isFiltered ? 'No transactions match' : 'No transactions yet'}</h3>
          <p className="mt-2 text-sm text-muted-foreground">
            {isFiltered
              ? 'Try a shorter search, or clear the filters to see everything.'
              : 'Upload a bank statement and its transactions will appear here.'}
          </p>
          <Button
            variant="outline"
            size="sm"
            className="mt-4 h-9"
            onClick={isFiltered ? clearFilters : () => navigate('/cashflow/upload')}
          >
            {isFiltered ? 'Clear filters' : 'Upload statement'}
          </Button>
        </div>
      )}

      {rows.length > 0 && (
        <div className="relative mt-2">
          <TransactionList
            rows={rows}
            showAccount={!account}
            showDayNet={!isFiltered && isConsistent}
            lastDayComplete={isWhole}
          />
          {/* Reaches up into the list so the next page loads before the end is in view. */}
          <div ref={sentinel} aria-hidden="true" className="pointer-events-none absolute bottom-0 h-[600px] max-h-full w-px" />
          {hasNextPage && !isFetchNextPageError && <p className="py-6 text-sm text-muted-foreground">Loading more…</p>}
          {list.isError && (
            <div role="alert" className="flex flex-wrap items-center gap-4 py-6 text-sm text-foreground">
              {isFetchNextPageError ? 'More transactions did not load.' : 'This list could not be refreshed and may be out of date.'}
              <Button
                variant="outline"
                size="sm"
                onClick={() => void (isFetchNextPageError ? fetchNextPage() : list.refetch())}
              >
                Try again
              </Button>
            </div>
          )}
          {!hasNextPage && !isWhole && (
            <p className="py-6 text-sm text-muted-foreground">
              There may be more transactions than this list can reach. Filter by account or category to find them.
            </p>
          )}
        </div>
      )}

      <DeleteAllTransactionsDialog open={deleteOpen} onOpenChange={setDeleteOpen} />
    </CashflowPage>
  );
};

export default TransactionsTab;
