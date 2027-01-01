import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowLeftRight,
  Calendar,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  List,
  Pencil,
  Plus,
  Search,
  SkipForward,
  Sparkles,
  Trash2,
  TrendingUp,
  X,
  Zap,
} from 'lucide-react';
import { api } from '../lib/api';
import {
  formatCurrency,
  formatDateShort,
  formatMonthLabel,
  getCurrentMonth,
  getMonthRange,
  getTodayISO,
  shiftMonth,
} from '../lib/format';
import {
  addDaysISO,
  daysBetweenISO,
  expandOccurrencesInRange,
  formatFrequency,
  monthlyEquivalentCents,
} from '../lib/schedule';
import type { Account, ScheduledTransaction, Transaction } from '../lib/types';
import { useUndo } from '../context/UndoContext';
import { PayeeLogo } from '../components/BrandLogo';
import { EmptyState, HeroAmount } from '../components/VisualPrimitives';

/** Compact currency formatter for tight calendar chips — never drops sign, omits .00 on exact whole dollars */
function formatChipCurrency(cents: number, prefixSign: '+' | '−' | '' = ''): string {
  const abs = Math.abs(cents);
  if (abs >= 10_000_000) {
    // >= $100,000 -> $125k
    return `${prefixSign}$${(abs / 100_000).toFixed(abs >= 100_000_000 ? 0 : 1).replace(/\.0$/, '')}k`;
  }
  const dollars = abs / 100;
  if (abs % 100 === 0) {
    return `${prefixSign}$${dollars.toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
  }
  if (abs >= 100_000) {
    // >= $1,000 with cents -> round to whole dollar on tiny calendar chip (full cents shown in inspector/tooltip)
    return `${prefixSign}$${Math.round(dollars).toLocaleString('en-US')}`;
  }
  return `${prefixSign}$${dollars.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatFullWeekdayDate(iso: string, todayISO: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  const label = dt.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
  if (iso === todayISO) return `${label} · Today`;
  return label;
}

function stepDayISO(iso: string, addDays = 1): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + addDays));
  return dt.toISOString().slice(0, 10);
}

interface ScheduledPageProps {
  scheduled: ScheduledTransaction[];
  accounts: Account[];
  refreshKey?: number;
  onAddScheduled: (preset?: 'paycheck' | 'bill', defaultDate?: string) => void;
  onEditScheduled: (item: ScheduledTransaction) => void;
  onEditTransaction?: (tx: Transaction) => void;
  onDataChanged: () => void;
}

export function ScheduledPage({
  scheduled,
  accounts,
  refreshKey = 0,
  onAddScheduled,
  onEditScheduled,
  onEditTransaction,
  onDataChanged,
}: ScheduledPageProps) {
  const { showToast } = useUndo();
  const [search, setSearch] = useState('');
  const [accountFilter, setAccountFilter] = useState('');
  const [filterTab, setFilterTab] = useState<'all' | 'due' | 'paychecks' | 'bills' | 'transfers'>('all');
  const [viewMode, setViewMode] = useState<'list' | 'calendar'>('list');
  const [calMonth, setCalMonth] = useState(getCurrentMonth);
  const [selectedCalDate, setSelectedCalDate] = useState<string | null>(getTodayISO);
  const [runwayDays, setRunwayDays] = useState<30 | 60 | 90>(30);
  const [runwayCollapsed, setRunwayCollapsed] = useState(false);
  const [hoverRunwayIdx, setHoverRunwayIdx] = useState<number | null>(null);
  const [showPostedOnCal, setShowPostedOnCal] = useState(true);
  const [monthPostedTxs, setMonthPostedTxs] = useState<Transaction[]>([]);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [approvingAll, setApprovingAll] = useState(false);

  // Fetch posted transactions for the viewed calendar month so past days remain rich & complete
  useEffect(() => {
    if (viewMode !== 'calendar' || !showPostedOnCal) return;
    let cancelled = false;
    const params = new URLSearchParams({ month: calMonth, limit: '500' });
    if (accountFilter) params.set('account_id', accountFilter);
    api
      .get<{ transactions: Transaction[] }>(`/api/transactions?${params.toString()}`)
      .then((res) => {
        if (!cancelled) setMonthPostedTxs(res.transactions || []);
      })
      .catch(() => {
        if (!cancelled) setMonthPostedTxs([]);
      });
    return () => {
      cancelled = true;
    };
  }, [viewMode, showPostedOnCal, calMonth, accountFilter, refreshKey, scheduled]);

  // Touch swipe-right-to-approve state for Scheduled list rows
  const [swipeState, setSwipeState] = useState<{ id: number; offsetX: number } | null>(null);
  const touchStartRef = useRef<{ id: number; x: number; y: number } | null>(null);

  const isPaycheck = (s: ScheduledTransaction) =>
    !s.transfer_account_id && (s.is_income === 1 || s.amount > 0);
  const isTransfer = (s: ScheduledTransaction) => Boolean(s.transfer_account_id);
  const isBill = (s: ScheduledTransaction) => !isTransfer(s) && !isPaycheck(s);

  const { counts, monthlyIncome, monthlyBills, monthlyNet } = useMemo(() => {
    let due = 0;
    let paychecks = 0;
    let bills = 0;
    let transfers = 0;
    let inc = 0;
    let exp = 0;

    for (const s of scheduled) {
      if (s.is_due) due++;
      if (isTransfer(s)) {
        transfers++;
      } else if (isPaycheck(s)) {
        paychecks++;
        inc += Math.abs(monthlyEquivalentCents(s.amount, s.frequency));
      } else {
        bills++;
        exp += Math.abs(monthlyEquivalentCents(s.amount, s.frequency));
      }
    }

    return {
      counts: { due, paychecks, bills, transfers },
      monthlyIncome: inc,
      monthlyBills: exp,
      monthlyNet: inc - exp,
    };
  }, [scheduled]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return scheduled
      .filter((s) => {
        if (filterTab === 'due' && !s.is_due) return false;
        if (filterTab === 'paychecks' && !isPaycheck(s)) return false;
        if (filterTab === 'bills' && !isBill(s)) return false;
        if (filterTab === 'transfers' && !isTransfer(s)) return false;
        if (accountFilter) {
          const accId = Number(accountFilter);
          if (s.account_id !== accId && s.transfer_account_id !== accId) return false;
        }
        if (q) {
          const hay = `${s.payee} ${s.account_name || ''} ${s.category_name || ''} ${s.memo} ${formatFrequency(s.frequency)}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (a.is_due !== b.is_due) return a.is_due ? -1 : 1;
        return a.next_date.localeCompare(b.next_date) || a.id - b.id;
      });
  }, [scheduled, filterTab, accountFilter, search]);

  const handleApprove = async (e: React.MouseEvent, item: ScheduledTransaction) => {
    e.stopPropagation();
    setBusyId(item.id);
    try {
      await api.post(`/api/scheduled/${item.id}/approve`);
      showToast(`Entered "${item.payee || 'Scheduled item'}"`);
      onDataChanged();
    } finally {
      setBusyId(null);
    }
  };

  const handleSkip = async (e: React.MouseEvent, item: ScheduledTransaction) => {
    e.stopPropagation();
    setBusyId(item.id);
    try {
      await api.post(`/api/scheduled/${item.id}/skip`);
      showToast(`Skipped "${item.payee || 'Scheduled item'}"`);
      onDataChanged();
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleAutoPost = async (e: React.MouseEvent, item: ScheduledTransaction) => {
    e.stopPropagation();
    const next = item.auto_post !== 1;
    await api.patch(`/api/scheduled/${item.id}`, { auto_post: next });
    showToast(
      next
        ? `Auto-enter enabled for "${item.payee || 'Scheduled item'}"`
        : `Auto-enter disabled for "${item.payee || 'Scheduled item'}"`
    );
    onDataChanged();
  };

  const handleDelete = async (e: React.MouseEvent, item: ScheduledTransaction) => {
    e.stopPropagation();
    if (!window.confirm(`Delete scheduled "${item.payee || 'transaction'}"?`)) return;
    setBusyId(item.id);
    try {
      await api.del(`/api/scheduled/${item.id}`);
      showToast(`Deleted scheduled "${item.payee || 'transaction'}"`);
      onDataChanged();
    } finally {
      setBusyId(null);
    }
  };

  const handleApproveAllDue = async () => {
    setApprovingAll(true);
    try {
      const res = await api.post<{ approved_count: number }>('/api/scheduled/approve-all-due');
      showToast(`Entered ${res.approved_count} due scheduled transaction(s)`);
      onDataChanged();
    } finally {
      setApprovingAll(false);
    }
  };

  return (
    <div className="money-page-surface flex flex-col h-full min-h-0 bg-money-canvas">
      {/* Header */}
      <header className="money-page-header shrink-0 bg-money-paper border-b border-money-line px-4 sm:px-5 md:px-6 py-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="money-page-title text-lg md:text-xl font-extrabold tracking-tight text-money-ink">Scheduled Transactions</h1>
              <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-money-inset border border-money-line text-money-muted tabular-nums">
                {scheduled.length}
              </span>
              {counts.due > 0 && (
                <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-money-caution-soft text-money-caution-ink">
                  {counts.due} due
                </span>
              )}
            </div>
            <p className="text-xs text-money-muted mt-0.5">
              Manage recurring bills, paychecks, and upcoming transfers
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* List vs Calendar & Runway Toggle */}
            <div
              role="group"
              aria-label="Scheduled view mode"
              className="inline-flex items-center p-0.5 rounded-xl bg-money-inset border border-money-line"
            >
              <button
                type="button"
                onClick={() => setViewMode('list')}
                className={`h-8 px-2.5 rounded-[9px] text-xs font-bold flex items-center gap-1.5 transition cursor-pointer ${
                  viewMode === 'list'
                    ? 'bg-money-elevated text-money-ink shadow-2xs'
                    : 'text-money-muted hover:text-money-ink'
                }`}
              >
                <List className="w-3.5 h-3.5" />
                <span>List</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('calendar')}
                className={`h-8 px-2.5 rounded-[9px] text-xs font-bold flex items-center gap-1.5 transition cursor-pointer ${
                  viewMode === 'calendar'
                    ? 'bg-money-elevated text-money-ink shadow-2xs'
                    : 'text-money-muted hover:text-money-ink'
                }`}
              >
                <Calendar className="w-3.5 h-3.5" />
                <span>Calendar &amp; Runway</span>
              </button>
            </div>

            {counts.due > 0 && (
              <button
                type="button"
                disabled={approvingAll}
                onClick={handleApproveAllDue}
                className="h-9 px-3 rounded-xl bg-money-positive hover:bg-money-positive-hover text-white text-xs font-bold flex items-center gap-1.5 shadow-xs cursor-pointer disabled:opacity-60"
              >
                <Check className="w-3.5 h-3.5" />
                <span>{approvingAll ? 'Entering...' : `Approve Due (${counts.due})`}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() =>
                onAddScheduled(
                  undefined,
                  viewMode === 'calendar' && selectedCalDate ? selectedCalDate : undefined
                )
              }
              className="h-9 px-3.5 rounded-xl bg-money-primary hover:bg-money-primary-hover text-white text-xs font-bold flex items-center gap-1.5 shadow-xs cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              New Scheduled
            </button>
          </div>
        </div>
      </header>

      {/* Unified Scrollable Workspace (prevents pinned KPI + filter bars from clipping the Runway & Calendar) */}
      <div className="flex-1 overflow-y-auto px-3 sm:px-5 md:px-6 py-3 sm:py-4 space-y-3">
        {/* Monthly Recurring Cash Flow KPI Strip */}
        {scheduled.length > 0 && (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-3">
            <div className="money-card px-3.5 py-2.5 rounded-xl bg-money-paper border border-money-line">
              <div className="text-[10px] font-bold uppercase tracking-wider text-money-muted">
                Avg Monthly Paychecks
              </div>
              <div
                className={`text-sm sm:text-base font-extrabold tabular-nums mt-0.5 ${
                  monthlyIncome > 0 ? 'text-money-positive-ink' : 'text-money-muted'
                }`}
              >
                {monthlyIncome > 0 ? `+${formatCurrency(monthlyIncome)}` : formatCurrency(0)}
              </div>
            </div>
            <div className="money-card px-3.5 py-2.5 rounded-xl bg-money-paper border border-money-line">
              <div className="text-[10px] font-bold uppercase tracking-wider text-money-muted">
                Avg Monthly Bills
              </div>
              <div
                className={`text-sm sm:text-base font-extrabold tabular-nums mt-0.5 ${
                  monthlyBills > 0 ? 'text-money-ink' : 'text-money-muted'
                }`}
              >
                {monthlyBills > 0 ? `−${formatCurrency(monthlyBills)}` : formatCurrency(0)}
              </div>
            </div>
            <div className="money-card col-span-2 sm:col-span-1 px-3.5 py-2.5 rounded-xl bg-money-paper border border-money-line flex sm:block items-center justify-between">
              <div className="text-[10px] font-bold uppercase tracking-wider text-money-muted">
                Recurring Net / Mo
              </div>
              <div
                className={`text-sm sm:text-base font-extrabold tabular-nums sm:mt-0.5 ${
                  monthlyNet > 0
                    ? 'text-money-positive-ink'
                    : monthlyNet < 0
                      ? 'text-money-danger-ink'
                      : 'text-money-muted'
                }`}
              >
                {monthlyNet > 0
                  ? `+${formatCurrency(monthlyNet)}`
                  : monthlyNet < 0
                    ? `−${formatCurrency(Math.abs(monthlyNet))}`
                    : formatCurrency(0)}
              </div>
            </div>
          </div>
        )}

        {/* Filter Tabs & Search Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="no-scrollbar inline-flex items-center p-0.5 rounded-xl bg-money-inset border border-money-line overflow-x-auto max-w-full">
            {(
              [
                { id: 'all', label: 'All', count: scheduled.length },
                { id: 'due', label: 'Due', count: counts.due },
                { id: 'paychecks', label: 'Paychecks', count: counts.paychecks },
                { id: 'bills', label: 'Bills', count: counts.bills },
                { id: 'transfers', label: 'Transfers', count: counts.transfers },
              ] as const
            ).map((t) => {
              const active = filterTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setFilterTab(t.id)}
                  className={`px-2.5 py-1 rounded-[9px] text-[11px] font-semibold whitespace-nowrap transition flex items-center gap-1 cursor-pointer ${
                    active
                      ? t.id === 'due'
                        ? 'bg-money-caution text-white shadow-2xs'
                        : 'bg-money-elevated text-money-ink shadow-2xs'
                      : 'text-money-muted hover:text-money-ink'
                  }`}
                >
                  <span>{t.label}</span>
                  {t.count > 0 && (
                    <span
                      className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold tabular-nums ${
                        active
                          ? t.id === 'due'
                            ? 'bg-white/25 text-white'
                            : 'bg-money-accent-soft text-money-accent'
                          : t.id === 'due'
                            ? 'bg-money-caution-soft text-money-caution-ink'
                            : 'bg-money-paper text-money-muted'
                      }`}
                    >
                      {t.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2 flex-1 sm:flex-initial justify-end">
            {accounts.length > 1 && (
              <select
                value={accountFilter}
                onChange={(e) => setAccountFilter(e.target.value)}
                className="hidden sm:block px-2.5 py-1.5 rounded-xl bg-money-paper border border-money-line text-xs outline-none focus:border-money-focus"
              >
                <option value="">All Accounts</option>
                {accounts
                  .filter((a) => a.closed === 0)
                  .map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
              </select>
            )}
            <div className="relative flex-1 sm:w-52">
              <Search className="w-3.5 h-3.5 text-money-muted absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Filter scheduled..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full pl-8 pr-7 py-1.5 rounded-xl bg-money-paper border border-money-line text-xs outline-none focus:border-money-focus"
              />
              {search && (
                <button
                  onClick={() => setSearch('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-money-muted hover:text-money-ink cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>

        {viewMode === 'calendar' ? (
          (() => {
            const todayISO = getTodayISO();
            const horizonEndISO = addDaysISO(runwayDays);
            const { start: mStart, end: mEnd } = getMonthRange(calMonth);

            const openAccs = accounts.filter((a) => a.closed === 0);
            const targetAccs = accountFilter
              ? openAccs.filter((a) => a.id === Number(accountFilter))
              : openAccs.filter((a) => a.type === 'checking' || a.type === 'savings' || a.type === 'cash');
            const targetAccIds = new Set(targetAccs.map((a) => a.id));
            const startCash = targetAccs.reduce((sum, a) => sum + a.balance, 0);

            // Project cash balance from today through max(horizonEndISO, mEnd), capped at 400 days
            const maxProjectionCap = addDaysISO(400);
            const projectionEndISO =
              mEnd > horizonEndISO
                ? mEnd <= maxProjectionCap
                  ? mEnd
                  : maxProjectionCap
                : horizonEndISO;

            const allProjectionOccs = expandOccurrencesInRange(
              accountFilter
                ? scheduled.filter(
                    (s) =>
                      s.account_id === Number(accountFilter) ||
                      s.transfer_account_id === Number(accountFilter)
                  )
                : scheduled,
              '1970-01-01',
              projectionEndISO
            );

            const projectedBalanceByDate = new Map<string, number>();
            const dailyPoints: Array<{
              date: string;
              balance: number;
              delta: number;
              items: ScheduledTransaction[];
            }> = [];

            const totalDaysToProject = Math.max(
              runwayDays,
              Math.min(400, Math.max(0, daysBetweenISO(todayISO, projectionEndISO)))
            );

            let running = startCash;
            for (let d = 0; d <= totalDaysToProject; d++) {
              const dt = stepDayISO(todayISO, d);
              let dayDelta = 0;
              const dayMatchedItems: ScheduledTransaction[] = [];
              for (const occ of allProjectionOccs) {
                const matchDay = d === 0 ? occ.date <= todayISO : occ.date === dt;
                if (!matchDay) continue;
                const it = occ.item;
                let touched = false;
                if (targetAccIds.has(it.account_id)) {
                  dayDelta += it.amount;
                  touched = true;
                }
                if (it.transfer_account_id && targetAccIds.has(it.transfer_account_id)) {
                  dayDelta -= it.amount;
                  touched = true;
                }
                if (touched) dayMatchedItems.push(it);
              }
              running += dayDelta;
              projectedBalanceByDate.set(dt, running);
              if (d <= runwayDays) {
                dailyPoints.push({ date: dt, balance: running, delta: dayDelta, items: dayMatchedItems });
              }
            }

            const endCash = dailyPoints[dailyPoints.length - 1]?.balance ?? startCash;
            const lowestPoint = dailyPoints.reduce(
              (min, p) => (p.balance < min.balance ? p : min),
              dailyPoints[0] ?? { date: todayISO, balance: startCash, delta: 0, items: [] }
            );
            const maxBal = Math.max(...dailyPoints.map((p) => p.balance), startCash + 100);
            const minBal = Math.min(...dailyPoints.map((p) => p.balance), 0);
            const span = Math.max(100, maxBal - minBal);
            const svgW = 640;
            const svgH = 104;
            const coords = dailyPoints.map((p, idx) => {
              const x = (idx / Math.max(1, dailyPoints.length - 1)) * svgW;
              const y = svgH - 12 - ((p.balance - minBal) / span) * (svgH - 24);
              return { x, y, ...p };
            });
            const linePath = coords
              .map((c, idx) => `${idx === 0 ? 'M' : 'L'}${c.x.toFixed(1)},${c.y.toFixed(1)}`)
              .join(' ');
            const areaPath = `${linePath} L${svgW},${svgH} L0,${svgH} Z`;
            const zeroY = svgH - 12 - ((0 - minBal) / span) * (svgH - 24);
            const lowRisk = lowestPoint.balance < 0;
            const activeScrub =
              hoverRunwayIdx !== null && coords[hoverRunwayIdx] ? coords[hoverRunwayIdx] : null;

            // Viewed-month scheduled occurrences (respecting filter tabs & search)
            const monthOccs = expandOccurrencesInRange(filtered, mStart, mEnd);
            const occsByDate = new Map<string, ScheduledTransaction[]>();
            let monthInflowCents = 0;
            let monthBillCents = 0;
            let monthPaycheckCount = 0;
            let monthBillCount = 0;
            const paycheckOccurrencesByItem = new Map<number, { count: number; freq: string; amount: number }>();

            for (const o of monthOccs) {
              const arr = occsByDate.get(o.date) || [];
              arr.push(o.item);
              occsByDate.set(o.date, arr);

              if (isPaycheck(o.item)) {
                monthInflowCents += Math.abs(o.item.amount);
                monthPaycheckCount++;
                const prev = paycheckOccurrencesByItem.get(o.item.id);
                paycheckOccurrencesByItem.set(o.item.id, {
                  count: (prev?.count ?? 0) + 1,
                  freq: o.item.frequency,
                  amount: Math.abs(o.item.amount),
                });
              } else if (isBill(o.item)) {
                monthBillCents += Math.abs(o.item.amount);
                monthBillCount++;
              }
            }

            const monthNetCents = monthInflowCents - monthBillCents;

            // Detect bonus 3-paycheck (biweekly) or 5-paycheck (weekly) month
            let bonusPaycheckLabel: string | null = null;
            for (const info of paycheckOccurrencesByItem.values()) {
              if (info.freq === 'biweekly' && info.count >= 3) {
                bonusPaycheckLabel = `${info.count}-Paycheck Month (+${formatChipCurrency(info.amount)} extra)`;
                break;
              }
              if (info.freq === 'weekly' && info.count >= 5) {
                bonusPaycheckLabel = `${info.count}-Paycheck Month (+${formatChipCurrency(info.amount)} extra)`;
                break;
              }
            }

            // Viewed-month posted transactions (when Show Posted is toggled on)
            const qLower = search.trim().toLowerCase();
            const filteredPostedTxs = showPostedOnCal
              ? monthPostedTxs.filter((tx) => {
                  if (tx.payee === 'Starting Balance' || tx.payee === 'Reconciliation Balance Adjustment') {
                    return false;
                  }
                  if (filterTab === 'due') return false;
                  if (filterTab === 'paychecks' && !(tx.is_income === 1 || (!tx.transfer_account_id && tx.amount > 0))) {
                    return false;
                  }
                  if (filterTab === 'bills' && (tx.transfer_account_id || tx.is_income === 1 || tx.amount >= 0)) {
                    return false;
                  }
                  if (filterTab === 'transfers' && !tx.transfer_account_id) return false;
                  // Deduplicate mirrored transfer pair when viewing All Accounts (keep outflow side)
                  if (!accountFilter && tx.transfer_account_id && tx.amount > 0) return false;
                  if (qLower) {
                    const hay = `${tx.payee || ''} ${tx.account_name || ''} ${tx.category_name || ''} ${tx.memo || ''}`.toLowerCase();
                    if (!hay.includes(qLower)) return false;
                  }
                  return true;
                })
              : [];

            const postedByDate = new Map<string, Transaction[]>();
            for (const tx of filteredPostedTxs) {
              const arr = postedByDate.get(tx.date) || [];
              arr.push(tx);
              postedByDate.set(tx.date, arr);
            }

            const [cy, cm] = calMonth.split('-').map(Number);
            const firstWeekday = new Date(cy, cm - 1, 1).getDay();
            const daysInMonth = new Date(cy, cm, 0).getDate();
            const cells: Array<string | null> = [];
            for (let i = 0; i < firstWeekday; i++) cells.push(null);
            for (let d = 1; d <= daysInMonth; d++) {
              cells.push(`${calMonth}-${String(d).padStart(2, '0')}`);
            }
            // Pad trailing empty cells to complete final week row cleanly
            while (cells.length % 7 !== 0) cells.push(null);

            const activeDayScheduled = selectedCalDate ? occsByDate.get(selectedCalDate) || [] : [];
            const activeDayPosted = selectedCalDate ? postedByDate.get(selectedCalDate) || [] : [];
            const activeDayProjectedCash =
              selectedCalDate && projectedBalanceByDate.has(selectedCalDate)
                ? projectedBalanceByDate.get(selectedCalDate)!
                : null;

            const selectDateAndSyncMonth = (iso: string) => {
              const ym = iso.slice(0, 7);
              if (ym !== calMonth) setCalMonth(ym);
              setSelectedCalDate(iso);
            };

            return (
              <div className="space-y-3.5 pb-4">
                {/* Interactive Cash-Flow Runway Card (30d / 60d / 90d, collapsible) */}
                <section className="money-card rounded-2xl bg-money-paper border border-money-line p-3.5 sm:p-4 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2.5">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-money-muted">
                          <TrendingUp className="w-3.5 h-3.5 text-money-accent" />
                          {runwayDays}-Day Cash-Flow Runway ({accountFilter ? targetAccs[0]?.name : 'Liquid Cash'})
                        </span>
                        <div className="inline-flex items-center p-0.5 rounded-lg bg-money-inset border border-money-line">
                          {([30, 60, 90] as const).map((h) => (
                            <button
                              key={h}
                              type="button"
                              onClick={() => {
                                setRunwayDays(h);
                                setHoverRunwayIdx(null);
                              }}
                              className={`px-2 py-0.5 rounded-md text-[10px] font-bold tabular-nums transition cursor-pointer ${
                                runwayDays === h
                                  ? 'bg-money-elevated text-money-ink shadow-2xs'
                                  : 'text-money-muted hover:text-money-ink'
                              }`}
                            >
                              {h}d
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="mt-1 flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                        <span className="text-xl sm:text-2xl font-extrabold tabular-nums text-money-ink">
                          <HeroAmount cents={activeScrub ? activeScrub.balance : endCash} />
                        </span>
                        {activeScrub ? (
                          <span className="text-xs font-semibold text-money-accent tabular-nums">
                            on {formatFullWeekdayDate(activeScrub.date, todayISO)}
                            {activeScrub.delta !== 0 && (
                              <span
                                className={`ml-1.5 font-bold ${
                                  activeScrub.delta > 0 ? 'text-money-positive-ink' : 'text-money-danger-ink'
                                }`}
                              >
                                ({activeScrub.delta > 0 ? '+' : '−'}
                                {formatCurrency(Math.abs(activeScrub.delta))})
                              </span>
                            )}
                            {activeScrub.items.length > 0 && (
                              <span className="ml-1.5 text-money-muted font-medium">
                                · {activeScrub.items.map((i) => i.payee || 'Scheduled').slice(0, 2).join(', ')}
                              </span>
                            )}
                          </span>
                        ) : (
                          <span className="text-xs text-money-muted tabular-nums">
                            projected in {runwayDays}d (from {formatCurrency(startCash)} today)
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => selectDateAndSyncMonth(lowestPoint.date)}
                        title="Jump calendar to lowest balance date"
                        className={`px-3 py-1.5 rounded-xl border text-left text-xs tabular-nums transition cursor-pointer ${
                          lowRisk
                            ? 'bg-money-danger-soft border-money-danger/30 text-money-danger-ink font-bold'
                            : 'bg-money-inset hover:bg-money-field border-money-line text-money-ink'
                        }`}
                      >
                        <div className="text-[10px] font-bold uppercase tracking-wider text-money-muted flex items-center gap-1">
                          {lowRisk && <AlertTriangle className="w-3 h-3 text-money-danger-ink" />}
                          {runwayDays}d Low Point
                        </div>
                        <div className="font-bold">
                          {formatCurrency(lowestPoint.balance)} · {formatDateShort(lowestPoint.date)}
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => setRunwayCollapsed((c) => !c)}
                        title={runwayCollapsed ? 'Expand runway chart' : 'Collapse runway chart'}
                        className="h-9 px-2.5 rounded-xl border border-money-line bg-money-inset hover:bg-money-field text-money-muted hover:text-money-ink text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        {runwayCollapsed ? (
                          <>
                            <ChevronDown className="w-3.5 h-3.5" />
                            <span className="hidden sm:inline">Chart</span>
                          </>
                        ) : (
                          <ChevronUp className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  </div>

                  {!runwayCollapsed && (
                    <div
                      className="relative h-24 w-full select-none cursor-crosshair"
                      onMouseLeave={() => setHoverRunwayIdx(null)}
                      onMouseMove={(e) => {
                        const rect = e.currentTarget.getBoundingClientRect();
                        if (rect.width <= 0) return;
                        const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                        const idx = Math.round(ratio * (coords.length - 1));
                        setHoverRunwayIdx(idx);
                      }}
                      onClick={() => {
                        if (activeScrub) selectDateAndSyncMonth(activeScrub.date);
                      }}
                    >
                      <svg
                        viewBox={`0 0 ${svgW} ${svgH}`}
                        preserveAspectRatio="none"
                        className="w-full h-full overflow-visible"
                      >
                        <defs>
                          <linearGradient id="runwayFill" x1="0" y1="0" x2="0" y2="1">
                            <stop
                              offset="0%"
                              stopColor={lowRisk ? '#e11d48' : '#2a59a2'}
                              stopOpacity="0.24"
                            />
                            <stop
                              offset="100%"
                              stopColor={lowRisk ? '#e11d48' : '#2a59a2'}
                              stopOpacity="0.02"
                            />
                          </linearGradient>
                        </defs>
                        {minBal <= 0 && zeroY >= 4 && zeroY <= svgH - 4 && (
                          <line
                            x1={0}
                            y1={zeroY}
                            x2={svgW}
                            y2={zeroY}
                            stroke="var(--money-danger)"
                            strokeOpacity="0.45"
                            strokeWidth="1"
                            strokeDasharray="4 4"
                            vectorEffect="non-scaling-stroke"
                          />
                        )}
                        <path d={areaPath} fill="url(#runwayFill)" />
                        <path
                          d={linePath}
                          fill="none"
                          stroke={lowRisk ? 'var(--money-danger)' : 'var(--money-primary)'}
                          strokeWidth="2.25"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          vectorEffect="non-scaling-stroke"
                        />
                        {activeScrub && (
                          <line
                            x1={activeScrub.x}
                            y1={4}
                            x2={activeScrub.x}
                            y2={svgH - 4}
                            stroke="var(--money-focus)"
                            strokeOpacity="0.55"
                            strokeWidth="1.25"
                            strokeDasharray="3 3"
                            vectorEffect="non-scaling-stroke"
                          />
                        )}
                      </svg>

                      {/* Crisp circular event markers & active scrub dot (HTML overlay avoids preserveAspectRatio distortion) */}
                      {coords.map((pt, idx) => {
                        if (pt.delta === 0 && hoverRunwayIdx !== idx) return null;
                        const leftPct = `${(idx / Math.max(1, coords.length - 1)) * 100}%`;
                        const topPct = `${(pt.y / svgH) * 100}%`;
                        const isHovered = hoverRunwayIdx === idx;
                        return (
                          <span
                            key={pt.date}
                            style={{ left: leftPct, top: topPct }}
                            className={`pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded-full transition-transform ${
                              isHovered
                                ? 'h-3 w-3 ring-4 ring-money-focus/25 bg-money-primary scale-110'
                                : pt.delta > 0
                                  ? 'h-2 w-2 bg-money-positive ring-2 ring-money-paper'
                                  : 'h-2 w-2 bg-money-primary ring-2 ring-money-paper'
                            }`}
                          />
                        );
                      })}
                    </div>
                  )}
                </section>

                {/* Monthly Bill & Payday Calendar Grid + Right Inspector & Timeline */}
                <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.72fr)_minmax(310px,1fr)] gap-3.5 items-start">
                  <section className="money-card rounded-2xl bg-money-paper border border-money-line overflow-hidden">
                    {/* Calendar Header + Viewed-Month Cash-Flow Scoreboard */}
                    <div className="px-3.5 sm:px-4 py-2.5 bg-money-inset border-b border-money-line flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setCalMonth((m) => shiftMonth(m, -1))}
                          className="grid size-8 place-items-center rounded-lg border border-money-line bg-money-paper hover:bg-money-field cursor-pointer"
                          aria-label="Previous month"
                        >
                          <ChevronLeft className="w-4 h-4 text-money-accent" />
                        </button>
                        <span className="min-w-[132px] text-center text-sm font-extrabold text-money-ink">
                          {formatMonthLabel(calMonth)}
                        </span>
                        <button
                          type="button"
                          onClick={() => setCalMonth((m) => shiftMonth(m, 1))}
                          className="grid size-8 place-items-center rounded-lg border border-money-line bg-money-paper hover:bg-money-field cursor-pointer"
                          aria-label="Next month"
                        >
                          <ChevronRight className="w-4 h-4 text-money-accent" />
                        </button>
                        {(calMonth !== getCurrentMonth() || selectedCalDate !== todayISO) && (
                          <button
                            type="button"
                            onClick={() => {
                              setCalMonth(getCurrentMonth());
                              setSelectedCalDate(todayISO);
                            }}
                            className="ml-1 px-2.5 py-1 rounded-lg bg-money-accent-soft text-money-accent text-xs font-bold cursor-pointer"
                          >
                            Today
                          </button>
                        )}
                      </div>

                      {/* Actual Month Totals + Bonus Paycheck Badge + Show Posted Toggle */}
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        {bonusPaycheckLabel && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-money-positive-soft text-money-positive-ink font-bold">
                            <Sparkles className="w-3 h-3" />
                            {bonusPaycheckLabel}
                          </span>
                        )}
                        <span className="px-2 py-0.5 rounded-lg bg-money-paper border border-money-line font-semibold tabular-nums text-money-muted">
                          In{' '}
                          <strong className="text-money-positive-ink">
                            +{formatChipCurrency(monthInflowCents)}
                          </strong>
                          {monthPaycheckCount > 0 ? ` (${monthPaycheckCount})` : ''}
                        </span>
                        <span className="px-2 py-0.5 rounded-lg bg-money-paper border border-money-line font-semibold tabular-nums text-money-muted">
                          Bills{' '}
                          <strong className="text-money-ink">
                            {monthBillCents > 0 ? `−${formatChipCurrency(monthBillCents)}` : '$0'}
                          </strong>
                          {monthBillCount > 0 ? ` (${monthBillCount})` : ''}
                        </span>
                        <span className="hidden sm:inline-flex px-2 py-0.5 rounded-lg bg-money-paper border border-money-line font-semibold tabular-nums text-money-muted">
                          Net{' '}
                          <strong
                            className={`ml-1 ${
                              monthNetCents > 0
                                ? 'text-money-positive-ink'
                                : monthNetCents < 0
                                  ? 'text-money-danger-ink'
                                  : 'text-money-ink'
                            }`}
                          >
                            {monthNetCents > 0
                              ? `+${formatChipCurrency(monthNetCents)}`
                              : monthNetCents < 0
                                ? `−${formatChipCurrency(Math.abs(monthNetCents))}`
                                : '$0'}
                          </strong>
                        </span>
                        <button
                          type="button"
                          onClick={() => setShowPostedOnCal((v) => !v)}
                          title="Overlay actual posted transactions on the calendar"
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border font-bold transition cursor-pointer ${
                            showPostedOnCal
                              ? 'bg-money-accent-soft border-money-focus/40 text-money-accent'
                              : 'bg-money-paper border-money-line text-money-muted hover:text-money-ink'
                          }`}
                        >
                          <CheckCircle2 className="w-3 h-3" />
                          <span>Posted</span>
                          {showPostedOnCal && filteredPostedTxs.length > 0 && (
                            <span className="tabular-nums">({filteredPostedTxs.length})</span>
                          )}
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-7 border-b border-money-divider text-[10px] font-bold uppercase tracking-wider text-money-muted text-center py-1.5">
                      {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((w) => (
                        <span key={w}>{w}</span>
                      ))}
                    </div>

                    <div className="grid grid-cols-7 divide-x divide-y divide-money-divider">
                      {cells.map((dt, idx) => {
                        if (!dt) {
                          return <div key={`pad-${idx}`} className="min-h-18 sm:min-h-23 bg-money-inset/35" />;
                        }
                        const dayNum = Number(dt.slice(8, 10));
                        const dayScheduled = occsByDate.get(dt) || [];
                        const dayPosted = postedByDate.get(dt) || [];
                        const isToday = dt === todayISO;
                        const isSelected = dt === selectedCalDate;
                        const hasDue = dayScheduled.some((s) => s.is_due && s.next_date === dt);
                        const dayProjBal =
                          dt >= todayISO && (dayScheduled.length > 0 || isSelected)
                            ? projectedBalanceByDate.get(dt) ?? null
                            : null;
                        const isNegativeDay = dayProjBal !== null && dayProjBal < 0;

                        type CellEntry =
                          | { kind: 'scheduled'; key: string; label: string; amount: number; isIncome: boolean; isTransfer: boolean; isDue: boolean }
                          | { kind: 'posted'; key: string; label: string; amount: number; isIncome: boolean; isTransfer: boolean };

                        const entries: CellEntry[] = [
                          ...dayScheduled.map((it, i) => ({
                            kind: 'scheduled' as const,
                            key: `s-${it.id}-${i}`,
                            label:
                              it.payee ||
                              (it.transfer_account_id
                                ? `Xfer: ${it.transfer_account_name}`
                                : isPaycheck(it)
                                  ? 'Paycheck'
                                  : 'Bill'),
                            amount: it.amount,
                            isIncome: isPaycheck(it),
                            isTransfer: isTransfer(it),
                            isDue: Boolean(it.is_due && it.next_date === dt),
                          })),
                          ...dayPosted.map((tx) => ({
                            kind: 'posted' as const,
                            key: `p-${tx.id}`,
                            label:
                              tx.payee ||
                              (tx.transfer_account_id
                                ? `Xfer: ${tx.transfer_account_name}`
                                : tx.amount > 0
                                  ? 'Inflow'
                                  : 'Expense'),
                            amount: tx.amount,
                            isIncome: tx.is_income === 1 || (!tx.transfer_account_id && tx.amount > 0),
                            isTransfer: Boolean(tx.transfer_account_id),
                          })),
                        ];

                        const visibleEntries = entries.slice(0, 3);
                        const hiddenCount = Math.max(0, entries.length - visibleEntries.length);

                        return (
                          <div
                            key={dt}
                            role="button"
                            tabIndex={0}
                            onClick={() => setSelectedCalDate(dt)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                setSelectedCalDate(dt);
                              }
                            }}
                            className={`group/day relative min-h-18 sm:min-h-24 p-1.5 text-left flex flex-col justify-between transition cursor-pointer outline-none ${
                              isSelected
                                ? 'bg-money-accent-soft/75 ring-2 ring-inset ring-money-focus'
                                : isNegativeDay
                                  ? 'bg-money-danger-soft/35 hover:bg-money-danger-soft/55'
                                  : 'hover:bg-money-inset/55'
                            }`}
                          >
                            {/* Day number + Projected Balance / Hover Quick-Add + */}
                            <div className="flex items-center justify-between gap-1">
                              <span className="inline-flex items-center gap-1">
                                <span
                                  className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-bold tabular-nums ${
                                    isToday
                                      ? 'bg-money-primary text-white shadow-2xs'
                                      : 'text-money-ink'
                                  }`}
                                >
                                  {dayNum}
                                </span>
                                {hasDue && (
                                  <span
                                    title="Due now"
                                    className="h-2 w-2 rounded-full bg-money-caution shrink-0"
                                  />
                                )}
                              </span>

                              <div className="flex items-center gap-1 min-w-0">
                                {dayProjBal !== null && dayScheduled.length > 0 && (
                                  <span
                                    title={`Projected liquid balance: ${formatCurrency(dayProjBal)}`}
                                    className={`hidden md:inline-block px-1 py-0.2 rounded text-[9.5px] font-bold tabular-nums truncate group-hover/day:hidden ${
                                      dayProjBal < 0
                                        ? 'bg-money-danger-soft text-money-danger-ink'
                                        : 'text-money-muted'
                                    }`}
                                  >
                                    {dayProjBal < 0
                                      ? `−${formatChipCurrency(Math.abs(dayProjBal))}`
                                      : formatChipCurrency(dayProjBal)}
                                  </span>
                                )}
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSelectedCalDate(dt);
                                    onAddScheduled(undefined, dt);
                                  }}
                                  title={`Schedule bill or paycheck on ${formatDateShort(dt)}`}
                                  aria-label={`Schedule on ${formatDateShort(dt)}`}
                                  className="hidden sm:grid size-5 place-items-center rounded-md text-money-muted hover:text-money-accent hover:bg-money-paper border border-transparent hover:border-money-line opacity-0 group-hover/day:opacity-100 focus:opacity-100 transition cursor-pointer shrink-0"
                                >
                                  <Plus className="w-3 h-3" />
                                </button>
                              </div>
                            </div>

                            {/* Event Chips — 2-part flex row so Amount NEVER truncates to +$... */}
                            <div className="w-full space-y-0.5 mt-1 min-w-0">
                              {visibleEntries.map((entry) => {
                                const sign: '+' | '−' = entry.amount >= 0 ? '+' : '−';
                                const chipAmt = formatChipCurrency(Math.abs(entry.amount), sign);
                                const isPosted = entry.kind === 'posted';
                                return (
                                  <div
                                    key={entry.key}
                                    title={`${isPosted ? 'Posted' : 'Scheduled'}: ${entry.label} (${sign}${formatCurrency(Math.abs(entry.amount))})`}
                                    className={`px-1.5 py-0.5 rounded-md text-[10px] leading-tight flex items-center justify-between gap-1 ${
                                      isPosted
                                        ? entry.isIncome
                                          ? 'bg-money-positive-soft/55 text-money-positive-ink/85 border border-money-positive/20'
                                          : 'bg-money-inset/75 text-money-muted border border-money-line/70'
                                        : entry.isDue
                                          ? 'bg-money-caution-soft text-money-caution-ink font-bold ring-1 ring-inset ring-money-caution/35'
                                          : entry.isIncome
                                            ? 'bg-money-positive-soft text-money-positive-ink font-bold'
                                            : 'bg-money-inset text-money-ink font-semibold border border-money-line/60'
                                    }`}
                                  >
                                    <span className="hidden sm:inline truncate min-w-0">
                                      {isPosted ? `✓ ${entry.label}` : entry.label}
                                    </span>
                                    <span className="font-extrabold tabular-nums shrink-0 mx-auto sm:mx-0">
                                      {chipAmt}
                                    </span>
                                  </div>
                                );
                              })}
                              {hiddenCount > 0 && (
                                <div className="text-[10px] font-bold text-money-accent pl-1">
                                  +{hiddenCount} more
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </section>

                  {/* Right Column: Selected Day Inspector + Full Month Timeline Agenda */}
                  <div className="space-y-3.5">
                    {/* Card 1: Selected Day Inspector */}
                    <section className="money-card rounded-2xl bg-money-paper border border-money-line overflow-hidden">
                      <div className="px-4 py-3 bg-money-inset border-b border-money-line flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-xs font-extrabold uppercase tracking-wider text-money-ink truncate">
                            {selectedCalDate
                              ? formatFullWeekdayDate(selectedCalDate, todayISO)
                              : 'Select a Day'}
                          </div>
                          {activeDayProjectedCash !== null && (
                            <div className="text-[11px] text-money-muted tabular-nums mt-0.5">
                              Projected cash:{' '}
                              <strong
                                className={
                                  activeDayProjectedCash < 0
                                    ? 'text-money-danger-ink'
                                    : 'text-money-ink'
                                }
                              >
                                {formatCurrency(activeDayProjectedCash)}
                              </strong>
                            </div>
                          )}
                        </div>

                        {selectedCalDate && (
                          <button
                            type="button"
                            onClick={() => onAddScheduled(undefined, selectedCalDate)}
                            className="h-7 px-2.5 rounded-lg bg-money-primary hover:bg-money-primary-hover text-white text-[11px] font-bold inline-flex items-center gap-1 shadow-2xs cursor-pointer shrink-0"
                          >
                            <Plus className="w-3 h-3" />
                            Schedule
                          </button>
                        )}
                      </div>

                      {activeDayScheduled.length === 0 && activeDayPosted.length === 0 ? (
                        <div className="p-5 text-center space-y-3">
                          <p className="text-xs text-money-muted">
                            Nothing scheduled{showPostedOnCal ? ' or posted' : ''} on{' '}
                            {selectedCalDate ? formatDateShort(selectedCalDate) : 'this date'}.
                          </p>
                          {selectedCalDate && (
                            <div className="flex flex-wrap items-center justify-center gap-2">
                              <button
                                type="button"
                                onClick={() => onAddScheduled('bill', selectedCalDate)}
                                className="px-2.5 py-1.5 rounded-lg bg-money-inset hover:bg-money-field border border-money-line text-money-ink text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Plus className="w-3 h-3 text-money-accent" /> Bill on{' '}
                                {formatDateShort(selectedCalDate)}
                              </button>
                              <button
                                type="button"
                                onClick={() => onAddScheduled('paycheck', selectedCalDate)}
                                className="px-2.5 py-1.5 rounded-lg bg-money-positive-soft text-money-positive-ink text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Plus className="w-3 h-3" /> Paycheck
                              </button>
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="divide-y divide-money-divider">
                          {activeDayScheduled.map((it, idx) => {
                            const canApproveCurrent = it.next_date === selectedCalDate || it.is_due;
                            return (
                              <div
                                key={`day-sched-${it.id}-${idx}`}
                                onClick={() => onEditScheduled(it)}
                                className="px-4 py-3 flex items-center justify-between gap-2.5 hover:bg-money-inset/55 cursor-pointer"
                              >
                                <div className="flex items-center gap-2.5 min-w-0">
                                  <PayeeLogo
                                    name={it.payee || 'Scheduled'}
                                    logoDomain={it.payee_logo_domain}
                                    isTransfer={Boolean(it.transfer_account_id)}
                                    size="sm"
                                  />
                                  <div className="min-w-0">
                                    <div className="flex items-center gap-1.5">
                                      <span className="text-sm font-semibold text-money-ink truncate">
                                        {it.payee || 'Scheduled'}
                                      </span>
                                      {it.is_due && it.next_date === selectedCalDate && (
                                        <span className="px-1.5 py-0.2 rounded text-[9.5px] font-bold uppercase bg-money-caution-soft text-money-caution-ink shrink-0">
                                          Due
                                        </span>
                                      )}
                                    </div>
                                    <div className="text-[11px] text-money-muted truncate">
                                      {it.account_name} · {formatFrequency(it.frequency, true)}
                                    </div>
                                  </div>
                                </div>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  <span
                                    className={`text-xs font-extrabold tabular-nums ${
                                      it.amount > 0 ? 'text-money-positive-ink' : 'text-money-ink'
                                    }`}
                                  >
                                    {it.amount > 0
                                      ? `+${formatCurrency(it.amount)}`
                                      : `−${formatCurrency(Math.abs(it.amount))}`}
                                  </span>
                                  {canApproveCurrent && (
                                    <>
                                      <button
                                        type="button"
                                        disabled={busyId === it.id}
                                        onClick={(e) => handleApprove(e, it)}
                                        className={`px-2 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                                          it.is_due
                                            ? 'bg-money-positive text-white hover:bg-money-positive-hover'
                                            : 'bg-money-accent-soft text-money-accent'
                                        }`}
                                      >
                                        {it.is_due ? 'Approve' : 'Enter'}
                                      </button>
                                      <button
                                        type="button"
                                        disabled={busyId === it.id}
                                        onClick={(e) => handleSkip(e, it)}
                                        title="Skip next occurrence"
                                        className="p-1 rounded-lg text-money-muted hover:text-money-ink hover:bg-money-inset cursor-pointer"
                                      >
                                        <SkipForward className="w-3.5 h-3.5" />
                                      </button>
                                    </>
                                  )}
                                </div>
                              </div>
                            );
                          })}

                          {activeDayPosted.map((tx) => (
                            <div
                              key={`day-posted-${tx.id}`}
                              onClick={() => onEditTransaction?.(tx)}
                              className="px-4 py-2.5 flex items-center justify-between gap-2.5 bg-money-inset/30 hover:bg-money-inset/65 cursor-pointer"
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <PayeeLogo
                                  name={tx.payee || 'Posted'}
                                  logoDomain={tx.payee_logo_domain}
                                  isTransfer={Boolean(tx.transfer_account_id)}
                                  size="sm"
                                />
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5">
                                    <span className="text-xs font-semibold text-money-ink truncate">
                                      {tx.payee ||
                                        (tx.transfer_account_id
                                          ? `Transfer: ${tx.transfer_account_name}`
                                          : 'Transaction')}
                                    </span>
                                    <span className="px-1.5 py-0.2 rounded text-[9.5px] font-bold uppercase bg-money-positive-soft text-money-positive-ink shrink-0">
                                      Posted
                                    </span>
                                  </div>
                                  <div className="text-[11px] text-money-muted truncate">
                                    {tx.account_name}
                                    {tx.category_name ? ` · ${tx.category_name}` : ''}
                                  </div>
                                </div>
                              </div>
                              <span
                                className={`text-xs font-bold tabular-nums shrink-0 ${
                                  tx.amount > 0 ? 'text-money-positive-ink' : 'text-money-ink-secondary'
                                }`}
                              >
                                {tx.amount > 0
                                  ? `+${formatCurrency(tx.amount)}`
                                  : `−${formatCurrency(Math.abs(tx.amount))}`}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </section>

                    {/* Card 2: Chronological Month Timeline Agenda */}
                    <section className="money-card rounded-2xl bg-money-paper border border-money-line overflow-hidden">
                      <div className="px-4 py-2.5 bg-money-inset border-b border-money-line flex items-center justify-between">
                        <span className="text-xs font-extrabold uppercase tracking-wider text-money-ink">
                          {formatMonthLabel(calMonth)} Timeline
                        </span>
                        <span className="text-[11px] font-semibold text-money-muted tabular-nums">
                          {monthOccs.length} occurrence{monthOccs.length === 1 ? '' : 's'}
                        </span>
                      </div>

                      {monthOccs.length === 0 ? (
                        <div className="p-5 text-center text-xs text-money-muted">
                          No scheduled occurrences in {formatMonthLabel(calMonth)}.
                        </div>
                      ) : (
                        <div className="max-h-[360px] overflow-y-auto divide-y divide-money-divider">
                          {monthOccs.map((occ, idx) => {
                            const it = occ.item;
                            const diffDays = daysBetweenISO(todayISO, occ.date);
                            const relLabel =
                              diffDays < 0
                                ? `${Math.abs(diffDays)}d overdue`
                                : diffDays === 0
                                  ? 'Today'
                                  : diffDays === 1
                                    ? 'Tomorrow'
                                    : `In ${diffDays}d`;
                            const projAfter =
                              occ.date >= todayISO
                                ? projectedBalanceByDate.get(occ.date) ?? null
                                : null;
                            const isSelectedRow = occ.date === selectedCalDate;
                            const isDueNow = Boolean(it.is_due && it.next_date === occ.date);

                            return (
                              <button
                                key={`agenda-${it.id}-${occ.date}-${idx}`}
                                type="button"
                                onClick={() => setSelectedCalDate(occ.date)}
                                className={`w-full px-3.5 py-2.5 text-left flex items-center justify-between gap-2.5 transition cursor-pointer ${
                                  isSelectedRow
                                    ? 'bg-money-accent-soft/75'
                                    : 'hover:bg-money-inset/55'
                                }`}
                              >
                                <div className="flex items-center gap-2.5 min-w-0">
                                  <div className="w-12 shrink-0 text-center px-1.5 py-1 rounded-lg bg-money-inset border border-money-line">
                                    <div className="text-[10px] font-extrabold uppercase text-money-ink leading-none">
                                      {formatDateShort(occ.date)}
                                    </div>
                                    <div
                                      className={`text-[9px] font-bold mt-0.5 leading-none ${
                                        isDueNow || diffDays <= 0
                                          ? 'text-money-caution-ink'
                                          : 'text-money-muted'
                                      }`}
                                    >
                                      {isDueNow && diffDays === 0 ? 'Due' : relLabel}
                                    </div>
                                  </div>
                                  <div className="min-w-0">
                                    <div className="text-xs font-bold text-money-ink truncate">
                                      {it.payee || (isPaycheck(it) ? 'Paycheck' : 'Scheduled')}
                                    </div>
                                    <div className="text-[10.5px] text-money-muted truncate">
                                      {it.account_name}
                                    </div>
                                  </div>
                                </div>

                                <div className="text-right shrink-0 tabular-nums">
                                  <div
                                    className={`text-xs font-extrabold ${
                                      it.amount > 0 ? 'text-money-positive-ink' : 'text-money-ink'
                                    }`}
                                  >
                                    {it.amount > 0
                                      ? `+${formatCurrency(it.amount)}`
                                      : `−${formatCurrency(Math.abs(it.amount))}`}
                                  </div>
                                  {projAfter !== null && (
                                    <div
                                      className={`text-[10px] font-semibold ${
                                        projAfter < 0 ? 'text-money-danger-ink' : 'text-money-muted'
                                      }`}
                                    >
                                      Bal {formatChipCurrency(Math.abs(projAfter), projAfter < 0 ? '−' : '')}
                                    </div>
                                  )}
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </section>
                  </div>
                </div>
              </div>
            );
          })()
        ) : (
        <div className="money-card bg-money-paper rounded-2xl border border-money-line overflow-hidden">
          {filtered.length === 0 ? (
            <EmptyState
              icon={<CalendarClock className="w-5 h-5" />}
              title={
                search || filterTab !== 'all' || accountFilter
                  ? 'No scheduled transactions match'
                  : 'No scheduled bills or paychecks yet'
              }
              description={
                search || filterTab !== 'all' || accountFilter
                  ? 'Try adjusting your search or filter tabs.'
                  : 'Add recurring bills, paychecks, and transfers to forecast your 30-day cash flow.'
              }
              action={
                scheduled.length === 0 ? (
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => onAddScheduled('paycheck')}
                      className="px-3.5 py-2 rounded-xl bg-money-positive-soft text-money-positive-ink text-xs font-bold inline-flex items-center gap-1.5 hover:brightness-95 transition cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" /> Add Paycheck
                    </button>
                    <button
                      type="button"
                      onClick={() => onAddScheduled('bill')}
                      className="px-3.5 py-2 rounded-xl bg-money-accent-soft text-money-accent text-xs font-bold inline-flex items-center gap-1.5 hover:brightness-95 transition cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" /> Add Bill
                    </button>
                  </div>
                ) : undefined
              }
            />
          ) : (
            <div className="divide-y divide-money-divider">
              {/* Desktop Column Header (lg+) */}
              <div className="hidden lg:grid lg:grid-cols-[minmax(200px,1.4fr)_190px_170px_120px_156px] items-center px-4 py-2.5 bg-money-inset border-b border-money-line text-[11px] font-bold uppercase tracking-wider text-money-muted select-none">
                <span>Payee & Account</span>
                <span>Schedule</span>
                <span>Category</span>
                <span className="text-right pr-3">Amount</span>
                <span className="text-right">Actions</span>
              </div>

              {filtered.map((item) => {
                const paycheck = isPaycheck(item);
                const transfer = isTransfer(item);
                const title =
                  item.payee ||
                  (transfer
                    ? `Transfer: ${item.transfer_account_name}`
                    : paycheck
                      ? 'Paycheck'
                      : 'Scheduled Bill');

                const categoryChip = paycheck ? (
                  <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-money-positive-soft text-money-positive-ink dark:bg-money-positive/20 max-w-full">
                    <span className="h-1.5 w-1.5 rounded-full bg-money-positive shrink-0" />
                    <span className="truncate">Ready to Assign</span>
                  </span>
                ) : transfer ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                    <ArrowLeftRight className="w-3 h-3 text-money-accent" />
                    Transfer
                  </span>
                ) : item.category_name ? (
                  <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200 max-w-full truncate">
                    {item.category_name}
                  </span>
                ) : (
                  <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-money-caution-soft text-money-caution-ink dark:bg-money-caution/20">
                    Uncategorized
                  </span>
                );

                const avatar =
                  paycheck && !item.payee ? (
                    <div className="h-9 w-9 rounded-xl flex items-center justify-center shrink-0 bg-money-positive-soft text-money-positive-ink">
                      <ArrowDownLeft className="w-4 h-4" />
                    </div>
                  ) : (
                    <PayeeLogo
                      name={title}
                      logoDomain={item.payee_logo_domain}
                      isTransfer={transfer}
                      size="md"
                    />
                  );

                const formattedAmt =
                  item.amount > 0
                    ? `+${formatCurrency(item.amount)}`
                    : `−${formatCurrency(Math.abs(item.amount))}`;

                const swipeOffset = swipeState?.id === item.id ? swipeState.offsetX : 0;

                return (
                  <div
                    key={item.id}
                    onTouchStart={(e) => {
                      const t = e.touches[0];
                      touchStartRef.current = { id: item.id, x: t.clientX, y: t.clientY };
                    }}
                    onTouchMove={(e) => {
                      const start = touchStartRef.current;
                      if (!start || start.id !== item.id) return;
                      const dx = e.touches[0].clientX - start.x;
                      const dy = Math.abs(e.touches[0].clientY - start.y);
                      if (dy > 28 && Math.abs(dx) < dy) return;
                      if (dx > 8) {
                        setSwipeState({ id: item.id, offsetX: Math.min(104, dx) });
                      } else if (swipeState?.id === item.id) {
                        setSwipeState(null);
                      }
                    }}
                    onTouchEnd={(e) => {
                      if (swipeState?.id === item.id && swipeState.offsetX >= 72) {
                        setSwipeState(null);
                        touchStartRef.current = null;
                        void handleApprove(e as unknown as React.MouseEvent, item);
                        return;
                      }
                      setSwipeState(null);
                      touchStartRef.current = null;
                    }}
                    onClick={() => onEditScheduled(item)}
                    className="relative overflow-hidden"
                  >
                    {swipeOffset > 0 && (
                      <div className="absolute inset-y-0 left-0 w-28 bg-money-positive text-white flex items-center pl-4 text-xs font-bold gap-1 select-none">
                        <Check className="w-4 h-4" />
                        {item.is_due ? 'Approve' : 'Enter'}
                      </div>
                    )}
                    <div
                      style={
                        swipeOffset > 0
                          ? { transform: `translateX(${swipeOffset}px)` }
                          : undefined
                      }
                      className={`relative px-4 py-3 transition cursor-pointer ${
                        item.is_due
                          ? 'bg-money-caution-soft/45 dark:bg-money-caution/10 hover:bg-money-caution-soft/75'
                          : 'bg-money-paper hover:bg-money-inset/60'
                      }`}
                    >
                    {/* Roomy iPad & Mobile 2-line Card Row (< lg) */}
                    <div className="lg:hidden flex items-center justify-between gap-3">
                      <div className="flex items-start gap-3 min-w-0 flex-1">
                        {avatar}
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-bold text-[14px] text-slate-900 dark:text-slate-100 truncate">
                              {title}
                            </span>
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase shrink-0 ${
                                item.is_due
                                  ? 'bg-money-caution-soft text-money-caution-ink dark:bg-money-caution/25'
                                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                              }`}
                            >
                              {item.is_due ? 'Due Now' : formatDateShort(item.next_date)}
                            </span>
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-slate-100/90 dark:bg-slate-800 text-money-muted dark:text-slate-400 shrink-0">
                              {formatFrequency(item.frequency, true)}
                            </span>
                            <button
                              type="button"
                              onClick={(e) => handleToggleAutoPost(e, item)}
                              className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-bold transition cursor-pointer shrink-0 ${
                                item.auto_post === 1
                                  ? 'bg-money-accent-soft dark:bg-money-primary/25 text-money-accent'
                                  : 'bg-slate-100/70 dark:bg-slate-800/70 text-money-muted hover:text-slate-600'
                              }`}
                            >
                              <Zap className="w-2.5 h-2.5" />
                              {item.auto_post === 1 ? 'Auto' : 'Manual'}
                            </button>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 text-xs text-money-muted">
                            <span className="font-medium text-slate-600 dark:text-slate-300 truncate">
                              {item.account_name}
                            </span>
                            {categoryChip}
                            {item.memo && (
                              <span className="text-money-muted truncate max-w-[180px]">
                                · {item.memo}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-col sm:flex-row items-end sm:items-center gap-1.5 sm:gap-2.5 shrink-0">
                        <span
                          className={`text-[15px] font-extrabold tabular-nums ${
                            item.amount > 0
                              ? 'text-money-positive-ink'
                              : 'text-slate-900 dark:text-slate-100'
                          }`}
                        >
                          {formattedAmt}
                        </span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={busyId === item.id}
                            onClick={(e) => handleApprove(e, item)}
                            className={`px-2.5 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1 transition cursor-pointer disabled:opacity-50 ${
                              item.is_due
                                ? 'bg-money-positive hover:bg-money-positive-hover text-white'
                                : 'bg-money-accent-soft dark:bg-money-primary/20 text-money-accent hover:brightness-95'
                            }`}
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>{item.is_due ? 'Approve' : 'Enter'}</span>
                          </button>
                          <button
                            type="button"
                            disabled={busyId === item.id}
                            onClick={(e) => handleSkip(e, item)}
                            title="Skip this occurrence"
                            className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-money-muted hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                          >
                            <SkipForward className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Wide Desktop 5-Column Grid (lg+) */}
                    <div className="hidden lg:grid lg:grid-cols-[minmax(200px,1.4fr)_190px_170px_120px_156px] items-center gap-2">
                      <div className="flex items-center gap-2.5 min-w-0 pr-2">
                        {avatar}
                        <div className="min-w-0">
                          <div className="font-semibold text-sm text-slate-900 dark:text-slate-100 truncate">
                            {title}
                          </div>
                          <div className="text-xs text-money-muted truncate">
                            {item.account_name}
                            {item.memo ? ` · ${item.memo}` : ''}
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`px-2 py-0.5 rounded text-[11px] font-bold uppercase ${
                            item.is_due
                              ? 'bg-money-caution-soft text-money-caution-ink dark:bg-money-caution/25'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {item.is_due ? 'Due Now' : formatDateShort(item.next_date)}
                        </span>
                        <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-slate-100/90 dark:bg-slate-800 text-money-muted dark:text-slate-400">
                          {formatFrequency(item.frequency, true)}
                        </span>
                        <button
                          type="button"
                          onClick={(e) => handleToggleAutoPost(e, item)}
                          title={
                            item.auto_post === 1
                              ? 'Auto-enter ON — click to require approval'
                              : 'Auto-enter OFF — click to auto-enter on due date'
                          }
                          className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-bold transition cursor-pointer ${
                            item.auto_post === 1
                              ? 'bg-money-accent-soft dark:bg-money-primary/25 text-money-accent'
                              : 'bg-slate-100/70 dark:bg-slate-800/70 text-money-muted hover:text-slate-600'
                          }`}
                        >
                          <Zap className="w-2.5 h-2.5" />
                          {item.auto_post === 1 ? 'Auto' : 'Manual'}
                        </button>
                      </div>

                      <div className="min-w-0">{categoryChip}</div>

                      <div
                        className={`text-right pr-3 text-sm font-bold tabular-nums ${
                          item.amount > 0
                            ? 'text-money-positive-ink'
                            : 'text-slate-900 dark:text-slate-100'
                        }`}
                      >
                        {formattedAmt}
                      </div>

                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          disabled={busyId === item.id}
                          onClick={(e) => handleApprove(e, item)}
                          title={item.is_due ? 'Approve & Enter' : 'Enter Now Early'}
                          className={`px-2 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 transition cursor-pointer disabled:opacity-50 ${
                            item.is_due
                              ? 'bg-money-positive hover:bg-money-positive-hover text-white'
                              : 'bg-money-accent-soft dark:bg-money-primary/20 text-money-accent hover:brightness-95'
                          }`}
                        >
                          <Check className="w-3 h-3" />
                          <span>{item.is_due ? 'Approve' : 'Enter'}</span>
                        </button>
                        <button
                          type="button"
                          disabled={busyId === item.id}
                          onClick={(e) => handleSkip(e, item)}
                          title="Skip this occurrence"
                          className="p-1.5 rounded-lg text-money-muted hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <SkipForward className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onEditScheduled(item);
                          }}
                          title="Edit"
                          className="p-1.5 rounded-lg text-money-muted hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={busyId === item.id}
                          onClick={(e) => handleDelete(e, item)}
                          title="Delete"
                          className="p-1.5 rounded-lg text-money-muted hover:text-money-danger-ink hover:bg-money-danger/10 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
        )}
      </div>
    </div>
  );
}
