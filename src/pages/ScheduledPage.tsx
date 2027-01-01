import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowLeftRight,
  Calendar,
  CalendarClock,
  Check,
  ChevronLeft,
  ChevronRight,
  List,
  Pencil,
  Plus,
  Search,
  SkipForward,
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
  expandOccurrencesInRange,
  formatFrequency,
  monthlyEquivalentCents,
} from '../lib/schedule';
import type { Account, ScheduledTransaction } from '../lib/types';
import { useUndo } from '../context/UndoContext';
import { PayeeLogo } from '../components/BrandLogo';
import { EmptyState, HeroAmount } from '../components/VisualPrimitives';

interface ScheduledPageProps {
  scheduled: ScheduledTransaction[];
  accounts: Account[];
  onAddScheduled: (preset?: 'paycheck' | 'bill') => void;
  onEditScheduled: (item: ScheduledTransaction) => void;
  onDataChanged: () => void;
}

export function ScheduledPage({
  scheduled,
  accounts,
  onAddScheduled,
  onEditScheduled,
  onDataChanged,
}: ScheduledPageProps) {
  const { showToast } = useUndo();
  const [search, setSearch] = useState('');
  const [accountFilter, setAccountFilter] = useState('');
  const [filterTab, setFilterTab] = useState<'all' | 'due' | 'paychecks' | 'bills' | 'transfers'>('all');
  const [viewMode, setViewMode] = useState<'list' | 'calendar'>('list');
  const [calMonth, setCalMonth] = useState(getCurrentMonth);
  const [selectedCalDate, setSelectedCalDate] = useState<string | null>(getTodayISO);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [approvingAll, setApprovingAll] = useState(false);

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
              onClick={() => onAddScheduled()}
              className="h-9 px-3.5 rounded-xl bg-money-primary hover:bg-money-primary-hover text-white text-xs font-bold flex items-center gap-1.5 shadow-xs cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              New Scheduled
            </button>
          </div>
        </div>

        {/* Monthly Recurring Cash Flow KPI Strip: Hero Net + 2-up on iPhone (< sm), 3-up on sm+ */}
        {scheduled.length > 0 && (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-3 mt-3 pt-3 border-t border-money-divider">
            <div className="px-3 py-2 rounded-xl bg-money-inset border border-money-line">
              <div className="text-[10px] font-bold uppercase tracking-wider text-money-muted">
                Monthly Paychecks
              </div>
              <div
                className={`text-sm sm:text-base font-extrabold tabular-nums mt-0.5 ${
                  monthlyIncome > 0
                    ? 'text-money-positive-ink'
                    : 'text-money-muted'
                }`}
              >
                {monthlyIncome > 0 ? `+${formatCurrency(monthlyIncome)}` : formatCurrency(0)}
              </div>
            </div>
            <div className="px-3 py-2 rounded-xl bg-money-inset border border-money-line">
              <div className="text-[10px] font-bold uppercase tracking-wider text-money-muted">
                Monthly Bills
              </div>
              <div
                className={`text-sm sm:text-base font-extrabold tabular-nums mt-0.5 ${
                  monthlyBills > 0
                    ? 'text-money-ink'
                    : 'text-money-muted'
                }`}
              >
                {monthlyBills > 0 ? `−${formatCurrency(monthlyBills)}` : formatCurrency(0)}
              </div>
            </div>
            <div className="col-span-2 sm:col-span-1 px-3 py-2 rounded-xl bg-money-inset border border-money-line flex sm:block items-center justify-between">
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
      </header>

      {/* Filter Tabs & Search Toolbar */}
      <div className="shrink-0 px-3 sm:px-5 md:px-6 pt-2.5 pb-1 flex flex-wrap items-center justify-between gap-2">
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

      {/* Framed Scheduled List or Calendar & 30-Day Cash-Flow Runway */}
      <div className="flex-1 overflow-y-auto px-3 sm:px-4 md:px-6 py-2.5 sm:py-3">
        {viewMode === 'calendar' ? (
          (() => {
            const todayISO = getTodayISO();
            const in30dISO = addDaysISO(30);

            const openAccs = accounts.filter((a) => a.closed === 0);
            const targetAccs = accountFilter
              ? openAccs.filter((a) => a.id === Number(accountFilter))
              : openAccs.filter((a) => a.type === 'checking' || a.type === 'savings' || a.type === 'cash');
            const targetAccIds = new Set(targetAccs.map((a) => a.id));
            const startCash = targetAccs.reduce((sum, a) => sum + a.balance, 0);

            const runwayOccs = expandOccurrencesInRange(filtered, '1970-01-01', in30dISO);
            const dailyPoints: Array<{ date: string; balance: number; delta: number }> = [];
            let running = startCash;
            for (let d = 0; d <= 30; d++) {
              const dt = addDaysISO(d);
              let dayDelta = 0;
              for (const occ of runwayOccs) {
                const matchDay = d === 0 ? occ.date <= todayISO : occ.date === dt;
                if (!matchDay) continue;
                const it = occ.item;
                if (targetAccIds.has(it.account_id)) {
                  dayDelta += it.amount;
                }
                if (it.transfer_account_id && targetAccIds.has(it.transfer_account_id)) {
                  dayDelta -= it.amount;
                }
              }
              running += dayDelta;
              dailyPoints.push({ date: dt, balance: running, delta: dayDelta });
            }

            const endCash = dailyPoints[dailyPoints.length - 1]?.balance ?? startCash;
            const lowestPoint = dailyPoints.reduce(
              (min, p) => (p.balance < min.balance ? p : min),
              dailyPoints[0] ?? { date: todayISO, balance: startCash, delta: 0 }
            );
            const maxBal = Math.max(...dailyPoints.map((p) => p.balance), 100);
            const minBal = Math.min(...dailyPoints.map((p) => p.balance), 0);
            const span = Math.max(100, maxBal - minBal);
            const svgW = 600;
            const svgH = 120;
            const coords = dailyPoints.map((p, idx) => {
              const x = (idx / Math.max(1, dailyPoints.length - 1)) * svgW;
              const y = svgH - 12 - ((p.balance - minBal) / span) * (svgH - 24);
              return { x, y, ...p };
            });
            const linePath = coords
              .map((c, idx) => `${idx === 0 ? 'M' : 'L'}${c.x.toFixed(1)},${c.y.toFixed(1)}`)
              .join(' ');
            const areaPath = `${linePath} L${svgW},${svgH} L0,${svgH} Z`;
            const lowRisk = lowestPoint.balance < 0;

            const { start: mStart, end: mEnd } = getMonthRange(calMonth);
            const monthOccs = expandOccurrencesInRange(filtered, mStart, mEnd);
            const occsByDate = new Map<string, ScheduledTransaction[]>();
            for (const o of monthOccs) {
              const arr = occsByDate.get(o.date) || [];
              arr.push(o.item);
              occsByDate.set(o.date, arr);
            }

            const [cy, cm] = calMonth.split('-').map(Number);
            const firstWeekday = new Date(cy, cm - 1, 1).getDay();
            const daysInMonth = new Date(cy, cm, 0).getDate();
            const cells: Array<string | null> = [];
            for (let i = 0; i < firstWeekday; i++) cells.push(null);
            for (let d = 1; d <= daysInMonth; d++) {
              cells.push(`${calMonth}-${String(d).padStart(2, '0')}`);
            }

            const activeDayItems = selectedCalDate ? occsByDate.get(selectedCalDate) || [] : [];

            return (
              <div className="space-y-4 pb-4">
                {/* 30-Day Cash-Flow Runway Card */}
                <section className="money-card rounded-2xl bg-money-paper border border-money-line p-4 sm:p-5 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-money-muted">
                        <TrendingUp className="w-3.5 h-3.5 text-money-accent" />
                        30-Day Cash-Flow Runway ({accountFilter ? targetAccs[0]?.name : 'Liquid Cash'})
                      </div>
                      <div className="mt-1 flex flex-wrap items-baseline gap-3">
                        <span className="text-xl sm:text-2xl font-extrabold tabular-nums text-money-ink">
                          <HeroAmount cents={endCash} />
                        </span>
                        <span className="text-xs text-money-muted tabular-nums">
                          projected in 30d (from {formatCurrency(startCash)} today)
                        </span>
                      </div>
                    </div>

                    <div
                      className={`px-3 py-1.5 rounded-xl border text-xs tabular-nums ${
                        lowRisk
                          ? 'bg-money-danger-soft border-money-danger/30 text-money-danger-ink font-bold'
                          : 'bg-money-inset border-money-line text-slate-700 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-200'
                      }`}
                    >
                      <div className="text-[10px] font-bold uppercase tracking-wider opacity-80 flex items-center gap-1">
                        {lowRisk && <AlertTriangle className="w-3 h-3" />}
                        30d Low Point
                      </div>
                      <div className="font-bold">
                        {formatCurrency(lowestPoint.balance)} on {formatDateShort(lowestPoint.date)}
                      </div>
                    </div>
                  </div>

                  <div className="h-28 w-full">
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
                      <path d={areaPath} fill="url(#runwayFill)" />
                      <path
                        d={linePath}
                        fill="none"
                        stroke={lowRisk ? 'var(--money-danger)' : 'var(--money-primary)'}
                        strokeWidth="2.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  </div>
                </section>

                {/* Monthly Bill & Payday Calendar Grid */}
                <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.6fr)_minmax(280px,1fr)] gap-4 items-start">
                  <section className="money-card rounded-2xl bg-money-paper border border-money-line overflow-hidden">
                    <div className="px-4 py-3 bg-money-inset border-b border-money-line flex items-center justify-between">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setCalMonth((m) => shiftMonth(m, -1))}
                          className="grid size-8 place-items-center rounded-lg border border-money-line bg-money-paper hover:bg-money-field cursor-pointer"
                          aria-label="Previous month"
                        >
                          <ChevronLeft className="w-4 h-4 text-money-accent" />
                        </button>
                        <span className="min-w-[140px] text-center text-sm font-extrabold">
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
                      </div>
                      {calMonth !== getCurrentMonth() && (
                        <button
                          type="button"
                          onClick={() => {
                            setCalMonth(getCurrentMonth());
                            setSelectedCalDate(todayISO);
                          }}
                          className="px-2.5 py-1 rounded-lg bg-money-accent-soft text-money-accent text-xs font-bold cursor-pointer"
                        >
                          Today
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-7 border-b border-money-divider text-[10px] font-bold uppercase tracking-wider text-money-muted text-center py-2">
                      {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((w) => (
                        <span key={w}>{w}</span>
                      ))}
                    </div>

                    <div className="grid grid-cols-7 divide-x divide-y divide-money-divider dark:divide-slate-800">
                      {cells.map((dt, idx) => {
                        if (!dt) {
                          return <div key={`pad-${idx}`} className="min-h-18 sm:min-h-22 bg-money-field/40" />;
                        }
                        const dayNum = Number(dt.slice(8, 10));
                        const dayItems = occsByDate.get(dt) || [];
                        const isToday = dt === todayISO;
                        const isSelected = dt === selectedCalDate;
                        return (
                          <button
                            key={dt}
                            type="button"
                            onClick={() => setSelectedCalDate(dt)}
                            className={`min-h-18 sm:min-h-22 p-1.5 text-left flex flex-col justify-between transition cursor-pointer ${
                              isSelected
                                ? 'bg-money-accent-soft/75 ring-2 ring-inset ring-money-focus'
                                : 'hover:bg-money-field'
                            }`}
                          >
                            <span
                              className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-bold tabular-nums ${
                                isToday
                                  ? 'bg-money-primary text-white'
                                  : 'text-slate-700 dark:text-slate-200'
                              }`}
                            >
                              {dayNum}
                            </span>

                            <div className="w-full space-y-0.5 mt-1 overflow-hidden">
                              {dayItems.slice(0, 2).map((it, i) => {
                                const inc = isPaycheck(it);
                                return (
                                  <div
                                    key={`${it.id}-${i}`}
                                    className={`px-1 py-0.5 rounded text-[10px] font-bold truncate tabular-nums ${
                                      inc
                                        ? 'bg-money-positive-soft text-money-positive-ink'
                                        : 'bg-money-inset text-slate-700 dark:bg-slate-800 dark:text-slate-200'
                                    }`}
                                  >
                                    <span className="hidden sm:inline">
                                      {it.payee || (inc ? 'Paycheck' : 'Bill')}{' '}
                                    </span>
                                    {inc ? '+' : '−'}
                                    {formatCurrency(Math.abs(it.amount))}
                                  </div>
                                );
                              })}
                              {dayItems.length > 2 && (
                                <div className="text-[10px] font-bold text-money-accent pl-1">
                                  +{dayItems.length - 2} more
                                </div>
                              )}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </section>

                  {/* Selected Day Inspector */}
                  <section className="money-card rounded-2xl bg-money-paper border border-money-line overflow-hidden">
                    <div className="px-4 py-3 bg-money-inset border-b border-money-line flex items-center justify-between">
                      <span className="text-xs font-bold uppercase tracking-wider text-money-muted">
                        {selectedCalDate ? formatDateShort(selectedCalDate) : 'Select a Day'}
                      </span>
                      <span className="text-xs font-semibold text-money-muted">
                        {activeDayItems.length} scheduled
                      </span>
                    </div>
                    {activeDayItems.length === 0 ? (
                      <div className="p-6 text-center text-xs text-money-muted">
                        No bills or paychecks scheduled for this date.
                      </div>
                    ) : (
                      <div className="divide-y divide-money-divider dark:divide-slate-800">
                        {activeDayItems.map((it, idx) => (
                          <div
                            key={`${it.id}-${idx}`}
                            onClick={() => onEditScheduled(it)}
                            className="px-4 py-3 flex items-center justify-between gap-2.5 hover:bg-money-field cursor-pointer"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <PayeeLogo
                                name={it.payee || 'Scheduled'}
                                logoDomain={it.payee_logo_domain}
                                isTransfer={Boolean(it.transfer_account_id)}
                                size="sm"
                              />
                              <div className="min-w-0">
                                <div className="text-sm font-semibold truncate">
                                  {it.payee || 'Scheduled'}
                                </div>
                                <div className="text-[11px] text-money-muted truncate">
                                  {it.account_name} · {formatFrequency(it.frequency, true)}
                                </div>
                              </div>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <span
                                className={`text-xs font-bold tabular-nums ${
                                  it.amount > 0 ? 'text-money-positive-ink' : ''
                                }`}
                              >
                                {it.amount > 0
                                  ? `+${formatCurrency(it.amount)}`
                                  : `−${formatCurrency(Math.abs(it.amount))}`}
                              </span>
                              <button
                                type="button"
                                disabled={busyId === it.id}
                                onClick={(e) => handleApprove(e, it)}
                                className="px-2 py-1 rounded-lg bg-money-accent-soft text-money-accent text-[11px] font-bold cursor-pointer"
                              >
                                {it.is_due ? 'Approve' : 'Enter'}
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>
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
