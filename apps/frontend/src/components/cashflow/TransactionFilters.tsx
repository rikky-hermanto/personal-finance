import { Search } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';

interface Option {
  value: string;
  label: string;
}

interface FilterSelectProps {
  label: string;
  allLabel: string;
  options: Option[];
  /** Empty means no filter. */
  value: string;
  onChange: (value: string) => void;
}

const FIELD = 'h-9 border-foreground/20 bg-card text-sm text-foreground ring-offset-background focus:ring-ring';

// A Radix item cannot have an empty value, and a category could be called "all".
const ALL = '__all__';

const FilterSelect = ({ label, allLabel, options, value, onChange }: FilterSelectProps) => (
  <Select value={value || ALL} onValueChange={(next) => onChange(next === ALL ? '' : next)}>
    <SelectTrigger aria-label={label} className={cn(FIELD, 'w-auto max-w-56 gap-2 px-3', value && 'border-foreground/50 font-medium')}>
      <SelectValue />
    </SelectTrigger>
    <SelectContent className="border-border bg-popover text-popover-foreground">
      {[{ value: ALL, label: allLabel }, ...options].map((option) => (
        <SelectItem key={option.value} value={option.value} className="focus:bg-foreground/5 focus:text-foreground">
          {option.label}
        </SelectItem>
      ))}
    </SelectContent>
  </Select>
);

export interface TransactionFilterValues {
  search: string;
  account: string;
  category: string;
  type: string;
}

interface TransactionFiltersProps {
  values: TransactionFilterValues;
  onChange: (changes: Partial<TransactionFilterValues>) => void;
  accounts: Option[];
  accountsFailed: boolean;
  categories: string[];
  types: string[];
}

const toOptions = (names: string[]): Option[] => names.map((name) => ({ value: name, label: name }));

export const TransactionFilters = ({ values, onChange, accounts, accountsFailed, categories, types }: TransactionFiltersProps) => (
  <>
    <div className="relative min-w-52 max-w-[400px] flex-1">
      <Search aria-hidden="true" className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" strokeWidth={1.5} />
      <Input
        type="search"
        aria-label="Search descriptions"
        placeholder="Search descriptions"
        value={values.search}
        onChange={(event) => onChange({ search: event.target.value })}
        className={cn(FIELD, 'pl-9 placeholder:text-muted-foreground focus-visible:ring-ring md:text-sm')}
      />
    </div>
    <FilterSelect
      label="Account"
      allLabel={accountsFailed ? 'Accounts did not load' : 'All accounts'}
      options={accounts}
      value={values.account}
      onChange={(account) => onChange({ account })}
    />
    <FilterSelect
      label="Category"
      allLabel="All categories"
      options={toOptions(categories)}
      value={values.category}
      onChange={(category) => onChange({ category })}
    />
    <FilterSelect label="Type" allLabel="All types" options={toOptions(types)} value={values.type} onChange={(type) => onChange({ type })} />
  </>
);
