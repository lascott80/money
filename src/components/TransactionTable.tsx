import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Lock,
  Check,
  X,
  Plus,
  Flag,
  ArrowUp,
  ArrowDown,
  ArrowLeftRight,
  ArrowDownLeft,
  Trash2,
  CheckCircle2,
  Circle,
  Tag,
  Paperclip,
  Pencil,
  Receipt,
} from 'lucide-react';
import { centsToInputString, evaluateCurrencyExpression, formatCurrency, formatDateGroupLabel, formatDateShort, getTodayISO } from '../lib/format';
import { getSeriesColor } from '../lib/colors';
import { api } from '../lib/api';
import { canCategorizeTransaction, transactionDragType, updateTransactionCategory } from '../lib/transactionCategory';
import {
  FLAG_COLORS,
  type Account,
  type CategoryGroup,
  type FlagColor,
  type PayeeInfo,
  type Transaction,
} from '../lib/types';
import { useUndo } from '../context/UndoContext';
import { isEscapeEvent, markEscapeHandledOnKeyDown } from '../lib/escapeKey';
import { PayeeLogo } from './BrandLogo';
import { CategoryCombobox } from './CategoryCombobox';
import { PayeeCombobox } from './PayeeCombobox';
import { EmptyState, TransactionListSkeleton } from './VisualPrimitives';

type SortField = 'date' | 'payee' | 'category' | 'outflow' | 'inflow' | 'status';

interface TransactionTableProps {
  transactions: Transaction[];
  loading: boolean;
  emptyMessage: string;
  showAccountColumn?: boolean;
  compact?: boolean;
  tabletList?: boolean;
  allowCategoryDrag?: boolean;
  selectedTransactionId?: number;
  showRunningBalance?: boolean;
  showSummaryBar?: boolean;
  selectionMode?: boolean;
  onExitSelectionMode?: () => void;
  onOpenFullAdd?: () => void;
  defaultAccountId?: number | null;
  accounts: Account[];
  categoryGroups: CategoryGroup[];
  payees: PayeeInfo[];
  inlineAddOpen: boolean;
  onCloseInlineAdd: () => void;
  onEditTransaction: (tx: Transaction) => void;
  onToggleCleared: (e: React.MouseEvent, tx: Transaction) => void;
  onMutated: () => Promise<void> | void;
}

function getFlagMeta(flag: FlagColor | null | undefined) {
  if (!flag) return null;
  return FLAG_COLORS.find((f) => f.id === flag) ?? null;
}

function ClearedToggleButton({
  status,
  onClick,
  touch = false,
}: {
  status: Transaction['status'];
  touch?: boolean;
  onClick: (e: React.MouseEvent) => void;
}) {
  if (status === 'reconciled') {
    return (
      <span
        onClick={(e) => e.stopPropagation()}
        title="Reconciled (Locked)"
        className="inline-flex items-center justify-center h-6 w-6 rounded-full bg-money-positive/15 text-money-positive-ink"
      >
        <Lock className="w-3.5 h-3.5" />
      </span>
    );
  }

  const cleared = status === 'cleared';
  return (
    <button
      type="button"
      onClick={onClick}
      title={cleared ? 'Cleared (click to mark uncleared)' : 'Uncleared (click to clear)'}
      aria-label={cleared ? 'Mark uncleared' : 'Mark cleared'}
      aria-pressed={cleared}
      className={`relative inline-flex items-center justify-center h-6 w-6 rounded-full text-[11px] font-extrabold transition cursor-pointer touch-manipulation ${
        cleared
          ? 'bg-money-positive text-white shadow-2xs'
          : 'border border-slate-300 dark:border-slate-600 text-money-muted hover:border-money-positive hover:text-money-positive'
      } ${touch ? 'after:absolute after:-inset-2.5 after:content-[""]' : ''}`}
    >
      C
    </button>
  );
}

function CategoryBadge({
  tx,
  dotColor,
  clickable,
  onClick,
}: {
  tx: Transaction;
  dotColor?: string;
  clickable?: boolean;
  onClick?: (e: React.MouseEvent) => void;
}) {
  const wrapClass = clickable ? 'cursor-pointer hover:brightness-95 transition' : '';

  if (tx.is_split) {
    return (
      <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold bg-money-primary/12 text-money-accent">
        Split ({tx.splits.length})
      </span>
    );
  }
  if (tx.is_income) {
    return (
      <button
        type="button"
        onClick={clickable ? onClick : undefined}
        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-money-positive-soft text-money-positive-ink dark:bg-money-positive/20 ${wrapClass}`}
      >
        <span className="h-2 w-2 rounded-full bg-money-positive shrink-0" />
        Inflow: Ready to Assign
      </button>
    );
  }
  if (tx.transfer_account_id) {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
        <ArrowLeftRight className="w-3 h-3 text-money-accent shrink-0" />
        {tx.category_name ? `${tx.category_name}` : 'Transfer'}
      </span>
    );
  }
  if (tx.category_name) {
    return (
      <button
        type="button"
        onClick={clickable ? onClick : undefined}
        title={clickable ? 'Click to change category' : undefined}
        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200 max-w-[210px] ${wrapClass}`}
      >
        <span
          className="h-2 w-2 rounded-full shrink-0"
          style={{ backgroundColor: dotColor || '#64748B' }}
        />
        <span className="truncate">{tx.category_name}</span>
      </button>
    );
  }
  if (tx.payee === 'Starting Balance') {
    return (
      <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-medium bg-slate-100/90 text-money-muted dark:bg-slate-800/80 dark:text-slate-400">
        Opening Balance
      </span>
    );
  }
  if (tx.payee === 'Reconciliation Balance Adjustment') {
    return (
      <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-medium bg-slate-100/90 text-money-muted dark:bg-slate-800/80 dark:text-slate-400">
        Reconciliation
      </span>
    );
  }
  if (tx.account_on_budget === 0) {
    return <span className="text-xs text-money-muted">Tracking</span>;
  }
  return (
    <button
      type="button"
      onClick={clickable ? onClick : undefined}
      title={clickable ? 'Click to assign category' : undefined}
      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-money-caution-soft text-money-caution-ink border border-amber-300/70 dark:bg-money-caution/20 dark:border-money-caution/30 ${wrapClass}`}
    >
      Needs Category
    </button>
  );
}

/** Mobile swipeable row: swipe right to toggle Cleared, swipe left to Delete (with Undo) */
function SwipeableMobileRow({
  tx,
  onSwipeClear,
  onSwipeDelete,
  children,
}: {
  tx: Transaction;
  onSwipeClear: () => void;
  onSwipeDelete: () => void;
  children: React.ReactNode;
}) {
  const startRef = useRef<{ x: number; y: number; locked: 'h' | 'v' | null } | null>(null);
  const [offsetX, setOffsetX] = useState(0);

  const onTouchStart = (e: React.TouchEvent) => {
    const t = e.touches[0];
    startRef.current = { x: t.clientX, y: t.clientY, locked: null };
  };

  const onTouchMove = (e: React.TouchEvent) => {
    const st = startRef.current;
    if (!st) return;
    const t = e.touches[0];
    const dx = t.clientX - st.x;
    const dy = t.clientY - st.y;

    if (!st.locked) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      if (Math.abs(dx) > Math.abs(dy) * 1.4) {
        st.locked = 'h';
      } else {
        st.locked = 'v';
        return;
      }
    }
    if (st.locked !== 'h') return;

    // Limit swipe distance cleanly
    const clamped = Math.max(-96, Math.min(tx.status === 'reconciled' ? 0 : 92, dx));
    setOffsetX(clamped);
  };

  const onTouchEnd = () => {
    const dx = offsetX;
    startRef.current = null;
    setOffsetX(0);
    if (dx > 64 && tx.status !== 'reconciled') {
      onSwipeClear();
    } else if (dx < -72) {
      onSwipeDelete();
    }
  };

  return (
    <div className="relative overflow-hidden bg-money-paper">
      {/* Revealed background action strips */}
      {offsetX > 0 && (
        <div className="absolute inset-y-0 left-0 w-28 bg-money-positive text-white flex items-center pl-4 gap-1.5 text-xs font-bold">
          <CheckCircle2 className="w-4 h-4" />
          {tx.status === 'cleared' ? 'Unclear' : 'Clear'}
        </div>
      )}
      {offsetX < 0 && (
        <div className="absolute inset-y-0 right-0 w-28 bg-money-danger text-white flex items-center justify-end pr-4 gap-1.5 text-xs font-bold">
          Delete
          <Trash2 className="w-4 h-4" />
        </div>
      )}

      <div
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={onTouchEnd}
        style={{
          transform: offsetX !== 0 ? `translateX(${offsetX}px)` : undefined,
          transition: offsetX === 0 ? 'transform 160ms ease-out' : 'none',
        }}
        className="relative bg-money-paper"
      >
        {children}
      </div>
    </div>
  );
}

export function TransactionTable({
  transactions,
  loading,
  emptyMessage,
  showAccountColumn = false,
  compact = false,
  tabletList = false,
  allowCategoryDrag = false,
  selectedTransactionId,
  showRunningBalance = false,
  showSummaryBar = false,
  selectionMode = false,
  onExitSelectionMode,
  onOpenFullAdd,
  defaultAccountId,
  accounts,
  categoryGroups,
  payees,
  inlineAddOpen,
  onCloseInlineAdd,
  onEditTransaction,
  onToggleCleared,
  onMutated,
}: TransactionTableProps) {
  const { showToast } = useUndo();
  const openAccounts = useMemo(() => accounts.filter((a) => a.closed === 0), [accounts]);

  // Consistent color dot per category group
  const groupColorByName = useMemo(() => {
    const m = new Map<string, string>();
    categoryGroups.forEach((g) => {
      m.set(g.name, getSeriesColor(g.id));
    });
    return m;
  }, [categoryGroups]);

  // Payee lookup map for smart auto-categorization
  const payeeLookup = useMemo(() => {
    const m = new Map<string, PayeeInfo>();
    for (const p of payees) {
      m.set(p.payee.trim().toLowerCase(), p);
    }
    return m;
  }, [payees]);

  // Sorting state
  const [sortField, setSortField] = useState<SortField>('date');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  // Inline click-to-categorize state (scoped to desktop vs mobile view so hidden layout never mounts a duplicate portal)
  const [editingCatTarget, setEditingCatTarget] = useState<{
    txId: number;
    view: 'desktop' | 'mobile';
  } | null>(null);

  // Keyboard focus + Full Inline Row Editing state
  const [focusedTxId, setFocusedTxId] = useState<number | null>(null);
  const [inlineRowEdit, setInlineRowEdit] = useState<{
    id: number;
    date: string;
    payee: string;
    categoryVal: string;
    memo: string;
    outflowStr: string;
    inflowStr: string;
    saving: boolean;
  } | null>(null);

  // Touch swipe state on desktop/iPad table rows
  const [rowSwipe, setRowSwipe] = useState<{ id: number; dx: number } | null>(null);
  const rowTouchRef = useRef<{ id: number; x: number; y: number; locked: 'h' | 'v' | null } | null>(null);

  const hasMultipleCreators = useMemo(() => {
    const creators = new Set(
      transactions.map((t) => t.created_by_name).filter((n): n is string => Boolean(n))
    );
    return creators.size > 1;
  }, [transactions]);

  const beginInlineRowEdit = (tx: Transaction) => {
    const isSystem =
      tx.payee === 'Starting Balance' || tx.payee === 'Reconciliation Balance Adjustment';
    if (isSystem || tx.is_split === 1 || tx.transfer_account_id) {
      onEditTransaction(tx);
      return;
    }
    setInlineRowEdit({
      id: tx.id,
      date: tx.date,
      payee: tx.payee,
      categoryVal: tx.is_income ? 'income' : tx.category_id ? `cat:${tx.category_id}` : '',
      memo: tx.memo || '',
      outflowStr: tx.amount < 0 ? centsToInputString(Math.abs(tx.amount)) : '',
      inflowStr: tx.amount > 0 ? centsToInputString(tx.amount) : '',
      saving: false,
    });
  };

  const commitInlineRowEdit = async (tx: Transaction) => {
    if (!inlineRowEdit || inlineRowEdit.id !== tx.id || inlineRowEdit.saving) return;
    const outCents = Math.max(0, evaluateCurrencyExpression(inlineRowEdit.outflowStr));
    const inCents = Math.max(0, evaluateCurrencyExpression(inlineRowEdit.inflowStr));
    const signedAmount = inCents > 0 ? inCents : -outCents;
    if (signedAmount === 0) return;

    const isIncome = inlineRowEdit.categoryVal === 'income';
    const catId =
      !isIncome && inlineRowEdit.categoryVal.startsWith('cat:')
        ? Number(inlineRowEdit.categoryVal.slice(4))
        : null;

    setInlineRowEdit((r) => (r ? { ...r, saving: true } : null));
    const prevSnapshot = {
      date: tx.date,
      payee: tx.payee,
      category_id: tx.category_id,
      is_income: tx.is_income === 1,
      amount: tx.amount,
      memo: tx.memo,
    };

    try {
      await api.patch(`/api/transactions/${tx.id}`, {
        date: inlineRowEdit.date,
        payee: inlineRowEdit.payee.trim(),
        category_id: catId,
        is_income: isIncome,
        amount: signedAmount,
        memo: inlineRowEdit.memo.trim(),
      });
      setInlineRowEdit(null);
      await onMutated();
      showToast(`Updated "${inlineRowEdit.payee.trim() || 'transaction'}"`, async () => {
        await api.patch(`/api/transactions/${tx.id}`, prevSnapshot);
        await onMutated();
      });
    } catch {
      setInlineRowEdit((r) => (r ? { ...r, saving: false } : null));
    }
  };

  // Bulk selection state
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [bulkCategoryVal, setBulkCategoryVal] = useState('');
  const [bulkFlagVal, setBulkFlagVal] = useState('');
  const [bulkBusy, setBulkBusy] = useState(false);

  // Per-row quick flag picker popover
  const [flagPopoverId, setFlagPopoverId] = useState<number | null>(null);

  // Inline quick-add state
  const [accountId, setAccountId] = useState<number>(0);
  const [date, setDate] = useState(getTodayISO());
  const [payee, setPayee] = useState('');
  const [categoryVal, setCategoryVal] = useState('');
  const [catTouched, setCatTouched] = useState(false);
  const [memo, setMemo] = useState('');
  const [outflowStr, setOutflowStr] = useState('');
  const [inflowStr, setInflowStr] = useState('');
  const [flag, setFlag] = useState<FlagColor | null>(null);
  const [cleared, setCleared] = useState(false);
  const [saving, setSaving] = useState(false);
  const [inlineError, setInlineError] = useState('');

  useEffect(() => {
    setSelectedIds((prev) => {
      if (prev.size === 0) return prev;
      const valid = new Set(transactions.map((t) => t.id));
      const next = new Set<number>();
      prev.forEach((id) => {
        if (valid.has(id)) next.add(id);
      });
      return next;
    });
  }, [transactions]);

  useEffect(() => {
    if (inlineAddOpen) {
      setAccountId(defaultAccountId || openAccounts[0]?.id || accounts[0]?.id || 0);
      setDate(getTodayISO());
      setPayee('');
      setCategoryVal('');
      setCatTouched(false);
      setMemo('');
      setOutflowStr('');
      setInflowStr('');
      setFlag(null);
      setCleared(false);
      setInlineError('');
    }
  }, [inlineAddOpen, defaultAccountId, openAccounts, accounts]);

  const handlePayeeChange = (val: string, matched?: PayeeInfo) => {
    setPayee(val);
    if (!catTouched) {
      const match = matched || payeeLookup.get(val.trim().toLowerCase());
      if (match) {
        if (match.last_is_income === 1) {
          setCategoryVal('income');
        } else if (match.last_category_id) {
          setCategoryVal(`cat:${match.last_category_id}`);
        }
      }
    }
  };

  const toggleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDir(field === 'date' || field === 'outflow' || field === 'inflow' ? 'desc' : 'asc');
    }
  };

  const sortedTransactions = useMemo(() => {
    if (sortField === 'date' && sortDir === 'desc') return transactions;
    const copy = [...transactions];
    const dir = sortDir === 'asc' ? 1 : -1;
    copy.sort((a, b) => {
      if (sortField === 'date') {
        const cmp = a.date.localeCompare(b.date);
        return cmp !== 0 ? cmp * dir : (a.id - b.id) * dir;
      }
      if (sortField === 'payee') {
        return (a.payee || '').localeCompare(b.payee || '') * dir;
      }
      if (sortField === 'category') {
        const ac = a.is_income ? 'Income' : a.category_name || '';
        const bc = b.is_income ? 'Income' : b.category_name || '';
        return ac.localeCompare(bc) * dir;
      }
      if (sortField === 'outflow') {
        const ao = a.amount < 0 ? Math.abs(a.amount) : 0;
        const bo = b.amount < 0 ? Math.abs(b.amount) : 0;
        return (ao - bo) * dir;
      }
      if (sortField === 'inflow') {
        const ai = a.amount > 0 ? a.amount : 0;
        const bi = b.amount > 0 ? b.amount : 0;
        return (ai - bi) * dir;
      }
      if (sortField === 'status') {
        return a.status.localeCompare(b.status) * dir;
      }
      return 0;
    });
    return copy;
  }, [transactions, sortField, sortDir]);

  const isDateGrouped = sortField === 'date';

  // Group transactions by date when sorted chronologically
  const dateGroups = useMemo(() => {
    if (!isDateGrouped) return [];
    const groups: Array<{ date: string; items: Transaction[]; net: number }> = [];
    let current: { date: string; items: Transaction[]; net: number } | null = null;
    for (const tx of sortedTransactions) {
      if (!current || current.date !== tx.date) {
        current = { date: tx.date, items: [tx], net: tx.amount };
        groups.push(current);
      } else {
        current.items.push(tx);
        current.net += tx.amount;
      }
    }
    return groups;
  }, [sortedTransactions, isDateGrouped]);

  // Summary strip figures
  const summaryStats = useMemo(() => {
    let outflow = 0;
    let inflow = 0;
    for (const t of transactions) {
      if (t.amount < 0) outflow += Math.abs(t.amount);
      else inflow += t.amount;
    }
    return { count: transactions.length, outflow, inflow, net: inflow - outflow };
  }, [transactions]);

  const allSelected =
    sortedTransactions.length > 0 && selectedIds.size === sortedTransactions.length;

  const toggleSelectAll = () => {
    if (allSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(sortedTransactions.map((t) => t.id)));
    }
  };

  // Register Keyboard Power Shortcuts (↑/↓ or j/k row focus, c to toggle cleared, f to cycle flag, Enter to inline-edit)
  const handleRegisterKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (e.metaKey || e.ctrlKey || e.altKey || sortedTransactions.length === 0) return;

    const curIdx = sortedTransactions.findIndex((t) => t.id === focusedTxId);
    if (e.key === 'ArrowDown' || e.key === 'j') {
      e.preventDefault();
      const nextIdx = curIdx < 0 ? 0 : Math.min(sortedTransactions.length - 1, curIdx + 1);
      setFocusedTxId(sortedTransactions[nextIdx].id);
    } else if (e.key === 'ArrowUp' || e.key === 'k') {
      e.preventDefault();
      const prevIdx = curIdx <= 0 ? 0 : curIdx - 1;
      setFocusedTxId(sortedTransactions[prevIdx].id);
    } else if (curIdx >= 0) {
      const tx = sortedTransactions[curIdx];
      if (e.key === 'c' || e.key === 'C') {
        e.preventDefault();
        const synthetic = { stopPropagation: () => {} } as React.MouseEvent;
        onToggleCleared(synthetic, tx);
      } else if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        const flagIds: Array<FlagColor | null> = [null, ...FLAG_COLORS.map((fl) => fl.id)];
        const fIdx = flagIds.indexOf(tx.flag);
        const nextFlag = flagIds[(fIdx + 1) % flagIds.length];
        void handleSetRowFlag(tx, nextFlag);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        beginInlineRowEdit(tx);
      }
    }
  };

  const toggleRowSelected = (e: React.MouseEvent, id: number) => {
    e.stopPropagation();
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectedTotalCents = useMemo(() => {
    let sum = 0;
    for (const tx of transactions) {
      if (selectedIds.has(tx.id)) sum += tx.amount;
    }
    return sum;
  }, [transactions, selectedIds]);

  const handleSetRowFlag = async (tx: Transaction, nextFlag: FlagColor | null) => {
    setFlagPopoverId(null);
    await api.patch(`/api/transactions/${tx.id}`, { flag: nextFlag });
    await onMutated();
  };

  const handleInlineCategoryAssign = async (tx: Transaction, nextVal: string) => {
    setEditingCatTarget(null);
    const isIncome = nextVal === 'income';
    const categoryId = !isIncome && nextVal ? Number(nextVal) : null;
    try {
      const undo = await updateTransactionCategory(tx, categoryId, isIncome);
      if (!undo) return;
      await onMutated();
      showToast(`Updated category for "${tx.payee || 'transaction'}"`, async () => {
        await undo();
        await onMutated();
      });
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Could not update category');
    }
  };

  const handleSingleDeleteWithUndo = async (tx: Transaction) => {
    await api.del(`/api/transactions/${tx.id}`);
    await onMutated();
    showToast(
      `Deleted "${tx.payee || 'transaction'}"`,
      !tx.transfer_account_id
        ? async () => {
            await api.post('/api/transactions', {
              account_id: tx.account_id,
              date: tx.date,
              payee: tx.payee,
              category_id: tx.category_id,
              is_income: tx.is_income === 1,
              amount: tx.amount,
              memo: tx.memo,
              status: tx.status,
              flag: tx.flag,
              splits:
                tx.is_split === 1
                  ? tx.splits.map((s) => ({
                      category_id: s.category_id,
                      is_income: Boolean(s.is_income),
                      amount: s.amount,
                      memo: s.memo,
                    }))
                  : undefined,
            });
            await onMutated();
          }
        : undefined
    );
  };

  const runBulkAction = async (
    payload: {
      action: 'set_status' | 'set_category' | 'set_flag' | 'delete';
      status?: 'cleared' | 'uncleared';
      category_id?: number | null;
      is_income?: boolean;
      flag?: string | null;
    },
    toastMsg: string
  ) => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;

    if (payload.action === 'delete') {
      if (!window.confirm(`Delete ${ids.length} selected transaction${ids.length === 1 ? '' : 's'}?`)) {
        return;
      }
    }

    const snapshots = transactions.filter((t) => selectedIds.has(t.id));
    setBulkBusy(true);
    try {
      await api.post('/api/transactions/bulk', { ids, ...payload });
      setSelectedIds(new Set());
      setBulkCategoryVal('');
      setBulkFlagVal('');
      await onMutated();

      if (payload.action === 'delete') {
        const restorable = snapshots.filter((t) => !t.transfer_account_id);
        showToast(
          toastMsg,
          restorable.length > 0
            ? async () => {
                for (const t of restorable) {
                  await api.post('/api/transactions', {
                    account_id: t.account_id,
                    date: t.date,
                    payee: t.payee,
                    category_id: t.category_id,
                    is_income: t.is_income === 1,
                    amount: t.amount,
                    memo: t.memo,
                    status: t.status,
                    flag: t.flag,
                    splits:
                      t.is_split === 1
                        ? t.splits.map((s) => ({
                            category_id: s.category_id,
                            is_income: Boolean(s.is_income),
                            amount: s.amount,
                            memo: s.memo,
                          }))
                        : undefined,
                  });
                }
                await onMutated();
              }
            : undefined
        );
      } else {
        showToast(toastMsg);
      }
    } finally {
      setBulkBusy(false);
    }
  };

  const submitInline = async (keepOpen: boolean) => {
    const outCents = Math.abs(evaluateCurrencyExpression(outflowStr));
    const inCents = Math.abs(evaluateCurrencyExpression(inflowStr));
    if (!accountId) {
      setInlineError('Select an account first');
      return;
    }
    if (outCents === 0 && inCents === 0) {
      setInlineError('Enter an outflow or inflow amount');
      return;
    }

    const amount = inCents > 0 ? inCents : -outCents;
    let isIncome = false;
    let categoryId: number | null = null;
    let transferAccountId: number | null = null;

    if (categoryVal === 'income') {
      isIncome = true;
    } else if (categoryVal.startsWith('cat:')) {
      categoryId = Number(categoryVal.slice(4));
    } else if (categoryVal.startsWith('xfer:')) {
      transferAccountId = Number(categoryVal.slice(5));
    } else if (inCents > 0 && !categoryVal) {
      isIncome = true;
    }

    setSaving(true);
    setInlineError('');
    try {
      await api.post('/api/transactions', {
        account_id: accountId,
        date,
        payee: transferAccountId ? undefined : payee,
        category_id: categoryId,
        is_income: isIncome,
        transfer_account_id: transferAccountId,
        amount,
        memo,
        flag,
        status: cleared ? 'cleared' : 'uncleared',
      });
      await onMutated();
      if (keepOpen) {
        setPayee('');
        setCategoryVal('');
        setCatTouched(false);
        setMemo('');
        setOutflowStr('');
        setInflowStr('');
        setFlag(null);
        setCleared(false);
      } else {
        onCloseInlineAdd();
      }
    } catch (err) {
      setInlineError(err instanceof Error ? err.message : 'Failed to save');
    } finally {
      setSaving(false);
    }
  };

  const handleInlineKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      submitInline(false);
    } else if (isEscapeEvent(e)) {
      markEscapeHandledOnKeyDown();
      e.preventDefault();
      onCloseInlineAdd();
    }
  };

  const handleInlineKeyUp = (e: React.KeyboardEvent) => {
    if (isEscapeEvent(e)) {
      e.preventDefault();
      onCloseInlineAdd();
    }
  };

  const SortHeader = ({
    field,
    label,
    className = '',
  }: {
    field: SortField;
    label: string;
    className?: string;
  }) => {
    const active = sortField === field;
    return (
      <th
        onClick={() => toggleSort(field)}
        className={`py-2.5 font-bold cursor-pointer hover:text-slate-900 dark:hover:text-white transition ${className}`}
      >
        <span className="inline-flex items-center gap-1">
          {label}
          {active &&
            (sortDir === 'asc' ? (
              <ArrowUp className="w-3 h-3 text-money-accent" />
            ) : (
              <ArrowDown className="w-3 h-3 text-money-accent" />
            ))}
        </span>
      </th>
    );
  };

  const dragCategoryProps = (tx: Transaction) => {
    if (!allowCategoryDrag || tx.is_income || !canCategorizeTransaction(tx)) return {};
    return {
      draggable: true,
      onDragStart: (event: React.DragEvent) => {
        event.dataTransfer.setData(transactionDragType, String(tx.id));
        event.dataTransfer.effectAllowed = 'move';
      },
    };
  };

  // Show checkboxes when selectionMode is active or items are selected
  const useCompactList = compact && !selectionMode && !inlineAddOpen;
  const useTabletList = tabletList && !selectionMode && !inlineAddOpen;

  const showCheckboxCol = selectionMode || selectedIds.size > 0;
  const colSpan = 12;

  const renderDesktopRow = (tx: Transaction) => {
    const isOutflow = tx.amount < 0;
    const isInflow = tx.amount > 0;
    const isSelected = selectedIds.has(tx.id);
    const flagMeta = getFlagMeta(tx.flag);
    const dotColor = tx.group_name ? groupColorByName.get(tx.group_name) : undefined;
    const isEditingCat =
      editingCatTarget?.txId === tx.id && editingCatTarget.view === 'desktop';
    const catCurrentVal = tx.is_income ? 'income' : tx.category_id ? String(tx.category_id) : '';
    const isSystemRow =
      tx.payee === 'Starting Balance' || tx.payee === 'Reconciliation Balance Adjustment';
    const payeeTitle =
      tx.payee ||
      (tx.transfer_account_name ? `Transfer: ${tx.transfer_account_name}` : 'Untitled');
    const initial = (payeeTitle.trim()[0] || '?').toUpperCase();

    const isFocused = focusedTxId === tx.id;
    const isRowEditing = inlineRowEdit?.id === tx.id;
    const swipeDx = rowSwipe?.id === tx.id ? rowSwipe.dx : 0;

    if (isRowEditing && inlineRowEdit) {
      return (
        <tr
          key={tx.id}
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            if (isEscapeEvent(e)) {
              markEscapeHandledOnKeyDown();
              e.preventDefault();
              setInlineRowEdit(null);
            } else if (e.key === 'Enter') {
              e.preventDefault();
              void commitInlineRowEdit(tx);
            }
          }}
          onKeyUp={(e) => {
            if (isEscapeEvent(e)) {
              e.preventDefault();
              setInlineRowEdit(null);
            }
          }}
          style={{ boxShadow: 'inset 3px 0 0 var(--money-focus)' }}
          className="bg-money-accent-soft border-y border-money-focus"
        >
          {showCheckboxCol && <td className="py-2 pl-4 pr-1" />}
          <td className="hidden @min-[880px]/register:table-cell py-2 px-1" />
          {showAccountColumn && (
            <td className="py-2 px-2 text-xs font-semibold text-money-muted truncate">
              {tx.account_name}
            </td>
          )}
          {!isDateGrouped && (
            <td className="py-2 px-1.5">
              <input
                type="date"
                value={inlineRowEdit.date}
                onChange={(e) => setInlineRowEdit({ ...inlineRowEdit, date: e.target.value })}
                className="px-2 py-1 rounded bg-money-paper dark:bg-slate-900 border border-money-line dark:border-slate-700 text-xs"
              />
            </td>
          )}
          <td className="py-2 px-2">
            <div className="flex items-center gap-1.5">
              {isDateGrouped && (
                <input
                  type="date"
                  value={inlineRowEdit.date}
                  onChange={(e) => setInlineRowEdit({ ...inlineRowEdit, date: e.target.value })}
                  className="w-31 px-1.5 py-1 rounded bg-money-paper dark:bg-slate-900 border border-money-line dark:border-slate-700 text-xs shrink-0"
                />
              )}
              <PayeeCombobox
                size="xs"
                className="flex-1 min-w-0"
                value={inlineRowEdit.payee}
                onChange={(val) => setInlineRowEdit({ ...inlineRowEdit, payee: val })}
                payees={payees}
              />
            </div>
          </td>
          <td className="py-2 px-1.5">
            <CategoryCombobox
              size="xs"
              value={inlineRowEdit.categoryVal}
              onChange={(val) => setInlineRowEdit({ ...inlineRowEdit, categoryVal: val })}
              categoryGroups={categoryGroups}
              categoryValuePrefix="cat:"
              includeUncategorized
              uncategorizedLabel="Uncategorized"
              includeIncome
              incomeLabel="Inflow: Ready to Assign"
            />
          </td>
          <td className="hidden @min-[880px]/register:table-cell py-2 px-1.5">
            <input
              type="text"
              placeholder="Memo"
              value={inlineRowEdit.memo}
              onChange={(e) => setInlineRowEdit({ ...inlineRowEdit, memo: e.target.value })}
              className="w-full px-2 py-1 rounded bg-money-paper dark:bg-slate-900 border border-money-line dark:border-slate-700 text-xs outline-none focus:border-money-focus"
            />
          </td>
          <td className="@min-[880px]/register:hidden py-2 px-1.5 text-right">
            <input
              type="text"
              inputMode="decimal"
              placeholder="0.00"
              value={inlineRowEdit.inflowStr || inlineRowEdit.outflowStr}
              onChange={(e) =>
                setInlineRowEdit(
                  inlineRowEdit.inflowStr
                    ? { ...inlineRowEdit, inflowStr: e.target.value, outflowStr: '' }
                    : { ...inlineRowEdit, outflowStr: e.target.value, inflowStr: '' }
                )
              }
              className="w-22 px-2 py-1 rounded bg-money-paper dark:bg-slate-900 border border-money-line dark:border-slate-700 text-xs text-right font-bold tabular-nums outline-none focus:border-money-focus"
            />
          </td>
          <td className="hidden @min-[880px]/register:table-cell py-2 px-1.5 text-right">
            <input
              type="text"
              inputMode="decimal"
              placeholder="0.00"
              value={inlineRowEdit.outflowStr}
              onChange={(e) =>
                setInlineRowEdit({ ...inlineRowEdit, outflowStr: e.target.value, inflowStr: '' })
              }
              className="w-20 px-2 py-1 rounded bg-money-paper dark:bg-slate-900 border border-money-line dark:border-slate-700 text-xs text-right tabular-nums outline-none focus:border-money-focus"
            />
          </td>
          <td className="hidden @min-[880px]/register:table-cell py-2 px-1.5 text-right">
            <input
              type="text"
              inputMode="decimal"
              placeholder="0.00"
              value={inlineRowEdit.inflowStr}
              onChange={(e) =>
                setInlineRowEdit({ ...inlineRowEdit, inflowStr: e.target.value, outflowStr: '' })
              }
              className="w-20 px-2 py-1 rounded bg-money-paper dark:bg-slate-900 border border-money-line dark:border-slate-700 text-xs text-right tabular-nums outline-none focus:border-money-focus"
            />
          </td>
          {showRunningBalance && <td className="py-2 px-2" />}
          <td className="py-2 pl-1 pr-3 text-right whitespace-nowrap">
            <div className="inline-flex items-center gap-1">
              <button
                type="button"
                disabled={inlineRowEdit.saving}
                onClick={() => void commitInlineRowEdit(tx)}
                className="p-1.5 rounded-lg bg-money-primary text-white hover:bg-money-primary-hover cursor-pointer"
                title="Save inline changes (Enter)"
              >
                <Check className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setInlineRowEdit(null)}
                className="p-1.5 rounded-lg bg-money-paper border border-money-line text-money-muted hover:text-slate-800 cursor-pointer"
                title="Cancel (Esc)"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </td>
        </tr>
      );
    }

    return (
      <tr
        key={tx.id}
        {...dragCategoryProps(tx)}
        onClick={() => {
          setFocusedTxId(tx.id);
          onEditTransaction(tx);
        }}
        onDoubleClick={(e) => {
          e.stopPropagation();
          beginInlineRowEdit(tx);
        }}
        onTouchStart={(e) => {
          const t = e.touches[0];
          rowTouchRef.current = { id: tx.id, x: t.clientX, y: t.clientY, locked: null };
        }}
        onTouchMove={(e) => {
          const st = rowTouchRef.current;
          if (!st || st.id !== tx.id) return;
          const dx = e.touches[0].clientX - st.x;
          const dy = e.touches[0].clientY - st.y;
          if (!st.locked) {
            if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
            st.locked = Math.abs(dx) > Math.abs(dy) * 1.5 ? 'h' : 'v';
          }
          if (st.locked !== 'h') return;
          const clamped = Math.max(-88, Math.min(tx.status === 'reconciled' ? 0 : 88, dx));
          setRowSwipe({ id: tx.id, dx: clamped });
        }}
        onTouchEnd={() => {
          if (rowSwipe?.id === tx.id) {
            if (rowSwipe.dx > 62 && tx.status !== 'reconciled') {
              const synthetic = { stopPropagation: () => {} } as React.MouseEvent;
              onToggleCleared(synthetic, tx);
            } else if (rowSwipe.dx < -68) {
              void handleSingleDeleteWithUndo(tx);
            }
          }
          rowTouchRef.current = null;
          setRowSwipe(null);
        }}
        data-current={isSelected || isFocused || tx.id === selectedTransactionId}
        style={
          swipeDx !== 0 || isSelected || isFocused || tx.id === selectedTransactionId
            ? {
                ...(swipeDx !== 0
                  ? {
                      transform: `translateX(${swipeDx}px)`,
                      backgroundColor:
                        swipeDx > 0 ? 'var(--money-positive-soft)' : 'var(--money-danger-soft)',
                    }
                  : undefined),
                ...(isSelected || isFocused || tx.id === selectedTransactionId
                  ? { boxShadow: 'inset 3px 0 0 var(--money-focus)' }
                  : undefined),
              }
            : undefined
        }
        className={`money-register-row group/tr transition cursor-pointer ${
          isSelected || isFocused || tx.id === selectedTransactionId
            ? 'bg-money-accent-soft'
            : isSystemRow
              ? 'bg-money-inset/45 hover:bg-money-inset/80'
              : 'hover:bg-money-inset/65'
        }`}
      >
        {showCheckboxCol && (
          <td className="py-3 pl-4 pr-1" onClick={(e) => toggleRowSelected(e, tx.id)}>
            <input
              type="checkbox"
              checked={isSelected}
              onChange={() => {}}
              className="h-3.5 w-3.5 accent-money-focus rounded cursor-pointer"
            />
          </td>
        )}
        {/* Desktop-only Flag column (hidden on iPad/tablet to avoid dead blank gutter) */}
        <td
          className={`hidden @min-[880px]/register:table-cell py-3 text-center relative ${
            showCheckboxCol ? 'px-1' : 'pl-3 pr-1'
          }`}
        >
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setFlagPopoverId((cur) => (cur === tx.id ? null : tx.id));
            }}
            title={flagMeta ? `${flagMeta.label} flag` : 'Add flag'}
            className={`p-1 rounded hover:bg-slate-200/70 dark:hover:bg-slate-700 transition cursor-pointer ${
              flagMeta ? 'opacity-100' : 'opacity-0 group-hover/tr:opacity-100 focus:opacity-100'
            }`}
          >
            <Flag
              className={`w-3.5 h-3.5 ${
                flagMeta ? flagMeta.textClass : 'text-slate-300 dark:text-slate-600 hover:text-slate-500'
              }`}
              fill={flagMeta ? 'currentColor' : 'none'}
            />
          </button>

          {flagPopoverId === tx.id && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="money-popover money-popover-in absolute left-7 top-1 z-30 flex items-center gap-1 p-1.5 rounded-xl border border-money-line"
            >
              {FLAG_COLORS.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  title={f.label}
                  onClick={() => handleSetRowFlag(tx, f.id)}
                  className={`h-5 w-5 rounded-full ${f.dotClass} hover:scale-110 transition cursor-pointer ${
                    tx.flag === f.id ? 'ring-2 ring-offset-1 ring-money-focus' : ''
                  }`}
                />
              ))}
              {tx.flag && (
                <button
                  type="button"
                  title="Clear flag"
                  onClick={() => handleSetRowFlag(tx, null)}
                  className="h-5 w-5 rounded-full bg-slate-100 dark:bg-slate-800 text-money-muted flex items-center justify-center hover:bg-slate-200 cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          )}
        </td>
        {showAccountColumn && (
          <td
            className={`py-3 px-2 text-slate-600 dark:text-slate-300 font-medium truncate max-w-[116px] @min-[880px]/register:w-[136px] ${
              !showCheckboxCol ? 'pl-4 @min-[880px]/register:pl-2' : ''
            }`}
          >
            {tx.account_name}
          </td>
        )}
        {!isDateGrouped && (
          <td
            className={`py-3 px-2 tabular-nums text-money-muted dark:text-slate-400 whitespace-nowrap ${
              !showCheckboxCol && !showAccountColumn ? 'pl-4 @min-[880px]/register:pl-2' : ''
            }`}
          >
            {formatDateShort(tx.date)}
          </td>
        )}
        <td
          className={`py-3 pr-2 max-w-[290px] ${
            !showCheckboxCol && !showAccountColumn && isDateGrouped ? 'pl-4 @min-[880px]/register:pl-2' : 'pl-2'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="relative shrink-0">
              <PayeeLogo
                name={payeeTitle}
                logoDomain={tx.payee_logo_domain}
                isTransfer={!!tx.transfer_account_id}
                size="sm"
              />
              {flagMeta && (
                <span
                  title={`${flagMeta.label} flag`}
                  className={`absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-money-paper ${flagMeta.dotClass}`}
                />
              )}
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 min-w-0">
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    onEditTransaction(tx);
                  }}
                  className={`max-w-full truncate flex items-center rounded-sm text-left cursor-pointer gap-1.5 text-[13.5px] leading-snug ${
                    isSystemRow
                      ? 'font-medium text-slate-600 dark:text-slate-300'
                      : 'font-semibold text-slate-900 dark:text-slate-100'
                  }`}
                >
                  <span className="truncate">{payeeTitle}</span>
                </button>
                {(tx.attachments?.length ?? 0) > 0 && (
                  <span
                    title={`${tx.attachments!.length} receipt/attachment(s)`}
                    className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded bg-money-inset text-money-accent text-[10px] font-bold shrink-0"
                  >
                    <Paperclip className="w-2.5 h-2.5" />
                    {tx.attachments!.length > 1 ? tx.attachments!.length : ''}
                  </span>
                )}
                {hasMultipleCreators && tx.created_by_name && (
                  <span
                    title={`Recorded by ${tx.created_by_name}`}
                    className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-money-inset border border-money-line text-[9px] font-bold text-money-muted shrink-0"
                  >
                    {tx.created_by_name[0]?.toUpperCase()}
                  </span>
                )}
                {!isSystemRow && tx.is_split === 0 && !tx.transfer_account_id && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      beginInlineRowEdit(tx);
                    }}
                    title="Inline edit row (or double-click)"
                    className="hidden @min-[880px]/register:inline-flex p-0.5 rounded text-money-muted hover:text-money-accent opacity-0 group-hover/tr:opacity-100 transition cursor-pointer shrink-0"
                  >
                    <Pencil className="w-3 h-3" />
                  </button>
                )}
              </div>
              {tx.memo && (
                <div className="@min-[880px]/register:hidden text-xs text-money-muted truncate mt-0.5 leading-tight">
                  {tx.memo}
                </div>
              )}
            </div>
          </div>
        </td>
        <td
          className="py-3 px-2"
          onClick={(e) => {
            if (isEditingCat) e.stopPropagation();
          }}
        >
          {isEditingCat ? (
            <CategoryCombobox
              size="xs"
              autoOpen
              value={catCurrentVal}
              onChange={(val) => handleInlineCategoryAssign(tx, val)}
              onCancel={() => setEditingCatTarget(null)}
              categoryGroups={categoryGroups}
              includeUncategorized
              uncategorizedLabel="Uncategorized"
              includeIncome
              incomeLabel="Inflow: Ready to Assign"
              placeholder="Pick category..."
            />
          ) : (
            <CategoryBadge
              tx={tx}
              dotColor={dotColor}
              clickable={canCategorizeTransaction(tx)}
              onClick={(e) => {
                e.stopPropagation();
                setEditingCatTarget({ txId: tx.id, view: 'desktop' });
              }}
            />
          )}
        </td>
        <td className="py-3 px-2 text-money-muted dark:text-slate-400 hidden @min-[880px]/register:table-cell max-w-[220px] truncate">
          {tx.memo}
        </td>
        {/* Single unified right-aligned Amount column on iPad/tablet (< xl) */}
        <td
          className={`@min-[880px]/register:hidden py-3 pl-2 pr-4 text-right tabular-nums text-[14px] font-bold whitespace-nowrap ${
            isInflow
              ? 'text-money-positive-ink'
              : isSystemRow
                ? 'text-slate-600 dark:text-slate-300'
                : 'text-slate-900 dark:text-slate-100'
          }`}
        >
          {isInflow
            ? `+${formatCurrency(tx.amount)}`
            : isOutflow
              ? `−${formatCurrency(Math.abs(tx.amount))}`
              : formatCurrency(0)}
        </td>
        {/* Classic two-column Outflow | Inflow on wide desktop (xl+) */}
        <td className="hidden @min-[880px]/register:table-cell py-3 pl-2 pr-3 text-right tabular-nums font-medium text-slate-800 dark:text-slate-100">
          {isOutflow ? formatCurrency(Math.abs(tx.amount)) : ''}
        </td>
        <td className="hidden @min-[880px]/register:table-cell py-3 pl-2 pr-4 text-right tabular-nums font-semibold text-money-positive-ink">
          {isInflow ? formatCurrency(tx.amount) : ''}
        </td>
        {showRunningBalance && (
          <td
            className={`py-3 pl-2 pr-4 text-right tabular-nums text-xs font-semibold ${
              (tx.running_balance ?? 0) < 0
                ? 'text-money-danger-ink'
                : 'text-money-muted dark:text-slate-400'
            }`}
          >
            {tx.running_balance !== undefined ? formatCurrency(tx.running_balance) : '—'}
          </td>
        )}
        <td className="py-3 pl-1 pr-4 text-center">
          <ClearedToggleButton status={tx.status} onClick={(e) => onToggleCleared(e, tx)} />
        </td>
      </tr>
    );
  };

  const renderMobileRow = (tx: Transaction) => {
    const flagMeta = getFlagMeta(tx.flag);
    const dotColor = tx.group_name ? groupColorByName.get(tx.group_name) : undefined;
    const isEditingCat =
      editingCatTarget?.txId === tx.id && editingCatTarget.view === 'mobile';
    const catCurrentVal = tx.is_income ? 'income' : tx.category_id ? String(tx.category_id) : '';
    const payeeTitle =
      tx.payee ||
      (tx.transfer_account_name ? `Transfer: ${tx.transfer_account_name}` : 'Untitled');
    const initial = (payeeTitle.trim()[0] || '?').toUpperCase();

    return (
      <SwipeableMobileRow
        key={tx.id}
        tx={tx}
        onSwipeClear={() => {
          const synthetic = { stopPropagation: () => {} } as React.MouseEvent;
          onToggleCleared(synthetic, tx);
        }}
        onSwipeDelete={() => handleSingleDeleteWithUndo(tx)}
      >
        <div
          {...dragCategoryProps(tx)}
          onClick={() => onEditTransaction(tx)}
          className={`min-h-[68px] px-4 py-3 flex items-center justify-between gap-3 active:bg-money-field dark:active:bg-slate-800/50 cursor-pointer ${tx.id === selectedTransactionId ? 'bg-money-accent-soft dark:bg-money-primary/15' : ''}`}
        >
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <div className="relative shrink-0">
              <PayeeLogo
                name={payeeTitle}
                logoDomain={tx.payee_logo_domain}
                isTransfer={!!tx.transfer_account_id}
                size="md"
              />
              {flagMeta && (
                <span
                  className={`absolute -top-0.5 -right-0.5 h-3 w-3 rounded-full ring-2 ring-money-paper ${flagMeta.dotClass}`}
                />
              )}
            </div>

            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="flex items-center gap-1.5 min-w-0">
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    onEditTransaction(tx);
                  }}
                  className="block max-w-full truncate rounded-sm text-left text-sm font-semibold text-slate-900 dark:text-slate-100 cursor-pointer"
                >
                  {payeeTitle}
                </button>
                {(tx.attachments?.length ?? 0) > 0 && (
                  <span className="inline-flex items-center px-1 py-0.2 rounded bg-money-inset text-money-accent text-[10px] font-bold shrink-0">
                    <Paperclip className="w-2.5 h-2.5" />
                  </span>
                )}
                {hasMultipleCreators && tx.created_by_name && (
                  <span
                    title={`Recorded by ${tx.created_by_name}`}
                    className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-money-inset border border-money-line text-[9px] font-bold text-money-muted shrink-0"
                  >
                    {tx.created_by_name[0]?.toUpperCase()}
                  </span>
                )}
              </div>
              {tx.memo && (
                <div className="text-[11px] text-money-muted truncate">{tx.memo}</div>
              )}
              <div
                className="flex flex-wrap items-center gap-1.5 pt-0.5"
                onClick={(e) => {
                  if (isEditingCat) e.stopPropagation();
                }}
              >
                {isEditingCat ? (
                  <div className="w-44">
                    <CategoryCombobox
                      size="xs"
                      autoOpen
                      value={catCurrentVal}
                      onChange={(val) => handleInlineCategoryAssign(tx, val)}
                      onCancel={() => setEditingCatTarget(null)}
                      categoryGroups={categoryGroups}
                      includeUncategorized
                      uncategorizedLabel="Uncategorized"
                      includeIncome
                      incomeLabel="Inflow: Ready to Assign"
                      placeholder="Pick category..."
                    />
                  </div>
                ) : (
                  <CategoryBadge
                    tx={tx}
                    dotColor={dotColor}
                    clickable={canCategorizeTransaction(tx)}
                    onClick={(e) => {
                      e.stopPropagation();
                      setEditingCatTarget({ txId: tx.id, view: 'mobile' });
                    }}
                  />
                )}
                {showAccountColumn && tx.account_name && (
                  <span className="text-[11px] text-money-muted truncate max-w-[110px]">
                    · {tx.account_name}
                  </span>
                )}
                {!isDateGrouped && (
                  <span className="text-[11px] text-money-muted">· {formatDateShort(tx.date)}</span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <div className="text-right">
              <div
                className={`whitespace-nowrap text-sm font-bold tabular-nums ${
                  tx.amount > 0
                    ? 'text-money-positive-ink'
                    : 'text-slate-900 dark:text-slate-100'
                }`}
              >
                {formatCurrency(tx.amount, { showSign: tx.amount > 0 })}
              </div>
              {showRunningBalance && tx.running_balance !== undefined && (
                <div className="text-[10px] tabular-nums text-money-muted">
                  {formatCurrency(tx.running_balance)}
                </div>
              )}
            </div>
            <ClearedToggleButton touch status={tx.status} onClick={(e) => onToggleCleared(e, tx)} />
          </div>
        </div>
      </SwipeableMobileRow>
    );
  };

  return (
    <div
      tabIndex={0}
      onKeyDown={handleRegisterKeyDown}
      className="money-register @container/register bg-money-paper mx-3 my-2.5 sm:mx-4 md:mx-6 sm:my-4 rounded-2xl border border-money-line overflow-hidden outline-none"
      onClick={() => setFlagPopoverId(null)}
    >
      {/* Filtered Summary Strip */}
      {showSummaryBar && !loading && (
        <div className="px-4 md:px-6 py-2 bg-money-accent-soft border-b border-money-focus/35 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-bold text-money-navy dark:text-indigo-200 tabular-nums">
            {summaryStats.count} transaction{summaryStats.count === 1 ? '' : 's'}
          </span>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 tabular-nums">
            <span className="text-slate-600 dark:text-slate-300">
              Outflow <strong className="text-slate-900 dark:text-white">{formatCurrency(summaryStats.outflow)}</strong>
            </span>
            <span className="text-slate-600 dark:text-slate-300">
              Inflow{' '}
              <strong className="text-money-positive-ink">
                {formatCurrency(summaryStats.inflow)}
              </strong>
            </span>
            <span className="text-slate-600 dark:text-slate-300">
              Net{' '}
              <strong
                className={
                  summaryStats.net >= 0
                    ? 'text-money-positive-ink'
                    : 'text-money-danger-ink'
                }
              >
                {formatCurrency(summaryStats.net, { showSign: true })}
              </strong>
            </span>
          </div>
        </div>
      )}

      {/* Bulk Selection Action Bar */}
      {selectedIds.size > 0 && (
        <div className="sticky top-0 z-20 px-4 md:px-6 py-2 bg-money-navy text-white flex flex-wrap items-center justify-between gap-2 text-xs shadow-sm">
          <div className="flex items-center gap-3">
            <span className="font-bold">{selectedIds.size} selected</span>
            <span className="px-2 py-0.5 rounded-full bg-white/15 font-bold tabular-nums">
              Selected Total: {formatCurrency(selectedTotalCents, { showSign: true })}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={bulkBusy}
              onClick={() =>
                runBulkAction(
                  { action: 'set_status', status: 'cleared' },
                  `Marked ${selectedIds.size} cleared`
                )
              }
              className="px-2.5 py-1 rounded-md bg-white/10 hover:bg-white/20 font-semibold flex items-center gap-1 cursor-pointer"
            >
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-300" /> Clear
            </button>
            <button
              type="button"
              disabled={bulkBusy}
              onClick={() =>
                runBulkAction(
                  { action: 'set_status', status: 'uncleared' },
                  `Marked ${selectedIds.size} uncleared`
                )
              }
              className="px-2.5 py-1 rounded-md bg-white/10 hover:bg-white/20 font-semibold flex items-center gap-1 cursor-pointer"
            >
              <Circle className="w-3.5 h-3.5" /> Unclear
            </button>

            <div className="flex items-center gap-1">
              <Tag className="w-3.5 h-3.5 text-indigo-300 hidden sm:block" />
              <select
                value={bulkCategoryVal}
                disabled={bulkBusy}
                onChange={(e) => {
                  const val = e.target.value;
                  setBulkCategoryVal(val);
                  if (!val) return;
                  if (val === 'income') {
                    runBulkAction(
                      { action: 'set_category', is_income: true, category_id: null },
                      `Categorized ${selectedIds.size} as Income`
                    );
                  } else if (val === 'uncat') {
                    runBulkAction(
                      { action: 'set_category', is_income: false, category_id: null },
                      `Cleared category on ${selectedIds.size}`
                    );
                  } else {
                    runBulkAction(
                      { action: 'set_category', is_income: false, category_id: Number(val) },
                      `Categorized ${selectedIds.size} transactions`
                    );
                  }
                }}
                className="px-2 py-1 rounded-md bg-white/10 hover:bg-white/20 text-white text-xs outline-none cursor-pointer"
              >
                <option value="" className="text-slate-900">
                  Categorize...
                </option>
                <option value="income" className="text-slate-900">
                  Inflow: Ready to Assign
                </option>
                <option value="uncat" className="text-slate-900">
                  Uncategorized
                </option>
                {categoryGroups.map((g) => (
                  <optgroup key={g.id} label={g.name} className="text-slate-900">
                    {g.categories.map((c) => (
                      <option key={c.id} value={c.id} className="text-slate-900">
                        {c.name}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </div>

            <select
              value={bulkFlagVal}
              disabled={bulkBusy}
              onChange={(e) => {
                const val = e.target.value;
                setBulkFlagVal(val);
                if (!val) return;
                runBulkAction(
                  { action: 'set_flag', flag: val === 'clear' ? null : val },
                  val === 'clear' ? `Cleared flags on ${selectedIds.size}` : `Flagged ${selectedIds.size} ${val}`
                );
              }}
              className="px-2 py-1 rounded-md bg-white/10 hover:bg-white/20 text-white text-xs outline-none cursor-pointer"
            >
              <option value="" className="text-slate-900">
                Flag...
              </option>
              <option value="clear" className="text-slate-900">
                Clear Flag
              </option>
              {FLAG_COLORS.map((f) => (
                <option key={f.id} value={f.id} className="text-slate-900">
                  {f.label}
                </option>
              ))}
            </select>

            <button
              type="button"
              disabled={bulkBusy}
              onClick={() =>
                runBulkAction({ action: 'delete' }, `Deleted ${selectedIds.size} transactions`)
              }
              className="px-2.5 py-1 rounded-md bg-money-danger/80 hover:bg-money-danger font-bold flex items-center gap-1 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" /> Delete
            </button>

            <button
              type="button"
              onClick={() => {
                setSelectedIds(new Set());
                onExitSelectionMode?.();
              }}
              className="p-1 rounded-md hover:bg-white/15 cursor-pointer"
              title="Clear selection"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Tablet (iPad Portrait) & Desktop Spreadsheet Register Table (sm+) */}
      <div className={useCompactList ? 'hidden' : `money-register-table-wrap hidden overflow-x-auto sm:block ${useTabletList ? 'min-[900px]:max-[1440px]:pointer-coarse:hidden' : ''}`}>
        <table className="money-register-table w-full border-collapse text-left">
          <thead className="money-register-column-head">
            <tr className="bg-money-inset border-b border-money-line text-[11px] font-bold uppercase tracking-wider text-money-muted select-none">
              {showCheckboxCol && (
                <th className="py-2.5 pl-4 pr-1 w-[34px]">
                  <input
                    type="checkbox"
                    checked={allSelected}
                    onChange={toggleSelectAll}
                    aria-label="Select all transactions"
                    className="h-3.5 w-3.5 accent-money-focus rounded cursor-pointer"
                  />
                </th>
              )}
              <th
                className={`hidden @min-[880px]/register:table-cell py-2.5 w-[28px] text-center ${
                  showCheckboxCol ? 'px-1' : 'pl-3 pr-1'
                }`}
                title="Flag"
              >
                <Flag className="w-3 h-3 mx-auto opacity-40" />
              </th>
              {showAccountColumn && (
                <th
                  className={`py-2.5 px-2 font-bold w-[116px] @min-[880px]/register:w-[136px] ${
                    !showCheckboxCol ? 'pl-4 @min-[880px]/register:pl-2' : ''
                  }`}
                >
                  Account
                </th>
              )}
              {!isDateGrouped && (
                <SortHeader
                  field="date"
                  label="Date"
                  className={`px-2 w-[90px] ${
                    !showCheckboxCol && !showAccountColumn ? 'pl-4 @min-[880px]/register:pl-2' : ''
                  }`}
                />
              )}
              <SortHeader
                field="payee"
                label="Payee"
                className={
                  !showCheckboxCol && !showAccountColumn && isDateGrouped
                    ? 'pl-4 pr-2 @min-[880px]/register:pl-2'
                    : 'px-2'
                }
              />
              <SortHeader field="category" label="Category" className="px-2 w-[152px] @min-[880px]/register:w-[190px]" />
              <th className="py-2.5 px-2 font-bold hidden @min-[880px]/register:table-cell">Memo</th>
              <SortHeader
                field="outflow"
                label="Amount"
                className="@min-[880px]/register:hidden pl-2 pr-4 text-right w-[124px]"
              />
              <SortHeader
                field="outflow"
                label="Outflow"
                className="hidden @min-[880px]/register:table-cell pl-2 pr-3 text-right w-[104px]"
              />
              <SortHeader
                field="inflow"
                label="Inflow"
                className="hidden @min-[880px]/register:table-cell pl-2 pr-4 text-right w-[104px]"
              />
              {showRunningBalance && (
                <th className="py-2.5 pl-2 pr-4 font-bold text-right w-[108px]">Balance</th>
              )}
              <SortHeader field="status" label="C" className="pl-1 pr-4 text-center w-[52px]" />
            </tr>
          </thead>

          <tbody className="divide-y divide-money-divider dark:divide-slate-800/70 text-[13px]">
            {/* Inline Quick-Add Row (sm+) */}
            {inlineAddOpen && (
              <>
                <tr
                  onKeyDown={handleInlineKeyDown}
                  onKeyUp={handleInlineKeyUp}
                  style={{ boxShadow: 'inset 3px 0 0 var(--money-focus)' }}
                  className="bg-money-accent-soft border-b border-money-focus/30"
                >
                  {showCheckboxCol && <td className="py-2 pl-4 pr-1" />}
                  <td
                    className={`hidden @min-[880px]/register:table-cell py-2 text-center ${
                      showCheckboxCol ? 'px-1' : 'pl-3 pr-1'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        const idx = flag ? FLAG_COLORS.findIndex((f) => f.id === flag) : -1;
                        setFlag(idx + 1 < FLAG_COLORS.length ? FLAG_COLORS[idx + 1].id : null);
                      }}
                      title="Cycle flag color"
                      className="p-1 cursor-pointer"
                    >
                      <Flag
                        className={`w-3.5 h-3.5 ${
                          getFlagMeta(flag)?.textClass || 'text-slate-300 dark:text-slate-600'
                        }`}
                        fill={flag ? 'currentColor' : 'none'}
                      />
                    </button>
                  </td>
                  {showAccountColumn && (
                    <td className={`py-2 px-1.5 ${!showCheckboxCol ? 'pl-4 @min-[880px]/register:pl-1.5' : ''}`}>
                      <select
                        value={accountId}
                        onChange={(e) => setAccountId(Number(e.target.value))}
                        className="w-full px-2 py-1 rounded-md bg-money-elevated border border-money-line text-xs outline-none focus:border-money-focus"
                      >
                        {accounts.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name}
                          </option>
                        ))}
                      </select>
                    </td>
                  )}
                  {!isDateGrouped && (
                    <td
                      className={`py-2 px-1.5 ${
                        !showCheckboxCol && !showAccountColumn ? 'pl-4 @min-[880px]/register:pl-1.5' : ''
                      }`}
                    >
                      <input
                        type="date"
                        value={date}
                        onChange={(e) => setDate(e.target.value)}
                        className="w-full px-1.5 py-1 rounded-md bg-money-elevated border border-money-line text-xs outline-none focus:border-money-focus"
                      />
                    </td>
                  )}
                  <td
                    className={`py-2 pr-1.5 ${
                      !showCheckboxCol && !showAccountColumn && isDateGrouped
                        ? 'pl-4 @min-[880px]/register:pl-1.5'
                        : 'pl-1.5'
                    }`}
                  >
                    <div className="flex items-center gap-1.5">
                      {isDateGrouped && (
                        <input
                          type="date"
                          value={date}
                          onChange={(e) => setDate(e.target.value)}
                          className="w-[112px] shrink-0 px-1.5 py-1 rounded-md bg-money-elevated border border-money-line text-xs outline-none focus:border-money-focus"
                        />
                      )}
                      <PayeeCombobox
                        autoFocus
                        size="sm"
                        className="flex-1 min-w-0"
                        value={payee}
                        onChange={handlePayeeChange}
                        payees={payees}
                        disabled={categoryVal.startsWith('xfer:')}
                        placeholder="Type payee..."
                      />
                    </div>
                  </td>
                  <td className="py-2 px-1.5">
                    <CategoryCombobox
                      size="sm"
                      value={categoryVal}
                      onChange={(val) => {
                        setCategoryVal(val);
                        setCatTouched(true);
                      }}
                      categoryGroups={categoryGroups}
                      categoryValuePrefix="cat:"
                      includeUncategorized
                      uncategorizedLabel="Uncategorized"
                      includeIncome
                      incomeLabel="Inflow: Ready to Assign"
                      transferAccounts={accounts.filter((a) => a.id !== accountId && a.closed === 0)}
                      transferValuePrefix="xfer:"
                      placeholder="Type category..."
                    />
                  </td>
                  <td className="py-2 px-1.5 hidden @min-[880px]/register:table-cell">
                    <input
                      type="text"
                      placeholder="Memo"
                      value={memo}
                      onChange={(e) => setMemo(e.target.value)}
                      className="w-full px-2 py-1 rounded-md bg-money-elevated border border-money-line text-xs outline-none focus:border-money-focus"
                    />
                  </td>
                  {/* Compact Amount entry on < xl (Outflow / Inflow stacked or toggled) */}
                  <td className="@min-[880px]/register:hidden py-2 px-1.5">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          if (inflowStr) {
                            setOutflowStr(inflowStr);
                            setInflowStr('');
                          } else {
                            setInflowStr(outflowStr);
                            setOutflowStr('');
                          }
                        }}
                        title="Toggle Outflow (−) / Inflow (+)"
                        className={`h-7 w-7 shrink-0 rounded font-extrabold text-xs border cursor-pointer ${
                          inflowStr
                            ? 'bg-money-positive-soft border-emerald-300 text-money-positive-ink'
                            : 'bg-money-elevated border-money-line text-money-ink-secondary'
                        }`}
                      >
                        {inflowStr ? '+' : '−'}
                      </button>
                      <input
                        type="text"
                        inputMode="decimal"
                        placeholder="0.00"
                        value={inflowStr || outflowStr}
                        onChange={(e) => {
                          if (inflowStr) {
                            setInflowStr(e.target.value);
                          } else {
                            setOutflowStr(e.target.value);
                          }
                        }}
                        className="w-full px-2 py-1 rounded-md bg-money-elevated border border-money-line text-xs text-right tabular-nums outline-none focus:border-money-focus"
                      />
                    </div>
                  </td>
                  <td className="hidden @min-[880px]/register:table-cell py-2 px-1.5">
                    <input
                      type="text"
                      inputMode="decimal"
                      placeholder="0.00"
                      value={outflowStr}
                      onChange={(e) => {
                        setOutflowStr(e.target.value);
                        if (e.target.value) setInflowStr('');
                      }}
                      className="w-full px-2 py-1 rounded-md bg-money-elevated border border-money-line text-xs text-right tabular-nums outline-none focus:border-money-focus"
                    />
                  </td>
                  <td className="hidden @min-[880px]/register:table-cell py-2 px-1.5">
                    <input
                      type="text"
                      inputMode="decimal"
                      placeholder="0.00"
                      value={inflowStr}
                      onChange={(e) => {
                        setInflowStr(e.target.value);
                        if (e.target.value) setOutflowStr('');
                      }}
                      className="w-full px-2 py-1 rounded-md bg-money-elevated border border-money-line text-xs text-right tabular-nums outline-none focus:border-money-focus"
                    />
                  </td>
                  {showRunningBalance && <td className="py-2 px-1.5 text-right text-xs text-money-muted">—</td>}
                  <td className="py-2 pl-1.5 pr-4 text-center">
                    <button
                      type="button"
                      onClick={() => setCleared((v) => !v)}
                      title={cleared ? 'Cleared' : 'Uncleared'}
                      className={`inline-flex items-center justify-center h-6 w-6 rounded-full text-[11px] font-extrabold cursor-pointer ${
                        cleared
                          ? 'bg-money-positive text-white'
                          : 'border border-slate-400 text-money-muted bg-money-paper dark:bg-slate-900'
                      }`}
                    >
                      C
                    </button>
                  </td>
                </tr>

                <tr
                  style={{ boxShadow: 'inset 3px 0 0 var(--money-focus)' }}
                  className="bg-money-accent-soft border-b border-money-focus/30"
                >
                  <td colSpan={colSpan} className="px-4 py-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-3">
                        {onOpenFullAdd && (
                          <button
                            type="button"
                            onClick={() => {
                              onCloseInlineAdd();
                              onOpenFullAdd();
                            }}
                            className="text-xs font-semibold text-money-accent hover:underline cursor-pointer"
                          >
                            Need Splits or Transfer? Open Full Sheet →
                          </button>
                        )}
                        {inlineError && (
                          <span className="text-xs text-money-danger-ink font-medium">
                            {inlineError}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={onCloseInlineAdd}
                          className="px-2.5 py-1 rounded-md text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-money-paper/70 dark:hover:bg-slate-800 flex items-center gap-1 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" /> Cancel
                        </button>
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => submitInline(true)}
                          className="px-3 py-1 rounded-md bg-money-paper dark:bg-slate-800 border border-money-focus/40 text-money-accent text-xs font-bold flex items-center gap-1 hover:bg-money-primary/10 cursor-pointer disabled:opacity-60"
                        >
                          <Plus className="w-3.5 h-3.5" /> Save & Add Another
                        </button>
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => submitInline(false)}
                          className="px-3 py-1 rounded-md bg-money-primary hover:bg-money-primary-hover text-white text-xs font-bold flex items-center gap-1 shadow-2xs cursor-pointer disabled:opacity-60"
                        >
                          <Check className="w-3.5 h-3.5" /> {saving ? 'Saving...' : 'Save'}
                        </button>
                      </div>
                    </div>
                  </td>
                </tr>
              </>
            )}

            {loading && sortedTransactions.length === 0 ? (
              <tr>
                <td colSpan={colSpan} className="p-0">
                  <TransactionListSkeleton rows={6} />
                </td>
              </tr>
            ) : sortedTransactions.length === 0 ? (
              <tr>
                <td colSpan={colSpan} className="p-0">
                  <EmptyState
                    icon={<Receipt className="w-5 h-5" />}
                    title={emptyMessage}
                    description="Record a new transaction or clear active search filters to see ledger entries."
                  />
                </td>
              </tr>
            ) : isDateGrouped ? (
              dateGroups.map((group) => (
                <React.Fragment key={group.date}>
                  <tr className="money-register-date bg-money-inset/92 backdrop-blur-xs border-y border-money-line">
                    <td colSpan={colSpan} className="px-4 py-1.5">
                      <div className="flex items-center justify-between text-[11px]">
                        <button
                          type="button"
                          onClick={() => toggleSort('date')}
                          title="Click to toggle newest/oldest first"
                          className="font-bold uppercase tracking-wider text-money-ink-secondary flex items-center gap-1.5 hover:text-money-accent cursor-pointer"
                        >
                          <span>{formatDateGroupLabel(group.date)}</span>
                          <span className="px-1.5 py-0.2 rounded-full bg-money-paper border border-money-line text-[10px] font-semibold text-money-muted tabular-nums">
                            {group.items.length}
                          </span>
                        </button>
                        <div className="flex items-center gap-1.5 pr-[52px] tabular-nums">
                          <span className="text-[10px] uppercase tracking-wider font-semibold text-money-muted">
                            Net
                          </span>
                          <span
                            className={`font-bold text-xs ${
                              group.net > 0
                                ? 'text-money-positive-ink'
                                : 'text-money-ink-secondary'
                            }`}
                          >
                            {formatCurrency(group.net, { showSign: group.net > 0 })}
                          </span>
                        </div>
                      </div>
                    </td>
                  </tr>
                  {group.items.map(renderDesktopRow)}
                </React.Fragment>
              ))
            ) : (
              sortedTransactions.map(renderDesktopRow)
            )}
          </tbody>
        </table>

        {/* Grounded Register Footer */}
        {!loading && sortedTransactions.length > 0 && (
          <div className="px-4 py-2.5 bg-money-inset border-t border-money-line flex items-center justify-between text-[11px] text-money-muted">
            <span>
              Showing {sortedTransactions.length} transaction
              {sortedTransactions.length === 1 ? '' : 's'} · End of register
            </span>
            <span className="hidden md:inline">
              Click any category badge to recategorize inline
            </span>
          </div>
        )}
      </div>

      {/* Mobile Date-Grouped Register List (< sm, iPhone) with Swipe Actions */}
      <div className={useCompactList ? undefined : `sm:hidden ${useTabletList ? 'min-[900px]:max-[1440px]:pointer-coarse:block' : ''}`}>
        {loading && sortedTransactions.length === 0 ? (
          <TransactionListSkeleton rows={6} />
        ) : sortedTransactions.length === 0 ? (
          <EmptyState
            icon={<Receipt className="w-5 h-5" />}
            title={emptyMessage}
            description="Tap + below to record a transaction or clear active search filters."
          />
        ) : isDateGrouped ? (
          <div>
            {dateGroups.map((group) => (
              <div key={group.date}>
                <div className="money-register-date sticky top-0 z-10 px-4 py-1.5 bg-money-inset/92 backdrop-blur-sm border-y border-money-line flex items-center justify-between text-[11px]">
                  <span className="font-bold uppercase tracking-wider text-money-muted flex items-center gap-1.5">
                    <span>{formatDateGroupLabel(group.date)}</span>
                    <span className="px-1.5 py-0.2 rounded-full bg-money-paper border border-money-line text-[10px] font-semibold tabular-nums">
                      {group.items.length}
                    </span>
                  </span>
                  <span
                    className={`font-bold tabular-nums ${
                      group.net > 0
                        ? 'text-money-positive-ink'
                        : 'text-money-ink-secondary'
                    }`}
                  >
                    {formatCurrency(group.net, { showSign: group.net > 0 })}
                  </span>
                </div>
                <div className="divide-y divide-money-divider dark:divide-slate-800">
                  {group.items.map(renderMobileRow)}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="divide-y divide-money-divider dark:divide-slate-800">
            {sortedTransactions.map(renderMobileRow)}
          </div>
        )}
      </div>
    </div>
  );
}
