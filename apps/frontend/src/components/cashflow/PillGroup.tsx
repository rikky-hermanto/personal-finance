import { cn } from '@/lib/utils';

interface PillOption<T extends string | number> {
  value: T;
  label: string;
  disabled?: boolean;
}

interface PillGroupProps<T extends string | number> {
  label: string;
  options: ReadonlyArray<PillOption<T>>;
  value: T;
  onChange: (value: T) => void;
}

/** A small one-of-many switch, such as the period buttons. */
export const PillGroup = <T extends string | number>({ label, options, value, onChange }: PillGroupProps<T>) => (
  <div className="flex flex-wrap items-center" role="group" aria-label={label}>
    {options.map((option) => (
      <button
        key={option.value}
        type="button"
        disabled={option.disabled}
        aria-pressed={option.value === value}
        onClick={() => onChange(option.value)}
        className={cn(
          'h-8 whitespace-nowrap rounded-md px-3 text-xs font-medium transition-colors disabled:opacity-40',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          option.value === value ? 'bg-secondary text-foreground' : 'text-muted-foreground hover:bg-foreground/5 hover:text-foreground',
        )}
      >
        {option.label}
      </button>
    ))}
  </div>
);
