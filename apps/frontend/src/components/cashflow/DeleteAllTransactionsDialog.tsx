import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getTransactionPage, resetAllTransactions } from '@/api/transactionsApi';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useToast } from '@/hooks/use-toast';
import { transactionCount } from '@/lib/cashflow/transactions';

const CONFIRM_PHRASE = 'delete all';

interface DeleteAllTransactionsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export const DeleteAllTransactionsDialog = ({ open, onOpenChange }: DeleteAllTransactionsDialogProps) => {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [phrase, setPhrase] = useState('');

  const { data: countData } = useQuery({
    queryKey: ['transactions-count'],
    queryFn: () => getTransactionPage({ pageSize: 1 }),
    enabled: open,
  });
  const total = countData?.total ?? 0;

  const handleOpenChange = (next: boolean) => {
    if (!next) setPhrase('');
    onOpenChange(next);
  };

  const { mutate: deleteAll, isPending } = useMutation({
    mutationFn: resetAllTransactions,
    onSuccess: ({ deleted }) => {
      // Balances, budgets, scores and insights are all built from transactions, so nothing cached is safe to keep.
      void queryClient.invalidateQueries();
      handleOpenChange(false);
      toast({
        title: 'Transactions deleted',
        description: `${transactionCount(deleted, true)} ${deleted === 1 ? 'was' : 'were'} permanently deleted.`,
      });
    },
    onError: () => {
      toast({
        title: 'Something went wrong',
        description: 'The transactions could not be deleted. Please try again.',
        variant: 'destructive',
      });
    },
  });

  return (
    <AlertDialog open={open} onOpenChange={handleOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete all transactions?</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="space-y-3">
              <p>
                This will permanently delete{' '}
                <span className="font-semibold text-foreground">{total > 0 ? transactionCount(total) : 'all transactions'}</span>
                . Your category rules will not be affected.{' '}
                <span className="font-medium text-foreground">This cannot be undone.</span>
              </p>
              <label className="block space-y-1.5 text-xs text-muted-foreground">
                <span className="block">
                  Type <span className="font-medium text-foreground">{CONFIRM_PHRASE}</span> to confirm:
                </span>
                <Input
                  value={phrase}
                  onChange={(event) => setPhrase(event.target.value)}
                  placeholder={CONFIRM_PHRASE}
                  autoComplete="off"
                  spellCheck={false}
                />
              </label>
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={isPending}>Cancel</AlertDialogCancel>
          <Button
            variant="destructive"
            disabled={phrase.trim().toLowerCase() !== CONFIRM_PHRASE || isPending}
            onClick={() => deleteAll()}
          >
            {isPending ? 'Deleting…' : 'I understand, delete everything'}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
};
