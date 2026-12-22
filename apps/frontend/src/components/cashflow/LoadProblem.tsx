import { cn } from '@/lib/utils';

interface LoadProblemProps {
  message: string;
  onRetry: () => void;
  className?: string;
}

/** A failed request says so and offers another try; it never looks like a zero. */
export const LoadProblem = ({ message, onRetry, className }: LoadProblemProps) => (
  <p role="alert" className={cn('text-sm text-expense', className)}>
    {message}{' '}
    <button
      type="button"
      onClick={onRetry}
      className="rounded-md font-medium text-foreground underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      Try again
    </button>
  </p>
);
