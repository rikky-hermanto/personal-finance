import { useState, useMemo, useLayoutEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Transaction } from '@/types/Transaction';
import { Edit2, Check, Send, Hash, TrendingUp, TrendingDown, Wallet, ChevronsUpDown, Loader2, Sparkles, AlertTriangle } from 'lucide-react';
import { cn } from '@/lib/utils';
import { formatCurrency } from '@/lib/format';
import { findRowProblems, splitZeroAmountRows, summarizeImport } from '@/lib/importPreview/importPreview';
import { formatAmountInput, parseAmountInput } from '@/lib/importPreview/amountInput';
import { formatStatementDate as formatDate, toDateInput, withDay } from '@/lib/importPreview/statementDate';
import * as transactionsApi from '@/api/transactionsApi';
import DataTable, { DataTableColumn } from '@/components/DataTable';
import { Checkbox } from '@/components/ui/checkbox';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Command, CommandInput, CommandList, CommandItem, CommandEmpty } from '@/components/ui/command';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { extractKeyword } from '@/utils/keywordExtractor';

interface TransactionPreviewProps {
  transactions: Transaction[];
  onConfirm: (result: transactionsApi.CashflowImportResult) => void;
  onBack: () => void;
  fileHash?: string | null;
  fileName?: string | null;
  /** Rows that look like transactions but could not be read, so they are not in the list. */
  unreadRows?: number;
}

const CORE_CATEGORIES = [
  'Food & Dining',
  'Transportation',
  'Shopping',
  'Entertainment',
  'Bills & Utilities',
  'Healthcare',
  'Travel',
  'Education',
  'Groceries',
  'Gas & Fuel',
  'Income',
  'Transfer',
  'Investment',
  'Insurance',
  'Other'
];

/**
 * Auto-scaling text component to prevent overflow in cards
 */
const AutoScalingText = ({ children, className }: { children: React.ReactNode; className?: string }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLSpanElement>(null);
  const [fontSize, setFontSize] = useState<number>(24); // Start at 24px (text-2xl)

  useLayoutEffect(() => {
    const container = containerRef.current;
    const text = textRef.current;
    if (!container || !text) return;

    let currentSize = 24;
    text.style.fontSize = `${currentSize}px`;

    // Scale down if text is wider than container
    while (text.offsetWidth > container.offsetWidth && currentSize > 12) {
      currentSize -= 1;
      text.style.fontSize = `${currentSize}px`;
    }
    setFontSize(currentSize);
  }, [children]);

  return (
    <div ref={containerRef} className={cn("w-full overflow-hidden", className)}>
      <span 
        ref={textRef} 
        className="font-bold whitespace-nowrap transition-[font-size] duration-200 tabular-nums"
        style={{ fontSize: `${fontSize}px` }}
      >
        {children}
      </span>
    </div>
  );
};

interface CategoryComboboxProps {
  value: string;
  options: string[];
  onChange: (v: string) => void;
}

const CategoryCombobox = ({ value, options, onChange }: CategoryComboboxProps) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');

  const filtered = query
    ? options.filter(o => o.toLowerCase().includes(query.toLowerCase()))
    : options;
  const canCreate = query.trim() !== '' && !options.some(o => o.toLowerCase() === query.trim().toLowerCase());

  return (
    <Popover open={open} onOpenChange={(v) => { setOpen(v); if (!v) setQuery(''); }}>
      <PopoverTrigger asChild>
        <button className="flex items-center justify-between w-full text-xs bg-muted border border-border rounded px-2 py-1 text-foreground hover:bg-accent transition-colors focus:outline-none focus:ring-1 focus:ring-ring">
          <span className="truncate">{value}</span>
          <ChevronsUpDown className="w-3 h-3 ml-1 shrink-0 text-muted-foreground" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="p-0 w-44" align="start" sideOffset={4}>
        <Command shouldFilter={false}>
          <CommandInput
            placeholder="Search or create…"
            value={query}
            onValueChange={setQuery}
            className="h-7 text-xs"
          />
          <CommandList className="max-h-52">
            {filtered.map(c => (
              <CommandItem
                key={c}
                value={c}
                onSelect={() => { onChange(c); setOpen(false); setQuery(''); }}
                className={cn("text-xs cursor-pointer", c === value && "font-medium")}
              >
                {c}
              </CommandItem>
            ))}
            {canCreate && (
              <CommandItem
                value={`__create__${query}`}
                onSelect={() => { onChange(query.trim()); setOpen(false); setQuery(''); }}
                className="text-xs cursor-pointer text-muted-foreground italic"
              >
                ＋ Create "{query.trim()}"
              </CommandItem>
            )}
            {filtered.length === 0 && !canCreate && (
              <CommandEmpty className="text-xs py-3 text-center text-muted-foreground">Nothing found</CommandEmpty>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
};

/** Holds the text while the user types; formatting it on every key would eat the decimal comma. */
const AmountInput = ({ amount, className, onChange }: { amount: number; className: string; onChange: (amount: number) => void }) => {
  const [text, setText] = useState(() => formatAmountInput(amount));
  return (
    <input
      type="text"
      inputMode="decimal"
      aria-label="Amount"
      value={text}
      onChange={(e) => { setText(e.target.value); onChange(parseAmountInput(e.target.value)); }}
      className={className}
    />
  );
};

const TransactionPreview = ({ transactions, onConfirm, onBack, fileHash, fileName, unreadRows = 0 }: TransactionPreviewProps) => {
  const queryClient = useQueryClient();
  const [{ kept: initialRows, skipped: zeroAmountRows }] = useState(() => splitZeroAmountRows(transactions));
  const [editedTransactions, setEditedTransactions] = useState<Transaction[]>(initialRows);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editSnapshot, setEditSnapshot] = useState<Transaction | null>(null);
  const [editedIds, setEditedIds] = useState<Set<string>>(new Set());
  // When set, the table shows only these rows. Captured once so a row stays visible after its last
  // missing field is filled in, instead of vanishing under the user's cursor mid-edit.
  const [fixFilterIds, setFixFilterIds] = useState<Set<string> | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);
  const [applyToSimilarMap, setApplyToSimilarMap] = useState<Record<string, boolean>>({});
  const [pendingKeywords, setPendingKeywords] = useState<Record<string, string>>({});
  const [customCategories, setCustomCategories] = useState<string[]>([]);
  const [applyPopoverOpenMap, setApplyPopoverOpenMap] = useState<Record<string, boolean>>({});
  const [aiSuggestedIds, setAiSuggestedIds] = useState<Set<string>>(new Set());
  const [isAiLoading, setIsAiLoading] = useState(false);
  const [aiNotice, setAiNotice] = useState<string | null>(null);
  const lastSubmissionRef = useRef<{ payload: string; requestId: string } | null>(null);

  const startEdit = (tx: Transaction) => {
    setEditingId(tx.id);
    setEditSnapshot({ ...tx });
  };

  const confirmEdit = (tx: Transaction) => {
    setEditedIds(prev => new Set([...prev, tx.id]));
    setAiSuggestedIds(prev => { const next = new Set(prev); next.delete(tx.id); return next; });
    setEditingId(null);
    setEditSnapshot(null);
  };

  const cancelEdit = () => {
    if (editSnapshot) {
      setEditedTransactions(prev =>
        prev.map(t => t.id === editSnapshot.id ? editSnapshot : t)
      );
    }
    setEditingId(null);
    setEditSnapshot(null);
  };

  const handleBulkAiSuggest = async () => {
    const uncategorized = editedTransactions.filter(
      t => !t.isDuplicate && t.category === 'Uncategorized'
    );
    if (uncategorized.length === 0) return;

    setIsAiLoading(true);
    setAiNotice(null);

    try {
      const allCategories = [...new Set([...CORE_CATEGORIES, ...customCategories])].sort();
      const results = await transactionsApi.suggestCategoriesBulk(
        uncategorized.map(t => t.description),
        allCategories
      );

      if (results.length === 0) {
        setAiNotice('AI returned no suggestions — try editing manually.');
        return;
      }

      const resultMap = new Map(results.map(r => [r.description.toLowerCase(), r]));
      const newAiIds = new Set<string>();

      setEditedTransactions(prev => prev.map(t => {
        if (t.isDuplicate || t.category !== 'Uncategorized') return t;
        const match = resultMap.get(t.description.toLowerCase());
        if (!match) return t;
        newAiIds.add(t.id);
        return { ...t, category: match.category };
      }));

      setAiSuggestedIds(prev => new Set([...prev, ...newAiIds]));
      setAiNotice(
        newAiIds.size > 0
          ? `✦ ${newAiIds.size} ${newAiIds.size === 1 ? 'category' : 'categories'} suggested — review highlighted rows before submitting.`
          : 'AI could not determine categories for remaining rows — edit manually.'
      );
    } catch {
      setAiNotice('AI unavailable — categories unchanged. Edit manually.');
    } finally {
      setIsAiLoading(false);
    }
  };

  const handleFieldChange = <K extends keyof Transaction>(transactionId: string, field: K, value: Transaction[K]) => {
    setEditedTransactions(prev =>
      prev.map(t => t.id === transactionId ? { ...t, [field]: value } : t)
    );
  };

  const handleCategoryChange = (id: string, newCategory: string) => {
    handleFieldChange(id, 'category', newCategory);

    if (applyToSimilarMap[id]) {
      const keyword = pendingKeywords[id]?.toLowerCase();
      if (!keyword) return;
      setEditedTransactions(prev =>
        prev.map(t =>
          t.id !== id && t.description.toLowerCase().includes(keyword)
            ? { ...t, category: newCategory }
            : t
        )
      );
    }
  };

  const newTransactions = useMemo(() => editedTransactions.filter(t => !t.isDuplicate), [editedTransactions]);
  const duplicateTransactions = useMemo(() => editedTransactions.filter(t => t.isDuplicate), [editedTransactions]);

  const summary = useMemo(() => summarizeImport(newTransactions), [newTransactions]);

  // Live: recomputed on every edit, so the list below shrinks as the user fixes rows.
  const problems = useMemo(() => findRowProblems(newTransactions), [newTransactions]);
  const problemById = useMemo(() => new Map(problems.map(p => [p.tx.id, p])), [problems]);
  const rowNumberById = useMemo(() => new Map(newTransactions.map((t, i) => [t.id, i + 1])), [newTransactions]);

  const tableRows = useMemo(
    () => (fixFilterIds ? newTransactions.filter(t => fixFilterIds.has(t.id)) : newTransactions),
    [newTransactions, fixFilterIds]
  );

  const showOnlyProblemRows = () => setFixFilterIds(new Set(problems.map(p => p.tx.id)));

  const fixRow = (tx: Transaction) => {
    setFixFilterIds(prev => prev ?? new Set(problems.map(p => p.tx.id)));
    startEdit(tx);
  };

  const uncategorizedCount = useMemo(
    () => newTransactions.filter(t => t.category === 'Uncategorized').length,
    [newTransactions]
  );

  const handleSubmit = async () => {
    if (newTransactions.length === 0) {
      setApiError("No new transactions to submit.");
      return;
    }

    if (problems.length > 0) {
      showOnlyProblemRows();
      setApiError(null);
      return;
    }

    setIsSubmitting(true);
    setApiError(null);
    try {
      const payload: transactionsApi.TransactionDto[] = newTransactions.map(t => ({
        id: 0,
        date: t.date,
        description: t.description,
        remarks: "",
        flow: t.flow!,
        type: t.type.charAt(0).toUpperCase() + t.type.slice(1),
        category: t.category,
        accountName: t.bank,
        accountId: t.accountId || undefined,
        amountIdr: Math.abs(t.amount),
        currency: "IDR",
        exchangeRate: null,
        statementBalance: t.statementBalance ?? null,
        balance: 0,
        isDuplicate: false,
        categoryRuleDto: applyToSimilarMap[t.id]
          ? {
              keyword: pendingKeywords[t.id] ?? extractKeyword(t.description),
              category: t.category,
              type: t.type.charAt(0).toUpperCase() + t.type.slice(1),
              flow: t.flow || null,
            }
          : null
      }));
      const reviewedPayload = JSON.stringify({ transactions: payload, fileHash, fileName });
      const requestId = lastSubmissionRef.current?.payload === reviewedPayload
        ? lastSubmissionRef.current.requestId
        : crypto.randomUUID();
      lastSubmissionRef.current = { payload: reviewedPayload, requestId };
      const result = await transactionsApi.submitTransactions(
        payload, requestId, fileHash || undefined, fileName || undefined);
      // Balances, bills and every total depend on transactions, wherever they are shown next.
      void queryClient.invalidateQueries();
      onConfirm(result);
    } catch (error: unknown) {
      let message = "Failed to submit transactions";
      try {
        if (error instanceof transactionsApi.ApiResponseError) {
          const data = await error.response.json();
          if (data?.Message) message = message + (data.Detail ? `: ${data.Detail}` : "");
        } else if (error instanceof Error && error.message) {
          try {
            const data = JSON.parse(error.message);
            if (data?.Message) message = message + (data.Detail ? `: ${data.Detail}` : "");
          } catch {
            message = error.message;
          }
        }
      } catch { /* fallback */ }
      setApiError(message);
      console.error(error);
    } finally {
      setIsSubmitting(false);
    }
  };

  const selectCls = 'bg-muted border border-border rounded text-foreground text-xs px-1.5 py-1 focus:outline-none focus:ring-1 focus:ring-ring w-full';

  const columns: DataTableColumn<Transaction>[] = [
    { key: 'row', label: '#', className: 'w-14' },
    { key: 'date', label: 'Date', className: 'w-32' },
    { key: 'description', label: 'Description' },
    { key: 'category', label: 'Category', className: 'w-48', getValue: (tx) => tx.category },
    { key: 'amount', label: 'Amount', className: 'w-32' },
    { key: 'bank', label: 'Bank', className: 'w-32', getValue: (tx) => tx.bank },
    { key: 'actions', label: '', className: 'w-16' },
  ];

  const categoryBadge = (tx: Transaction) => (
    <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-medium bg-secondary text-secondary-foreground">
      {tx.category}
    </span>
  );

  const amountDisplay = (tx: Transaction) => (
    <div className={cn('font-mono text-xs tabular-nums text-right', tx.flow === 'CR' ? 'text-income/80' : 'text-expense/80')}>
      {(() => {
        const absVal = Math.abs(tx.amount);
        const formatted = formatCurrency(absVal).replace('Rp', '').trim();
        return tx.flow === 'CR' ? formatted : `(${formatted})`;
      })()}
    </div>
  );

  const amountInput = (tx: Transaction) => (
    <div className="flex items-center gap-1 justify-end">
      <span className="text-xs font-medium text-muted-foreground">{tx.flow === 'CR' ? '+' : '−'} Rp</span>
      <AmountInput
        amount={tx.amount}
        onChange={(val) => handleFieldChange(tx.id, 'amount', tx.flow === 'CR' ? val : -val)}
        className={cn(selectCls, "w-28 text-right")}
      />
    </div>
  );

  const renderRow = (tx: Transaction) => {
    const isEditing = editingId === tx.id;
    const isEdited = editedIds.has(tx.id);
    const problem = problemById.get(tx.id);
    const isInvalid = !!problem;
    const categoryOptions = [...new Set([...CORE_CATEGORIES, ...customCategories, tx.category])].sort();

    return (
      <tr key={tx.id} className={cn(
        "hover:bg-accent transition-colors border-l-2",
        isEditing  && "bg-accent/40 border-l-primary",
        isInvalid  && !isEditing && "border-l-destructive",
        isEdited   && !isEditing && !isInvalid && "border-l-success/60",
        aiSuggestedIds.has(tx.id) && !isEditing && !isEdited && !isInvalid && "border-l-violet-400/50",
        !isEditing && !isEdited && !isInvalid && !aiSuggestedIds.has(tx.id) && "border-l-transparent",
      )}>
        <td className="px-4 py-2 whitespace-nowrap font-mono text-[10px] text-muted-foreground/60 tabular-nums">
          {rowNumberById.get(tx.id)}
        </td>
        <td className="px-4 py-2 whitespace-nowrap">
          {isEditing
            ? <input type="date" value={toDateInput(tx.date)} onChange={(e) => handleFieldChange(tx.id, 'date', withDay(tx.date || (editSnapshot?.date ?? ''), e.target.value))} className={cn(selectCls, "w-32")} autoFocus />
            : <span className="font-mono text-xs text-muted-foreground tabular-nums">{formatDate(tx.date)}</span>}
        </td>
        <td className="px-4 py-2">
          {isEditing
            ? <input type="text" value={tx.description} onChange={(e) => handleFieldChange(tx.id, 'description', e.target.value)} className={selectCls} />
            : tx.description?.trim()
              ? <span className="text-xs text-foreground/70 max-w-xs truncate block">{tx.description}</span>
              : <span className="text-xs italic text-destructive">Description missing</span>}
        </td>
        <td className="px-4 py-2 whitespace-nowrap">
          {isEditing ? (
            <div className="flex items-center gap-1">
              <div className="flex-1 min-w-0">
                <CategoryCombobox
                  value={tx.category}
                  options={categoryOptions}
                  onChange={(cat) => {
                    if (!CORE_CATEGORIES.includes(cat) && !customCategories.includes(cat)) setCustomCategories(p => [...p, cat]);
                    handleCategoryChange(tx.id, cat);
                  }}
                />
              </div>
              <Popover open={applyPopoverOpenMap[tx.id] ?? false} onOpenChange={(v) => setApplyPopoverOpenMap(p => ({ ...p, [tx.id]: v }))}>
                <PopoverTrigger asChild>
                  <button
                    className={cn(
                      "shrink-0 px-1.5 py-1 rounded text-[10px] border transition-colors",
                      applyToSimilarMap[tx.id]
                        ? "bg-primary/10 border-primary/30 text-primary"
                        : "bg-muted border-border text-muted-foreground hover:text-foreground"
                    )}
                    title="Apply to similar"
                  >⋯</button>
                </PopoverTrigger>
                <PopoverContent className="p-3 w-56" align="start" sideOffset={4}>
                  <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wide mb-2">Apply to similar</p>
                  <div className="flex items-center gap-2 mb-2">
                    <Checkbox
                      id={`ats-${tx.id}`}
                      checked={applyToSimilarMap[tx.id] ?? false}
                      onCheckedChange={(c) => {
                        setApplyToSimilarMap(p => ({ ...p, [tx.id]: !!c }));
                        if (c) setPendingKeywords(p => ({ ...p, [tx.id]: extractKeyword(tx.description) }));
                      }}
                    />
                    <label htmlFor={`ats-${tx.id}`} className="text-xs text-foreground cursor-pointer">Apply this category to matching rows</label>
                  </div>
                  {applyToSimilarMap[tx.id] && (
                    <div>
                      <p className="text-[10px] text-muted-foreground mb-1">Match keyword</p>
                      <input
                        className="text-xs border border-border rounded px-1.5 py-1 font-mono bg-muted text-foreground w-full"
                        value={pendingKeywords[tx.id] ?? ''}
                        onChange={e => setPendingKeywords(p => ({ ...p, [tx.id]: e.target.value }))}
                        placeholder="e.g. FAST 562"
                      />
                      {!pendingKeywords[tx.id] && <p className="text-[10px] text-destructive/70 mt-1">Type a keyword to match</p>}
                    </div>
                  )}
                </PopoverContent>
              </Popover>
            </div>
          ) : (
            <span
              className={cn(
                "inline-flex items-center px-2 py-0.5 rounded text-[10px] font-medium",
                problem?.missing.includes('category')
                  ? "bg-destructive/10 text-destructive"
                  : "bg-secondary text-secondary-foreground"
              )}
              title={aiSuggestedIds.has(tx.id) ? 'Suggested by AI — tap edit to change' : undefined}
            >
              {aiSuggestedIds.has(tx.id) && (
                <span className="mr-1 text-muted-foreground/50">✦</span>
              )}
              {isAiLoading && tx.category === 'Uncategorized'
                ? <span className="animate-pulse">Uncategorized</span>
                : tx.category || 'Category missing'}
            </span>
          )}
        </td>
        <td className="px-4 py-2 whitespace-nowrap">
          {isEditing ? amountInput(tx) : amountDisplay(tx)}
        </td>
        <td className="px-4 py-2 whitespace-nowrap">
          <span className="text-xs text-muted-foreground">{tx.bank}</span>
        </td>
        <td className="px-4 py-2 whitespace-nowrap">
          {!tx.isDuplicate && (isEditing ? (
            <div className="flex items-center gap-1.5">
              <button onClick={() => confirmEdit(tx)} className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[10px] font-semibold bg-success text-white hover:bg-success/90 transition-colors">
                <Check className="w-3 h-3" strokeWidth={2.5} />Save
              </button>
              <button onClick={cancelEdit} className="text-muted-foreground hover:text-foreground transition-colors p-1 text-xs">✕</button>
            </div>
          ) : (
            <button onClick={() => startEdit(tx)} className="text-muted-foreground hover:text-foreground transition-colors p-1" title="Edit">
              <Edit2 className="w-3.5 h-3.5" strokeWidth={1.5} />
            </button>
          ))}
        </td>
      </tr>
    );
  };

  return (
    <div className="max-w-6xl mx-auto p-4 flex flex-col h-[calc(100vh-140px)]">
      {/* Header */}
      <div className="mb-3 shrink-0">
        <p className="text-xs text-muted-foreground">
          <strong className="text-foreground">{newTransactions.length}</strong> new transactions ready to import.
          {duplicateTransactions.length > 0 && <span className="ml-1 text-muted-foreground/60">{duplicateTransactions.length} duplicates skipped.</span>}
          {zeroAmountRows.length > 0 && (
            <span
              className="ml-1 text-muted-foreground/60"
              title={zeroAmountRows.map(t => `${formatDate(t.date)} · ${t.description}`).join('\n')}
            >
              {zeroAmountRows.length} zero-amount {zeroAmountRows.length === 1 ? 'row' : 'rows'} skipped (nothing to record).
            </span>
          )}
        </p>
        {unreadRows > 0 && (
          <p role="alert" className="mt-2 flex items-center gap-1.5 rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-xs text-destructive">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            {unreadRows} {unreadRows === 1 ? 'row' : 'rows'} in the file could not be read and {unreadRows === 1 ? 'is' : 'are'} not in this list. Compare it with your statement before you submit.
          </p>
        )}
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-4 gap-3 mb-4 shrink-0">
        <div className="flex items-center justify-between bg-card/40 border border-border/50 rounded-lg px-3 py-2.5">
          <div>
            <p className="text-[9px] font-semibold text-muted-foreground uppercase tracking-widest mb-0.5">Transactions</p>
            <p className="text-lg font-bold text-foreground tabular-nums">{summary.totalTransactions}</p>
          </div>
          <Hash className="w-3.5 h-3.5 text-muted-foreground/50" strokeWidth={2} />
        </div>

        <div className="flex items-center justify-between bg-card/40 border border-border/50 rounded-lg px-3 py-2.5">
          <div className="flex-1 min-w-0 pr-2">
            <p className="text-[9px] font-semibold text-income uppercase tracking-widest mb-0.5">Income</p>
            <AutoScalingText className="text-income">
              +{formatCurrency(summary.income)}
            </AutoScalingText>
          </div>
          <TrendingUp className="w-3.5 h-3.5 text-income/50 shrink-0" strokeWidth={2} />
        </div>

        <div className="flex items-center justify-between bg-card/40 border border-border/50 rounded-lg px-3 py-2.5">
          <div className="flex-1 min-w-0 pr-2">
            <p className="text-[9px] font-semibold text-expense uppercase tracking-widest mb-0.5">Expenses</p>
            <AutoScalingText className="text-expense">
              -{formatCurrency(Math.abs(summary.expenses))}
            </AutoScalingText>
          </div>
          <TrendingDown className="w-3.5 h-3.5 text-expense/50 shrink-0" strokeWidth={2} />
        </div>

        <div className="flex items-center justify-between bg-card/40 border border-border/50 rounded-lg px-3 py-2.5">
          <div className="flex-1 min-w-0 pr-2">
            <p className="text-[9px] font-semibold text-muted-foreground uppercase tracking-widest mb-0.5">Net Balance</p>
            <AutoScalingText className={cn(summary.netBalance >= 0 ? 'text-income' : 'text-expense')}>
              {summary.netBalance >= 0 ? '+' : ''}{formatCurrency(summary.netBalance)}
            </AutoScalingText>
            <p
              className="mt-0.5 text-[9px] text-muted-foreground/70 truncate"
              title="Opening balance + income + expenses + transfers. Compare this with the last running balance in your file."
            >
              incl. transfers {formatCurrency(summary.transfers)}
              {summary.openingBalance !== 0 && ` · opening ${formatCurrency(summary.openingBalance)}`}
            </p>
          </div>
          <Wallet className="w-3.5 h-3.5 text-muted-foreground/50 shrink-0" strokeWidth={2} />
        </div>
      </div>

      {/* Transactions Tables */}
      <div className="flex-1 min-h-0 mb-6 overflow-y-auto space-y-12 pr-2 custom-scrollbar">
        {/* Group 1: New Data & Actions (Frozen Header/Footer via DataTable) */}
        <div className="space-y-3 flex flex-col h-[600px] min-h-[400px]">
          <div className="flex items-center justify-between shrink-0">
            <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-success"></span>
              Ready to Save ({newTransactions.length})
            </h3>
            {uncategorizedCount > 0 && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    onClick={handleBulkAiSuggest}
                    disabled={isAiLoading}
                    className="flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] font-medium text-muted-foreground hover:text-foreground border border-border hover:border-foreground/30 transition-colors disabled:opacity-50"
                  >
                    {isAiLoading ? (
                      <><Loader2 className="w-3 h-3 animate-spin" />Suggesting…</>
                    ) : (
                      <><Sparkles className="w-3 h-3" />Suggest ({uncategorizedCount})</>
                    )}
                  </button>
                </TooltipTrigger>
                <TooltipContent side="left" className="text-xs max-w-48">
                  AI suggests categories for {uncategorizedCount} uncategorized transaction{uncategorizedCount !== 1 ? 's' : ''} — review before submitting.
                </TooltipContent>
              </Tooltip>
            )}
          </div>
          {aiNotice && (
            <div className={cn(
              "flex items-center justify-between text-[10px] px-1 py-1",
              aiNotice.startsWith('AI unavailable') || aiNotice.startsWith('AI could not')
                ? "text-destructive/70"
                : "text-muted-foreground"
            )}>
              <span>{aiNotice}</span>
              <button
                onClick={() => setAiNotice(null)}
                className="ml-2 text-muted-foreground/50 hover:text-muted-foreground"
              >×</button>
            </div>
          )}
          {(problems.length > 0 || fixFilterIds) && (
            <div
              role="alert"
              className={cn(
                "shrink-0 rounded-md border px-3 py-2 text-xs",
                problems.length > 0
                  ? "border-destructive/40 bg-destructive/5"
                  : "border-success/40 bg-success/5"
              )}
            >
              <div className="flex items-center justify-between gap-3">
                <p className={cn("flex items-center gap-1.5 font-medium", problems.length > 0 ? "text-destructive" : "text-success")}>
                  {problems.length > 0 ? (
                    <><AlertTriangle className="w-3.5 h-3.5" />{problems.length} {problems.length === 1 ? 'row needs' : 'rows need'} fixing before you can submit</>
                  ) : (
                    <><Check className="w-3.5 h-3.5" />All rows fixed — ready to submit</>
                  )}
                </p>
                {fixFilterIds ? (
                  <button onClick={() => setFixFilterIds(null)} className="text-muted-foreground hover:text-foreground underline underline-offset-2">
                    Show all {newTransactions.length} rows
                  </button>
                ) : (
                  <button onClick={showOnlyProblemRows} className="text-muted-foreground hover:text-foreground underline underline-offset-2">
                    Show only these rows
                  </button>
                )}
              </div>
              {problems.length > 0 && (
                <ul className="mt-1.5 max-h-24 overflow-y-auto divide-y divide-destructive/10">
                  {problems.map(p => (
                    <li key={p.tx.id} className="flex items-center gap-3 py-1">
                      <span className="font-mono tabular-nums text-muted-foreground w-14 shrink-0">Row {p.rowNumber}</span>
                      <span className="font-mono tabular-nums text-muted-foreground w-24 shrink-0">{p.tx.date ? formatDate(p.tx.date) : '—'}</span>
                      <span className="truncate flex-1 text-foreground/80">{p.tx.description?.trim() || '(no description)'}</span>
                      <span className="text-destructive shrink-0">missing {p.missing.join(', ')}</span>
                      <button
                        onClick={() => fixRow(p.tx)}
                        className="shrink-0 px-2 py-0.5 rounded border border-border bg-muted text-foreground hover:bg-accent transition-colors"
                      >
                        Fix
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          <div className="flex-1 min-h-0">
            <DataTable
              columns={columns}
              rows={tableRows}
              height="100%"
              emptyMessage="No new transactions found."
              renderRow={renderRow}
              footer={(
                <div className="flex flex-col items-center gap-2 py-1">
                  {apiError && (
                    <p className="text-xs text-destructive text-center px-4">{apiError}</p>
                  )}
                  <div className="flex gap-3">
                    <button
                      onClick={onBack}
                      className="px-3 py-1.5 rounded-md text-xs font-medium bg-muted border border-border text-foreground hover:bg-accent transition-colors"
                    >
                      Back to Files
                    </button>
                    <button
                      onClick={handleSubmit}
                      disabled={isSubmitting || newTransactions.length === 0 || problems.length > 0}
                      title={problems.length > 0 ? `Fix the ${problems.length} highlighted row(s) first` : undefined}
                      className="px-3 py-1.5 rounded-md text-xs font-medium bg-foreground text-background hover:opacity-90 transition-opacity disabled:opacity-50 flex items-center gap-2"
                    >
                      <Send className="w-3 h-3" strokeWidth={1.5} />
                      {isSubmitting ? 'Submitting…' : `Submit (${newTransactions.length} new)`}
                    </button>
                  </div>
                </div>
              )}
            />
          </div>
          
        </div>

        {/* Group 2: Duplicate Transactions (Subtle Text Grid) */}
        {duplicateTransactions.length > 0 && (
          <div className="space-y-4 pt-4">
            <div className="flex items-center justify-between">
              <h3 className="text-[10px] font-semibold text-muted-foreground/40 flex items-center gap-2 uppercase tracking-[0.2em]">
                Duplicates (Already in DB: {duplicateTransactions.length})
              </h3>
            </div>
            
            <div className="space-y-1.5 px-5">
              {duplicateTransactions.map((tx) => (
                <div 
                  key={tx.id} 
                  className="grid grid-cols-[8rem_1fr_12rem_8rem_8rem] gap-4 items-center opacity-60 hover:opacity-100 transition-opacity"
                >
                  <div className="font-mono text-[10px] text-muted-foreground tabular-nums">
                    {formatDate(tx.date)}
                  </div>
                  <div className="text-[10px] text-foreground/50 truncate">
                    {tx.description}
                  </div>
                  <div className="text-[10px] text-muted-foreground/70 italic">
                    {tx.category}
                  </div>
                  <div className={cn(
                    'font-mono text-[10px] tabular-nums text-right pr-4',
                    tx.flow === 'CR' ? 'text-income/60' : 'text-expense/60'
                  )}>
                    {(() => {
                      const absVal = Math.abs(tx.amount);
                      const formatted = formatCurrency(absVal).replace('Rp', '').trim();
                      return tx.flow === 'CR' ? formatted : `(${formatted})`;
                    })()}
                  </div>
                  <div className="text-[10px] text-muted-foreground/60 text-right">
                    {tx.bank}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default TransactionPreview;
