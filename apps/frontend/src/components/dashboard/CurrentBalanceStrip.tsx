import { useQuery } from '@tanstack/react-query';
import { ChevronDown } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Skeleton } from '@/components/ui/skeleton';
import { getAccountBalances, type AccountBalance } from '@/api/accountsApi';
import { formatDay } from '@/lib/cashflow/dates';
import { formatRp } from '@/lib/cashflow/money';
import { cn } from '@/lib/utils';

/** Another currency keeps its own code: it must not read as rupiah. */
const formatBalance = ({ currency, currentBalance }: AccountBalance): string =>
  currency === 'IDR'
    ? formatRp(currentBalance)
    : `${currency}\u00a0${new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 }).format(currentBalance)}`;

const CurrentBalanceStrip = () => {
  const { data, isLoading, isError } = useQuery({
    queryKey: ['account-balances'],
    queryFn: getAccountBalances,
    staleTime: 60_000,
  });

  if (isLoading) return <Skeleton className="h-6 w-48" />;
  if (isError || !data) return <p className="text-sm text-expense">Balance unavailable</p>;
  if (data.length === 0) return <p className="text-sm text-muted-foreground">No accounts yet</p>;

  const total = data.reduce((sum, a) => sum + a.currentBalance, 0);

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="flex items-baseline gap-2 whitespace-nowrap rounded-md text-left hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="text-sm text-muted-foreground">Balance</span>
          <span className="font-mono text-base font-semibold tabular-nums text-foreground">{formatRp(total)}</span>
          <ChevronDown className="h-3.5 w-3.5 self-center text-muted-foreground" aria-hidden="true" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" aria-label="Balance by account" className="w-80 p-4">
        <ul className="flex flex-col gap-4">
          {data.map((a) => (
            <li key={a.accountId} className="flex items-baseline justify-between gap-4">
              <div className="min-w-0">
                <p className="truncate text-sm text-foreground">{a.accountName}</p>
                <p className="text-xs text-muted-foreground">as of {formatDay(a.asOf)}</p>
              </div>
              <span className={cn('whitespace-nowrap font-mono text-sm tabular-nums', a.currentBalance < 0 ? 'text-expense' : 'text-foreground')}>
                {formatBalance(a)}
              </span>
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  );
};

export default CurrentBalanceStrip;
