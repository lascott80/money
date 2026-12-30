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
} from 'lucide-react';
import { api } from '../lib/api';
import {
  evaluateCurrencyExpression,
  formatCurrency,
  formatDateGroupLabel,
  formatDateShort,
  getTodayISO,
} from '../lib/format';
import {
  FLAG_COLORS,
  type Account,
  type CategoryGroup,
  type FlagColor,
  type PayeeInfo,
  type Transaction,
} from '../lib/types';
import { useUndo } from '../context/UndoContext';
import { CategoryCombobox } from './CategoryCombobox';
import { PayeeCombobox } from './PayeeCombobox';

type SortField = 'date' | 'payee' | 'category' | 'outflow' | 'inflow' | 'status';

interface TransactionTableProps {
  transactions: Transaction[];
  loading: boolean;
  emptyMessage: string;
  showAccountColumn?: boolean;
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

const GROUP_DOT_COLORS = [
  '#3B5EDA',
  '#1EA85C',
  '#F59E0B',
  '#8B5CF6',
  '#EC4899',
  '#0EA5E9',
  '#14B8A6',
  '#F97316',
];

function getFlagMeta(flag: FlagColor | null | undefined) {
  if (!flag) return null;
  return FLAG_COLORS.find((f) => f.id === flag) ?? null;
}

function ClearedToggleButton({
  status,
  onClick,
}: {
  status: Transaction['status'];
  onClick: (e: React.MouseEvent) => void;
}) {
  if (status === 'reconciled') {
    return (
      <span
        onClick={(e) => e.stopPropagation()}
        title="Reconciled (Locked)"
        className="inline-flex items-center justify-center h-6 w-6 rounded-full bg-[#1EA85C]/15 text-[#148044] dark:text-emerald-400"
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
      className={`inline-flex items-center justify-center h-6 w-6 rounded-full text-[11px] font-extrabold transition cursor-pointer touch-manipulation ${
        cleared
          ? 'bg-[#1EA85C] text-white shadow-2xs'
          : 'border border-slate-300 dark:border-slate-600 text-slate-400 hover:border-[#1EA85C] hover:text-[#1EA85C]'
      }`}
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
      <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold bg-indigo-500/12 text-indigo-700 dark:text-indigo-300">
        Split ({tx.splits.length})
      </span>
    );
  }
  if (tx.is_income) {
    return (
      <button
        type="button"
        onClick={clickable ? onClick : undefined}
        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-[#D7F5E3] text-[#116A36] dark:bg-emerald-500/20 dark:text-emerald-300 ${wrapClass}`}
      >
        <span className="h-2 w-2 rounded-full bg-[#1EA85C] shrink-0" />
        Inflow: Ready to Assign
      </button>
    );
  }
  if (tx.transfer_account_id) {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
        <ArrowLeftRight className="w-3 h-3 text-[#3B5EDA] shrink-0" />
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
      <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-medium bg-slate-100/90 text-slate-500 dark:bg-slate-800/80 dark:text-slate-400">
        Opening Balance
      </span>
    );
  }
  if (tx.payee === 'Reconciliation Balance Adjustment') {
    return (
      <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-medium bg-slate-100/90 text-slate-500 dark:bg-slate-800/80 dark:text-slate-400">
        Reconciliation
      </span>
    );
  }
  if (tx.account_on_budget === 0) {
    return <span className="text-xs text-slate-400">Tracking</span>;
  }
  return (
    <button
      type="button"
      onClick={clickable ? onClick : undefined}
      title={clickable ? 'Click to assign category' : undefined}
      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-[#FEF0C7] text-[#9A5B04] border border-amber-300/70 dark:bg-amber-500/20 dark:border-amber-500/30 dark:text-amber-300 ${wrapClass}`}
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
    <div className="relative overflow-hidden bg-white dark:bg-[#0F1219]">
      {/* Revealed background action strips */}
      {offsetX > 0 && (
        <div className="absolute inset-y-0 left-0 w-28 bg-[#1EA85C] text-white flex items-center pl-4 gap-1.5 text-xs font-bold">
          <CheckCircle2 className="w-4 h-4" />
          {tx.status === 'cleared' ? 'Unclear' : 'Clear'}
        </div>
      )}
      {offsetX < 0 && (
        <div className="absolute inset-y-0 right-0 w-28 bg-[#E11D48] text-white flex items-center justify-end pr-4 gap-1.5 text-xs font-bold">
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
        className="relative bg-white dark:bg-[#0F1219]"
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
    categoryGroups.forEach((g, idx) => {
      m.set(g.name, GROUP_DOT_COLORS[idx % GROUP_DOT_COLORS.length]);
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

  // Inline click-to-categorize state
  const [editingCatTxId, setEditingCatTxId] = useState<number | null>(null);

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
    setEditingCatTxId(null);
    const prevCatId = tx.category_id;
    const prevIsIncome = tx.is_income === 1;

    const nextIsIncome = nextVal === 'income';
    const nextCatId = !nextIsIncome && nextVal ? Number(nextVal) : null;

    if (nextIsIncome === prevIsIncome && nextCatId === prevCatId) return;

    await api.patch(`/api/transactions/${tx.id}`, {
      category_id: nextCatId,
      is_income: nextIsIncome,
    });
    await onMutated();

    showToast(`Updated category for "${tx.payee || 'transaction'}"`, async () => {
      await api.patch(`/api/transactions/${tx.id}`, {
        category_id: prevCatId,
        is_income: prevIsIncome,
      });
      await onMutated();
    });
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
    } else if (e.key === 'Escape') {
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
              <ArrowUp className="w-3 h-3 text-[#3B5EDA]" />
            ) : (
              <ArrowDown className="w-3 h-3 text-[#3B5EDA]" />
            ))}
        </span>
      </th>
    );
  };

  const canInlineCategorize = (tx: Transaction) =>
    !tx.is_split &&
    !tx.transfer_account_id &&
    tx.payee !== 'Starting Balance' &&
    tx.payee !== 'Reconciliation Balance Adjustment';

  // Show checkboxes when selectionMode is active or items are selected
  const showCheckboxCol = selectionMode || selectedIds.size > 0;
  const colSpan = 12;

  const renderDesktopRow = (tx: Transaction) => {
    const isOutflow = tx.amount < 0;
    const isInflow = tx.amount > 0;
    const isSelected = selectedIds.has(tx.id);
    const flagMeta = getFlagMeta(tx.flag);
    const dotColor = tx.group_name ? groupColorByName.get(tx.group_name) : undefined;
    const isEditingCat = editingCatTxId === tx.id;
    const catCurrentVal = tx.is_income ? 'income' : tx.category_id ? String(tx.category_id) : '';
    const isSystemRow =
      tx.payee === 'Starting Balance' || tx.payee === 'Reconciliation Balance Adjustment';
    const payeeTitle =
      tx.payee ||
      (tx.transfer_account_name ? `Transfer: ${tx.transfer_account_name}` : 'Untitled');
    const initial = (payeeTitle.trim()[0] || '?').toUpperCase();

    return (
      <tr
        key={tx.id}
        onClick={() => onEditTransaction(tx)}
        className={`group/tr transition cursor-pointer ${
          isSelected
            ? 'bg-[#EEF2FF]/80 dark:bg-[#1B2444]/60'
            : isSystemRow
              ? 'bg-slate-50/55 dark:bg-slate-900/25 hover:bg-[#F4F6FA] dark:hover:bg-slate-800/40'
              : 'hover:bg-[#F4F6FA] dark:hover:bg-slate-800/40'
        }`}
      >
        {showCheckboxCol && (
          <td className="py-3 pl-4 pr-1" onClick={(e) => toggleRowSelected(e, tx.id)}>
            <input
              type="checkbox"
              checked={isSelected}
              onChange={() => {}}
              className="h-3.5 w-3.5 accent-[#3B5EDA] rounded cursor-pointer"
            />
          </td>
        )}
        {/* Desktop-only Flag column (hidden on iPad/tablet to avoid dead blank gutter) */}
        <td
          className={`hidden xl:table-cell py-3 text-center relative ${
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
              className="absolute left-7 top-1 z-30 flex items-center gap-1 p-1.5 rounded-lg bg-white dark:bg-[#181D2B] border border-slate-200 dark:border-slate-700 shadow-lg"
            >
              {FLAG_COLORS.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  title={f.label}
                  onClick={() => handleSetRowFlag(tx, f.id)}
                  className={`h-5 w-5 rounded-full ${f.dotClass} hover:scale-110 transition cursor-pointer ${
                    tx.flag === f.id ? 'ring-2 ring-offset-1 ring-[#3B5EDA]' : ''
                  }`}
                />
              ))}
              {tx.flag && (
                <button
                  type="button"
                  title="Clear flag"
                  onClick={() => handleSetRowFlag(tx, null)}
                  className="h-5 w-5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 flex items-center justify-center hover:bg-slate-200 cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          )}
        </td>
        {showAccountColumn && (
          <td
            className={`py-3 px-2 text-slate-600 dark:text-slate-300 font-medium truncate max-w-[132px] ${
              !showCheckboxCol ? 'pl-4 xl:pl-2' : ''
            }`}
          >
            {tx.account_name}
          </td>
        )}
        {!isDateGrouped && (
          <td
            className={`py-3 px-2 tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap ${
              !showCheckboxCol && !showAccountColumn ? 'pl-4 xl:pl-2' : ''
            }`}
          >
            {formatDateShort(tx.date)}
          </td>
        )}
        <td
          className={`py-3 pr-2 max-w-[290px] ${
            !showCheckboxCol && !showAccountColumn && isDateGrouped ? 'pl-4 xl:pl-2' : 'pl-2'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            {/* Compact Monarch-style Merchant / Type Avatar (especially helpful on iPad) */}
            <div className="relative shrink-0 xl:hidden">
              {tx.transfer_account_id ? (
                <div className="h-7 w-7 rounded-full bg-slate-100 dark:bg-slate-800 text-[#3B5EDA] dark:text-[#8CA4FF] flex items-center justify-center">
                  <ArrowLeftRight className="w-3.5 h-3.5" />
                </div>
              ) : isSystemRow ? (
                <div className="h-7 w-7 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-400 flex items-center justify-center text-[11px] font-bold">
                  {initial}
                </div>
              ) : tx.is_income || isInflow ? (
                <div className="h-7 w-7 rounded-full bg-[#D7F5E3] dark:bg-emerald-500/20 text-[#116A36] dark:text-emerald-300 flex items-center justify-center">
                  <ArrowDownLeft className="w-3.5 h-3.5" />
                </div>
              ) : (
                <div
                  className="h-7 w-7 rounded-full flex items-center justify-center text-[11px] font-extrabold text-white shadow-2xs"
                  style={{ backgroundColor: dotColor || '#64748B' }}
                >
                  {initial}
                </div>
              )}
              {flagMeta && (
                <span
                  title={`${flagMeta.label} flag`}
                  className={`absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-white dark:ring-[#0F1219] ${flagMeta.dotClass}`}
                />
              )}
            </div>

            <div className="min-w-0 flex-1">
              <div
                className={`truncate flex items-center gap-1.5 text-[13.5px] leading-snug ${
                  isSystemRow
                    ? 'font-medium text-slate-600 dark:text-slate-300'
                    : 'font-semibold text-slate-900 dark:text-slate-100'
                }`}
              >
                {tx.transfer_account_id && (
                  <ArrowLeftRight className="hidden xl:inline w-3.5 h-3.5 text-[#3B5EDA] shrink-0" />
                )}
                <span className="truncate">{payeeTitle}</span>
              </div>
              {tx.memo && (
                <div className="xl:hidden text-xs text-slate-400 truncate mt-0.5 leading-tight">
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
              onCancel={() => setEditingCatTxId(null)}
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
              clickable={canInlineCategorize(tx)}
              onClick={(e) => {
                e.stopPropagation();
                setEditingCatTxId(tx.id);
              }}
            />
          )}
        </td>
        <td className="py-3 px-2 text-slate-500 dark:text-slate-400 hidden xl:table-cell max-w-[220px] truncate">
          {tx.memo}
        </td>
        {/* Single unified right-aligned Amount column on iPad/tablet (< xl) */}
        <td
          className={`xl:hidden py-3 pl-2 pr-4 text-right tabular-nums text-[14px] font-bold whitespace-nowrap ${
            isInflow
              ? 'text-[#116A36] dark:text-emerald-400'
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
        <td className="hidden xl:table-cell py-3 pl-2 pr-3 text-right tabular-nums font-medium text-slate-800 dark:text-slate-100">
          {isOutflow ? formatCurrency(Math.abs(tx.amount)) : ''}
        </td>
        <td className="hidden xl:table-cell py-3 pl-2 pr-4 text-right tabular-nums font-semibold text-[#116A36] dark:text-emerald-400">
          {isInflow ? formatCurrency(tx.amount) : ''}
        </td>
        {showRunningBalance && (
          <td
            className={`py-3 pl-2 pr-4 text-right tabular-nums text-xs font-semibold ${
              (tx.running_balance ?? 0) < 0
                ? 'text-[#B91C1C] dark:text-red-400'
                : 'text-slate-500 dark:text-slate-400'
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
    const isEditingCat = editingCatTxId === tx.id;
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
          onClick={() => onEditTransaction(tx)}
          className="px-4 py-3 flex items-center justify-between gap-3 active:bg-slate-50 dark:active:bg-slate-800/50 cursor-pointer"
        >
          <div className="flex items-center gap-3 min-w-0 flex-1">
            {/* Monarch-style Payee / Type Avatar */}
            <div className="relative shrink-0">
              {tx.transfer_account_id ? (
                <div className="h-9 w-9 rounded-full bg-slate-100 dark:bg-slate-800 text-[#3B5EDA] dark:text-[#8CA4FF] flex items-center justify-center">
                  <ArrowLeftRight className="w-4 h-4" />
                </div>
              ) : tx.is_income || tx.amount > 0 ? (
                <div className="h-9 w-9 rounded-full bg-[#D7F5E3] dark:bg-emerald-500/20 text-[#116A36] dark:text-emerald-300 flex items-center justify-center">
                  <ArrowDownLeft className="w-4 h-4" />
                </div>
              ) : (
                <div
                  className="h-9 w-9 rounded-full flex items-center justify-center text-xs font-extrabold text-white shadow-2xs"
                  style={{ backgroundColor: dotColor || '#475569' }}
                >
                  {initial}
                </div>
              )}
              {flagMeta && (
                <span
                  className={`absolute -top-0.5 -right-0.5 h-3 w-3 rounded-full ring-2 ring-white dark:ring-[#0F1219] ${flagMeta.dotClass}`}
                />
              )}
            </div>

            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="text-[14px] font-semibold text-slate-900 dark:text-slate-100 truncate">
                {payeeTitle}
              </div>
              {tx.memo && (
                <div className="text-[11px] text-slate-400 truncate">{tx.memo}</div>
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
                      onCancel={() => setEditingCatTxId(null)}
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
                    clickable={canInlineCategorize(tx)}
                    onClick={(e) => {
                      e.stopPropagation();
                      setEditingCatTxId(tx.id);
                    }}
                  />
                )}
                {showAccountColumn && tx.account_name && (
                  <span className="text-[11px] text-slate-400 truncate max-w-[110px]">
                    · {tx.account_name}
                  </span>
                )}
                {!isDateGrouped && (
                  <span className="text-[11px] text-slate-400">· {formatDateShort(tx.date)}</span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <div className="text-right">
              <div
                className={`text-[14px] font-bold tabular-nums ${
                  tx.amount > 0
                    ? 'text-[#116A36] dark:text-emerald-400'
                    : 'text-slate-900 dark:text-slate-100'
                }`}
              >
                {formatCurrency(tx.amount, { showSign: tx.amount > 0 })}
              </div>
              {showRunningBalance && tx.running_balance !== undefined && (
                <div className="text-[10px] tabular-nums text-slate-400">
                  {formatCurrency(tx.running_balance)}
                </div>
              )}
            </div>
            <ClearedToggleButton status={tx.status} onClick={(e) => onToggleCleared(e, tx)} />
          </div>
        </div>
      </SwipeableMobileRow>
    );
  };

  return (
    <div
      className="bg-white dark:bg-[#0F1219] sm:mx-4 md:mx-6 sm:my-4 sm:rounded-xl sm:border sm:border-slate-200/90 dark:sm:border-slate-800 sm:shadow-2xs overflow-hidden"
      onClick={() => setFlagPopoverId(null)}
    >
      {/* Filtered Summary Strip */}
      {showSummaryBar && !loading && (
        <div className="px-4 md:px-6 py-2 bg-[#EEF2FF]/70 dark:bg-[#18203B] border-b border-indigo-200/70 dark:border-indigo-500/25 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-bold text-[#1E2952] dark:text-indigo-200 tabular-nums">
            {summaryStats.count} transaction{summaryStats.count === 1 ? '' : 's'}
          </span>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 tabular-nums">
            <span className="text-slate-600 dark:text-slate-300">
              Outflow <strong className="text-slate-900 dark:text-white">{formatCurrency(summaryStats.outflow)}</strong>
            </span>
            <span className="text-slate-600 dark:text-slate-300">
              Inflow{' '}
              <strong className="text-[#116A36] dark:text-emerald-400">
                {formatCurrency(summaryStats.inflow)}
              </strong>
            </span>
            <span className="text-slate-600 dark:text-slate-300">
              Net{' '}
              <strong
                className={
                  summaryStats.net >= 0
                    ? 'text-[#116A36] dark:text-emerald-400'
                    : 'text-[#B91C1C] dark:text-red-400'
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
        <div className="sticky top-0 z-20 px-4 md:px-6 py-2 bg-[#1E2952] text-white flex flex-wrap items-center justify-between gap-2 text-xs shadow-sm">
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
              className="px-2.5 py-1 rounded-md bg-rose-500/80 hover:bg-rose-500 font-bold flex items-center gap-1 cursor-pointer"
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
      <div className="hidden sm:block overflow-x-auto">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="bg-[#F7F8FA] dark:bg-[#141824] border-b border-slate-200 dark:border-slate-800 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 select-none">
              {showCheckboxCol && (
                <th className="py-2.5 pl-4 pr-1 w-[34px]">
                  <input
                    type="checkbox"
                    checked={allSelected}
                    onChange={toggleSelectAll}
                    aria-label="Select all transactions"
                    className="h-3.5 w-3.5 accent-[#3B5EDA] rounded cursor-pointer"
                  />
                </th>
              )}
              <th
                className={`hidden xl:table-cell py-2.5 w-[28px] text-center ${
                  showCheckboxCol ? 'px-1' : 'pl-3 pr-1'
                }`}
                title="Flag"
              >
                <Flag className="w-3 h-3 mx-auto opacity-40" />
              </th>
              {showAccountColumn && (
                <th
                  className={`py-2.5 px-2 font-bold w-[132px] ${
                    !showCheckboxCol ? 'pl-4 xl:pl-2' : ''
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
                    !showCheckboxCol && !showAccountColumn ? 'pl-4 xl:pl-2' : ''
                  }`}
                />
              )}
              <SortHeader
                field="payee"
                label="Payee"
                className={
                  !showCheckboxCol && !showAccountColumn && isDateGrouped
                    ? 'pl-4 pr-2 xl:pl-2'
                    : 'px-2'
                }
              />
              <SortHeader field="category" label="Category" className="px-2 w-[190px] md:w-[220px]" />
              <th className="py-2.5 px-2 font-bold hidden xl:table-cell">Memo</th>
              <SortHeader
                field="outflow"
                label="Amount"
                className="xl:hidden pl-2 pr-4 text-right w-[124px]"
              />
              <SortHeader
                field="outflow"
                label="Outflow"
                className="hidden xl:table-cell pl-2 pr-3 text-right w-[104px]"
              />
              <SortHeader
                field="inflow"
                label="Inflow"
                className="hidden xl:table-cell pl-2 pr-4 text-right w-[104px]"
              />
              {showRunningBalance && (
                <th className="py-2.5 pl-2 pr-4 font-bold text-right w-[108px]">Balance</th>
              )}
              <SortHeader field="status" label="C" className="pl-1 pr-4 text-center w-[52px]" />
            </tr>
          </thead>

          <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 text-[13px]">
            {/* Inline Quick-Add Row (sm+) */}
            {inlineAddOpen && (
              <>
                <tr
                  onKeyDown={handleInlineKeyDown}
                  className="bg-[#EEF2FF] dark:bg-[#1B2444] border-b border-[#3B5EDA]/30"
                >
                  {showCheckboxCol && <td className="py-2 pl-4 pr-1" />}
                  <td
                    className={`hidden xl:table-cell py-2 text-center ${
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
                    <td className={`py-2 px-1.5 ${!showCheckboxCol ? 'pl-4 xl:pl-1.5' : ''}`}>
                      <select
                        value={accountId}
                        onChange={(e) => setAccountId(Number(e.target.value))}
                        className="w-full px-2 py-1 rounded bg-white dark:bg-[#0F1219] border border-slate-300 dark:border-slate-600 text-xs outline-none focus:border-[#3B5EDA]"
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
                        !showCheckboxCol && !showAccountColumn ? 'pl-4 xl:pl-1.5' : ''
                      }`}
                    >
                      <input
                        type="date"
                        value={date}
                        onChange={(e) => setDate(e.target.value)}
                        className="w-full px-1.5 py-1 rounded bg-white dark:bg-[#0F1219] border border-slate-300 dark:border-slate-600 text-xs outline-none focus:border-[#3B5EDA]"
                      />
                    </td>
                  )}
                  <td
                    className={`py-2 pr-1.5 ${
                      !showCheckboxCol && !showAccountColumn && isDateGrouped
                        ? 'pl-4 xl:pl-1.5'
                        : 'pl-1.5'
                    }`}
                  >
                    <div className="flex items-center gap-1.5">
                      {isDateGrouped && (
                        <input
                          type="date"
                          value={date}
                          onChange={(e) => setDate(e.target.value)}
                          className="w-[112px] shrink-0 px-1.5 py-1 rounded bg-white dark:bg-[#0F1219] border border-slate-300 dark:border-slate-600 text-xs outline-none focus:border-[#3B5EDA]"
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
                  <td className="py-2 px-1.5 hidden xl:table-cell">
                    <input
                      type="text"
                      placeholder="Memo"
                      value={memo}
                      onChange={(e) => setMemo(e.target.value)}
                      className="w-full px-2 py-1 rounded bg-white dark:bg-[#0F1219] border border-slate-300 dark:border-slate-600 text-xs outline-none focus:border-[#3B5EDA]"
                    />
                  </td>
                  {/* Compact Amount entry on < xl (Outflow / Inflow stacked or toggled) */}
                  <td className="xl:hidden py-2 px-1.5">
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
                            ? 'bg-[#D7F5E3] border-emerald-300 text-[#116A36]'
                            : 'bg-white dark:bg-[#0F1219] border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-200'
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
                        className="w-full px-2 py-1 rounded bg-white dark:bg-[#0F1219] border border-slate-300 dark:border-slate-600 text-xs text-right tabular-nums outline-none focus:border-[#3B5EDA]"
                      />
                    </div>
                  </td>
                  <td className="hidden xl:table-cell py-2 px-1.5">
                    <input
                      type="text"
                      inputMode="decimal"
                      placeholder="0.00"
                      value={outflowStr}
                      onChange={(e) => {
                        setOutflowStr(e.target.value);
                        if (e.target.value) setInflowStr('');
                      }}
                      className="w-full px-2 py-1 rounded bg-white dark:bg-[#0F1219] border border-slate-300 dark:border-slate-600 text-xs text-right tabular-nums outline-none focus:border-[#3B5EDA]"
                    />
                  </td>
                  <td className="hidden xl:table-cell py-2 px-1.5">
                    <input
                      type="text"
                      inputMode="decimal"
                      placeholder="0.00"
                      value={inflowStr}
                      onChange={(e) => {
                        setInflowStr(e.target.value);
                        if (e.target.value) setOutflowStr('');
                      }}
                      className="w-full px-2 py-1 rounded bg-white dark:bg-[#0F1219] border border-slate-300 dark:border-slate-600 text-xs text-right tabular-nums outline-none focus:border-[#3B5EDA]"
                    />
                  </td>
                  {showRunningBalance && <td className="py-2 px-1.5 text-right text-xs text-slate-400">—</td>}
                  <td className="py-2 pl-1.5 pr-4 text-center">
                    <button
                      type="button"
                      onClick={() => setCleared((v) => !v)}
                      title={cleared ? 'Cleared' : 'Uncleared'}
                      className={`inline-flex items-center justify-center h-6 w-6 rounded-full text-[11px] font-extrabold cursor-pointer ${
                        cleared
                          ? 'bg-[#1EA85C] text-white'
                          : 'border border-slate-400 text-slate-500 bg-white dark:bg-slate-900'
                      }`}
                    >
                      C
                    </button>
                  </td>
                </tr>

                <tr className="bg-[#EEF2FF]/70 dark:bg-[#1B2444]/70 border-b border-[#3B5EDA]/30">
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
                            className="text-xs font-semibold text-[#3B5EDA] dark:text-[#8CA4FF] hover:underline cursor-pointer"
                          >
                            Need Splits or Transfer? Open Full Sheet →
                          </button>
                        )}
                        {inlineError && (
                          <span className="text-xs text-red-600 dark:text-red-400 font-medium">
                            {inlineError}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={onCloseInlineAdd}
                          className="px-2.5 py-1 rounded-md text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-white/70 dark:hover:bg-slate-800 flex items-center gap-1 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" /> Cancel
                        </button>
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => submitInline(true)}
                          className="px-3 py-1 rounded-md bg-white dark:bg-slate-800 border border-[#3B5EDA]/40 text-[#3B5EDA] dark:text-[#8CA4FF] text-xs font-bold flex items-center gap-1 hover:bg-[#3B5EDA]/10 cursor-pointer disabled:opacity-60"
                        >
                          <Plus className="w-3.5 h-3.5" /> Save & Add Another
                        </button>
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => submitInline(false)}
                          className="px-3 py-1 rounded-md bg-[#3B5EDA] hover:bg-[#2F4EC8] text-white text-xs font-bold flex items-center gap-1 shadow-2xs cursor-pointer disabled:opacity-60"
                        >
                          <Check className="w-3.5 h-3.5" /> {saving ? 'Saving...' : 'Save'}
                        </button>
                      </div>
                    </div>
                  </td>
                </tr>
              </>
            )}

            {loading ? (
              <tr>
                <td colSpan={colSpan} className="py-12 text-center text-sm text-slate-400">
                  Loading transactions...
                </td>
              </tr>
            ) : sortedTransactions.length === 0 ? (
              <tr>
                <td colSpan={colSpan} className="py-12 text-center text-sm text-slate-400">
                  {emptyMessage}
                </td>
              </tr>
            ) : isDateGrouped ? (
              dateGroups.map((group) => (
                <React.Fragment key={group.date}>
                  <tr className="bg-[#F4F6FA] dark:bg-[#151A27] border-y border-slate-200/80 dark:border-slate-800">
                    <td colSpan={colSpan} className="px-4 py-1.5">
                      <div className="flex items-center justify-between text-[11px]">
                        <button
                          type="button"
                          onClick={() => toggleSort('date')}
                          title="Click to toggle newest/oldest first"
                          className="font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 flex items-center gap-1.5 hover:text-[#3B5EDA] cursor-pointer"
                        >
                          <span>{formatDateGroupLabel(group.date)}</span>
                          <span className="px-1.5 py-0.2 rounded-full bg-slate-200/80 dark:bg-slate-800 text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                            {group.items.length}
                          </span>
                        </button>
                        <div className="flex items-center gap-1.5 pr-[52px] tabular-nums">
                          <span className="text-[10px] uppercase tracking-wider font-semibold text-slate-400">
                            Net
                          </span>
                          <span
                            className={`font-bold text-xs ${
                              group.net > 0
                                ? 'text-[#116A36] dark:text-emerald-400'
                                : 'text-slate-700 dark:text-slate-200'
                            }`}
                          >
                            {group.net > 0
                              ? `+${formatCurrency(group.net)}`
                              : group.net < 0
                                ? `−${formatCurrency(Math.abs(group.net))}`
                                : formatCurrency(0)}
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
          <div className="px-4 py-2.5 bg-[#F7F8FA]/80 dark:bg-[#141824] border-t border-slate-200/80 dark:border-slate-800 flex items-center justify-between text-[11px] text-slate-400">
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
      <div className="sm:hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-400">Loading transactions...</div>
        ) : sortedTransactions.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-400">{emptyMessage}</div>
        ) : isDateGrouped ? (
          <div>
            {dateGroups.map((group) => (
              <div key={group.date}>
                <div className="sticky top-0 z-10 px-4 py-1.5 bg-[#F4F6FA]/95 dark:bg-[#151A27]/95 backdrop-blur-sm border-y border-slate-200/80 dark:border-slate-800 flex items-center justify-between text-[11px]">
                  <span className="font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    {formatDateGroupLabel(group.date)}
                  </span>
                  <span
                    className={`font-bold tabular-nums ${
                      group.net > 0
                        ? 'text-[#116A36] dark:text-emerald-400'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {formatCurrency(group.net, { showSign: group.net > 0 })}
                  </span>
                </div>
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {group.items.map(renderMobileRow)}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {sortedTransactions.map(renderMobileRow)}
          </div>
        )}
      </div>
    </div>
  );
}
