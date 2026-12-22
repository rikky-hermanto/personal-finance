import { Button } from '@/components/ui/button';

interface LoadErrorProps {
  /** What is missing, as in "Could not load {what}." */
  what: string;
  onRetry: () => void;
}

export const LoadError = ({ what, onRetry }: LoadErrorProps) => (
  <div role="alert" className="flex flex-wrap items-center gap-x-4 gap-y-2">
    <p className="text-sm text-expense">Could not load {what}.</p>
    <Button variant="outline" size="sm" className="h-8 text-xs" onClick={onRetry}>
      Try again
    </Button>
  </div>
);
