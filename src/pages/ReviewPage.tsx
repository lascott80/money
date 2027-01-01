import { useEffect, useMemo, useState } from 'react';
import {
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronRight,
  CircleAlert,
  Pencil,
  SkipForward,
  Tag,
} from 'lucide-react';
import { PayeeLogo } from '../components/BrandLogo';
import { CategoryCombobox } from '../components/CategoryCombobox';
import { EmptyState, HeroAmount, ReviewListSkeleton } from '../components/VisualPrimitives';
import { useUndo } from '../context/UndoContext';
import { api } from '../lib/api';
import { formatCurrency, formatDateShort, getCurrentMonth } from '../lib/format';
import { formatFrequency } from '../lib/schedule';
import { updateTransactionCategory } from '../lib/transactionCategory';
import type {
  CategoryGroup,
  MonthlyBudgetResponse,
  ScheduledTransaction,
  Transaction,
} from '../lib/types';

export type ReviewBudgetTarget =
  | { type: 'group'; groupId: number }
  | { type: 'category'; groupId: number; categoryId: number };

type ReviewItem = {
  id: string;
  title: string;
  description: string;
  amount: number;
} & (
  | { type: 'budget'; target: ReviewBudgetTarget }
  | { type: 'scheduled'; scheduled: ScheduledTransaction }
  | { type: 'transaction'; transaction: Transaction }
);

interface ReviewPageProps {
  scheduled: ScheduledTransaction[];
  categoryGroups: CategoryGroup[];
  refreshKey: number;
  onDataChanged: () => void;
  onOpenBudget: (target: ReviewBudgetTarget) => void;
  onEditTransaction: (transaction: Transaction) => void;
}

const labels = {
  budget: 'Overspent',
  scheduled: 'Due Bill / Paycheck',
  transaction: 'Needs Category',
};

function getOverspentItems(budget: MonthlyBudgetResponse): ReviewItem[] {
  return budget.groups.flatMap<ReviewItem>((group) => {
    if (group.budget_mode === 'group') {
      return group.available < 0
        ? [
            {
              id: `group:${group.id}`,
              type: 'budget',
              title: group.name,
              description: 'Group Pool',
              amount: group.available,
              target: { type: 'group', groupId: group.id },
            },
          ]
        : [];
    }
    return group.categories
      .filter((category) => category.available < 0)
      .map((category) => ({
        id: `category:${category.id}`,
        type: 'budget' as const,
        title: category.name,
        description: group.name,
        amount: category.available,
        target: { type: 'category', groupId: group.id, categoryId: category.id },
      }));
  });
}

function renderItemAvatar(item: ReviewItem, size: 'sm' | 'md' = 'sm') {
  if (item.type === 'budget') {
    const dims = size === 'md' ? 'h-10 w-10 rounded-xl' : 'h-8 w-8 rounded-lg';
    return (
      <div
        className={`${dims} bg-money-danger-soft dark:bg-money-danger/20 text-money-danger-ink flex items-center justify-center shrink-0`}
      >
        <CircleAlert className={size === 'md' ? 'size-5' : 'size-4'} />
      </div>
    );
  }
  if (item.type === 'scheduled') {
    return (
      <PayeeLogo
        name={item.title}
        logoDomain={item.scheduled.payee_logo_domain}
        isTransfer={Boolean(item.scheduled.transfer_account_id)}
        size={size}
      />
    );
  }
  return (
    <PayeeLogo
      name={item.title}
      logoDomain={item.transaction.payee_logo_domain}
      isTransfer={Boolean(item.transaction.transfer_account_id)}
      size={size}
    />
  );
}

function renderTypeBadge(type: ReviewItem['type']) {
  if (type === 'budget') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wide bg-money-danger-soft text-money-danger-ink">
        <CircleAlert className="size-2.5" />
        Overspent
      </span>
    );
  }
  if (type === 'scheduled') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wide bg-money-accent-soft text-money-accent dark:bg-money-primary/25">
        <CalendarClock className="size-2.5" />
        Due
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wide bg-money-caution-soft text-money-caution-ink">
      <Tag className="size-2.5" />
      Uncategorized
    </span>
  );
}

export function ReviewPage({
  scheduled,
  categoryGroups,
  refreshKey,
  onDataChanged,
  onOpenBudget,
  onEditTransaction,
}: ReviewPageProps) {
  const { showToast } = useUndo();
  const [budgetItems, setBudgetItems] = useState<ReviewItem[]>([]);
  const activeCategoryGroups = useMemo(
    () =>
      categoryGroups
        .filter((group) => !group.archived)
        .map((group) => ({
          ...group,
          categories: group.categories.filter((option) => !option.archived),
        })),
    [categoryGroups]
  );
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [dismissedScheduled, setDismissedScheduled] = useState<string[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [filter, setFilter] = useState<ReviewItem['type'] | 'all'>('all');
  const [category, setCategory] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');

  useEffect(() => {
    let current = true;
    setLoadError('');
    Promise.all([
      api.get<MonthlyBudgetResponse>(`/api/budget?month=${getCurrentMonth()}`),
      api.get<{ transactions: Transaction[] }>('/api/transactions?uncategorized=1&limit=100'),
    ])
      .then(([budget, result]) => {
        if (!current) return;
        setBudgetItems(getOverspentItems(budget));
        setTransactions(result.transactions);
      })
      .catch(() => {
        if (current) setLoadError('Could not load Review.');
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, [refreshKey]);

  const scheduledItems = useMemo(
    () =>
      scheduled
        .filter(
          (item) => item.is_due && !dismissedScheduled.includes(`${item.id}:${item.next_date}`)
        )
        .map<ReviewItem>((item) => ({
          id: `due:${item.id}`,
          type: 'scheduled',
          title:
            item.payee ||
            (item.transfer_account_name
              ? `Transfer: ${item.transfer_account_name}`
              : 'Scheduled transaction'),
          description: [
            formatDateShort(item.next_date),
            item.account_name,
            formatFrequency(item.frequency, true),
          ]
            .filter(Boolean)
            .join(' · '),
          amount: item.amount,
          scheduled: item,
        })),
    [scheduled, dismissedScheduled]
  );

  const transactionItems = useMemo(
    () =>
      transactions.map<ReviewItem>((item) => ({
        id: `tx:${item.id}`,
        type: 'transaction',
        title: item.payee || 'Transaction',
        description: [formatDateShort(item.date), item.account_name, item.memo]
          .filter(Boolean)
          .join(' · '),
        amount: item.amount,
        transaction: item,
      })),
    [transactions]
  );

  const items: ReviewItem[] = [...budgetItems, ...scheduledItems, ...transactionItems];
  const counts = {
    all: items.length,
    budget: budgetItems.length,
    scheduled: scheduledItems.length,
    transaction: transactionItems.length,
  };

  const visible = items.filter((item) => filter === 'all' || item.type === filter);
  const selected = visible.find((item) => item.id === selectedId) ?? visible[0];

  const select = (id: string | null) => {
    setSelectedId(id);
    setCategory('');
    setActionError('');
  };

  const advanceNext = (completedId: string) => {
    const index = visible.findIndex((item) => item.id === completedId);
    select((visible[index + 1] ?? visible[index - 1])?.id ?? null);
  };

  const complete = async () => {
    if (!selected || busy || selected.type === 'budget') return;
    setBusy(true);
    setActionError('');
    try {
      if (selected.type === 'scheduled') {
        await api.post(`/api/scheduled/${selected.scheduled.id}/approve`);
        setDismissedScheduled((ids) => [
          ...ids,
          `${selected.scheduled.id}:${selected.scheduled.next_date}`,
        ]);
        showToast(`Entered "${selected.title}"`);
      } else {
        const undo = await updateTransactionCategory(
          selected.transaction,
          category === 'income' ? null : Number(category),
          category === 'income'
        );
        if (!undo) return;
        setTransactions((rows) => rows.filter((row) => row.id !== selected.transaction.id));
        showToast(`Categorized "${selected.title}"`, async () => {
          await undo();
          onDataChanged();
        });
      }
      advanceNext(selected.id);
      onDataChanged();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Could not complete this item.');
    } finally {
      setBusy(false);
    }
  };

  const skipScheduled = async () => {
    if (!selected || busy || selected.type !== 'scheduled') return;
    setBusy(true);
    setActionError('');
    try {
      await api.post(`/api/scheduled/${selected.scheduled.id}/skip`);
      setDismissedScheduled((ids) => [
        ...ids,
        `${selected.scheduled.id}:${selected.scheduled.next_date}`,
      ]);
      showToast(`Skipped "${selected.title}"`);
      advanceNext(selected.id);
      onDataChanged();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Could not skip this item.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="money-page-surface flex flex-col h-full min-h-0 bg-money-canvas">
      <header className="money-page-header shrink-0 bg-money-paper border-b border-money-line px-4 sm:px-5 md:px-6 py-3.5">
        <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="money-page-title text-lg md:text-xl font-extrabold tracking-tight text-money-ink">
                Review
              </h1>
              <span
                aria-live="polite"
                className={`px-2 py-0.5 rounded-full text-[11px] font-bold tabular-nums ${
                  items.length > 0
                    ? 'bg-money-accent-soft text-money-accent'
                    : 'bg-money-positive-soft text-money-positive-ink'
                }`}
              >
                {items.length === 0
                  ? 'All clear'
                  : `${items.length} to review${transactions.length === 100 ? '+' : ''}`}
              </span>
            </div>
            <p className="text-xs text-money-muted mt-0.5">
              Triage overspent envelopes, due bills & paychecks, and uncategorized purchases
            </p>
          </div>

          {/* Recessed Segmented Filter Track */}
          <div
            role="group"
            aria-label="Review filters"
            className="inline-flex flex-wrap items-center p-0.5 rounded-xl bg-money-inset border border-money-line"
          >
            {(
              [
                { id: 'all', label: 'All', count: counts.all },
                { id: 'budget', label: 'Overspent', count: counts.budget },
                { id: 'scheduled', label: 'Scheduled', count: counts.scheduled },
                { id: 'transaction', label: 'Uncategorized', count: counts.transaction },
              ] as const
            ).map((tab) => {
              const active = filter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  disabled={busy}
                  aria-pressed={active}
                  onClick={() => {
                    setFilter(tab.id);
                    select(null);
                  }}
                  className={`h-7 px-2.5 rounded-[9px] text-[11px] font-bold transition flex items-center gap-1 cursor-pointer ${
                    active
                      ? 'bg-money-elevated text-money-ink shadow-2xs'
                      : 'text-money-muted hover:text-money-ink'
                  }`}
                >
                  <span>{tab.label}</span>
                  {tab.count > 0 && (
                    <span
                      className={`px-1.5 py-0.2 rounded-full text-[10px] tabular-nums ${
                        active
                          ? 'bg-money-accent-soft text-money-accent dark:bg-money-primary/25'
                          : 'bg-money-paper/80 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {tab.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto px-4 py-4 sm:px-5 sm:py-5 md:px-6 md:py-6">
        <div className="mx-auto max-w-6xl space-y-4">
          {loadError && (
            <p
              role="alert"
              className="rounded-xl border border-money-danger/25 bg-money-danger-soft/60 px-4 py-3 text-sm text-money-danger-ink"
            >
              {loadError}{' '}
              <button onClick={onDataChanged} className="font-bold underline cursor-pointer">
                Retry
              </button>
            </p>
          )}

          {loading ? (
            <ReviewListSkeleton />
          ) : selected ? (
            <div className="grid items-start gap-4 min-[700px]:grid-cols-[minmax(0,1.15fr)_minmax(300px,1fr)] lg:gap-5">
              {/* Left Master Queue */}
              <div className="money-card order-2 min-[700px]:order-none overflow-hidden rounded-2xl border border-money-line bg-money-paper">
                <div className="border-b border-money-line bg-money-inset px-4 py-2.5 flex items-center justify-between">
                  <h2 className="text-xs font-bold uppercase tracking-wider text-money-muted">
                    Review Queue
                  </h2>
                  <span className="text-xs font-semibold tabular-nums text-money-muted">
                    {visible.length} {visible.length === 1 ? 'item' : 'items'}
                  </span>
                </div>
                <ul className="max-h-[48dvh] min-[700px]:max-h-[68dvh] divide-y divide-money-divider overflow-y-auto dark:divide-slate-800">
                  {visible.map((item) => {
                    const isCurrent = selected.id === item.id;
                    return (
                      <li key={item.id}>
                        <button
                          type="button"
                          disabled={busy}
                          aria-current={isCurrent ? 'true' : undefined}
                          onClick={() => select(item.id)}
                          style={
                            isCurrent
                              ? { boxShadow: 'inset 3.5px 0 0 var(--money-focus)' }
                              : undefined
                          }
                          className="flex min-h-15 w-full items-center gap-3 px-4 py-3 text-left transition hover:bg-money-field aria-[current=true]:bg-money-accent-soft dark:hover:bg-slate-800/40 dark:aria-[current=true]:bg-money-primary/15 cursor-pointer"
                        >
                          {renderItemAvatar(item, 'sm')}
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                              {item.title}
                            </span>
                            <span className="mt-0.5 flex items-center gap-1.5 text-xs text-money-muted min-w-0">
                              <span className="font-semibold text-slate-600 dark:text-slate-300 shrink-0">
                                {item.type === 'budget'
                                  ? 'Overspent'
                                  : item.type === 'scheduled'
                                    ? 'Due'
                                    : 'Uncategorized'}
                              </span>
                              <span>·</span>
                              <span className="truncate">{item.description}</span>
                            </span>
                          </span>
                          <span
                            className={`text-sm font-bold tabular-nums shrink-0 ${
                              item.type === 'budget'
                                ? 'text-money-danger-ink'
                                : item.amount > 0
                                  ? 'text-money-positive-ink dark:text-emerald-300'
                                  : 'text-slate-900 dark:text-slate-100'
                            }`}
                          >
                            {formatCurrency(item.amount, { showSign: item.amount > 0 })}
                          </span>
                          <ChevronRight className="size-4 shrink-0 text-money-muted" />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>

              {/* Right Detail & Triage Action Panel */}
              <section
                key={selected.id}
                className="money-panel money-card rounded-2xl border border-money-line bg-money-paper p-5"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    {renderItemAvatar(selected, 'md')}
                    <div className="min-w-0">
                      {renderTypeBadge(selected.type)}
                      <h2 className="mt-1.5 break-words text-lg font-extrabold tracking-tight text-slate-900 dark:text-white">
                        {selected.title}
                      </h2>
                    </div>
                  </div>
                </div>

                <p className="mt-2 text-xs font-medium text-money-muted">{selected.description}</p>

                <div className="my-4 rounded-xl bg-money-field/85 dark:bg-slate-900/60 border border-money-line/80 dark:border-slate-800 px-4 py-3 flex items-baseline justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-money-muted">
                    {selected.type === 'budget'
                      ? 'Overspent Balance'
                      : selected.amount > 0
                        ? 'Inflow Amount'
                        : 'Amount'}
                  </span>
                  <span
                    className={`text-2xl font-extrabold tabular-nums tracking-tight ${
                      selected.type === 'budget'
                        ? 'text-money-danger-ink'
                        : selected.amount > 0
                          ? 'text-money-positive-ink'
                          : 'text-money-ink'
                    }`}
                  >
                    <HeroAmount cents={selected.amount} showSign={selected.amount > 0} />
                  </span>
                </div>

                {selected.type === 'transaction' && (
                  <div className="mb-4 space-y-2.5">
                    <div>
                      <label className="block text-[11px] font-bold uppercase tracking-wider text-money-muted mb-1">
                        Assign Category
                      </label>
                      <CategoryCombobox
                        value={category}
                        onChange={setCategory}
                        categoryGroups={activeCategoryGroups}
                        includeIncome
                        placeholder="Choose a category..."
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => onEditTransaction(selected.transaction)}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold text-money-accent hover:bg-money-accent-soft dark:hover:bg-money-primary/15 transition cursor-pointer"
                    >
                      <Pencil className="size-3.5" />
                      Open full transaction editor
                    </button>
                  </div>
                )}

                {actionError && (
                  <p role="alert" className="mb-3 text-xs font-semibold text-money-danger-ink">
                    {actionError}
                  </p>
                )}

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={busy || (selected.type === 'transaction' && !category)}
                    onClick={() =>
                      selected.type === 'budget'
                        ? onOpenBudget(selected.target)
                        : void complete()
                    }
                    className={`min-h-11 flex-1 rounded-xl px-4 text-sm font-bold text-white shadow-2xs transition flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer ${
                      selected.type === 'scheduled'
                        ? 'bg-money-positive hover:bg-money-positive-hover'
                        : 'bg-money-primary hover:bg-money-primary-hover'
                    }`}
                  >
                    <Check className="size-4" />
                    <span>
                      {busy
                        ? 'Saving…'
                        : selected.type === 'budget'
                          ? 'Cover in Budget'
                          : selected.type === 'scheduled'
                            ? 'Approve & Enter'
                            : 'Save Category'}
                    </span>
                  </button>

                  {selected.type === 'scheduled' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void skipScheduled()}
                      title="Skip this occurrence"
                      className="min-h-11 px-3.5 rounded-xl border border-money-line bg-money-field hover:bg-money-inset text-xs font-bold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50"
                    >
                      <SkipForward className="size-4" />
                      <span>Skip</span>
                    </button>
                  )}
                </div>
              </section>
            </div>
          ) : (
            !loadError && (
              <div className="money-card rounded-2xl border border-money-line bg-money-paper">
                <EmptyState
                  icon={<CheckCircle2 className="size-6 text-money-positive-ink" />}
                  title={filter === 'all' ? 'You’re all caught up' : 'No items in this filter'}
                  description="No overspent categories, due scheduled bills, or uncategorized transactions need attention."
                />
              </div>
            )
          )}
        </div>
      </div>
    </div>
  );
}
