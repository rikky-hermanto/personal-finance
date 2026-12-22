import type { AccountView } from '@/hooks/use-accounts';
import { accountUpdatedAt, accountValue, isStale } from '@/lib/accounts';
import { localDay } from '@/lib/cashflow/accountActivity';
import { formatDay } from '@/lib/cashflow/dates';
import { formatRp } from '@/lib/cashflow/money';
import { sumRupiah } from '@/lib/cashflow/sum';
import { cn } from '@/lib/utils';

interface AccountListProps {
  accounts: AccountView[];
  selectedId: string;
  /** Accounts whose balance could not be loaded. */
  failedIds: ReadonlySet<string>;
  onSelect: (id: string) => void;
}

const totalOf = (accounts: AccountView[], failedIds: ReadonlySet<string>): string =>
  accounts.some((a) => failedIds.has(a.id)) ? 'Not available' : formatRp(sumRupiah(accounts.map(accountValue)));

export const AccountList = ({ accounts, selectedId, failedIds, onSelect }: AccountListProps) => {
  const groups = [
    { label: 'In your cashflow', accounts: accounts.filter((a) => a.includeInCashflow) },
    { label: 'Balance only', accounts: accounts.filter((a) => !a.includeInCashflow) },
  ].filter((group) => group.accounts.length > 0);

  return (
    <>
      <p className="text-sm text-muted-foreground">
        Total balance, {accounts.length} {accounts.length === 1 ? 'account' : 'accounts'}
      </p>
      <p className="mt-1 whitespace-nowrap font-data text-2xl font-semibold tracking-tight text-foreground">
        {totalOf(accounts, failedIds)}
      </p>
      {groups.map((group) => (
        <section key={group.label} className="mt-8" aria-label={group.label}>
          <div className="flex items-baseline justify-between gap-4 border-b border-border pb-2">
            <h3 className="text-xs font-medium text-muted-foreground">{group.label}</h3>
            <span className="pr-2 font-data text-xs text-muted-foreground">{totalOf(group.accounts, failedIds)}</span>
          </div>
          <ul className="mt-2 flex flex-col gap-1">
            {group.accounts.map((account) => {
              const selected = account.id === selectedId;
              const failed = failedIds.has(account.id);
              const stale = !failed && isStale(account);
              return (
                <li key={account.id}>
                  <button
                    type="button"
                    aria-pressed={selected}
                    onClick={() => onSelect(account.id)}
                    className={cn(
                      'flex w-full items-center gap-3 rounded-lg p-2 text-left transition-colors',
                      'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      selected ? 'bg-secondary' : 'hover:bg-foreground/5',
                    )}
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        'flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg text-xs font-semibold text-foreground',
                        selected ? 'bg-card' : 'bg-secondary/70',
                      )}
                    >
                      {account.name.charAt(0).toUpperCase()}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm text-foreground">{account.name}</span>
                      <span className={cn('block text-xs', stale || failed ? 'font-medium text-expense' : 'text-muted-foreground')}>
                        {failed
                          ? 'Balance didn’t load'
                          : `${stale ? 'Last updated' : 'Updated'} ${formatDay(localDay(accountUpdatedAt(account)))}`}
                      </span>
                    </span>
                    {!failed && (
                      <span className="whitespace-nowrap font-data text-sm text-foreground">{formatRp(accountValue(account))}</span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </>
  );
};
