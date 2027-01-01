import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Copy,
  FolderPlus,
  Layers,
  Plus,
  ChevronDown,
  ChevronRight as ChevronRightSmall,
  Pencil,
  AlertTriangle,
  ArrowRightLeft,
  ArrowUp,
  ArrowDown,
  Check,
  SlidersHorizontal,
  X,
  ChevronsDownUp,
  ChevronsUpDown,
  Sparkles,
  ExternalLink,
  GripVertical,
  Target,
  RefreshCw,
  StickyNote,
  MoreHorizontal,
  CalendarClock,
  CreditCard,
} from 'lucide-react';
import { AccountLogo } from '../components/BrandLogo';
import { useWideWorkspace } from '../lib/useWideWorkspace';
import { getSeriesColor } from '../lib/colors';
import { api } from '../lib/api';
import {
  centsToInputString,
  evaluateCurrencyExpression,
  formatCurrency,
  formatDateShort,
  formatMonthLabel,
  formatShortMonth,
  getCurrentMonth,
  getMonthRange,
  shiftMonth,
} from '../lib/format';
import { expandOccurrencesInRange } from '../lib/schedule';
import type {
  BudgetCategoryItem,
  BudgetGroupItem,
  MonthlyBudgetResponse,
  ScheduledTransaction,
  TargetMode,
  Transaction,
} from '../lib/types';
import { ResponsiveModal } from '../components/ResponsiveModal';
import { BudgetTableSkeleton, EmptyState, HeroAmount } from '../components/VisualPrimitives';
import { BudgetKeypad, type KeypadQuickAction } from '../components/BudgetKeypad';
import { TouchCurrencyField } from '../components/TouchCurrencyField';
import { BudgetProgressBar } from '../components/BudgetProgressBar';
import { useUndo } from '../context/UndoContext';

interface BudgetPageProps {
  initialTarget?: SelectedTarget;
  onReturnToReview?: () => void;
  refreshKey: number;
  scheduled?: ScheduledTransaction[];
  onDataChanged: () => void;
  onFilterCategory: (categoryId: number) => void;
  onOpenAllActivity: () => void;
}

type SelectedTarget =
  | { type: 'category'; groupId: number; categoryId: number }
  | { type: 'group'; groupId: number }
  | null;

interface BudgetTargetOption {
  key: string; // 'rta' | 'group:<id>' | 'category:<id>'
  targetType: 'rta' | 'group' | 'category';
  targetId: number;
  label: string;
  groupName?: string;
  budgeted: number;
  available: number;
  underfunded: number;
}

function getAvailablePillClass(
  available: number,
  budgeted: number,
  activity: number,
  underfunded: number
): string {
  if (available < 0) {
    return 'bg-money-danger-soft text-money-danger-ink ring-1 ring-inset ring-money-danger/25 font-bold dark:bg-money-danger/25';
  }
  if (underfunded > 0) {
    return 'bg-money-caution-soft text-money-caution-ink ring-1 ring-inset ring-money-caution/25 font-bold dark:bg-money-caution/25';
  }
  if (available > 0) {
    const spent = activity < 0 ? Math.abs(activity) : 0;
    const warn = budgeted > 0 && spent / budgeted >= 0.85;
    if (warn) {
      return 'bg-money-caution-soft text-money-caution-ink ring-1 ring-inset ring-money-caution/20 font-bold dark:bg-money-caution/25';
    }
    return 'bg-money-positive-soft text-money-positive-ink ring-1 ring-inset ring-money-positive/20 font-bold dark:bg-money-positive/20';
  }
  if (budgeted > 0 || activity !== 0) {
    return 'bg-money-inset text-slate-600 ring-1 ring-inset ring-money-line/85 font-semibold dark:bg-slate-800 dark:text-slate-300';
  }
  return 'bg-transparent text-slate-400 font-medium hover:bg-money-inset hover:text-slate-600 dark:text-slate-500';
}

function BudgetAmountCell({
  value,
  onSave,
  controlledEditing,
  controlledDraft,
  onDraftChange,
  onRequestEdit,
  onEndEdit,
  onNavigate,
  suppressBlurRef,
  externalKeypad = false,
  previewCents,
  align = 'right',
  placeholder = '0.00',
  touchPill = true,
}: {
  value: number;
  onSave: (cents: number) => Promise<void>;
  controlledEditing?: boolean;
  controlledDraft?: string;
  onDraftChange?: (val: string) => void;
  onRequestEdit?: () => void;
  onEndEdit?: () => void;
  onNavigate?: (delta: 1 | -1) => void;
  suppressBlurRef?: React.MutableRefObject<boolean>;
  externalKeypad?: boolean;
  previewCents?: number;
  align?: 'left' | 'right';
  placeholder?: string;
  touchPill?: boolean;
}) {
  const [localEditing, setLocalEditing] = useState(false);
  const [localDraft, setLocalDraft] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const pillRef = useRef<HTMLButtonElement>(null);

  const isControlled = controlledEditing !== undefined;
  const editing = isControlled ? controlledEditing : localEditing;
  const draft = controlledDraft !== undefined ? controlledDraft : localDraft;

  const setDraft = (next: string) => {
    if (onDraftChange) {
      onDraftChange(next);
    } else {
      setLocalDraft(next);
    }
  };

  useEffect(() => {
    if (!editing) return;
    if (externalKeypad) {
      requestAnimationFrame(() => {
        pillRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      });
      return;
    }
    if (controlledDraft === undefined) {
      setLocalDraft(centsToInputString(value));
    }
    requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
      inputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  }, [editing, externalKeypad]);

  const startEdit = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (onDraftChange) {
      onDraftChange(centsToInputString(value));
    } else {
      setLocalDraft(centsToInputString(value));
    }
    if (isControlled) {
      onRequestEdit?.();
    } else {
      setLocalEditing(true);
    }
  };

  const stopEdit = () => {
    if (isControlled) {
      onEndEdit?.();
    } else {
      setLocalEditing(false);
    }
  };

  const commit = async (navDelta?: 1 | -1) => {
    const trimmed = draft.trim();
    let next: number;
    if (trimmed.startsWith('+') || trimmed.startsWith('-')) {
      const delta = evaluateCurrencyExpression(trimmed);
      next = Math.max(0, value + delta);
    } else {
      next = Math.max(0, evaluateCurrencyExpression(trimmed));
    }

    if (navDelta && onNavigate) {
      onNavigate(navDelta);
    } else {
      stopEdit();
    }

    if (next !== value) {
      await onSave(next);
    }
  };

  if (editing && externalKeypad) {
    return (
      <button
        ref={pillRef}
        type="button"
        onClick={(e) => e.stopPropagation()}
        className={`min-w-[88px] sm:min-w-[100px] min-h-[34px] px-2.5 py-1 rounded-lg text-[13px] font-bold tabular-nums bg-money-accent-soft dark:bg-money-primary/25 border-2 border-money-focus text-money-navy dark:text-white shadow-xs transition ${
          align === 'right' ? 'text-right' : 'text-left'
        }`}
      >
        {formatCurrency(previewCents ?? value)}
      </button>
    );
  }

  if (editing) {
    return (
      <input
        ref={inputRef}
        autoFocus
        type="text"
        inputMode="decimal"
        value={draft}
        onClick={(e) => e.stopPropagation()}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          if (suppressBlurRef?.current) {
            suppressBlurRef.current = false;
            return;
          }
          commit();
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            commit(onNavigate ? 1 : undefined);
          } else if (e.key === 'Tab') {
            e.preventDefault();
            commit(onNavigate ? (e.shiftKey ? -1 : 1) : undefined);
          } else if (e.key === 'ArrowDown' && onNavigate) {
            e.preventDefault();
            commit(1);
          } else if (e.key === 'ArrowUp' && onNavigate) {
            e.preventDefault();
            commit(-1);
          } else if (e.key === 'Escape') {
            e.preventDefault();
            stopEdit();
          }
        }}
        placeholder={placeholder}
        className={`w-[92px] sm:w-[106px] min-h-[34px] xl:min-h-[28px] px-2.5 py-1 xl:py-0.5 text-[13px] font-semibold tabular-nums rounded-lg xl:rounded-md bg-money-elevated border-2 border-money-focus outline-none shadow-xs ${
          align === 'right' ? 'text-right' : 'text-left'
        }`}
      />
    );
  }

  return (
    <button
      ref={pillRef}
      type="button"
      onClick={startEdit}
      className={`min-w-[80px] sm:min-w-[92px] min-h-[34px] xl:min-h-[28px] px-2.5 py-1 xl:py-0.5 rounded-lg xl:rounded-md text-[13px] tabular-nums transition cursor-text select-none touch-manipulation ${
        touchPill
          ? value === 0
            ? 'border border-transparent bg-money-field/75 hover:bg-money-inset hover:border-money-line/80 active:border-money-focus active:bg-money-accent-soft/40 text-money-muted/80 font-medium xl:bg-transparent xl:hover:border-money-line xl:hover:bg-money-elevated'
            : 'border border-money-line bg-money-elevated text-money-ink font-bold shadow-[0_1px_2px_rgba(15,25,43,0.05)] hover:border-money-focus/65 active:border-money-focus active:bg-money-accent-soft/40 xl:border-transparent xl:bg-transparent xl:shadow-none xl:hover:border-money-line xl:hover:bg-money-elevated'
          : `border border-money-line bg-money-elevated shadow-[0_1px_1px_rgba(15,25,43,0.04)] hover:border-money-focus ${
              value === 0
                ? 'text-money-muted font-semibold'
                : 'text-money-ink font-bold'
            }`
      } ${align === 'right' ? 'text-right' : 'text-left'}`}
      title="Tap or click to edit (Enter/Tab moves to next row; supports 200+45 or +25)"
    >
      {formatCurrency(value)}
    </button>
  );
}

export function BudgetPage({
  initialTarget = null,
  onReturnToReview,
  refreshKey,
  scheduled = [],
  onDataChanged,
  onFilterCategory,
  onOpenAllActivity,
}: BudgetPageProps) {
  const { showToast } = useUndo();

  const [month, setMonthState] = useState(() => {
    const q = new URLSearchParams(window.location.search).get('month');
    if (q && /^\d{4}-\d{2}$/.test(q)) return q;
    return getCurrentMonth();
  });

  const setMonth = useCallback((nextOrUpdater: string | ((prev: string) => string)) => {
    setMonthState((prev) => {
      const next = typeof nextOrUpdater === 'function' ? nextOrUpdater(prev) : nextOrUpdater;
      const url = new URL(window.location.href);
      if (next === getCurrentMonth()) {
        url.searchParams.delete('month');
      } else {
        url.searchParams.set('month', next);
      }
      window.history.replaceState(null, '', url.pathname + url.search);
      return next;
    });
  }, []);
  const [data, setData] = useState<MonthlyBudgetResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [copying, setCopying] = useState(false);
  const [autoAssigning, setAutoAssigning] = useState(false);
  const [actionsMenuOpen, setActionsMenuOpen] = useState(false);
  const [collapsed, setCollapsed] = useState<Record<number, boolean>>({});
  const [filterMode, setFilterMode] = useState<'all' | 'underfunded' | 'overspent'>('all');
  const [selected, setSelected] = useState<SelectedTarget>(initialTarget);
  const wideWorkspace = useWideWorkspace();
  const [mobileDetailOpen, setMobileDetailOpen] = useState(Boolean(initialTarget) && !wideWorkspace);
  const [inspectorTx, setInspectorTx] = useState<Transaction[]>([]);
  const [loadingInspectorTx, setLoadingInspectorTx] = useState(false);

  // Keyboard & Touch Calculator Keypad flow across Assigned & Expected Income inputs
  const [activeEditKey, setActiveEditKey] = useState<string | null>(null);
  const [activeEditDraft, setActiveEditDraft] = useState('');
  const [keypadMode, setKeypadMode] = useState(false);
  const [keypadFresh, setKeypadFresh] = useState(true);
  const [organizeMode, setOrganizeMode] = useState(false);
  const suppressBlurRef = useRef(false);

  const shouldUseTouchKeypad = () =>
    typeof window !== 'undefined' &&
    (window.innerWidth < 1280 || window.matchMedia('(pointer: coarse)').matches);

  // Notes & Target draft in Inspector
  const [notesDraft, setNotesDraft] = useState('');
  const [targetDraft, setTargetDraft] = useState('');

  // Drag-and-drop state
  const [dragItem, setDragItem] = useState<
    { kind: 'group'; id: number } | { kind: 'category'; id: number; groupId: number } | null
  >(null);
  const [dragOverKey, setDragOverKey] = useState<string | null>(null);

  // Move Money modal state
  const [moveModal, setMoveModal] = useState<{
    opened: boolean;
    fromKey: string;
    toKey: string;
    amountStr: string;
    saving: boolean;
    error: string;
  }>({
    opened: false,
    fromKey: 'rta',
    toKey: '',
    amountStr: '',
    saving: false,
    error: '',
  });

  // Group / Category editor modal state
  const [groupModal, setGroupModal] = useState<{
    opened: boolean;
    group: BudgetGroupItem | null;
  }>({ opened: false, group: null });
  const [groupName, setGroupName] = useState('');
  const [groupMode, setGroupMode] = useState<'category' | 'group'>('category');
  const [groupTargetStr, setGroupTargetStr] = useState('');
  const [groupTargetType, setGroupTargetType] = useState<TargetMode>('monthly_set_aside');
  const [groupTargetMonth, setGroupTargetMonth] = useState('');
  const [groupRollover, setGroupRollover] = useState(false);
  const [groupNotes, setGroupNotes] = useState('');

  const [catModal, setCatModal] = useState<{
    opened: boolean;
    groupId: number;
    category: BudgetCategoryItem | null;
  }>({ opened: false, groupId: 0, category: null });
  const [catName, setCatName] = useState('');
  const [catGroupId, setCatGroupId] = useState(0);
  const [catTargetStr, setCatTargetStr] = useState('');
  const [catTargetType, setCatTargetType] = useState<TargetMode>('monthly_set_aside');
  const [catTargetMonth, setCatTargetMonth] = useState('');
  const [catRollover, setCatRollover] = useState(false);
  const [catNotes, setCatNotes] = useState('');

  const calendarPacePct = useMemo(() => {
    if (month !== getCurrentMonth()) return undefined;
    const now = new Date();
    const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    return Math.min(100, Math.max(0, (now.getDate() / daysInMonth) * 100));
  }, [month]);

  const handleSaveCcAllocation = async (accountId: number, cents: number, prevCents: number, cardName: string) => {
    await api.put('/api/budget/cc-allocation', { month, account_id: accountId, budgeted: cents });
    await loadBudget();
    onDataChanged();
    if (cents !== prevCents) {
      showToast(`Assigned ${formatCurrency(cents)} to ${cardName} Payment`, async () => {
        await api.put('/api/budget/cc-allocation', { month, account_id: accountId, budgeted: prevCents });
        await loadBudget();
        onDataChanged();
      });
    }
  };

  const loadBudget = useCallback(async () => {
    try {
      const res = await api.get<MonthlyBudgetResponse>(`/api/budget?month=${month}`);
      setData(res);
    } finally {
      setLoading(false);
    }
  }, [month]);

  useEffect(() => {
    loadBudget();
  }, [loadBudget, refreshKey]);

  const selectedGroup = selected ? data?.groups.find((g) => g.id === selected.groupId) ?? null : null;
  const selectedCategory =
    selected?.type === 'category'
      ? selectedGroup?.categories.find((c) => c.id === selected.categoryId) ?? null
      : null;

  // Keep inspector notes/target drafts synced when selection changes
  useEffect(() => {
    if (selectedCategory) {
      setNotesDraft(selectedCategory.notes || '');
      setTargetDraft(centsToInputString(selectedCategory.target_amount));
    } else if (selectedGroup) {
      setNotesDraft(selectedGroup.notes || '');
      setTargetDraft(centsToInputString(selectedGroup.target_amount));
    }
  }, [
    selectedCategory?.id,
    selectedCategory?.notes,
    selectedCategory?.target_amount,
    selectedGroup?.id,
    selectedGroup?.notes,
    selectedGroup?.target_amount,
  ]);

  // Load recent transactions for the selected category in the inspector
  useEffect(() => {
    if (!selected || selected.type !== 'category') {
      setInspectorTx([]);
      return;
    }
    let cancelled = false;
    setLoadingInspectorTx(true);
    api
      .get<{ transactions: Transaction[] }>(
        `/api/transactions?category_id=${selected.categoryId}&month=${month}&limit=8`
      )
      .then((res) => {
        if (!cancelled) setInspectorTx(res.transactions);
      })
      .finally(() => {
        if (!cancelled) setLoadingInspectorTx(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selected, month, refreshKey]);

  // All budgetable targets for Move Money
  const budgetTargetOptions = useMemo<BudgetTargetOption[]>(() => {
    if (!data) return [];
    const list: BudgetTargetOption[] = [
      {
        key: 'rta',
        targetType: 'rta',
        targetId: 0,
        label: 'Ready to Assign',
        budgeted: data.income.budgeted,
        available: data.summary.left_to_budget,
        underfunded: 0,
      },
    ];
    for (const g of data.groups) {
      if (g.budget_mode === 'group') {
        list.push({
          key: `group:${g.id}`,
          targetType: 'group',
          targetId: g.id,
          label: `${g.name} (Group)`,
          budgeted: g.budgeted,
          available: g.available,
          underfunded: g.underfunded,
        });
      } else {
        for (const c of g.categories) {
          list.push({
            key: `category:${c.id}`,
            targetType: 'category',
            targetId: c.id,
            label: c.name,
            groupName: g.name,
            budgeted: c.budgeted,
            available: c.available,
            underfunded: c.underfunded,
          });
        }
      }
    }
    return list;
  }, [data]);

  const overspentItems = useMemo(() => {
    if (!data) return [];
    const items: Array<{ key: string; name: string; available: number; select: SelectedTarget }> = [];
    for (const g of data.groups) {
      if (g.budget_mode === 'group') {
        if (g.available < 0) {
          items.push({ key: `group:${g.id}`, name: g.name, available: g.available, select: { type: 'group', groupId: g.id } });
        }
      } else {
        for (const c of g.categories) {
          if (c.available < 0) {
            items.push({
              key: `category:${c.id}`,
              name: c.name,
              available: c.available,
              select: { type: 'category', groupId: g.id, categoryId: c.id },
            });
          }
        }
      }
    }
    return items;
  }, [data]);

  const underfundedCount = useMemo(() => {
    if (!data) return 0;
    let count = 0;
    for (const g of data.groups) {
      if (g.budget_mode === 'group') {
        if (g.underfunded > 0) count++;
      } else {
        for (const c of g.categories) {
          if (c.underfunded > 0) count++;
        }
      }
    }
    return count;
  }, [data]);

  const displayedGroups = useMemo(() => {
    if (!data) return [];
    if (filterMode === 'all') return data.groups;
    return data.groups
      .map((g) => {
        if (filterMode === 'overspent') {
          if (g.budget_mode === 'group') return g.available < 0 ? g : null;
          const badCats = g.categories.filter((c) => c.available < 0);
          return badCats.length > 0 ? { ...g, categories: badCats } : null;
        }
        if (filterMode === 'underfunded') {
          if (g.budget_mode === 'group') return g.underfunded > 0 ? g : null;
          const underCats = g.categories.filter((c) => c.underfunded > 0);
          return underCats.length > 0 ? { ...g, categories: underCats } : null;
        }
        return g;
      })
      .filter((g): g is BudgetGroupItem => g !== null);
  }, [data, filterMode]);

  // Ordered visible editable Assigned cells for Enter/Tab/Arrow keyboard navigation
  const editableKeys = useMemo(() => {
    const keys: string[] = [];
    for (const g of displayedGroups) {
      if (g.budget_mode === 'group') {
        keys.push(`group:${g.id}`);
      } else if (!(collapsed[g.id] ?? false)) {
        for (const c of g.categories) {
          keys.push(`category:${c.id}`);
        }
      }
    }
    return keys;
  }, [displayedGroups, collapsed]);

  const selectByEditKey = useCallback(
    (key: string) => {
      if (!data) return;
      if (key.startsWith('group:')) {
        const gid = Number(key.slice(6));
        setSelected({ type: 'group', groupId: gid });
      } else if (key.startsWith('category:')) {
        const cid = Number(key.slice(9));
        for (const g of data.groups) {
          if (g.categories.some((c) => c.id === cid)) {
            setSelected({ type: 'category', groupId: g.id, categoryId: cid });
            break;
          }
        }
      }
    },
    [data]
  );

  // Active editing target details (powers both Desktop Quick-Assign and Touch Calculator Keypad)
  const activeEditTarget = useMemo(() => {
    if (!activeEditKey || !data) return null;
    if (activeEditKey === 'income') {
      return {
        key: 'income',
        targetType: 'income' as const,
        targetId: 0,
        name: 'Expected Income',
        groupName: formatMonthLabel(month),
        budgeted: data.income.budgeted,
        activity: data.income.actual,
        available: data.summary.left_to_budget,
        targetAmount: 0,
        underfunded: 0,
      };
    }
    if (activeEditKey.startsWith('group:')) {
      const gid = Number(activeEditKey.slice(6));
      const g = data.groups.find((x) => x.id === gid);
      if (!g) return null;
      return {
        key: activeEditKey,
        targetType: 'group' as const,
        targetId: g.id,
        name: g.name,
        groupName: 'Group Pool',
        budgeted: g.budgeted,
        activity: g.activity,
        available: g.available,
        targetAmount: g.target_amount,
        underfunded: g.underfunded,
      };
    }
    if (activeEditKey.startsWith('category:')) {
      const cid = Number(activeEditKey.slice(9));
      for (const g of data.groups) {
        const c = g.categories.find((x) => x.id === cid);
        if (c) {
          return {
            key: activeEditKey,
            targetType: 'category' as const,
            targetId: c.id,
            name: c.name,
            groupName: g.name,
            budgeted: c.budgeted,
            activity: c.activity,
            available: c.available,
            targetAmount: c.target_amount,
            underfunded: c.underfunded,
          };
        }
      }
    }
    return null;
  }, [activeEditKey, data, month]);

  const getValueForEditKey = useCallback(
    (key: string): number => {
      if (!data) return 0;
      if (key === 'income') return data.income.budgeted;
      if (key.startsWith('group:')) {
        const gid = Number(key.slice(6));
        return data.groups.find((g) => g.id === gid)?.budgeted ?? 0;
      }
      if (key.startsWith('category:')) {
        const cid = Number(key.slice(9));
        for (const g of data.groups) {
          const c = g.categories.find((x) => x.id === cid);
          if (c) return c.budgeted;
        }
      }
      return 0;
    },
    [data]
  );

  const evaluateActiveDraftCents = (baseValue: number, rawDraft: string): number => {
    const trimmed = rawDraft.trim();
    if (!trimmed) return 0;
    if (trimmed.startsWith('+') || trimmed.startsWith('-')) {
      return Math.max(0, baseValue + evaluateCurrencyExpression(trimmed));
    }
    return Math.max(0, evaluateCurrencyExpression(trimmed));
  };

  const activePreviewCents = activeEditTarget
    ? evaluateActiveDraftCents(activeEditTarget.budgeted, activeEditDraft)
    : 0;

  const navigateEditCell = (currentKey: string, delta: 1 | -1) => {
    const idx = editableKeys.indexOf(currentKey);
    if (idx === -1) {
      setActiveEditKey(null);
      setKeypadMode(false);
      return;
    }
    const nextIdx = idx + delta;
    if (nextIdx >= 0 && nextIdx < editableKeys.length) {
      const nextKey = editableKeys[nextIdx];
      const nextVal = getValueForEditKey(nextKey);
      setActiveEditKey(nextKey);
      setActiveEditDraft(keypadMode ? (nextVal > 0 ? centsToInputString(nextVal) : '') : centsToInputString(nextVal));
      setKeypadFresh(true);
      selectByEditKey(nextKey);
    } else {
      setActiveEditKey(null);
      setKeypadMode(false);
    }
  };

  const commitActiveEdit = async (navDelta?: 1 | -1) => {
    if (!activeEditTarget) return;
    suppressBlurRef.current = true;
    requestAnimationFrame(() => {
      suppressBlurRef.current = false;
    });
    const nextCents = evaluateActiveDraftCents(activeEditTarget.budgeted, activeEditDraft);
    const { key, targetType, targetId, budgeted, name } = activeEditTarget;
    if (navDelta && targetType !== 'income') {
      navigateEditCell(key, navDelta);
    } else {
      setActiveEditKey(null);
      setKeypadMode(false);
    }
    if (nextCents !== budgeted) {
      if (targetType === 'income') {
        await handleSaveIncomeBudget(nextCents);
      } else {
        await handleSaveAllocation(targetType, targetId, nextCents, budgeted, name);
      }
    }
  };

  const beginEditCell = async (key: string, currentCents: number, selectTarget?: SelectedTarget) => {
    // If switching directly from another touch keypad cell, save the previous one first
    if (keypadMode && activeEditTarget && activeEditTarget.key !== key) {
      const prevCents = evaluateActiveDraftCents(activeEditTarget.budgeted, activeEditDraft);
      if (prevCents !== activeEditTarget.budgeted) {
        if (activeEditTarget.targetType === 'income') {
          await handleSaveIncomeBudget(prevCents);
        } else {
          await handleSaveAllocation(
            activeEditTarget.targetType,
            activeEditTarget.targetId,
            prevCents,
            activeEditTarget.budgeted,
            activeEditTarget.name
          );
        }
      }
    }
    const useKeypad = shouldUseTouchKeypad();
    setKeypadMode(useKeypad);
    setKeypadFresh(true);
    setActiveEditDraft(useKeypad ? (currentCents > 0 ? centsToInputString(currentCents) : '') : centsToInputString(currentCents));
    setActiveEditKey(key);
    if (selectTarget) setSelected(selectTarget);
  };

  const handleKeypadKey = (token: string) => {
    if (!activeEditTarget) return;
    if (token === 'clear') {
      setActiveEditDraft('');
      setKeypadFresh(false);
      return;
    }
    if (token === 'backspace') {
      setKeypadFresh(false);
      setActiveEditDraft((prev) => prev.slice(0, -1));
      return;
    }
    if (token === '+' || token === '-') {
      setKeypadFresh(false);
      setActiveEditDraft((prev) => {
        const trimmed = prev.trim();
        if (!trimmed) return activeEditTarget.budgeted > 0 ? `${centsToInputString(activeEditTarget.budgeted)}${token}` : '';
        if (trimmed.endsWith('+') || trimmed.endsWith('-')) return `${trimmed.slice(0, -1)}${token}`;
        return `${trimmed}${token}`;
      });
      return;
    }

    // Digits or decimal point
    setActiveEditDraft((prev) => {
      const base = keypadFresh ? '' : prev;
      // Split on last operator to validate current number segment
      const parts = base.split(/[+-]/);
      const currentSegment = parts[parts.length - 1] ?? '';

      if (token === '.') {
        if (currentSegment.includes('.')) return base;
        return currentSegment === '' ? `${base}0.` : `${base}.`;
      }

      // Limit fractional digits to 2 places
      const dotIdx = currentSegment.indexOf('.');
      if (dotIdx !== -1) {
        const decimals = currentSegment.length - dotIdx - 1;
        if (decimals >= 2) return base;
        if (token === '00') {
          return decimals === 1 ? `${base}0` : `${base}00`;
        }
      }

      if (currentSegment === '0' && (token === '0' || token === '00')) return base;
      if (currentSegment === '' && token === '00') return base;
      return `${base}${token}`;
    });
    setKeypadFresh(false);
  };

  const bumpActiveDraft = (deltaCents: number) => {
    if (!activeEditTarget) return;
    const currentCents = evaluateActiveDraftCents(activeEditTarget.budgeted, activeEditDraft);
    const nextCents = Math.max(0, currentCents + deltaCents);
    setActiveEditDraft(centsToInputString(nextCents));
    setKeypadFresh(false);
  };

  const applyQuickAmount = async (cents: number) => {
    if (!activeEditTarget) return;
    const clamped = Math.max(0, cents);
    setActiveEditDraft(clamped > 0 ? centsToInputString(clamped) : '');
    setKeypadFresh(true);
    if (clamped !== activeEditTarget.budgeted) {
      if (activeEditTarget.targetType === 'income') {
        await handleSaveIncomeBudget(clamped);
      } else {
        await handleSaveAllocation(
          activeEditTarget.targetType,
          activeEditTarget.targetId,
          clamped,
          activeEditTarget.budgeted,
          activeEditTarget.name
        );
      }
    }
  };

  // Ordered selectable rows for stepping Prev / Next inside the Inspector Drawer
  const selectableTargets = useMemo<Array<NonNullable<SelectedTarget>>>(() => {
    if (!data) return [];
    const list: Array<NonNullable<SelectedTarget>> = [];
    for (const g of displayedGroups) {
      if (g.budget_mode === 'group') {
        list.push({ type: 'group', groupId: g.id });
      }
      if (!(collapsed[g.id] ?? false)) {
        for (const c of g.categories) {
          list.push({ type: 'category', groupId: g.id, categoryId: c.id });
        }
      }
    }
    return list;
  }, [data, displayedGroups, collapsed]);

  const selectedIndex = useMemo(() => {
    if (!selected) return -1;
    return selectableTargets.findIndex((t) =>
      t.type === 'group' && selected.type === 'group'
        ? t.groupId === selected.groupId
        : t.type === 'category' && selected.type === 'category'
          ? t.categoryId === selected.categoryId
          : false
    );
  }, [selected, selectableTargets]);

  const stepSelectedRow = (delta: -1 | 1) => {
    if (selectedIndex === -1) return;
    const next = selectableTargets[selectedIndex + delta];
    if (next) setSelected(next);
  };

  // Touch-friendly ↑ / ↓ reordering for Organize Mode
  const handleMoveGroupOrder = async (groupId: number, delta: -1 | 1) => {
    if (!data) return;
    const ids = data.groups.map((g) => g.id);
    const idx = ids.indexOf(groupId);
    const targetIdx = idx + delta;
    if (idx === -1 || targetIdx < 0 || targetIdx >= ids.length) return;
    [ids[idx], ids[targetIdx]] = [ids[targetIdx], ids[idx]];
    await api.post('/api/category-groups/reorder', { ordered_ids: ids });
    await loadBudget();
    onDataChanged();
  };

  const handleMoveCategoryOrder = async (groupId: number, catId: number, delta: -1 | 1) => {
    if (!data) return;
    const group = data.groups.find((g) => g.id === groupId);
    if (!group) return;
    const ids = group.categories.map((c) => c.id);
    const idx = ids.indexOf(catId);
    const targetIdx = idx + delta;
    if (idx === -1 || targetIdx < 0 || targetIdx >= ids.length) return;
    [ids[idx], ids[targetIdx]] = [ids[targetIdx], ids[idx]];
    await api.post('/api/categories/reorder', { group_id: groupId, ordered_ids: ids });
    await loadBudget();
    onDataChanged();
  };

  const handleSaveIncomeBudget = async (cents: number) => {
    const prev = data?.income.budgeted ?? 0;
    await api.put('/api/budget/income', { month, budgeted: cents });
    await loadBudget();
    showToast(`Expected income updated to ${formatCurrency(cents)}`, async () => {
      await api.put('/api/budget/income', { month, budgeted: prev });
      await loadBudget();
    });
  };

  const handleSaveAllocation = async (
    targetType: 'group' | 'category',
    targetId: number,
    cents: number,
    prevCents: number,
    label?: string
  ) => {
    await api.put('/api/budget/allocation', {
      month,
      target_type: targetType,
      target_id: targetId,
      budgeted: cents,
    });
    await loadBudget();
    if (prevCents !== cents) {
      showToast(
        `${label ? `${label}: ` : ''}Assigned ${formatCurrency(cents)}`,
        async () => {
          await api.put('/api/budget/allocation', {
            month,
            target_type: targetType,
            target_id: targetId,
            budgeted: prevCents,
          });
          await loadBudget();
        }
      );
    }
  };

  const handleAutoAssignUnderfunded = async () => {
    setAutoAssigning(true);
    try {
      const res = await api.post<{
        ok: boolean;
        updated_count: number;
        previous: Array<{ target_type: 'category' | 'group'; target_id: number; budgeted: number }>;
      }>('/api/budget/auto-assign-underfunded', { month });
      await loadBudget();
      if (res.updated_count > 0) {
        showToast(`Funded ${res.updated_count} underfunded target${res.updated_count === 1 ? '' : 's'}`, async () => {
          await Promise.all(
            res.previous.map((p) =>
              api.put('/api/budget/allocation', {
                month,
                target_type: p.target_type,
                target_id: p.target_id,
                budgeted: p.budgeted,
              })
            )
          );
          await loadBudget();
        });
      }
    } finally {
      setAutoAssigning(false);
    }
  };

  const handleCopyPrevious = async () => {
    setCopying(true);
    try {
      const res = await api.post<{ copied_allocations: number }>('/api/budget/copy-previous', { month });
      await loadBudget();
      showToast(`Copied ${res.copied_allocations} budget allocations from last month`);
    } finally {
      setCopying(false);
    }
  };

  const handleToggleGroupMode = async (group: BudgetGroupItem) => {
    const nextMode = group.budget_mode === 'group' ? 'category' : 'group';
    await api.patch(`/api/category-groups/${group.id}`, { budget_mode: nextMode });
    await loadBudget();
    onDataChanged();
  };

  // Inspector target/rollover/notes inline saves
  const saveInspectorMeta = async (patch: {
    target_amount?: number;
    target_type?: TargetMode;
    target_month?: string;
    rollover?: boolean;
    notes?: string;
  }) => {
    if (selectedCategory) {
      await api.patch(`/api/categories/${selectedCategory.id}`, patch);
    } else if (selectedGroup) {
      await api.patch(`/api/category-groups/${selectedGroup.id}`, patch);
    } else {
      return;
    }
    await loadBudget();
    onDataChanged();
  };

  // Drag & Drop handlers
  const handleDropOnGroup = async (targetGroupId: number) => {
    setDragOverKey(null);
    if (!dragItem || !data) return;

    if (dragItem.kind === 'group' && dragItem.id !== targetGroupId) {
      const ids = data.groups.map((g) => g.id);
      const fromIdx = ids.indexOf(dragItem.id);
      const toIdx = ids.indexOf(targetGroupId);
      if (fromIdx === -1 || toIdx === -1) return;
      ids.splice(fromIdx, 1);
      ids.splice(toIdx, 0, dragItem.id);
      await api.post('/api/category-groups/reorder', { ordered_ids: ids });
      await loadBudget();
      onDataChanged();
    } else if (dragItem.kind === 'category' && dragItem.groupId !== targetGroupId) {
      // Move category to top of target group
      const targetGroup = data.groups.find((g) => g.id === targetGroupId);
      if (!targetGroup) return;
      const ordered = [dragItem.id, ...targetGroup.categories.map((c) => c.id).filter((id) => id !== dragItem.id)];
      await api.post('/api/categories/reorder', { group_id: targetGroupId, ordered_ids: ordered });
      await loadBudget();
      onDataChanged();
    }
    setDragItem(null);
  };

  const handleDropOnCategory = async (targetGroupId: number, targetCatId: number) => {
    setDragOverKey(null);
    if (!dragItem || dragItem.kind !== 'category' || !data) return;
    if (dragItem.id === targetCatId) return;

    const targetGroup = data.groups.find((g) => g.id === targetGroupId);
    if (!targetGroup) return;

    const ids = targetGroup.categories.map((c) => c.id).filter((id) => id !== dragItem.id);
    const toIdx = ids.indexOf(targetCatId);
    if (toIdx === -1) {
      ids.push(dragItem.id);
    } else {
      ids.splice(toIdx, 0, dragItem.id);
    }

    await api.post('/api/categories/reorder', { group_id: targetGroupId, ordered_ids: ids });
    setDragItem(null);
    await loadBudget();
    onDataChanged();
  };

  const openMoveMoney = (clickedKey: string, availableCents: number) => {
    if (availableCents < 0) {
      const defaultSource =
        budgetTargetOptions.find((o) => o.key === 'rta' && o.available > 0)?.key ||
        budgetTargetOptions.find((o) => o.key !== clickedKey && o.available > 0)?.key ||
        'rta';
      setMoveModal({
        opened: true,
        fromKey: defaultSource,
        toKey: clickedKey,
        amountStr: centsToInputString(Math.abs(availableCents)),
        saving: false,
        error: '',
      });
    } else {
      const defaultDest =
        overspentItems.find((o) => o.key !== clickedKey)?.key ||
        budgetTargetOptions.find((o) => o.key !== clickedKey && o.key !== 'rta')?.key ||
        'rta';
      setMoveModal({
        opened: true,
        fromKey: clickedKey,
        toKey: defaultDest,
        amountStr: availableCents > 0 ? centsToInputString(availableCents) : '',
        saving: false,
        error: '',
      });
    }
  };

  const executeMoveMoney = async (e: React.FormEvent) => {
    e.preventDefault();
    const amountCents = Math.abs(evaluateCurrencyExpression(moveModal.amountStr));
    if (amountCents <= 0) {
      setMoveModal((m) => ({ ...m, error: 'Enter an amount greater than $0.00' }));
      return;
    }
    if (!moveModal.fromKey || !moveModal.toKey || moveModal.fromKey === moveModal.toKey) {
      setMoveModal((m) => ({ ...m, error: 'Choose two different categories' }));
      return;
    }

    const fromOpt = budgetTargetOptions.find((o) => o.key === moveModal.fromKey);
    const toOpt = budgetTargetOptions.find((o) => o.key === moveModal.toKey);
    if (!fromOpt || !toOpt) return;

    setMoveModal((m) => ({ ...m, saving: true, error: '' }));
    try {
      const requests: Array<Promise<unknown>> = [];
      if (fromOpt.targetType !== 'rta') {
        requests.push(
          api.put('/api/budget/allocation', {
            month,
            target_type: fromOpt.targetType,
            target_id: fromOpt.targetId,
            budgeted: Math.max(0, fromOpt.budgeted - amountCents),
          })
        );
      }
      if (toOpt.targetType !== 'rta') {
        requests.push(
          api.put('/api/budget/allocation', {
            month,
            target_type: toOpt.targetType,
            target_id: toOpt.targetId,
            budgeted: Math.max(0, toOpt.budgeted + amountCents),
          })
        );
      }
      await Promise.all(requests);
      setMoveModal((m) => ({ ...m, opened: false, saving: false }));
      await loadBudget();

      showToast(`Moved ${formatCurrency(amountCents)} → ${toOpt.label}`, async () => {
        const undoReqs: Array<Promise<unknown>> = [];
        if (fromOpt.targetType !== 'rta') {
          undoReqs.push(
            api.put('/api/budget/allocation', {
              month,
              target_type: fromOpt.targetType,
              target_id: fromOpt.targetId,
              budgeted: fromOpt.budgeted,
            })
          );
        }
        if (toOpt.targetType !== 'rta') {
          undoReqs.push(
            api.put('/api/budget/allocation', {
              month,
              target_type: toOpt.targetType,
              target_id: toOpt.targetId,
              budgeted: toOpt.budgeted,
            })
          );
        }
        await Promise.all(undoReqs);
        await loadBudget();
      });
    } catch (err) {
      setMoveModal((m) => ({
        ...m,
        saving: false,
        error: err instanceof Error ? err.message : 'Failed to move money',
      }));
    }
  };

  const openGroupModal = (group: BudgetGroupItem | null) => {
    setGroupName(group?.name || '');
    setGroupMode(group?.budget_mode || 'category');
    setGroupTargetStr(group && group.target_amount > 0 ? centsToInputString(group.target_amount) : '');
    setGroupTargetType(group?.target_type || 'monthly_set_aside');
    setGroupTargetMonth(group?.target_month || shiftMonth(month, 6));
    setGroupRollover(group ? group.rollover === 1 : false);
    setGroupNotes(group?.notes || '');
    setGroupModal({ opened: true, group });
  };

  const saveGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!groupName.trim()) return;
    const payload = {
      name: groupName.trim(),
      budget_mode: groupMode,
      target_amount: Math.max(0, evaluateCurrencyExpression(groupTargetStr)),
      target_type: groupTargetType,
      target_month: groupTargetType === 'balance_by_date' ? groupTargetMonth : '',
      rollover: groupRollover || groupTargetType === 'balance_by_date',
      notes: groupNotes,
    };
    if (groupModal.group) {
      await api.patch(`/api/category-groups/${groupModal.group.id}`, payload);
    } else {
      await api.post('/api/category-groups', payload);
    }
    setGroupModal({ opened: false, group: null });
    await loadBudget();
    onDataChanged();
  };

  const deleteGroup = async () => {
    if (!groupModal.group) return;
    if (!window.confirm(`Delete group "${groupModal.group.name}" and its categories?`)) return;
    await api.del(`/api/category-groups/${groupModal.group.id}`);
    setGroupModal({ opened: false, group: null });
    setSelected(null);
    setMobileDetailOpen(false);
    await loadBudget();
    onDataChanged();
  };

  const openCatModal = (groupId: number, category: BudgetCategoryItem | null) => {
    setCatName(category?.name || '');
    setCatGroupId(category?.group_id ?? groupId);
    setCatTargetStr(category && category.target_amount > 0 ? centsToInputString(category.target_amount) : '');
    setCatTargetType(category?.target_type || 'monthly_set_aside');
    setCatTargetMonth(category?.target_month || shiftMonth(month, 6));
    setCatRollover(category ? category.rollover === 1 : false);
    setCatNotes(category?.notes || '');
    setCatModal({ opened: true, groupId, category });
  };

  const saveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!catName.trim()) return;
    const targetGroupId = catGroupId || catModal.groupId;
    const payload = {
      name: catName.trim(),
      group_id: targetGroupId,
      target_amount: Math.max(0, evaluateCurrencyExpression(catTargetStr)),
      target_type: catTargetType,
      target_month: catTargetType === 'balance_by_date' ? catTargetMonth : '',
      rollover: catRollover || catTargetType === 'balance_by_date',
      notes: catNotes,
    };
    if (catModal.category) {
      await api.patch(`/api/categories/${catModal.category.id}`, payload);
    } else {
      await api.post('/api/categories', payload);
    }
    setCatModal({ opened: false, groupId: 0, category: null });
    await loadBudget();
    onDataChanged();
  };

  const deleteCategory = async () => {
    if (!catModal.category) return;
    if (!window.confirm(`Delete category "${catModal.category.name}"?`)) return;
    await api.del(`/api/categories/${catModal.category.id}`);
    setCatModal({ opened: false, groupId: 0, category: null });
    setSelected(null);
    setMobileDetailOpen(false);
    await loadBudget();
    onDataChanged();
  };

  const handleSelectRow = (target: SelectedTarget) => {
    if (keypadMode && activeEditTarget) {
      void commitActiveEdit();
    }
    setSelected(target);
    setMobileDetailOpen(!wideWorkspace);
  };

  const allCollapsed = (data?.groups.length ?? 0) > 0 && data!.groups.every((g) => collapsed[g.id]);
  const toggleAllCollapsed = () => {
    if (!data) return;
    const next: Record<number, boolean> = {};
    const target = !allCollapsed;
    for (const g of data.groups) next[g.id] = target;
    setCollapsed(next);
  };

  const leftToBudget = data?.summary.left_to_budget ?? 0;
  const totalUnderfunded = data?.summary.total_underfunded ?? 0;
  const isCurrentMonth = month === getCurrentMonth();

  // Scheduled paychecks & bills projected for the currently viewed month
  const { scheduledMonthIncome, scheduledMonthIncomeCount, scheduledByCategory } = useMemo(() => {
    const { start, end } = getMonthRange(month);
    const occs = expandOccurrencesInRange(scheduled, start, end);
    let incTotal = 0;
    let incCount = 0;
    const byCat = new Map<number, number>();
    for (const { item } of occs) {
      if (item.transfer_account_id) continue;
      if (item.is_income === 1 || item.amount > 0) {
        incTotal += Math.abs(item.amount);
        incCount++;
      } else if (item.category_id) {
        byCat.set(item.category_id, (byCat.get(item.category_id) ?? 0) + Math.abs(item.amount));
      }
    }
    return {
      scheduledMonthIncome: incTotal,
      scheduledMonthIncomeCount: incCount,
      scheduledByCategory: byCat,
    };
  }, [scheduled, month]);

  // Shared Inspector Detail Content (used in both Desktop Right Panel and Mobile Bottom Sheet!)
  const renderSelectedDetailContent = () => {
    if (selectedCategory && selectedGroup) {
      const isCatBudgeted = selectedGroup.budget_mode === 'category';
      return (
        <div className="space-y-4">
          {/* Balance Breakdown Card */}
          <div className="rounded-xl bg-money-paper border border-money-line p-4 space-y-3">
            {isCatBudgeted ? (
              <>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-money-muted">Available</span>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-sm font-bold tabular-nums ${getAvailablePillClass(
                      selectedCategory.available,
                      selectedCategory.budgeted,
                      selectedCategory.activity,
                      selectedCategory.underfunded
                    )}`}
                  >
                    {formatCurrency(selectedCategory.available)}
                  </span>
                </div>
                <BudgetProgressBar
                  budgeted={selectedCategory.budgeted}
                  activity={selectedCategory.activity}
                  available={selectedCategory.available}
                  targetAmount={selectedCategory.target_amount}
                  underfunded={selectedCategory.underfunded}
                  showWhenEmpty
                />
                <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-1.5 text-xs">
                  {selectedCategory.rollover === 1 && (
                    <div className="flex justify-between">
                      <span className="text-money-muted flex items-center gap-1">
                        <RefreshCw className="w-3 h-3 text-money-accent" /> Carryover
                      </span>
                      <span className="font-semibold tabular-nums">
                        {formatCurrency(selectedCategory.carryover)}
                      </span>
                    </div>
                  )}
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-money-muted">Assigned in {formatMonthLabel(month)}</span>
                    {shouldUseTouchKeypad() ? (
                      <button
                        type="button"
                        onClick={() => {
                          setMobileDetailOpen(false);
                          beginEditCell(`category:${selectedCategory.id}`, selectedCategory.budgeted, {
                            type: 'category',
                            groupId: selectedGroup.id,
                            categoryId: selectedCategory.id,
                          });
                        }}
                        className="min-w-[92px] min-h-[34px] px-2.5 py-1 rounded-lg border border-money-line dark:border-slate-700 bg-money-field dark:bg-slate-900 text-right text-[13px] font-bold tabular-nums text-slate-800 dark:text-slate-100 active:border-money-focus cursor-pointer"
                      >
                        {formatCurrency(selectedCategory.budgeted)}
                      </button>
                    ) : (
                      <BudgetAmountCell
                        value={selectedCategory.budgeted}
                        touchPill={false}
                        onSave={(cents) =>
                          handleSaveAllocation(
                            'category',
                            selectedCategory.id,
                            cents,
                            selectedCategory.budgeted,
                            selectedCategory.name
                          )
                        }
                      />
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 pt-1">
                    {[2500, 5000, 10000].map((inc) => (
                      <button
                        key={inc}
                        type="button"
                        onClick={() =>
                          handleSaveAllocation(
                            'category',
                            selectedCategory.id,
                            selectedCategory.budgeted + inc,
                            selectedCategory.budgeted,
                            selectedCategory.name
                          )
                        }
                        className="flex-1 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-[11px] font-bold tabular-nums transition cursor-pointer"
                      >
                        +${inc / 100}
                      </button>
                    ))}
                  </div>
                  <div className="flex justify-between pt-1">
                    <span className="text-money-muted">Activity</span>
                    <span className="font-semibold tabular-nums">
                      {formatCurrency(selectedCategory.activity)}
                    </span>
                  </div>
                </div>

                <div className="pt-2 flex flex-col gap-2">
                  {selectedCategory.underfunded > 0 && (
                    <button
                      onClick={() =>
                        handleSaveAllocation(
                          'category',
                          selectedCategory.id,
                          selectedCategory.target_amount,
                          selectedCategory.budgeted,
                          selectedCategory.name
                        )
                      }
                      className="w-full py-2 px-3 rounded-lg bg-money-caution-soft dark:bg-money-caution/20 hover:brightness-95 text-money-caution-ink text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer"
                    >
                      <Target className="w-3.5 h-3.5" />
                      Fund Target (+{formatCurrency(selectedCategory.underfunded)})
                    </button>
                  )}

                  <button
                    onClick={() => {
                      setMobileDetailOpen(false);
                      openMoveMoney(`category:${selectedCategory.id}`, selectedCategory.available);
                    }}
                    className="w-full py-2 px-3 rounded-lg bg-money-primary hover:bg-money-primary-hover text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer"
                  >
                    <ArrowRightLeft className="w-3.5 h-3.5" />
                    {selectedCategory.available < 0 ? 'Cover Overspending' : 'Move Money'}
                  </button>

                  {selectedCategory.activity < 0 &&
                    selectedCategory.budgeted !== Math.abs(selectedCategory.activity) && (
                      <button
                        onClick={() =>
                          handleSaveAllocation(
                            'category',
                            selectedCategory.id,
                            Math.abs(selectedCategory.activity),
                            selectedCategory.budgeted,
                            selectedCategory.name
                          )
                        }
                        className="w-full py-1.5 px-3 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold transition cursor-pointer"
                      >
                        Match Activity ({formatCurrency(Math.abs(selectedCategory.activity))})
                      </button>
                    )}
                </div>
              </>
            ) : (
              <div className="space-y-2 text-xs">
                <div className="text-money-muted">
                  Tracked under the{' '}
                  <strong className="text-slate-800 dark:text-slate-200">{selectedGroup.name}</strong> group
                  budget pool.
                </div>
                <div className="flex justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
                  <span className="text-money-muted">Spent this month</span>
                  <span className="font-bold tabular-nums">{formatCurrency(selectedCategory.activity)}</span>
                </div>
              </div>
            )}
          </div>

          {/* Monthly Target & Sinking-Fund Rollover Card */}
          {isCatBudgeted && (
            <div className="rounded-xl bg-money-paper border border-money-line p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                  <Target className="w-3.5 h-3.5 text-money-accent" />
                  Monthly Target
                </span>
                <div className="w-28">
                  <TouchCurrencyField
                    title={`${selectedCategory.name} · Monthly Target`}
                    subtitle={selectedGroup.name}
                    align="right"
                    showDollarPrefix
                    commitOnEnter
                    placeholder="0.00"
                    value={targetDraft}
                    onChange={setTargetDraft}
                    onCommit={(cents) => {
                      if (cents !== selectedCategory.target_amount) {
                        saveInspectorMeta({ target_amount: cents });
                      }
                    }}
                    className="w-full min-h-[34px] pr-2.5 pl-2.5 py-1 rounded-lg bg-money-field dark:bg-slate-900 border border-money-line dark:border-slate-700 text-[13px] font-semibold"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between gap-3 pt-2.5 border-t border-slate-100 dark:border-slate-800">
                <div>
                  <div className="text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1">
                    <RefreshCw className="w-3 h-3 text-money-accent" />
                    Sinking Fund Rollover
                  </div>
                  <div className="text-[11px] text-money-muted">Carry unspent balance to next month</div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={selectedCategory.rollover === 1}
                  onClick={() => saveInspectorMeta({ rollover: selectedCategory.rollover !== 1 })}
                  className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                    selectedCategory.rollover === 1
                      ? 'bg-money-primary'
                      : 'bg-slate-200 dark:bg-slate-700'
                  }`}
                >
                  <span
                    className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition-transform ${
                      selectedCategory.rollover === 1 ? 'translate-x-[22px]' : 'translate-x-0.5'
                    }`}
                  />
                </button>
              </div>
            </div>
          )}

          {/* Notes Card */}
          <div className="rounded-xl bg-money-paper border border-money-line p-3.5 space-y-1.5">
            <div className="text-[11px] font-bold uppercase tracking-wider text-money-muted flex items-center gap-1">
              <StickyNote className="w-3 h-3" /> Notes
            </div>
            <textarea
              rows={2}
              placeholder="Due date, autopay account, reminders..."
              value={notesDraft}
              onChange={(e) => setNotesDraft(e.target.value)}
              onBlur={() => {
                if (notesDraft !== selectedCategory.notes) {
                  saveInspectorMeta({ notes: notesDraft });
                }
              }}
              className="w-full text-xs bg-money-field dark:bg-slate-900 border border-money-line dark:border-slate-700 rounded-lg p-2 outline-none focus:border-money-focus resize-none"
            />
          </div>

          {/* Recent Activity */}
          <div className="rounded-xl bg-money-paper border border-money-line overflow-hidden">
            <div className="px-3.5 py-2.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                Activity This Month
              </span>
              <button
                onClick={() => {
                  setMobileDetailOpen(false);
                  onFilterCategory(selectedCategory.id);
                }}
                className="text-[11px] font-semibold text-money-accent flex items-center gap-0.5 hover:underline cursor-pointer"
              >
                All <ExternalLink className="w-3 h-3" />
              </button>
            </div>
            {loadingInspectorTx ? (
              <div className="p-4 text-center text-xs text-money-muted">Loading...</div>
            ) : inspectorTx.length === 0 ? (
              <div className="p-4 text-center text-xs text-money-muted">No transactions this month.</div>
            ) : (
              <div className="divide-y divide-money-divider dark:divide-slate-800">
                {inspectorTx.map((tx) => (
                  <div key={tx.id} className="px-3.5 py-2 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <div className="font-medium truncate">{tx.payee || 'Untitled'}</div>
                      <div className="text-[11px] text-money-muted">
                        {formatDateShort(tx.date)} · {tx.account_name}
                      </div>
                    </div>
                    <span className="font-semibold tabular-nums shrink-0">{formatCurrency(tx.amount)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      );
    }

    if (selectedGroup) {
      return (
        <div className="space-y-4">
          <div className="rounded-xl bg-money-paper border border-money-line p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-money-muted">Group Available</span>
              <span
                className={`px-2.5 py-0.5 rounded-full text-sm font-bold tabular-nums ${getAvailablePillClass(
                  selectedGroup.available,
                  selectedGroup.budgeted,
                  selectedGroup.activity,
                  selectedGroup.underfunded
                )}`}
              >
                {formatCurrency(selectedGroup.available)}
              </span>
            </div>
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-1.5 text-xs">
              {selectedGroup.budget_mode === 'group' && selectedGroup.rollover === 1 && (
                <div className="flex justify-between">
                  <span className="text-money-muted flex items-center gap-1">
                    <RefreshCw className="w-3 h-3 text-money-accent" /> Carryover
                  </span>
                  <span className="font-semibold tabular-nums">{formatCurrency(selectedGroup.carryover)}</span>
                </div>
              )}
              <div className="flex items-center justify-between gap-2">
                <span className="text-money-muted">
                  {selectedGroup.budget_mode === 'group' ? 'Assigned' : 'Total Assigned'}
                </span>
                {selectedGroup.budget_mode === 'group' ? (
                  shouldUseTouchKeypad() ? (
                    <button
                      type="button"
                      onClick={() => {
                        setMobileDetailOpen(false);
                        beginEditCell(`group:${selectedGroup.id}`, selectedGroup.budgeted, {
                          type: 'group',
                          groupId: selectedGroup.id,
                        });
                      }}
                      className="min-w-[92px] min-h-[34px] px-2.5 py-1 rounded-lg border border-money-line dark:border-slate-700 bg-money-field dark:bg-slate-900 text-right text-[13px] font-bold tabular-nums text-slate-800 dark:text-slate-100 active:border-money-focus cursor-pointer"
                    >
                      {formatCurrency(selectedGroup.budgeted)}
                    </button>
                  ) : (
                    <BudgetAmountCell
                      value={selectedGroup.budgeted}
                      touchPill={false}
                      onSave={(cents) =>
                        handleSaveAllocation(
                          'group',
                          selectedGroup.id,
                          cents,
                          selectedGroup.budgeted,
                          selectedGroup.name
                        )
                      }
                    />
                  )
                ) : (
                  <span className="font-semibold tabular-nums">{formatCurrency(selectedGroup.budgeted)}</span>
                )}
              </div>
              {selectedGroup.budget_mode === 'group' && (
                <div className="flex items-center gap-1.5 pt-1">
                  {[2500, 5000, 10000].map((inc) => (
                    <button
                      key={inc}
                      type="button"
                      onClick={() =>
                        handleSaveAllocation(
                          'group',
                          selectedGroup.id,
                          selectedGroup.budgeted + inc,
                          selectedGroup.budgeted,
                          selectedGroup.name
                        )
                      }
                      className="flex-1 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-[11px] font-bold tabular-nums transition cursor-pointer"
                    >
                      +${inc / 100}
                    </button>
                  ))}
                </div>
              )}
              <div className="flex justify-between pt-1">
                <span className="text-money-muted">Total Activity</span>
                <span className="font-semibold tabular-nums">{formatCurrency(selectedGroup.activity)}</span>
              </div>
            </div>

            <button
              onClick={() => {
                setMobileDetailOpen(false);
                openCatModal(selectedGroup.id, null);
              }}
              className="w-full py-2 px-3 rounded-lg bg-money-accent-soft dark:bg-money-primary/15 hover:bg-money-accent-soft dark:hover:bg-money-primary/25 text-money-accent text-xs font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Category to {selectedGroup.name}
            </button>

            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
              <div className="text-[11px] font-bold uppercase tracking-wider text-money-muted">Budget Mode</div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  onClick={() => {
                    if (selectedGroup.budget_mode !== 'category') handleToggleGroupMode(selectedGroup);
                  }}
                  className={`py-1.5 px-2 rounded-lg text-xs font-semibold transition cursor-pointer ${
                    selectedGroup.budget_mode === 'category'
                      ? 'bg-money-primary text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  By Category
                </button>
                <button
                  onClick={() => {
                    if (selectedGroup.budget_mode !== 'group') handleToggleGroupMode(selectedGroup);
                  }}
                  className={`py-1.5 px-2 rounded-lg text-xs font-semibold transition cursor-pointer ${
                    selectedGroup.budget_mode === 'group'
                      ? 'bg-money-primary text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  By Group
                </button>
              </div>
              {selectedGroup.budget_mode === 'group' && (
                <>
                  {selectedGroup.underfunded > 0 && (
                    <button
                      onClick={() =>
                        handleSaveAllocation(
                          'group',
                          selectedGroup.id,
                          selectedGroup.target_amount,
                          selectedGroup.budgeted,
                          selectedGroup.name
                        )
                      }
                      className="w-full py-2 px-3 rounded-lg bg-money-caution-soft dark:bg-money-caution/20 text-money-caution-ink text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Target className="w-3.5 h-3.5" />
                      Fund Target (+{formatCurrency(selectedGroup.underfunded)})
                    </button>
                  )}
                  <button
                    onClick={() => {
                      setMobileDetailOpen(false);
                      openMoveMoney(`group:${selectedGroup.id}`, selectedGroup.available);
                    }}
                    className="w-full py-2 px-3 rounded-lg bg-money-primary hover:bg-money-primary-hover text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer"
                  >
                    <ArrowRightLeft className="w-3.5 h-3.5" />
                    Move Money
                  </button>
                </>
              )}
            </div>
          </div>

          {selectedGroup.budget_mode === 'group' && (
            <div className="rounded-xl bg-money-paper border border-money-line p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                  <Target className="w-3.5 h-3.5 text-money-accent" />
                  Group Target
                </span>
                <div className="w-28">
                  <TouchCurrencyField
                    title={`${selectedGroup.name} · Group Target`}
                    subtitle="Pooled monthly target"
                    align="right"
                    showDollarPrefix
                    commitOnEnter
                    placeholder="0.00"
                    value={targetDraft}
                    onChange={setTargetDraft}
                    onCommit={(cents) => {
                      if (cents !== selectedGroup.target_amount) {
                        saveInspectorMeta({ target_amount: cents });
                      }
                    }}
                    className="w-full min-h-[34px] pr-2.5 pl-2.5 py-1 rounded-lg bg-money-field dark:bg-slate-900 border border-money-line dark:border-slate-700 text-[13px] font-semibold"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between gap-3 pt-2.5 border-t border-slate-100 dark:border-slate-800">
                <div>
                  <div className="text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1">
                    <RefreshCw className="w-3 h-3 text-money-accent" />
                    Sinking Fund Rollover
                  </div>
                  <div className="text-[11px] text-money-muted">Carry unspent pool to next month</div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={selectedGroup.rollover === 1}
                  onClick={() => saveInspectorMeta({ rollover: selectedGroup.rollover !== 1 })}
                  className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                    selectedGroup.rollover === 1
                      ? 'bg-money-primary'
                      : 'bg-slate-200 dark:bg-slate-700'
                  }`}
                >
                  <span
                    className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition-transform ${
                      selectedGroup.rollover === 1 ? 'translate-x-[22px]' : 'translate-x-0.5'
                    }`}
                  />
                </button>
              </div>
            </div>
          )}

          <div className="rounded-xl bg-money-paper border border-money-line p-3.5 space-y-1.5">
            <div className="text-[11px] font-bold uppercase tracking-wider text-money-muted flex items-center gap-1">
              <StickyNote className="w-3 h-3" /> Notes
            </div>
            <textarea
              rows={2}
              placeholder="Group notes..."
              value={notesDraft}
              onChange={(e) => setNotesDraft(e.target.value)}
              onBlur={() => {
                if (notesDraft !== selectedGroup.notes) {
                  saveInspectorMeta({ notes: notesDraft });
                }
              }}
              className="w-full text-xs bg-money-field dark:bg-slate-900 border border-money-line dark:border-slate-700 rounded-lg p-2 outline-none focus:border-money-focus resize-none"
            />
          </div>
        </div>
      );
    }

    return null;
  };

  return (
    <div
      className="money-page-surface flex flex-col h-full min-h-0 bg-money-canvas"
      onClick={() => {
        if (actionsMenuOpen) setActionsMenuOpen(false);
      }}
    >
      {/* Polished Sticky Top Budget Header */}
      <header className="money-page-header shrink-0 bg-money-paper border-b border-money-line px-4 sm:px-5 md:px-6 py-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {initialTarget && onReturnToReview && (
            <button type="button" onClick={onReturnToReview}
              className="inline-flex min-h-10 items-center gap-1 rounded-lg px-2 text-sm font-semibold text-money-accent hover:bg-money-accent-soft dark:hover:bg-money-primary/15 cursor-pointer">
              <ChevronLeft className="size-4" />
              Review
            </button>
          )}
          {/* Month Switcher + iPhone Compact Expected Income Pill */}
          <div className="flex items-center justify-between gap-2 w-full sm:w-auto">
            <div className="flex items-center gap-1.5">
              <button
                onClick={() => setMonth((m) => shiftMonth(m, -1))}
                className="money-month-button h-9 w-9 rounded-xl border border-money-line bg-money-field/60 hover:bg-money-inset flex items-center justify-center transition cursor-pointer"
                aria-label="Previous month"
              >
                <ChevronLeft className="w-4 h-4 text-money-accent" />
              </button>
              <h1 className="money-page-title text-base sm:text-lg md:text-xl font-extrabold tracking-tight min-w-[132px] sm:min-w-[152px] text-center text-money-ink">
                {formatMonthLabel(month)}
              </h1>
              <button
                onClick={() => setMonth((m) => shiftMonth(m, 1))}
                className="money-month-button h-9 w-9 rounded-xl border border-money-line bg-money-field/60 hover:bg-money-inset flex items-center justify-center transition cursor-pointer"
                aria-label="Next month"
              >
                <ChevronRight className="w-4 h-4 text-money-accent" />
              </button>
              {!isCurrentMonth && (
                <button
                  onClick={() => setMonth(getCurrentMonth())}
                  className="ml-0.5 px-2 py-1 rounded-lg text-[11px] font-bold bg-money-accent-soft text-money-accent hover:brightness-95 transition cursor-pointer"
                >
                  Today
                </button>
              )}
            </div>

            {data && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  beginEditCell('income', data.income.budgeted);
                }}
                className="sm:hidden h-9 px-2.5 rounded-xl bg-money-inset border border-money-line text-[11px] font-semibold text-money-muted flex items-center gap-1.5 shrink-0 active:scale-97 transition cursor-pointer"
              >
                <span>Income</span>
                <strong className="tabular-nums text-money-ink">
                  {formatCurrency(data.income.budgeted || data.income.actual)}
                </strong>
              </button>
            )}
          </div>

          {/* Right Cluster: Full-width Hero Ready to Assign on iPhone (< sm), side-by-side with Expected Income on sm+ */}
          {data && (
            <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto sm:flex-initial justify-between sm:justify-end">
              {/* Contextual Ready-to-Assign / Overbudgeted Hero Pill */}
              <div
                className={`flex items-center justify-between gap-3.5 w-full sm:w-auto px-3.5 py-2 rounded-2xl border shadow-2xs transition ${
                  leftToBudget > 0
                    ? 'bg-linear-to-br from-[#e3f7ec] to-[#d2f1e1] border-money-positive/30 text-money-positive-ink dark:from-emerald-950/60 dark:to-emerald-900/40 dark:border-emerald-500/30 dark:text-emerald-200'
                    : leftToBudget < 0
                      ? 'bg-linear-to-br from-[#ffe8ec] to-[#ffdadd] border-money-danger/30 text-money-danger-ink dark:from-rose-950/60 dark:to-rose-900/40 dark:border-rose-500/30 dark:text-rose-200'
                      : 'bg-money-inset border-money-line text-money-ink-secondary'
                }`}
              >
                <div>
                  <div className="text-lg md:text-xl font-extrabold tabular-nums tracking-tight leading-none">
                    <HeroAmount cents={leftToBudget} />
                  </div>
                  <div className="text-[10px] font-bold uppercase tracking-wider opacity-85 mt-0.5">
                    {leftToBudget > 0
                      ? 'Ready to Assign'
                      : leftToBudget < 0
                        ? 'Overbudgeted'
                        : 'All Assigned'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => openMoveMoney('rta', leftToBudget)}
                  className={`min-h-8 px-3 py-1.5 rounded-xl text-xs font-bold shadow-2xs transition cursor-pointer ${
                    leftToBudget > 0
                      ? 'bg-money-positive hover:bg-money-positive-hover text-white'
                      : leftToBudget < 0
                        ? 'bg-money-danger hover:brightness-95 text-white'
                        : 'bg-money-elevated hover:bg-money-field border border-money-line text-money-ink'
                  }`}
                >
                  {leftToBudget > 0 ? 'Assign' : leftToBudget < 0 ? 'Cover' : 'Move'}
                </button>
              </div>

              {/* Compact Expected Income Pill on sm+ — tap anywhere to edit */}
              <div
                onClick={(e) => {
                  e.stopPropagation();
                  if (activeEditKey !== 'income') {
                    beginEditCell('income', data.income.budgeted);
                  }
                }}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    beginEditCell('income', data.income.budgeted);
                  }
                }}
                title="Tap to edit expected monthly income"
                className={`hidden sm:flex px-3 py-1.5 rounded-2xl bg-money-inset border transition items-center gap-2.5 text-xs cursor-pointer ${
                  activeEditKey === 'income'
                    ? 'border-money-focus ring-2 ring-money-focus/15'
                    : 'border-money-line hover:border-money-focus/60'
                }`}
              >
                <div>
                  <div className="text-[10px] font-bold uppercase tracking-wider text-money-muted leading-none">
                    Expected Income
                  </div>
                  <div className="text-[11px] text-money-muted dark:text-slate-400 mt-0.5 flex items-center gap-1.5 flex-wrap">
                    <span>
                      Actual{' '}
                      <span
                        className={`font-semibold tabular-nums ${
                          data.income.actual > 0
                            ? 'text-money-positive-ink dark:text-emerald-300'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {formatCurrency(data.income.actual)}
                      </span>
                    </span>
                    {scheduledMonthIncome > 0 && data.income.budgeted !== scheduledMonthIncome && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleSaveIncomeBudget(scheduledMonthIncome);
                        }}
                        title={`Set Expected Income from ${scheduledMonthIncomeCount} scheduled paycheck${
                          scheduledMonthIncomeCount === 1 ? '' : 's'
                        } this month`}
                        className="px-1.5 py-0.5 rounded bg-money-accent-soft dark:bg-money-primary/20 text-money-accent text-[10px] font-bold hover:brightness-95 transition cursor-pointer tabular-nums"
                      >
                        Use {formatCurrency(scheduledMonthIncome)}
                      </button>
                    )}
                  </div>
                </div>
                <BudgetAmountCell
                  value={data.income.budgeted}
                  touchPill={false}
                  controlledEditing={activeEditKey === 'income'}
                  controlledDraft={activeEditKey === 'income' ? activeEditDraft : undefined}
                  onDraftChange={activeEditKey === 'income' ? setActiveEditDraft : undefined}
                  externalKeypad={keypadMode}
                  previewCents={activeEditKey === 'income' ? activePreviewCents : undefined}
                  suppressBlurRef={suppressBlurRef}
                  onRequestEdit={() => beginEditCell('income', data.income.budgeted)}
                  onEndEdit={() => {
                    setActiveEditKey((k) => (k === 'income' ? null : k));
                    setKeypadMode(false);
                  }}
                  onSave={handleSaveIncomeBudget}
                />
              </div>
            </div>
          )}
        </div>

        {/* Compact Monthly Summary Ribbon on iPad Portrait (where right inspector is hidden) */}
        {data && (
          <div className="hidden min-[700px]:grid lg:hidden grid-cols-4 gap-3 mt-2.5 pt-2.5 border-t border-money-divider dark:border-slate-800/80 text-xs">
            <div className="flex items-baseline justify-between gap-2 px-2.5 py-1 rounded-lg bg-money-field/70 dark:bg-slate-800/40">
              <span className="text-[10px] font-bold uppercase tracking-wider text-money-muted">
                Assigned
              </span>
              <span className="font-bold tabular-nums text-slate-800 dark:text-slate-100">
                {formatCurrency(data.summary.total_budgeted)}
              </span>
            </div>
            <div className="flex items-baseline justify-between gap-2 px-2.5 py-1 rounded-lg bg-money-field/70 dark:bg-slate-800/40">
              <span className="text-[10px] font-bold uppercase tracking-wider text-money-muted">
                Activity
              </span>
              <span className="font-bold tabular-nums text-slate-800 dark:text-slate-100">
                {formatCurrency(data.summary.total_activity)}
              </span>
            </div>
            <div className="flex items-baseline justify-between gap-2 px-2.5 py-1 rounded-lg bg-money-field/70 dark:bg-slate-800/40">
              <span className="text-[10px] font-bold uppercase tracking-wider text-money-muted">
                Available
              </span>
              <span className="font-bold tabular-nums text-slate-800 dark:text-slate-100">
                {formatCurrency(data.groups.reduce((sum, g) => sum + g.available, 0))}
              </span>
            </div>
            {totalUnderfunded > 0 ? (
              <div className="flex items-baseline justify-between gap-2 px-2.5 py-1 rounded-lg bg-money-caution-soft/55 dark:bg-money-caution/15">
                <span className="text-[10px] font-bold uppercase tracking-wider text-money-caution-ink">
                  Underfunded
                </span>
                <span className="font-bold tabular-nums text-money-caution-ink">
                  {formatCurrency(totalUnderfunded)}
                </span>
              </div>
            ) : (
              <div className="flex items-baseline justify-between gap-2 px-2.5 py-1 rounded-lg bg-money-field/70 dark:bg-slate-800/40">
                <span className="text-[10px] font-bold uppercase tracking-wider text-money-muted">
                  Net Flow
                </span>
                <span
                  className={`font-bold tabular-nums ${
                    data.summary.net_cash_flow > 0
                      ? 'text-money-positive-ink dark:text-emerald-300'
                      : data.summary.net_cash_flow < 0
                        ? 'text-money-danger-ink dark:text-rose-300'
                        : 'text-slate-800 dark:text-slate-100'
                  }`}
                >
                  {formatCurrency(data.summary.net_cash_flow, {
                    showSign: data.summary.net_cash_flow !== 0,
                  })}
                </span>
              </div>
            )}
          </div>
        )}
      </header>

      {/* Main 2-Column YNAB Workspace */}
      <div className="flex flex-1 min-h-0 overflow-hidden">
        {/* Left/Center: Framed Dense Budget Table */}
        <div className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden">
          {/* Calm Sub-toolbar */}
          <div className="money-workspace-toolbar shrink-0 bg-money-canvas px-3 sm:px-5 md:px-6 pt-2.5 pb-1 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                aria-label="Add category group"
                onClick={() => openGroupModal(null)}
                className="h-8 px-2.5 rounded-lg bg-money-paper border border-money-line hover:border-money-focus text-money-accent font-semibold flex items-center gap-1.5 shadow-2xs transition cursor-pointer"
              >
                <FolderPlus className="w-3.5 h-3.5" />
                <span><span className="hidden sm:inline">Category </span>Group</span>
              </button>

              <button
                onClick={() => {
                  setOrganizeMode((v) => {
                    const next = !v;
                    if (next) setActiveEditKey(null);
                    return next;
                  });
                }}
                className={`h-8 px-2.5 rounded-lg border font-semibold flex items-center gap-1.5 shadow-2xs transition cursor-pointer ${
                  organizeMode
                    ? 'bg-money-primary border-money-focus text-white hover:bg-money-primary-hover'
                    : 'bg-money-paper border-money-line text-money-ink-secondary hover:border-money-focus/50'
                }`}
                title="Add, edit, move, or reorder groups and categories"
              >
                {organizeMode ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    <span>Done</span>
                  </>
                ) : (
                  <>
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                    <span>Organize</span>
                  </>
                )}
              </button>

              <button
                onClick={toggleAllCollapsed}
                className="h-8 w-8 rounded-lg bg-money-paper border border-money-line hover:bg-money-inset text-money-muted flex items-center justify-center shadow-2xs cursor-pointer"
                title={allCollapsed ? 'Expand all groups' : 'Collapse all groups'}
              >
                {allCollapsed ? (
                  <ChevronsUpDown className="w-3.5 h-3.5" />
                ) : (
                  <ChevronsDownUp className="w-3.5 h-3.5" />
                )}
              </button>

              {/* Direct 1-tap Fund Underfunded button on < lg when targets need funding */}
              {totalUnderfunded > 0 && !organizeMode && (
                <button
                  onClick={handleAutoAssignUnderfunded}
                  disabled={autoAssigning}
                  className="lg:hidden h-8 px-2.5 rounded-lg bg-money-caution-soft border border-money-caution/35 text-money-caution-ink font-bold flex items-center gap-1.5 shadow-2xs hover:brightness-95 transition cursor-pointer disabled:opacity-60"
                >
                  <Sparkles className="w-3.5 h-3.5 shrink-0" />
                  <span className="tabular-nums">
                    {autoAssigning ? 'Funding...' : `Fund ${formatCurrency(totalUnderfunded)}`}
                  </span>
                </button>
              )}

              {/* Compact Auto-Assign & Actions Menu on < lg (where sidebar inspector is hidden) */}
              <div className="relative lg:hidden" onClick={(e) => e.stopPropagation()}>
                <button
                  onClick={() => setActionsMenuOpen((v) => !v)}
                  aria-label="Budget actions"
                  className="h-8 px-2.5 rounded-lg bg-money-paper border border-money-line hover:bg-money-inset text-money-ink-secondary flex items-center gap-1 font-semibold shadow-2xs cursor-pointer"
                >
                  <MoreHorizontal className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Actions</span>
                </button>
                {actionsMenuOpen && (
                  <div className="money-popover money-popover-in absolute left-0 mt-1.5 w-52 rounded-xl border border-money-line py-1 z-30 text-xs">
                    {totalUnderfunded > 0 && (
                      <button
                        onClick={() => {
                          setActionsMenuOpen(false);
                          handleAutoAssignUnderfunded();
                        }}
                        disabled={autoAssigning}
                        className="w-full px-3 py-2 text-left flex items-center justify-between hover:bg-money-field dark:hover:bg-slate-800 font-semibold text-money-caution-ink cursor-pointer"
                      >
                        <span className="flex items-center gap-1.5">
                          <Sparkles className="w-3.5 h-3.5" />
                          Fund Underfunded
                        </span>
                        <span className="tabular-nums">{formatCurrency(totalUnderfunded)}</span>
                      </button>
                    )}
                    <button
                      onClick={() => {
                        setActionsMenuOpen(false);
                        handleCopyPrevious();
                      }}
                      disabled={copying}
                      className="w-full px-3 py-2 text-left flex items-center gap-2 hover:bg-money-field dark:hover:bg-slate-800 font-medium cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5 text-money-accent" />
                      {copying ? 'Copying...' : 'Copy Last Month'}
                    </button>
                    <button
                      onClick={() => {
                        setActionsMenuOpen(false);
                        openMoveMoney('rta', leftToBudget);
                      }}
                      className="w-full px-3 py-2 text-left flex items-center gap-2 hover:bg-money-field dark:hover:bg-slate-800 font-medium cursor-pointer"
                    >
                      <ArrowRightLeft className="w-3.5 h-3.5 text-money-muted" />
                      Move Money
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Recessed Segmented Filter Control */}
            <div
              role="group"
              aria-label="Filter categories"
              className="inline-flex items-center h-8 p-0.5 rounded-xl bg-money-inset border border-money-line"
            >
              <button
                type="button"
                onClick={() => setFilterMode('all')}
                className={`h-7 px-3 rounded-[9px] text-[11px] font-bold transition cursor-pointer ${
                  filterMode === 'all'
                    ? 'bg-money-elevated text-money-ink shadow-2xs'
                    : 'text-money-muted hover:text-money-ink'
                }`}
              >
                All
              </button>
              <button
                type="button"
                onClick={() => setFilterMode('underfunded')}
                className={`h-7 px-2.5 rounded-[9px] text-[11px] font-bold transition cursor-pointer flex items-center gap-1 ${
                  filterMode === 'underfunded'
                    ? 'bg-money-caution text-white shadow-2xs'
                    : underfundedCount > 0
                      ? 'text-money-caution-ink hover:bg-money-caution-soft/50'
                      : 'text-money-muted hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                <span>Underfunded</span>
                {underfundedCount > 0 && (
                  <span
                    className={`px-1.5 py-0.2 rounded-full text-[10px] tabular-nums ${
                      filterMode === 'underfunded'
                        ? 'bg-white/20 text-white'
                        : 'bg-money-caution-soft text-money-caution-ink'
                    }`}
                  >
                    {underfundedCount}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setFilterMode('overspent')}
                className={`h-7 px-2.5 rounded-[9px] text-[11px] font-bold transition cursor-pointer flex items-center gap-1 ${
                  filterMode === 'overspent'
                    ? 'bg-money-danger text-white shadow-2xs'
                    : overspentItems.length > 0
                      ? 'text-money-danger-ink hover:bg-money-danger-soft/50'
                      : 'text-money-muted hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                <span>Overspent</span>
                {overspentItems.length > 0 && (
                  <span
                    className={`px-1.5 py-0.2 rounded-full text-[10px] tabular-nums ${
                      filterMode === 'overspent'
                        ? 'bg-white/20 text-white'
                        : 'bg-money-danger-soft text-money-danger-ink'
                    }`}
                  >
                    {overspentItems.length}
                  </span>
                )}
              </button>
            </div>
          </div>

          {/* Uncategorized Warning Strip */}
          {data && data.uncategorized.count > 0 && (
            <div className="shrink-0 px-3 sm:px-5 md:px-6 pt-2">
              <button
                onClick={onOpenAllActivity}
                className="w-full px-4 py-2 rounded-xl bg-money-caution-soft border border-amber-300/80 text-money-caution-ink text-xs font-medium flex items-center justify-between hover:brightness-95 transition cursor-pointer text-left"
              >
                <span className="flex items-center gap-2">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    <strong>{data.uncategorized.count}</strong> uncategorized transaction
                    {data.uncategorized.count === 1 ? '' : 's'} ({formatCurrency(data.uncategorized.amount)}) in{' '}
                    {formatMonthLabel(month)}
                  </span>
                </span>
                <span className="font-bold underline shrink-0 ml-2">Review →</span>
              </button>
            </div>
          )}

          {/* Scrollable Modular Budget Sheet */}
          <div
            onClick={() => {
              if (keypadMode && activeEditTarget) {
                commitActiveEdit();
              }
            }}
            className={`money-workspace-gutter flex-1 overflow-y-auto px-3 sm:px-5 md:px-6 pb-4 ${
              keypadMode && activeEditTarget ? 'pb-[330px] sm:pb-[330px]' : ''
            }`}
          >
            {/* Sticky Column Headers */}
            <div className="sticky top-0 z-20 pt-2 sm:pt-2.5 pb-2 bg-money-canvas/95 backdrop-blur-xs">
              {organizeMode ? (
                <div className="flex items-center justify-between px-3.5 sm:px-4 py-2 rounded-xl text-[11px] font-bold uppercase tracking-wider text-money-accent bg-money-accent-soft border border-money-focus/50 select-none">
                  <span>Organize Groups & Categories</span>
                  <span>Reorder · Add · Edit</span>
                </div>
              ) : (
                <div className="money-budget-column-head grid grid-cols-[minmax(0,1fr)_minmax(112px,max-content)] sm:grid-cols-[minmax(0,1fr)_124px_116px_132px] items-center px-3.5 sm:px-4 py-2 rounded-xl text-[11px] font-bold uppercase tracking-wider text-money-muted bg-money-inset/95 border border-money-line shadow-2xs select-none">
                  <span>Category</span>
                  <span className="hidden text-right pr-[11px] sm:block">Assigned</span>
                  <span className="text-right hidden sm:block pr-3">Activity</span>
                  <span className="text-right pr-2.5">Available</span>
                </div>
              )}
            </div>

            {loading && !data ? (
              <BudgetTableSkeleton />
            ) : displayedGroups.length === 0 ? (
              <div className="money-budget-grid bg-money-paper rounded-2xl border border-money-line">
                <EmptyState
                  icon={<Check className="w-5 h-5" />}
                  title={
                    filterMode === 'overspent'
                      ? 'No overspent categories'
                      : filterMode === 'underfunded'
                        ? 'All targets funded'
                        : 'No category groups yet'
                  }
                  description={
                    filterMode === 'overspent'
                      ? 'Every envelope in this month has a non-negative available balance.'
                      : filterMode === 'underfunded'
                        ? 'Every category goal has met its target for this month.'
                        : 'Create your first category group to start organizing your household budget.'
                  }
                  action={
                    filterMode === 'all' ? (
                      <button
                        type="button"
                        onClick={() => openGroupModal(null)}
                        className="px-3.5 py-2 rounded-xl bg-money-primary hover:bg-money-primary-hover text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <FolderPlus className="w-3.5 h-3.5" /> New Category Group
                      </button>
                    ) : undefined
                  }
                />
              </div>
            ) : (
              <div className="space-y-2.5 sm:space-y-3">
                {/* Automatic Credit Card Payment Envelopes Section */}
                {!organizeMode &&
                  filterMode === 'all' &&
                  data?.cc_payments_enabled &&
                  data.credit_cards.length > 0 && (
                    <section className="money-budget-grid bg-money-paper rounded-2xl border border-money-line overflow-hidden">
                      <div
                        style={{ boxShadow: 'inset 3.5px 0 0 #7c3aed' }}
                        className="grid grid-cols-[minmax(0,1fr)_minmax(112px,max-content)] sm:grid-cols-[minmax(0,1fr)_124px_116px_132px] items-center px-4 py-2.5 border-b border-money-line bg-money-inset"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <CreditCard className="w-4 h-4 text-violet-600 dark:text-violet-400 shrink-0" />
                          <span className="text-[13px] md:text-[14px] font-bold tracking-tight text-slate-900 dark:text-slate-100 truncate">
                            Credit Card Payments
                          </span>
                          <span className="hidden sm:inline-flex px-1.5 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wide bg-violet-500/12 text-violet-700 dark:text-violet-300">
                            Auto-Backed
                          </span>
                        </div>
                        <span className="hidden sm:block text-right text-[13px] font-bold tabular-nums text-slate-700 dark:text-slate-200 sm:pr-[11px]">
                          {formatCurrency(data.credit_cards.reduce((s, c) => s + c.budgeted, 0))}
                        </span>
                        <span className="hidden sm:block text-right pr-3 text-[13px] font-semibold tabular-nums text-money-muted">
                          {formatCurrency(
                            data.credit_cards.reduce((s, c) => s + c.funded_spending - c.payments, 0)
                          )}
                        </span>
                        <span className="text-right text-[13px] font-bold tabular-nums text-money-positive-ink sm:pr-2.5">
                          {formatCurrency(
                            data.credit_cards.reduce((s, c) => s + c.available_for_payment, 0)
                          )}
                        </span>
                      </div>

                      <div className="divide-y divide-money-divider/85 dark:divide-slate-800/60">
                        {data.credit_cards.map((cc) => {
                          const debt = cc.balance < 0 ? Math.abs(cc.balance) : 0;
                          return (
                            <div
                              key={cc.account_id}
                              className="grid grid-cols-[minmax(0,1fr)_minmax(112px,max-content)] sm:grid-cols-[minmax(0,1fr)_124px_116px_132px] items-center px-4 py-2.5 bg-money-paper"
                            >
                              <div className="min-w-0 pl-2 pr-2 sm:pl-6 sm:pr-3 max-sm:row-span-2">
                                <div className="flex items-center gap-2 min-w-0">
                                  <AccountLogo
                                    name={cc.name}
                                    type="credit"
                                    logoDomain={cc.logo_domain}
                                    size="xs"
                                  />
                                  <span className="text-[13px] md:text-[14px] font-semibold text-slate-900 dark:text-slate-100 truncate">
                                    {cc.name}
                                  </span>
                                  {cc.shortfall > 0 && (
                                    <span className="hidden sm:inline-flex px-1.5 py-0.5 rounded text-[10px] font-bold bg-money-caution-soft text-money-caution-ink shrink-0 tabular-nums">
                                      {formatCurrency(cc.shortfall)} unbacked debt
                                    </span>
                                  )}
                                </div>
                                <div className="mt-0.5 text-[11px] text-money-muted truncate">
                                  Card balance {formatCurrency(cc.balance)} ·{' '}
                                  {cc.funded_spending > 0
                                    ? `+${formatCurrency(cc.funded_spending)} reserved from purchases`
                                    : debt === 0
                                      ? 'Paid in full'
                                      : 'Assign extra to pay down prior balance'}
                                </div>
                              </div>

                              <div className="flex items-center justify-end gap-1.5 text-right max-sm:col-start-2 max-sm:row-start-2 sm:block">
                                <span className="text-[10px] text-money-muted sm:hidden">Extra</span>
                                <BudgetAmountCell
                                  value={cc.budgeted}
                                  onSave={(cents) =>
                                    handleSaveCcAllocation(cc.account_id, cents, cc.budgeted, cc.name)
                                  }
                                />
                              </div>

                              <div className="text-right hidden sm:block pr-3 text-[13px] tabular-nums text-money-muted">
                                {cc.funded_spending - cc.payments === 0
                                  ? formatCurrency(0)
                                  : formatCurrency(cc.funded_spending - cc.payments, { showSign: true })}
                              </div>

                              <div className="text-right max-sm:col-start-2 max-sm:row-start-1">
                                <span
                                  className={`inline-block px-2.5 py-0.5 rounded-full text-[12px] font-bold tabular-nums ${
                                    cc.shortfall > 0
                                      ? 'bg-money-caution-soft text-money-caution-ink ring-1 ring-inset ring-money-caution/25'
                                      : cc.available_for_payment > 0
                                        ? 'bg-money-positive-soft text-money-positive-ink ring-1 ring-inset ring-money-positive/20'
                                        : 'bg-transparent text-slate-400 font-medium'
                                  }`}
                                >
                                  {formatCurrency(cc.available_for_payment)}
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </section>
                  )}

                {displayedGroups.map((group, groupIdx) => {
                  const isCollapsed = collapsed[group.id] ?? false;
                  const isGroupMode = group.budget_mode === 'group';
                  const isGroupSelected = selected?.type === 'group' && selected.groupId === group.id;
                  const groupEditKey = `group:${group.id}`;
                  const isDragOverGroup = dragOverKey === groupEditKey;
                  const accentColor = getSeriesColor(group.id);
                  const canMoveGroupUp = groupIdx > 0;
                  const canMoveGroupDown = groupIdx < displayedGroups.length - 1;

                  return (
                    <section
                      key={group.id}
                      className="money-budget-grid bg-money-paper rounded-2xl border border-money-line overflow-hidden"
                    >
                      {/* Category Group Header Row */}
                      <div
                        draggable={!organizeMode}
                        onDragStart={() => setDragItem({ kind: 'group', id: group.id })}
                        onDragOver={(e) => {
                          e.preventDefault();
                          setDragOverKey(groupEditKey);
                        }}
                        onDragLeave={() => setDragOverKey((k) => (k === groupEditKey ? null : k))}
                        onDrop={(e) => {
                          e.preventDefault();
                          handleDropOnGroup(group.id);
                        }}
                        onDragEnd={() => {
                          setDragItem(null);
                          setDragOverKey(null);
                        }}
                        onClick={() => {
                          if (organizeMode) {
                            openGroupModal(group);
                          } else {
                            handleSelectRow({ type: 'group', groupId: group.id });
                          }
                        }}
                        style={{
                          boxShadow: isDragOverGroup
                            ? undefined
                            : `inset 3.5px 0 0 ${
                                isGroupSelected && !organizeMode ? 'var(--money-focus)' : accentColor
                              }`,
                        }}
                        className={`group/row ${
                          organizeMode
                            ? 'flex items-center justify-between gap-2'
                            : 'grid grid-cols-[minmax(0,1fr)_minmax(112px,max-content)] sm:grid-cols-[minmax(0,1fr)_124px_116px_132px] items-center'
                        } px-4 py-2.5 transition cursor-pointer ${
                          !isCollapsed ? 'border-b border-money-line/75 dark:border-slate-800' : ''
                        } ${isDragOverGroup ? 'ring-2 ring-inset ring-money-focus' : ''} ${
                          isGroupSelected && !organizeMode
                            ? 'bg-money-accent-soft'
                            : 'bg-money-inset hover:brightness-[0.985] dark:hover:brightness-110'
                        }`}
                      >
                        <div className={`min-w-0 pr-2 flex-1 ${organizeMode ? '' : 'max-sm:row-span-2'}`}>
                          <div className="flex items-center gap-1.5 min-w-0">
                            {!organizeMode && (
                              <GripVertical className="w-3.5 h-3.5 text-slate-300 dark:text-slate-600 hidden lg:block lg:opacity-0 lg:group-hover/row:opacity-100 cursor-grab shrink-0 -ml-2" />
                            )}
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                setCollapsed((c) => ({ ...c, [group.id]: !isCollapsed }));
                              }}
                              className="p-0.5 text-money-muted hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer shrink-0"
                              aria-label="Toggle group"
                            >
                              {isCollapsed ? (
                                <ChevronRightSmall className="w-4 h-4" />
                              ) : (
                                <ChevronDown className="w-4 h-4" />
                              )}
                            </button>

                            <span
                              className="h-2 w-2 rounded-full shrink-0"
                              style={{ backgroundColor: accentColor }}
                            />

                            <button
                              type="button"
                              aria-pressed={isGroupSelected}
                              className="min-w-0 truncate rounded-sm text-left text-[13px] font-bold text-slate-900 dark:text-slate-100 md:text-[14px] tracking-tight cursor-pointer"
                            >
                              {group.name}
                            </button>

                            {isCollapsed && (
                              <span className="text-[11px] font-medium text-money-muted shrink-0">
                                ({group.categories.length})
                              </span>
                            )}

                            {isGroupMode && group.rollover === 1 && (
                              <span title="Sinking Fund (Rollover)" className="text-money-accent shrink-0">
                                <RefreshCw className="w-3 h-3" />
                              </span>
                            )}

                            {isGroupMode && (
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleToggleGroupMode(group);
                                }}
                                title="Pooled Group Budget — click to budget per category"
                                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wide shrink-0 bg-money-pool-soft text-money-pool-ink ring-1 ring-inset ring-money-pool-ink/15 hover:brightness-95 transition cursor-pointer"
                              >
                                <Layers className="w-2.5 h-2.5" />
                                <span className="hidden sm:inline">Group Pool</span>
                              </button>
                            )}

                            {!organizeMode && isGroupMode && group.target_amount > 0 && (
                              <span
                                title={`Target: ${formatCurrency(group.target_amount)}`}
                                className={`hidden sm:inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-bold shrink-0 ${
                                  group.underfunded > 0
                                    ? 'bg-money-caution-soft text-money-caution-ink dark:bg-money-caution/20'
                                    : 'bg-money-positive-soft text-money-positive-ink dark:bg-money-positive/20'
                                }`}
                              >
                                <Target className="w-2.5 h-2.5" />
                                {group.target_type === 'balance_by_date' && group.target_month
                                  ? `${formatCurrency(group.target_amount)} by ${formatShortMonth(group.target_month)}`
                                  : group.target_type === 'monthly_refill'
                                    ? `Top-up ${formatCurrency(group.target_amount)}`
                                    : formatCurrency(group.target_amount)}
                              </span>
                            )}

                            {!organizeMode && (
                              <>
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openCatModal(group.id, null);
                                  }}
                                  className="ml-0.5 inline-flex h-6 w-6 items-center justify-center rounded-md bg-white/80 dark:bg-slate-800/80 border border-money-line/75 dark:border-slate-700 text-money-muted hover:text-money-accent hover:border-money-focus/50 hover:bg-white lg:opacity-0 lg:group-hover/row:opacity-100 transition cursor-pointer shrink-0 shadow-2xs"
                                  title="Add Category"
                                  aria-label={`Add category to ${group.name}`}
                                >
                                  <Plus className="w-3.5 h-3.5" />
                                </button>

                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openGroupModal(group);
                                  }}
                                  className="hidden lg:inline-flex h-6 w-6 items-center justify-center rounded-md text-money-muted hover:text-slate-700 dark:hover:text-slate-200 hover:bg-white/80 dark:hover:bg-slate-800 opacity-0 group-hover/row:opacity-100 transition cursor-pointer shrink-0"
                                  title="Edit Group"
                                >
                                  <Pencil className="w-3 h-3" />
                                </button>
                              </>
                            )}
                          </div>

                          {!organizeMode && isGroupMode && (
                            <div className="pl-6 pr-2 max-w-[254px]">
                              <BudgetProgressBar
                                budgeted={group.budgeted}
                                activity={group.activity}
                                available={group.available}
                                targetAmount={group.monthly_target_needed || group.target_amount}
                                underfunded={group.underfunded}
                                pacePct={calendarPacePct}
                              />
                            </div>
                          )}
                        </div>

                        {organizeMode ? (
                          <div
                            className="flex items-center gap-1.5 shrink-0"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <button
                              type="button"
                              onClick={() => openCatModal(group.id, null)}
                              className="px-2.5 py-1.5 rounded-lg bg-money-accent-soft dark:bg-money-primary/20 text-money-accent hover:brightness-95 text-xs font-semibold flex items-center gap-1 cursor-pointer"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              <span>Category</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => openGroupModal(group)}
                              className="px-2.5 py-1.5 rounded-lg bg-money-paper dark:bg-slate-800 border border-money-line dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-money-focus text-xs font-semibold flex items-center gap-1 cursor-pointer"
                            >
                              <Pencil className="w-3 h-3" />
                              <span>Edit</span>
                            </button>
                            <div className="flex items-center rounded-lg border border-money-line dark:border-slate-700 bg-money-paper dark:bg-slate-800 overflow-hidden">
                              <button
                                type="button"
                                disabled={!canMoveGroupUp || filterMode !== 'all'}
                                onClick={() => handleMoveGroupOrder(group.id, -1)}
                                className="h-7 w-7 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-30 cursor-pointer"
                                aria-label={`Move ${group.name} up`}
                              >
                                <ArrowUp className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={!canMoveGroupDown || filterMode !== 'all'}
                                onClick={() => handleMoveGroupOrder(group.id, 1)}
                                className="h-7 w-7 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 border-l border-money-line dark:border-slate-700 disabled:opacity-30 cursor-pointer"
                                aria-label={`Move ${group.name} down`}
                              >
                                <ArrowDown className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        ) : (
                          <>
                            {/* Group Assigned */}
                            <div className="flex items-center justify-end gap-1.5 text-right max-sm:col-start-2 max-sm:row-start-2 sm:block">
                              <span className="text-[10px] text-money-muted dark:text-slate-400 sm:hidden">Assigned</span>
                              {isGroupMode ? (
                                <BudgetAmountCell
                                  value={group.budgeted}
                                  controlledEditing={activeEditKey === groupEditKey}
                                  controlledDraft={activeEditKey === groupEditKey ? activeEditDraft : undefined}
                                  onDraftChange={activeEditKey === groupEditKey ? setActiveEditDraft : undefined}
                                  externalKeypad={keypadMode}
                                  previewCents={activeEditKey === groupEditKey ? activePreviewCents : undefined}
                                  suppressBlurRef={suppressBlurRef}
                                  onRequestEdit={() =>
                                    beginEditCell(groupEditKey, group.budgeted, {
                                      type: 'group',
                                      groupId: group.id,
                                    })
                                  }
                                  onEndEdit={() => {
                                    setActiveEditKey((k) => (k === groupEditKey ? null : k));
                                    setKeypadMode(false);
                                  }}
                                  onNavigate={(d) => navigateEditCell(groupEditKey, d)}
                                  onSave={(cents) =>
                                    handleSaveAllocation('group', group.id, cents, group.budgeted, group.name)
                                  }
                                />
                              ) : (
                                <span
                                  className={`text-[13px] font-bold tabular-nums sm:pr-[11px] ${
                                    group.budgeted === 0
                                      ? 'text-slate-400 dark:text-slate-500'
                                      : 'text-slate-800 dark:text-slate-200'
                                  }`}
                                >
                                  {formatCurrency(group.budgeted)}
                                </span>
                              )}
                            </div>

                            {/* Group Activity */}
                            <div
                              className={`text-right hidden sm:block pr-3 text-[13px] font-semibold tabular-nums ${
                                group.activity === 0
                                  ? 'text-slate-400 dark:text-slate-500'
                                  : 'text-money-muted dark:text-slate-300'
                              }`}
                            >
                              {formatCurrency(group.activity)}
                            </div>

                            {/* Group Available */}
                            <div className="text-right max-sm:col-start-2 max-sm:row-start-1">
                              {isGroupMode ? (
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSelected({ type: 'group', groupId: group.id });
                                    openMoveMoney(`group:${group.id}`, group.available);
                                  }}
                                  title="Click to move money"
                                  className={`inline-block px-2.5 py-0.5 rounded-full text-[12px] tabular-nums transition hover:brightness-95 cursor-pointer ${getAvailablePillClass(
                                    group.available,
                                    group.budgeted,
                                    group.activity,
                                    group.underfunded
                                  )}`}
                                >
                                  {formatCurrency(group.available)}
                                </button>
                              ) : (
                                <span
                                  className={`text-[13px] font-bold tabular-nums sm:pr-2.5 ${
                                    group.available < 0
                                      ? 'text-money-danger-ink dark:text-rose-300'
                                      : group.available > 0
                                        ? 'text-money-positive-ink dark:text-emerald-300'
                                        : 'text-slate-500 dark:text-slate-400'
                                  }`}
                                >
                                  {formatCurrency(group.available)}
                                </span>
                              )}
                            </div>
                          </>
                        )}
                      </div>

                      {/* Child Category Rows */}
                      {!isCollapsed && (
                        <div className="divide-y divide-money-divider/85 dark:divide-slate-800/60">
                          {group.categories.length === 0 ? (
                            <div className="px-9 py-3 text-xs text-money-muted flex items-center justify-between">
                              <span>No categories in this group yet.</span>
                              <button
                                onClick={() => openCatModal(group.id, null)}
                                className="text-money-accent font-semibold cursor-pointer"
                              >
                                + Add Category
                              </button>
                            </div>
                          ) : (
                            group.categories.map((cat, catIdx) => {
                              const isCatSelected =
                                selected?.type === 'category' && selected.categoryId === cat.id;
                              const catEditKey = `category:${cat.id}`;
                              const isDragOverCat = dragOverKey === catEditKey;
                              const canMoveCatUp = catIdx > 0;
                              const canMoveCatDown = catIdx < group.categories.length - 1;
                              const hasCatActivity =
                                cat.budgeted > 0 ||
                                cat.activity !== 0 ||
                                cat.available !== 0 ||
                                cat.underfunded > 0;

                              return (
                                <div
                                  key={cat.id}
                                  draggable={!organizeMode}
                                  onDragStart={(e) => {
                                    e.stopPropagation();
                                    setDragItem({ kind: 'category', id: cat.id, groupId: group.id });
                                  }}
                                  onDragOver={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    if (dragItem?.kind === 'category') setDragOverKey(catEditKey);
                                  }}
                                  onDragLeave={() => setDragOverKey((k) => (k === catEditKey ? null : k))}
                                  onDrop={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    handleDropOnCategory(group.id, cat.id);
                                  }}
                                  onDragEnd={() => {
                                    setDragItem(null);
                                    setDragOverKey(null);
                                  }}
                                  onClick={() => {
                                    if (organizeMode) {
                                      openCatModal(group.id, cat);
                                    } else {
                                      handleSelectRow({
                                        type: 'category',
                                        groupId: group.id,
                                        categoryId: cat.id,
                                      });
                                    }
                                  }}
                                  style={
                                    isCatSelected && !organizeMode
                                      ? { boxShadow: 'inset 3px 0 0 var(--money-focus)' }
                                      : undefined
                                  }
                                  className={`group/cat ${
                                    organizeMode
                                      ? 'flex items-center justify-between gap-2'
                                      : 'grid grid-cols-[minmax(0,1fr)_minmax(112px,max-content)] sm:grid-cols-[minmax(0,1fr)_124px_116px_132px] items-center'
                                  } px-4 py-2.5 transition cursor-pointer ${
                                    isDragOverCat ? 'border-t-2 border-t-money-focus' : ''
                                  } ${
                                    isCatSelected && !organizeMode
                                      ? 'bg-money-accent-soft'
                                      : 'bg-money-paper hover:bg-money-inset/55'
                                  }`}
                                >
                                  {/* Category Name + Progress Bar */}
                                  <div className={`min-w-0 flex-1 pl-2 pr-2 sm:pl-6 sm:pr-3 ${organizeMode ? '' : 'max-sm:row-span-2'}`}>
                                    <div className="flex items-center gap-1.5 min-w-0">
                                      {!organizeMode && (
                                        <GripVertical className="w-3 h-3 text-slate-300 dark:text-slate-600 hidden lg:block lg:opacity-0 lg:group-hover/cat:opacity-100 cursor-grab shrink-0 -ml-3.5" />
                                      )}
                                      <button
                                        type="button"
                                        aria-pressed={organizeMode ? undefined : isCatSelected}
                                        className={`min-w-0 truncate rounded-sm text-left text-[13px] md:text-[14px] cursor-pointer ${
                                          hasCatActivity
                                            ? 'font-semibold text-slate-900 dark:text-slate-100'
                                            : 'font-medium text-slate-700 dark:text-slate-300'
                                        }`}
                                      >
                                        {cat.name}
                                      </button>

                                      {!isGroupMode && cat.rollover === 1 && (
                                        <span
                                          title={`Sinking Fund Rollover (Carryover: ${formatCurrency(cat.carryover)})`}
                                          className="text-money-accent shrink-0"
                                        >
                                          <RefreshCw className="w-3 h-3" />
                                        </span>
                                      )}

                                      {!isGroupMode && cat.target_amount > 0 && (
                                        <span
                                          title={`Target: ${formatCurrency(cat.target_amount)}`}
                                          className={`hidden sm:inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-semibold shrink-0 ${
                                            cat.underfunded > 0
                                              ? 'bg-money-caution-soft text-money-caution-ink dark:bg-money-caution/20'
                                              : 'bg-slate-100 text-money-muted dark:bg-slate-800 dark:text-slate-400'
                                          }`}
                                        >
                                          <Target className="w-2.5 h-2.5" />
                                          {cat.target_type === 'balance_by_date' && cat.target_month
                                            ? `${formatCurrency(cat.target_amount)} by ${formatShortMonth(cat.target_month)}`
                                            : cat.target_type === 'monthly_refill'
                                              ? `Top-up ${formatCurrency(cat.target_amount)}`
                                              : formatCurrency(cat.target_amount)}
                                        </span>
                                      )}

                                      {!isGroupMode && (scheduledByCategory.get(cat.id) ?? 0) > 0 && (
                                        <span
                                          title={`Scheduled bills this month: ${formatCurrency(
                                            scheduledByCategory.get(cat.id) ?? 0
                                          )}`}
                                          className="hidden sm:inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-money-accent-soft text-money-accent dark:bg-money-primary/20 shrink-0 tabular-nums"
                                        >
                                          <CalendarClock className="w-2.5 h-2.5" />
                                          {formatCurrency(scheduledByCategory.get(cat.id) ?? 0)}
                                        </span>
                                      )}

                                      {cat.notes && (
                                        <span title={cat.notes} className="text-money-muted shrink-0 hidden sm:inline">
                                          <StickyNote className="w-3 h-3" />
                                        </span>
                                      )}

                                      {!organizeMode && (
                                        <button
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            openCatModal(group.id, cat);
                                          }}
                                          className="hidden lg:inline-flex p-0.5 rounded text-money-muted hover:text-slate-700 dark:hover:text-slate-200 opacity-0 group-hover/cat:opacity-100 transition cursor-pointer shrink-0"
                                          title="Edit category"
                                        >
                                          <Pencil className="w-3 h-3" />
                                        </button>
                                      )}
                                    </div>

                                    {!organizeMode && !isGroupMode && (
                                      <BudgetProgressBar
                                        budgeted={cat.budgeted}
                                        activity={cat.activity}
                                        available={cat.available}
                                        targetAmount={cat.monthly_target_needed || cat.target_amount}
                                        underfunded={cat.underfunded}
                                        pacePct={calendarPacePct}
                                        className="mt-1.5 max-w-[230px]"
                                      />
                                    )}
                                  </div>

                                  {organizeMode ? (
                                    <div
                                      className="flex items-center gap-1.5 shrink-0"
                                      onClick={(e) => e.stopPropagation()}
                                    >
                                      <button
                                        type="button"
                                        onClick={() => openCatModal(group.id, cat)}
                                        className="px-2.5 py-1.5 rounded-lg bg-money-field dark:bg-slate-800 border border-money-line dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-money-focus text-xs font-semibold flex items-center gap-1 cursor-pointer"
                                      >
                                        <Pencil className="w-3 h-3" />
                                        <span>Edit</span>
                                      </button>
                                      <div className="flex items-center rounded-lg border border-money-line dark:border-slate-700 bg-money-paper dark:bg-slate-800 overflow-hidden">
                                        <button
                                          type="button"
                                          disabled={!canMoveCatUp || filterMode !== 'all'}
                                          onClick={() => handleMoveCategoryOrder(group.id, cat.id, -1)}
                                          className="h-7 w-7 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-30 cursor-pointer"
                                          aria-label={`Move ${cat.name} up`}
                                        >
                                          <ArrowUp className="w-3.5 h-3.5" />
                                        </button>
                                        <button
                                          type="button"
                                          disabled={!canMoveCatDown || filterMode !== 'all'}
                                          onClick={() => handleMoveCategoryOrder(group.id, cat.id, 1)}
                                          className="h-7 w-7 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 border-l border-money-line dark:border-slate-700 disabled:opacity-30 cursor-pointer"
                                          aria-label={`Move ${cat.name} down`}
                                        >
                                          <ArrowDown className="w-3.5 h-3.5" />
                                        </button>
                                      </div>
                                    </div>
                                  ) : (
                                    <>
                                      {/* Assigned (hidden on iPhone when untouched $0.00 so empty rows collapse to a single crisp 44px line!) */}
                                      <div
                                        className={`flex items-center justify-end gap-1.5 text-right max-sm:col-start-2 max-sm:row-start-2 sm:block ${
                                          !isGroupMode &&
                                          cat.budgeted === 0 &&
                                          activeEditKey !== catEditKey
                                            ? 'max-sm:hidden'
                                            : ''
                                        }`}
                                      >
                                        <span className="text-[10px] text-money-muted sm:hidden">
                                          Assigned
                                        </span>
                                        {!isGroupMode ? (
                                          <BudgetAmountCell
                                            value={cat.budgeted}
                                            controlledEditing={activeEditKey === catEditKey}
                                            controlledDraft={
                                              activeEditKey === catEditKey ? activeEditDraft : undefined
                                            }
                                            onDraftChange={
                                              activeEditKey === catEditKey ? setActiveEditDraft : undefined
                                            }
                                            externalKeypad={keypadMode}
                                            previewCents={
                                              activeEditKey === catEditKey ? activePreviewCents : undefined
                                            }
                                            suppressBlurRef={suppressBlurRef}
                                            onRequestEdit={() =>
                                              beginEditCell(catEditKey, cat.budgeted, {
                                                type: 'category',
                                                groupId: group.id,
                                                categoryId: cat.id,
                                              })
                                            }
                                            onEndEdit={() => {
                                              setActiveEditKey((k) => (k === catEditKey ? null : k));
                                              setKeypadMode(false);
                                            }}
                                            onNavigate={(d) => navigateEditCell(catEditKey, d)}
                                            onSave={(cents) =>
                                              handleSaveAllocation(
                                                'category',
                                                cat.id,
                                                cents,
                                                cat.budgeted,
                                                cat.name
                                              )
                                            }
                                          />
                                        ) : (
                                          <span className="hidden sm:inline text-xs text-money-muted/50 sm:pr-[11px]">
                                            —
                                          </span>
                                        )}
                                      </div>

                                      {/* Activity */}
                                      <div className="text-right hidden sm:block pr-3">
                                        <button
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            onFilterCategory(cat.id);
                                          }}
                                          title="View transactions in this category"
                                          className={`text-[13px] tabular-nums hover:underline cursor-pointer ${
                                            cat.activity === 0
                                              ? 'text-money-muted/60'
                                              : 'text-money-ink-secondary font-semibold'
                                          }`}
                                        >
                                          {formatCurrency(cat.activity)}
                                        </button>
                                      </div>

                                      {/* Available Pill (on iPhone, tapping an untouched $0.00 pill opens BudgetKeypad directly to assign!) */}
                                      <div className="text-right max-sm:col-start-2 max-sm:row-start-1">
                                        {!isGroupMode ? (
                                          <button
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              const isUntouchedPhone =
                                                typeof window !== 'undefined' &&
                                                window.innerWidth < 640 &&
                                                cat.available === 0 &&
                                                cat.budgeted === 0 &&
                                                cat.activity === 0;
                                              if (isUntouchedPhone) {
                                                beginEditCell(catEditKey, cat.budgeted, {
                                                  type: 'category',
                                                  groupId: group.id,
                                                  categoryId: cat.id,
                                                });
                                              } else {
                                                setSelected({
                                                  type: 'category',
                                                  groupId: group.id,
                                                  categoryId: cat.id,
                                                });
                                                openMoveMoney(`category:${cat.id}`, cat.available);
                                              }
                                            }}
                                            title="Tap to assign or move money"
                                            className={`inline-block px-2.5 py-0.5 rounded-full text-[12px] tabular-nums transition hover:brightness-95 cursor-pointer ${getAvailablePillClass(
                                              cat.available,
                                              cat.budgeted,
                                              cat.activity,
                                              cat.underfunded
                                            )}`}
                                          >
                                            {formatCurrency(cat.available)}
                                          </button>
                                        ) : (
                                          <>
                                            <span className="hidden sm:inline-block sm:pr-2.5 text-[11px] font-medium text-slate-400 dark:text-slate-500">
                                              Pooled
                                            </span>
                                            <button
                                              onClick={(e) => {
                                                e.stopPropagation();
                                                onFilterCategory(cat.id);
                                              }}
                                              className="sm:hidden text-[12px] tabular-nums font-medium text-money-muted dark:text-slate-400 hover:text-money-accent cursor-pointer"
                                            >
                                              <span className="mr-1 text-[10px]">Spent</span>{formatCurrency(cat.activity)}
                                            </button>
                                          </>
                                        )}
                                      </div>
                                    </>
                                  )}
                                </div>
                              );
                            })
                          )}
                        </div>
                      )}
                    </section>
                  );
                })}

                {/* Grounded Budget Totals Footer Card */}
                {data && displayedGroups.length > 0 && !organizeMode && (
                  <div className="money-budget-grid grid grid-cols-[minmax(0,1fr)_minmax(112px,max-content)] sm:grid-cols-[minmax(0,1fr)_124px_116px_132px] items-center px-4 py-3 rounded-2xl border border-money-line bg-money-inset text-xs font-bold tabular-nums">
                    <span className="uppercase tracking-wider text-[11px] text-money-muted max-sm:row-span-2">
                      Total ({formatMonthLabel(month)})
                    </span>
                    <span className="text-right text-slate-800 dark:text-slate-200 max-sm:col-start-2 max-sm:row-start-2 sm:pr-[11px]">
                      <span className="mr-1 text-[10px] font-normal text-money-muted dark:text-slate-400 sm:hidden">Assigned</span>
                      {formatCurrency(data.summary.total_budgeted)}
                    </span>
                    <span className="text-right hidden sm:block pr-3 text-slate-600 dark:text-slate-300">
                      {formatCurrency(data.summary.total_activity)}
                    </span>
                    <span className="text-right text-slate-900 dark:text-slate-100 max-sm:col-start-2 max-sm:row-start-1 sm:pr-2.5">
                      {formatCurrency(
                        data.groups.reduce((sum, g) => sum + g.available, 0)
                      )}
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Custom YNAB-style Touch Calculator Keypad (replaces OS keyboard on iPad / phone) */}
          {keypadMode && activeEditTarget && !organizeMode && (() => {
            const quickActions: KeypadQuickAction[] = [];
            if (activeEditTarget.targetType === 'income') {
              if (
                scheduledMonthIncome > 0 &&
                scheduledMonthIncome !== activeEditTarget.budgeted
              ) {
                quickActions.push({
                  label: `Scheduled Paychecks (${formatCurrency(scheduledMonthIncome)})`,
                  cents: scheduledMonthIncome,
                  tone: 'indigo',
                });
              }
              if (data && data.income.actual > 0 && data.income.actual !== activeEditTarget.budgeted) {
                quickActions.push({
                  label: `Match Actual (${formatCurrency(data.income.actual)})`,
                  cents: data.income.actual,
                  tone: 'indigo',
                });
              }
            } else {
              if (activeEditTarget.available < 0) {
                quickActions.push({
                  label: `Cover (${formatCurrency(Math.abs(activeEditTarget.available))})`,
                  cents: activeEditTarget.budgeted + Math.abs(activeEditTarget.available),
                  tone: 'red',
                });
              }
              if (activeEditTarget.underfunded > 0) {
                quickActions.push({
                  label: `Fund Target (${formatCurrency(activeEditTarget.targetAmount)})`,
                  cents: activeEditTarget.targetAmount,
                  tone: 'amber',
                });
              }
              if (
                activeEditTarget.activity < 0 &&
                activeEditTarget.budgeted !== Math.abs(activeEditTarget.activity)
              ) {
                quickActions.push({
                  label: `Match Spent (${formatCurrency(Math.abs(activeEditTarget.activity))})`,
                  cents: Math.abs(activeEditTarget.activity),
                  tone: 'indigo',
                });
              }
            }

            const deltaCents = activePreviewCents - activeEditTarget.budgeted;
            const rtaPreviewCents =
              activeEditTarget.targetType === 'income'
                ? leftToBudget + deltaCents
                : leftToBudget - deltaCents;

            const isRowCell = activeEditTarget.targetType !== 'income';
            const rowIdx = isRowCell ? editableKeys.indexOf(activeEditTarget.key) : -1;

            return (
              <BudgetKeypad
                open
                title={activeEditTarget.name}
                subtitle={activeEditTarget.groupName}
                expression={activeEditDraft}
                previewCents={activePreviewCents}
                rtaPreviewCents={rtaPreviewCents}
                quickActions={quickActions}
                canPrev={isRowCell && rowIdx > 0}
                canNext={isRowCell && rowIdx !== -1 && rowIdx < editableKeys.length - 1}
                onKey={handleKeypadKey}
                onBump={bumpActiveDraft}
                onQuickAmount={applyQuickAmount}
                onPrev={isRowCell ? () => commitActiveEdit(-1) : undefined}
                onNext={isRowCell ? () => commitActiveEdit(1) : undefined}
                onDone={() => commitActiveEdit()}
                onCancel={() => {
                  setActiveEditKey(null);
                  setKeypadMode(false);
                }}
              />
            );
          })()}
        </div>

        {/* Budget inspector */}
        <aside aria-label="Budget inspector" className="money-detail-pane hidden lg:flex lg:flex-col w-[284px] 2xl:w-[318px] shrink-0 border-l border-money-line bg-money-canvas overflow-y-auto p-4 space-y-4">
          {selectedCategory && selectedGroup ? (
            <>
              <div className="money-budget-inspector-heading flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-money-muted">
                    {selectedGroup.name}
                  </div>
                  <h2 className="text-base font-bold text-slate-900 dark:text-white truncate">
                    {selectedCategory.name}
                  </h2>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    onClick={() => openCatModal(selectedGroup.id, selectedCategory)}
                    className="p-1.5 rounded-lg hover:bg-slate-200/70 dark:hover:bg-slate-800 text-money-muted cursor-pointer"
                    title="Edit category"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => setSelected(null)}
                    className="p-1.5 rounded-lg hover:bg-slate-200/70 dark:hover:bg-slate-800 text-money-muted cursor-pointer"
                    title="Back to Month Summary"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
              {renderSelectedDetailContent()}
            </>
          ) : selectedGroup ? (
            <>
              <div className="money-budget-inspector-heading flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-money-muted">
                    Category Group
                  </div>
                  <h2 className="text-base font-bold text-slate-900 dark:text-white truncate">
                    {selectedGroup.name}
                  </h2>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    onClick={() => openGroupModal(selectedGroup)}
                    className="p-1.5 rounded-lg hover:bg-slate-200/70 dark:hover:bg-slate-800 text-money-muted cursor-pointer"
                    title="Edit group"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => setSelected(null)}
                    className="p-1.5 rounded-lg hover:bg-slate-200/70 dark:hover:bg-slate-800 text-money-muted cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
              {renderSelectedDetailContent()}
            </>
          ) : (
            /* Default Month Summary Inspector */
            <>
              <div className="rounded-xl bg-money-paper border border-money-line p-4 space-y-3">
                <div className="text-xs font-bold uppercase tracking-wider text-money-muted">
                  {formatMonthLabel(month)} Summary
                </div>
                {data && (
                  <div className="space-y-2 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-money-muted">Expected Income</span>
                      <BudgetAmountCell value={data.income.budgeted} onSave={handleSaveIncomeBudget} />
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-money-muted">Actual Income</span>
                      <span className="font-semibold tabular-nums text-money-positive-ink">
                        {formatCurrency(data.income.actual)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
                      <span className="text-money-muted">Total Assigned</span>
                      <span className="font-semibold tabular-nums">
                        {formatCurrency(data.summary.total_budgeted)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-money-muted">Total Activity</span>
                      <span className="font-semibold tabular-nums">
                        {formatCurrency(data.summary.total_activity)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
                      <span className="font-semibold text-slate-700 dark:text-slate-200">Net Cash Flow</span>
                      <span
                        className={`font-bold tabular-nums ${
                          data.summary.net_cash_flow >= 0
                            ? 'text-money-positive-ink'
                            : 'text-money-danger-ink'
                        }`}
                      >
                        {formatCurrency(data.summary.net_cash_flow, { showSign: true })}
                      </span>
                    </div>
                  </div>
                )}
              </div>

              {/* Auto-Assign Card */}
              <div className="rounded-xl bg-money-paper border border-money-line p-4 space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-money-muted">
                  <Sparkles className="w-3.5 h-3.5 text-money-accent" />
                  Auto-Assign
                </div>

                {totalUnderfunded > 0 && (
                  <button
                    onClick={handleAutoAssignUnderfunded}
                    disabled={autoAssigning}
                    className="w-full py-2 px-3 rounded-lg bg-money-caution-soft dark:bg-money-caution/20 hover:brightness-95 text-money-caution-ink text-xs font-bold flex items-center justify-between transition cursor-pointer"
                  >
                    <span className="flex items-center gap-1.5">
                      <Target className="w-3.5 h-3.5" />
                      {autoAssigning ? 'Funding...' : 'Underfunded'}
                    </span>
                    <span className="tabular-nums">{formatCurrency(totalUnderfunded)}</span>
                  </button>
                )}

                <button
                  onClick={handleCopyPrevious}
                  disabled={copying}
                  className="w-full py-2 px-3 rounded-lg bg-money-accent-soft dark:bg-money-primary/15 hover:bg-money-accent-soft dark:hover:bg-money-primary/25 text-money-accent text-xs font-semibold flex items-center justify-between transition cursor-pointer"
                >
                  <span className="flex items-center gap-1.5">
                    <Copy className="w-3.5 h-3.5" />
                    {copying ? 'Copying...' : 'Copy Last Month'}
                  </span>
                  <span className="text-[11px] opacity-75">→</span>
                </button>

                <button
                  onClick={() => openMoveMoney('rta', leftToBudget)}
                  className="w-full py-2 px-3 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200/80 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold flex items-center justify-between transition cursor-pointer"
                >
                  <span className="flex items-center gap-1.5">
                    <ArrowRightLeft className="w-3.5 h-3.5" />
                    Move Money
                  </span>
                  <span className="text-[11px] opacity-75">→</span>
                </button>
              </div>

              {/* Overspent Spotlight */}
              {overspentItems.length > 0 && (
                <div className="rounded-xl bg-money-paper border border-money-danger/25 overflow-hidden">
                  <div className="px-3.5 py-2.5 bg-money-danger-soft/60 dark:bg-money-danger/15 border-b border-money-danger/70 dark:border-red-900/50 text-xs font-bold text-money-danger-ink">
                    Overspent ({overspentItems.length})
                  </div>
                  <div className="divide-y divide-money-divider dark:divide-slate-800">
                    {overspentItems.map((item) => (
                      <button
                        key={item.key}
                        onClick={() => openMoveMoney(item.key, item.available)}
                        className="w-full px-3.5 py-2 flex items-center justify-between text-xs hover:bg-money-field dark:hover:bg-slate-800/50 transition cursor-pointer text-left"
                      >
                        <span className="font-medium truncate pr-2">{item.name}</span>
                        <span className="font-bold tabular-nums text-money-danger-ink shrink-0">
                          {formatCurrency(item.available)}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="text-[11px] text-money-muted px-1 leading-relaxed">
                Tip: Drag rows to reorder, press <strong>Enter / Tab</strong> in Assigned to jump to the next
                row, or type math like{' '}
                <code className="px-1 py-0.5 rounded bg-slate-200/70 dark:bg-slate-800">200+45</code>.
              </div>
            </>
          )}
        </aside>
      </div>

      {/* Mobile/iPad Category & Group Inspector Drawer (< xl) */}
      <ResponsiveModal
        opened={!wideWorkspace && mobileDetailOpen && Boolean(selectedCategory || selectedGroup)}
        variant="drawer"
        title={selectedCategory ? selectedCategory.name : selectedGroup?.name || ''}
        subtitle={selectedCategory ? selectedGroup?.name : 'Category Group'}
        bodyClassName="bg-money-canvas"
        onClose={() => setMobileDetailOpen(false)}
        headerRight={
          <div className="flex items-center gap-1">
            {selectedIndex !== -1 && (
              <div className="flex items-center rounded-lg bg-slate-100 dark:bg-slate-800 overflow-hidden mr-0.5">
                <button
                  type="button"
                  disabled={selectedIndex <= 0}
                  onClick={() => stepSelectedRow(-1)}
                  aria-label="Previous category"
                  className="p-1.5 text-slate-700 hover:bg-slate-200 dark:text-slate-200 dark:hover:bg-slate-700 disabled:opacity-30 transition cursor-pointer"
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={selectedIndex >= selectableTargets.length - 1}
                  onClick={() => stepSelectedRow(1)}
                  aria-label="Next category"
                  className="p-1.5 text-slate-700 hover:bg-slate-200 dark:text-slate-200 dark:hover:bg-slate-700 border-l border-money-line dark:border-slate-700 disabled:opacity-30 transition cursor-pointer"
                >
                  <ArrowDown className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
            <button
              onClick={() => {
                setMobileDetailOpen(false);
                if (selectedCategory && selectedGroup) {
                  openCatModal(selectedGroup.id, selectedCategory);
                } else if (selectedGroup) {
                  openGroupModal(selectedGroup);
                }
              }}
              className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-xs font-semibold cursor-pointer"
            >
              Edit
            </button>
          </div>
        }
      >
        <div className="p-4">{renderSelectedDetailContent()}</div>
      </ResponsiveModal>

      {/* Move Money Dialog */}
      <ResponsiveModal
        opened={moveModal.opened}
        title="Move Money"
        maxWidthClass="sm:max-w-sm"
        alignTop
        onClose={() => setMoveModal((m) => ({ ...m, opened: false }))}
      >
        <form onSubmit={executeMoveMoney} className="p-5 space-y-4">
          {moveModal.error && (
            <div className="p-2.5 rounded-lg bg-money-danger/10 text-money-danger-ink text-xs font-medium">
              {moveModal.error}
            </div>
          )}

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-money-muted mb-1">
              Amount ($)
            </label>
            <TouchCurrencyField
              autoFocus
              title="Move Money"
              placeholder="0.00"
              value={moveModal.amountStr}
              onChange={(val) => setMoveModal((m) => ({ ...m, amountStr: val }))}
              className="w-full min-h-[42px] px-3 py-2 rounded-lg bg-money-field dark:bg-slate-900 border border-money-line dark:border-slate-700 text-base font-bold"
            />
            {(() => {
              const fromOpt = budgetTargetOptions.find((o) => o.key === moveModal.fromKey);
              const toOpt = budgetTargetOptions.find((o) => o.key === moveModal.toKey);
              const chips: Array<{ label: string; cents: number; tone?: 'red' | 'amber' | 'neutral' }> = [];
              if (toOpt && toOpt.available < 0) {
                chips.push({
                  label: `Cover ${formatCurrency(Math.abs(toOpt.available))}`,
                  cents: Math.abs(toOpt.available),
                  tone: 'red',
                });
              }
              if (toOpt && toOpt.underfunded > 0) {
                chips.push({
                  label: `Fund target (${formatCurrency(toOpt.underfunded)})`,
                  cents: toOpt.underfunded,
                  tone: 'amber',
                });
              }
              if (fromOpt && fromOpt.available > 0) {
                chips.push({
                  label: `All (${formatCurrency(fromOpt.available)})`,
                  cents: fromOpt.available,
                  tone: 'neutral',
                });
                if (fromOpt.available >= 200) {
                  chips.push({
                    label: `Half (${formatCurrency(Math.round(fromOpt.available / 2))})`,
                    cents: Math.round(fromOpt.available / 2),
                    tone: 'neutral',
                  });
                }
              }
              if (chips.length === 0) return null;
              return (
                <div className="flex flex-wrap items-center gap-1.5 mt-2">
                  {chips.map((chip) => (
                    <button
                      key={chip.label}
                      type="button"
                      onClick={() =>
                        setMoveModal((m) => ({
                          ...m,
                          amountStr: centsToInputString(chip.cents),
                          error: '',
                        }))
                      }
                      className={`px-2 py-1 rounded-md text-[11px] font-bold tabular-nums transition cursor-pointer ${
                        chip.tone === 'red'
                          ? 'bg-money-danger-soft dark:bg-money-danger/20 text-money-danger-ink'
                          : chip.tone === 'amber'
                            ? 'bg-money-caution-soft dark:bg-money-caution/20 text-money-caution-ink'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                      }`}
                    >
                      {chip.label}
                    </button>
                  ))}
                </div>
              );
            })()}
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-[11px] font-bold uppercase tracking-wider text-money-muted">
                From
              </label>
              <button
                type="button"
                onClick={() =>
                  setMoveModal((m) => ({ ...m, fromKey: m.toKey, toKey: m.fromKey, error: '' }))
                }
                className="text-[11px] font-semibold text-money-accent flex items-center gap-1 hover:underline cursor-pointer"
              >
                <ArrowRightLeft className="w-3 h-3" />
                Swap
              </button>
            </div>
            <select
              value={moveModal.fromKey}
              onChange={(e) => setMoveModal((m) => ({ ...m, fromKey: e.target.value }))}
              className="w-full px-3 py-2 rounded-lg bg-money-field dark:bg-slate-900 border border-money-line dark:border-slate-700 text-sm outline-none focus:border-money-focus"
            >
              {budgetTargetOptions.map((opt) => (
                <option key={opt.key} value={opt.key}>
                  {opt.groupName ? `${opt.groupName}: ${opt.label}` : opt.label} ({formatCurrency(opt.available)})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-money-muted mb-1">
              To
            </label>
            <select
              value={moveModal.toKey}
              onChange={(e) => setMoveModal((m) => ({ ...m, toKey: e.target.value }))}
              className="w-full px-3 py-2 rounded-lg bg-money-field dark:bg-slate-900 border border-money-line dark:border-slate-700 text-sm outline-none focus:border-money-focus"
            >
              {budgetTargetOptions.map((opt) => (
                <option key={opt.key} value={opt.key}>
                  {opt.groupName ? `${opt.groupName}: ${opt.label}` : opt.label} ({formatCurrency(opt.available)})
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setMoveModal((m) => ({ ...m, opened: false }))}
              className="px-3.5 py-2 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={moveModal.saving}
              className="px-4 py-2 rounded-lg bg-money-primary hover:bg-money-primary-hover text-white text-xs font-bold shadow-xs transition cursor-pointer disabled:opacity-60"
            >
              {moveModal.saving ? 'Moving...' : 'Move Money'}
            </button>
          </div>
        </form>
      </ResponsiveModal>

      {/* Group Add/Edit Modal */}
      <ResponsiveModal
        opened={groupModal.opened}
        title={groupModal.group ? 'Edit Category Group' : 'New Category Group'}
        maxWidthClass="sm:max-w-md"
        alignTop
        onClose={() => setGroupModal({ opened: false, group: null })}
        headerRight={
          <button
            type="submit"
            form="group-edit-form"
            className="px-3 py-1 rounded-lg bg-money-primary hover:bg-money-primary-hover text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
          >
            <Check className="w-3.5 h-3.5" /> Save
          </button>
        }
      >
        <form id="group-edit-form" onSubmit={saveGroup} className="p-5 space-y-4">
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-money-muted mb-1">
              Group Name
            </label>
            <input
              autoFocus
              type="text"
              placeholder="e.g. Dining & Fun"
              value={groupName}
              onChange={(e) => setGroupName(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-money-field dark:bg-slate-900 border border-money-line dark:border-slate-700 text-sm outline-none focus:border-money-focus"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-money-muted mb-1.5">
              Budgeting Mode
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setGroupMode('category')}
                className={`py-2 px-3 rounded-lg text-xs font-bold border transition cursor-pointer ${
                  groupMode === 'category'
                    ? 'bg-money-primary text-white border-money-focus'
                    : 'bg-money-field dark:bg-slate-900 border-money-line dark:border-slate-700 text-slate-600 dark:text-slate-300'
                }`}
              >
                By Category
              </button>
              <button
                type="button"
                onClick={() => setGroupMode('group')}
                className={`py-2 px-3 rounded-lg text-xs font-bold border transition cursor-pointer ${
                  groupMode === 'group'
                    ? 'bg-money-primary text-white border-money-focus'
                    : 'bg-money-field dark:bg-slate-900 border-money-line dark:border-slate-700 text-slate-600 dark:text-slate-300'
                }`}
              >
                By Group
              </button>
            </div>
            <p className="text-[11px] text-money-muted mt-1">
              {groupMode === 'group'
                ? 'Single pooled budget for the whole group; child categories track spending.'
                : 'Individual budget target for each child category.'}
            </p>
          </div>

          {groupMode === 'group' && (
            <>
              <div className="space-y-2.5">
                <label className="block text-[11px] font-bold uppercase tracking-wider text-money-muted">
                  Goal Type &amp; Target Amount ($)
                </label>
                <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-money-inset dark:bg-slate-900 border border-money-line dark:border-slate-700 text-[11px] font-bold">
                  {(
                    [
                      { id: 'monthly_set_aside', label: 'Set Aside / Mo' },
                      { id: 'monthly_refill', label: 'Refill Up To' },
                      { id: 'balance_by_date', label: 'Save By Date' },
                    ] as Array<{ id: TargetMode; label: string }>
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        setGroupTargetType(opt.id);
                        if (opt.id === 'balance_by_date') setGroupRollover(true);
                      }}
                      className={`py-1.5 px-2 rounded-lg transition cursor-pointer ${
                        groupTargetType === opt.id
                          ? 'bg-money-elevated text-money-ink shadow-2xs'
                          : 'text-money-muted hover:text-money-ink'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                <TouchCurrencyField
                  title={groupName.trim() ? `${groupName.trim()} · Target` : 'Group Target'}
                  placeholder="Optional, e.g. 600.00"
                  value={groupTargetStr}
                  onChange={setGroupTargetStr}
                  className="w-full min-h-[38px] px-3 py-2 rounded-lg bg-money-field dark:bg-slate-900 border border-money-line dark:border-slate-700 text-sm"
                />
                {groupTargetType === 'balance_by_date' && (
                  <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-money-field dark:bg-slate-900 border border-money-line dark:border-slate-700 text-xs">
                    <span className="font-semibold text-money-muted">Target Month</span>
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setGroupTargetMonth((m) => shiftMonth(m || month, -1))}
                        className="grid size-7 place-items-center rounded-md border border-money-line bg-money-paper cursor-pointer"
                      >
                        <ChevronLeft className="w-3.5 h-3.5" />
                      </button>
                      <span className="min-w-[116px] text-center font-bold tabular-nums">
                        {formatMonthLabel(groupTargetMonth || shiftMonth(month, 6))}
                      </span>
                      <button
                        type="button"
                        onClick={() => setGroupTargetMonth((m) => shiftMonth(m || month, 1))}
                        className="grid size-7 place-items-center rounded-md border border-money-line bg-money-paper cursor-pointer"
                      >
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-money-field dark:bg-slate-900 border border-money-line dark:border-slate-700">
                <div>
                  <div className="text-xs font-semibold">Sinking Fund Rollover</div>
                  <div className="text-[11px] text-money-muted">Carry unspent group balance across months</div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={groupRollover}
                  onClick={() => setGroupRollover((v) => !v)}
                  className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                    groupRollover ? 'bg-money-primary' : 'bg-slate-200 dark:bg-slate-700'
                  }`}
                >
                  <span
                    className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition-transform ${
                      groupRollover ? 'translate-x-[22px]' : 'translate-x-0.5'
                    }`}
                  />
                </button>
              </div>
            </>
          )}

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-money-muted mb-1">
              Notes
            </label>
            <textarea
              rows={2}
              placeholder="Optional notes..."
              value={groupNotes}
              onChange={(e) => setGroupNotes(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-money-field dark:bg-slate-900 border border-money-line dark:border-slate-700 text-sm outline-none focus:border-money-focus resize-none"
            />
          </div>

          <div className="flex items-center justify-between pt-2">
            {groupModal.group ? (
              <button
                type="button"
                onClick={deleteGroup}
                className="px-3 py-2 rounded-lg text-xs font-semibold text-money-danger-ink hover:bg-money-danger/10 cursor-pointer"
              >
                Delete Group
              </button>
            ) : (
              <span />
            )}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setGroupModal({ opened: false, group: null })}
                className="px-3.5 py-2 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-money-primary hover:bg-money-primary-hover text-white text-xs font-bold shadow-xs cursor-pointer"
              >
                {groupModal.group ? 'Save Changes' : 'Create Group'}
              </button>
            </div>
          </div>
        </form>
      </ResponsiveModal>

      {/* Category Add/Edit Modal */}
      <ResponsiveModal
        opened={catModal.opened}
        title={catModal.category ? 'Edit Category' : 'New Category'}
        maxWidthClass="sm:max-w-md"
        alignTop
        onClose={() => setCatModal({ opened: false, groupId: 0, category: null })}
        headerRight={
          <button
            type="submit"
            form="cat-edit-form"
            className="px-3 py-1 rounded-lg bg-money-primary hover:bg-money-primary-hover text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
          >
            <Check className="w-3.5 h-3.5" /> Save
          </button>
        }
      >
        <form id="cat-edit-form" onSubmit={saveCategory} className="p-5 space-y-4">
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-money-muted mb-1">
              Category Name
            </label>
            <input
              autoFocus
              type="text"
              placeholder="e.g. Groceries"
              value={catName}
              onChange={(e) => setCatName(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-money-field dark:bg-slate-900 border border-money-line dark:border-slate-700 text-sm outline-none focus:border-money-focus"
            />
          </div>

          {data && data.groups.length > 0 && (
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-money-muted mb-1">
                Category Group
              </label>
              <select
                value={catGroupId || catModal.groupId}
                onChange={(e) => setCatGroupId(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-lg bg-money-field dark:bg-slate-900 border border-money-line dark:border-slate-700 text-sm outline-none focus:border-money-focus"
              >
                {data.groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="space-y-2.5">
            <label className="block text-[11px] font-bold uppercase tracking-wider text-money-muted">
              Goal Type &amp; Target Amount ($)
            </label>
            <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-money-inset dark:bg-slate-900 border border-money-line dark:border-slate-700 text-[11px] font-bold">
              {(
                [
                  { id: 'monthly_set_aside', label: 'Set Aside / Mo' },
                  { id: 'monthly_refill', label: 'Refill Up To' },
                  { id: 'balance_by_date', label: 'Save By Date' },
                ] as Array<{ id: TargetMode; label: string }>
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setCatTargetType(opt.id);
                    if (opt.id === 'balance_by_date') setCatRollover(true);
                  }}
                  className={`py-1.5 px-2 rounded-lg transition cursor-pointer ${
                    catTargetType === opt.id
                      ? 'bg-money-elevated text-money-ink shadow-2xs'
                      : 'text-money-muted hover:text-money-ink'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <TouchCurrencyField
              title={catName.trim() ? `${catName.trim()} · Target` : 'Category Target'}
              placeholder="Optional, e.g. 500.00"
              value={catTargetStr}
              onChange={setCatTargetStr}
              className="w-full min-h-[38px] px-3 py-2 rounded-lg bg-money-field dark:bg-slate-900 border border-money-line dark:border-slate-700 text-sm"
            />
            {catTargetType === 'balance_by_date' && (
              <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-money-field dark:bg-slate-900 border border-money-line dark:border-slate-700 text-xs">
                <span className="font-semibold text-money-muted">Target Month</span>
                <div className="inline-flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setCatTargetMonth((m) => shiftMonth(m || month, -1))}
                    className="grid size-7 place-items-center rounded-md border border-money-line bg-money-paper cursor-pointer"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  <span className="min-w-[116px] text-center font-bold tabular-nums">
                    {formatMonthLabel(catTargetMonth || shiftMonth(month, 6))}
                  </span>
                  <button
                    type="button"
                    onClick={() => setCatTargetMonth((m) => shiftMonth(m || month, 1))}
                    className="grid size-7 place-items-center rounded-md border border-money-line bg-money-paper cursor-pointer"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-money-field dark:bg-slate-900 border border-money-line dark:border-slate-700">
            <div>
              <div className="text-xs font-semibold">Sinking Fund Rollover</div>
              <div className="text-[11px] text-money-muted">Carry unspent balance across months</div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={catRollover}
              onClick={() => setCatRollover((v) => !v)}
              className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                catRollover ? 'bg-money-primary' : 'bg-slate-200 dark:bg-slate-700'
              }`}
            >
              <span
                className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition-transform ${
                  catRollover ? 'translate-x-[22px]' : 'translate-x-0.5'
                }`}
              />
            </button>
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-money-muted mb-1">
              Notes
            </label>
            <textarea
              rows={2}
              placeholder="Due date, autopay account, reminders..."
              value={catNotes}
              onChange={(e) => setCatNotes(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-money-field dark:bg-slate-900 border border-money-line dark:border-slate-700 text-sm outline-none focus:border-money-focus resize-none"
            />
          </div>

          <div className="flex items-center justify-between pt-2">
            {catModal.category ? (
              <button
                type="button"
                onClick={deleteCategory}
                className="px-3 py-2 rounded-lg text-xs font-semibold text-money-danger-ink hover:bg-money-danger/10 cursor-pointer"
              >
                Delete Category
              </button>
            ) : (
              <span />
            )}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setCatModal({ opened: false, groupId: 0, category: null })}
                className="px-3.5 py-2 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-money-primary hover:bg-money-primary-hover text-white text-xs font-bold shadow-xs cursor-pointer"
              >
                {catModal.category ? 'Save Changes' : 'Create Category'}
              </button>
            </div>
          </div>
        </form>
      </ResponsiveModal>
    </div>
  );
}
