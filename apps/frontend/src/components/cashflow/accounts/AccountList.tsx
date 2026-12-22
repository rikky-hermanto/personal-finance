import type { AccountView } from '@/hooks/use-accounts';
import type { ShownBalance } from '@/lib/cashflow/accountBalance';
import { formatDay } from '@/lib/cashflow/dates';
import { formatMoney, formatRp } from '@/lib/cashflow/money';
import { sumRupiah } from '@/lib/cashflow/sum';
import { cn } from '@/lib/utils';

export interface AccountRow {
  account: AccountView;
  /** Null when it could not be loaded. */
  balance: ShownBalance | null;
}

interface AccountListProps {
  rows: AccountRow[];
  selectedId: string;
  onSelect: (id: string) => void;
}

/** A total with a balance missing would look complete, so it is not shown. */
const totalOf = (rows: AccountRow[]): string => {
  const values = rows.flatMap(({ balance }) => (balance ? [balance.value] : []));
  return values.length < rows.length ? 'Not available' : formatRp(sumRupiah(values));
};

/** Amounts in other currencies cannot be added to rupiah, so they are left out of every total. */
const isRupiah = ({ balance }: AccountRow): boolean => !balance || balance.currency === 'IDR';

export const AccountList = ({ rows, selectedId, onSelect }: AccountListProps) => {
  const groups = [
    { label: 'In your cashflow', rows: rows.filter((r) => r.account.includeInCashflow) },
    { label: 'Balance only', rows: rows.filter((r) => !r.account.includeInCashflow) },
  ].filter((group) => group.rows.length > 0);

  const foreign = rows.filter((row) => !isRupiah(row)).length;

  return (
    <>
      <p className="text-sm text-muted-foreground">
        Total balance, {rows.length} {rows.length === 1 ? 'account' : 'accounts'}
      </p>
      <p className="mt-1 whitespace-nowrap font-data text-2xl font-semibold tracking-tight text-foreground">
        {totalOf(rows.filter(isRupiah))}
      </p>
      {foreign > 0 && (
        <p className="mt-1 text-xs text-muted-foreground">
          Without {foreign} {foreign === 1 ? 'account' : 'accounts'} in another currency
        </p>
      )}
      {groups.map((group) => (
        <section key={group.label} className="mt-8" aria-label={group.label}>
          <div className="flex items-baseline justify-between gap-4 border-b border-border pb-2">
            <h3 className="text-xs font-medium text-muted-foreground">{group.label}</h3>
            <span className="pr-2 font-data text-xs text-muted-foreground">{totalOf(group.rows.filter(isRupiah))}</span>
          </div>
          <ul className="mt-2 flex flex-col gap-1">
            {group.rows.map(({ account, balance }) => {
              const selected = account.id === selectedId;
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
                      <span className={cn('block text-xs', !balance || balance.stale ? 'font-medium text-expense' : 'text-muted-foreground')}>
                        {balance
                          ? `${balance.stale ? 'Last updated' : 'Updated'} ${formatDay(balance.updatedOn)}`
                          : 'Balance didn’t load'}
                      </span>
                    </span>
                    {balance && (
                      <span className="whitespace-nowrap font-data text-sm text-foreground">{formatMoney(balance.value, balance.currency)}</span>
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
