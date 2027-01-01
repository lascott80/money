import React, { useEffect, useRef, useState } from 'react';
import {
  LayoutDashboard,
  Wallet,
  Landmark,
  ArrowLeftRight,
  PieChart,
  Settings,
  Plus,
  ChevronDown,
  ChevronRight,
  Store,
  CalendarClock,
  Ellipsis,
  ListChecks,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { api } from '../lib/api';
import { ACCOUNT_TYPE_GROUPS, formatCurrency } from '../lib/format';
import type { Account } from '../lib/types';
import { AccountLogo } from './BrandLogo';

export type NavTab =
  | 'dashboard'
  | 'budget'
  | 'accounts'
  | 'transactions'
  | 'scheduled'
  | 'review'
  | 'payees'
  | 'reports'
  | 'settings';

const tabTitles: Record<NavTab, string> = {
  dashboard: 'Home',
  budget: 'Budget',
  accounts: 'Accounts',
  transactions: 'Activity',
  scheduled: 'Scheduled',
  review: 'Review',
  payees: 'Payees',
  reports: 'Reflect',
  settings: 'Settings',
};

const primaryTabs = [
  { tab: 'dashboard', icon: LayoutDashboard },
  { tab: 'budget', icon: Wallet },
  { tab: 'accounts', icon: Landmark },
  { tab: 'transactions', icon: ArrowLeftRight },
] as const;

const railTabs = [
  ...primaryTabs,
  { tab: 'review', icon: ListChecks },
  { tab: 'scheduled', icon: CalendarClock },
  { tab: 'reports', icon: PieChart },
] as const;

const sidebarGroups = [
  {
    label: 'Workspace',
    items: [
      { tab: 'dashboard', icon: LayoutDashboard, drawer: false },
      { tab: 'budget', icon: Wallet, drawer: false },
      { tab: 'transactions', icon: ArrowLeftRight, drawer: false },
      { tab: 'review', icon: ListChecks, drawer: true },
    ],
  },
  {
    label: 'Manage',
    items: [
      { tab: 'scheduled', icon: CalendarClock, drawer: false },
      { tab: 'reports', icon: PieChart, drawer: true },
      { tab: 'payees', icon: Store, drawer: true },
    ],
  },
] as const;

interface LayoutProps {
  activeTab: NavTab;
  onChangeTab: (tab: NavTab) => void;
  accounts: Account[];
  selectedAccountId: number | null;
  onSelectAccount: (accountId: number | null) => void;
  onAccountFileDrop: (accountId: number, file: File) => void;
  onAddAccount: () => void;
  onAccountsReordered: () => void;
  dueCount: number;
  onQuickAdd: () => void;
  onOpenCommandPalette?: () => void;
  onRefresh?: () => Promise<void> | void;
  children: React.ReactNode;
}

export function Layout({
  activeTab,
  onChangeTab,
  accounts,
  selectedAccountId,
  onSelectAccount,
  onAccountFileDrop,
  onAddAccount,
  onAccountsReordered,
  dueCount,
  onQuickAdd,
  onOpenCommandPalette,
  onRefresh,
  children,
}: LayoutProps) {
  const { user } = useAuth();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [moreSheetDragY, setMoreSheetDragY] = useState(0);
  const moreDragRef = useRef<{ startY: number; startTime: number } | null>(null);
  const mainScrollRef = useRef<HTMLDivElement>(null);
  const ptrTouchRef = useRef<{ startX: number; startY: number; pulling: boolean } | null>(null);
  const [pullPx, setPullPx] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [collapsedSections, setCollapsedSections] = useState<Record<string, boolean>>({
    closed: true,
  });
  const [dragAccId, setDragAccId] = useState<number | null>(null);
  const [dragOverId, setDragOverId] = useState<number | null>(null);

  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDrawerOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [drawerOpen]);

  const openAccounts = accounts.filter((a) => a.closed === 0);
  const closedAccounts = accounts.filter((a) => a.closed === 1);

  const accountsByType = ACCOUNT_TYPE_GROUPS.map((g) => ({
    ...g,
    items: openAccounts.filter((a) => a.type === g.type),
  })).filter((g) => g.items.length > 0);

  const closedTotal = closedAccounts.reduce((s, a) => s + a.balance, 0);
  const netWorth = accounts.reduce((s, a) => s + a.balance, 0);

  const toggleSection = (key: string) => {
    setCollapsedSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleDropSidebarAccount = async (items: Account[], targetId: number) => {
    setDragOverId(null);
    if (!dragAccId || dragAccId === targetId) return;
    const ids = items.map((a) => a.id);
    const fromIdx = ids.indexOf(dragAccId);
    const toIdx = ids.indexOf(targetId);
    if (fromIdx === -1 || toIdx === -1) return;
    ids.splice(fromIdx, 1);
    ids.splice(toIdx, 0, dragAccId);
    setDragAccId(null);
    await api.post('/api/accounts/reorder', { ordered_ids: ids });
    onAccountsReordered();
  };

  const navigateFromSidebar = (tab: NavTab) => {
    onChangeTab(tab);
    setDrawerOpen(false);
  };

  const selectAccountFromSidebar = (id: number | null) => {
    onSelectAccount(id);
    setDrawerOpen(false);
  };

  const renderSidebarAccountList = (items: Account[]) => (
    <div className="mt-0.5 space-y-0.5">
      {items.map((acc) => {
        const isSelected = activeTab === 'accounts' && selectedAccountId === acc.id;
        return (
          <button
            key={acc.id}
            draggable
            onDragStart={() => setDragAccId(acc.id)}
            onDragOver={(e) => {
              e.preventDefault();
              if (e.dataTransfer.types.includes('Files')) {
                e.dataTransfer.dropEffect = acc.closed ? 'none' : 'copy';
                if (acc.closed) return;
              }
              setDragOverId(acc.id);
            }}
            onDragLeave={() => setDragOverId((id) => (id === acc.id ? null : id))}
            onDrop={(e) => {
              e.preventDefault();
              const file = e.dataTransfer.files[0];
              if (file) {
                setDragOverId(null);
                if (!acc.closed) {
                  setDrawerOpen(false);
                  onAccountFileDrop(acc.id, file);
                }
                return;
              }
              handleDropSidebarAccount(items, acc.id);
            }}
            onDragEnd={() => {
              setDragAccId(null);
              setDragOverId(null);
            }}
            onClick={() => selectAccountFromSidebar(acc.id)}
            aria-current={isSelected ? 'page' : undefined}
            className={`money-sidebar-account w-full flex items-center justify-between gap-2 px-3 py-2 lg:py-1.5 rounded-lg text-[13px] transition cursor-pointer ${
              dragOverId === acc.id ? 'ring-1 ring-money-focus/55' : ''
            } ${
              isSelected
                ? 'bg-money-primary text-white font-semibold shadow-xs'
                : 'text-indigo-100/85 hover:bg-white/10 hover:text-white'
            }`}
          >
            <span className="flex items-center gap-2 min-w-0">
              <AccountLogo
                name={acc.name}
                type={acc.type}
                logoDomain={acc.logo_domain}
                size="xs"
                onDark
              />
              <span className="truncate text-left">{acc.name}</span>
            </span>
            <span
              data-negative={acc.balance < 0 || undefined}
              className={`money-sidebar-amount tabular-nums shrink-0 text-[12px] font-medium ${
                isSelected
                  ? 'text-white'
                  : acc.balance < 0
                    ? 'text-rose-300'
                    : 'text-indigo-100/90'
              }`}
            >
              {formatCurrency(acc.balance)}
            </span>
          </button>
        );
      })}
    </div>
  );

  const renderSidebarInner = (isDrawer: boolean) => (
    <>
      {/* Brand Header */}
      <div className="money-sidebar-brand flex items-center justify-between px-4 py-3.5 border-b border-white/10">
        <button
          onClick={() => navigateFromSidebar('dashboard')}
          className="flex items-center gap-2.5 min-w-0 cursor-pointer text-left"
        >
          <div className="size-8 shrink-0 overflow-hidden rounded-lg">
            <img src="/icon-192.png" alt="" />
          </div>
          <div className="min-w-0">
            <div className="font-bold text-[15px] leading-tight tracking-tight truncate">Money</div>
            <div className="money-sidebar-secondary text-[11px] text-indigo-200/75 truncate">{user?.display_name}</div>
          </div>
        </button>

        {isDrawer ? (
          <button
            onClick={() => setDrawerOpen(false)}
            aria-label="Close menu"
            className="size-11 rounded-lg flex items-center justify-center text-indigo-200 hover:bg-white/10 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        ) : (
          <button
            onClick={() => navigateFromSidebar('settings')}
            title="Settings"
            aria-label="Settings"
            aria-current={activeTab === 'settings' ? 'page' : undefined}
            className={`money-sidebar-icon h-8 w-8 rounded-lg flex items-center justify-center transition cursor-pointer ${
              activeTab === 'settings'
                ? 'bg-money-primary text-white'
                : 'text-indigo-200/80 hover:bg-white/10 hover:text-white'
            }`}
          >
            <Settings className="w-4 h-4" />
          </button>
        )}
      </div>

      <nav className="money-sidebar-nav px-2.5 pt-3 pb-2 space-y-0.5" aria-label={isDrawer ? 'More destinations' : 'Main navigation'}>
        {!isDrawer && onOpenCommandPalette && (
          <button
            type="button"
            onClick={onOpenCommandPalette}
            className="mb-2 flex min-h-9 w-full items-center justify-between gap-2 rounded-lg bg-white/8 hover:bg-white/14 border border-white/10 px-2.5 text-xs font-medium text-indigo-100/85 hover:text-white transition cursor-pointer"
          >
            <span className="flex items-center gap-2">
              <Search className="size-3.5 text-indigo-200/80" />
              <span>Jump or search...</span>
            </span>
            <kbd className="rounded bg-white/12 px-1.5 py-0.5 text-[10px] font-bold text-indigo-100">
              ⌘K
            </kbd>
          </button>
        )}
        {sidebarGroups.map(({ label, items }) => (
          <div key={label} className={isDrawer ? undefined : 'money-sidebar-group'}>
            {!isDrawer && <h2 className="money-sidebar-label">{label}</h2>}
            {items.filter((item) => !isDrawer || item.drawer).map(({ tab, icon: Icon }) => (
              <button
                key={tab}
                type="button"
                onClick={() => navigateFromSidebar(tab)}
                aria-current={activeTab === tab ? 'page' : undefined}
                className={`money-sidebar-link flex min-h-10 w-full items-center gap-2.5 rounded-lg px-3 text-sm font-medium transition cursor-pointer ${activeTab === tab ? 'bg-money-primary text-white' : 'text-indigo-100/90 hover:bg-white/10 hover:text-white'}`}
              >
                <Icon className="size-[17px] shrink-0" />
                <span className="flex-1 text-left">{tabTitles[tab]}</span>
                {tab === 'scheduled' && dueCount > 0 && (
                  <span className="money-sidebar-due rounded-full bg-money-danger px-1.5 py-0.5 text-[10px] font-bold text-white">
                    {dueCount}<span className="sr-only"> due</span>
                  </span>
                )}
              </button>
            ))}
          </div>
        ))}
        {isDrawer && (
          <button
            onClick={() => navigateFromSidebar('settings')}
            aria-current={activeTab === 'settings' ? 'page' : undefined}
            className={`flex min-h-11 w-full items-center gap-2.5 rounded-lg px-3 text-sm font-medium transition cursor-pointer ${activeTab === 'settings' ? 'bg-money-primary text-white' : 'text-indigo-100/90 hover:bg-white/10'}`}
          >
            <Settings className="size-[17px]" />
            Settings
          </button>
        )}
      </nav>

      {/* Live Accounts Rail Grouped by Type */}
      <div className="money-sidebar-accounts min-h-0 flex-1 overflow-y-auto px-2.5 py-2 space-y-3 border-t border-white/10">
        {!isDrawer && (
          <div className="money-sidebar-accounts-header">
            <button type="button" onClick={() => selectAccountFromSidebar(null)} aria-current={activeTab === 'accounts' && selectedAccountId === null ? 'page' : undefined} className="money-sidebar-accounts-title">
              Accounts <ChevronRight className="size-3.5" />
            </button>
            <button type="button" aria-label="Add Account" title="Add Account" onClick={onAddAccount} className="money-sidebar-add-account">
              <Plus className="size-4" />
            </button>
          </div>
        )}
        {accountsByType.length === 0 ? (
          <div className="money-sidebar-secondary px-3 py-2 text-xs text-indigo-300/70">No accounts yet</div>
        ) : (
          accountsByType.map((section) => {
            const isOpen = !(collapsedSections[section.type] ?? false);
            const sectionTotal = section.items.reduce((s, a) => s + a.balance, 0);
            return (
              <div key={section.type}>
                <button
                  onClick={() => toggleSection(section.type)}
                  aria-expanded={isOpen}
                  className="money-sidebar-section w-full flex items-center justify-between px-2 py-1 text-[11px] font-bold uppercase tracking-wider text-indigo-200/75 hover:text-white cursor-pointer"
                >
                  <span className="flex items-center gap-1">
                    {isOpen ? (
                      <ChevronDown className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronRight className="w-3.5 h-3.5" />
                    )}
                    {section.label}
                  </span>
                  <span
                    data-negative={sectionTotal < 0 || undefined}
                    className={`money-sidebar-amount tabular-nums ${sectionTotal < 0 ? 'text-rose-300' : 'text-indigo-100/90'}`}
                  >
                    {formatCurrency(sectionTotal)}
                  </span>
                </button>
                {isOpen && renderSidebarAccountList(section.items)}
              </div>
            );
          })
        )}

        {/* CLOSED ACCOUNTS */}
        {closedAccounts.length > 0 && (
          <div>
            <button
              onClick={() => toggleSection('closed')}
              aria-expanded={!(collapsedSections.closed ?? true)}
              className="money-sidebar-section w-full flex items-center justify-between px-2 py-1 text-[11px] font-bold uppercase tracking-wider text-indigo-300/60 hover:text-white cursor-pointer"
            >
              <span className="flex items-center gap-1">
                {!(collapsedSections.closed ?? true) ? (
                  <ChevronDown className="w-3.5 h-3.5" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5" />
                )}
                Closed
              </span>
              <span className="money-sidebar-amount tabular-nums text-indigo-300/70" data-negative={closedTotal < 0 || undefined}>{formatCurrency(closedTotal)}</span>
            </button>
            {!(collapsedSections.closed ?? true) && renderSidebarAccountList(closedAccounts)}
          </div>
        )}

        {isDrawer && (
          <div className="pt-1 flex items-center gap-1.5 px-1">
            <button
              onClick={() => {
                setDrawerOpen(false);
                onAddAccount();
              }}
              className="flex-1 flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/16 text-xs font-semibold text-indigo-50 transition cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Account
            </button>
            <button
              onClick={() => selectAccountFromSidebar(null)}
              title="Accounts Overview"
              className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                activeTab === 'accounts' && selectedAccountId === null
                  ? 'bg-money-primary text-white'
                  : 'bg-white/10 hover:bg-white/16 text-indigo-100'
              }`}
            >
              <Landmark className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Footer: Net Worth + Quick Add */}
      <div className="money-sidebar-footer p-3 border-t border-white/10 space-y-2.5 bg-money-navy-deep/75 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <div className="flex items-center justify-between px-1 text-xs">
          <span className="money-sidebar-secondary text-indigo-200/75 font-medium">Net Worth</span>
          <span
            data-negative={netWorth < 0 || undefined}
            className={`money-sidebar-total font-bold tabular-nums ${
              netWorth < 0 ? 'text-rose-300' : 'text-emerald-300'
            }`}
          >
            {formatCurrency(netWorth)}
          </span>
        </div>
        {!isDrawer && (
          <button
            onClick={() => {
              setDrawerOpen(false);
              onQuickAdd();
            }}
            className="money-sidebar-quick-add w-full py-2 px-3 rounded-lg bg-money-primary hover:bg-money-primary-hover active:scale-[0.99] text-white text-xs font-semibold flex items-center justify-between shadow-sm transition cursor-pointer"
          >
            <span className="flex items-center gap-1.5">
              <Plus className="w-4 h-4" />
              Add Transaction
            </span>
            <kbd className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-white/15 text-indigo-100">N</kbd>
          </button>
        )}
      </div>
    </>
  );

  return (
    <div className="money-chrome fixed inset-0 flex h-dvh w-full flex-col overflow-hidden safe-top-pad safe-sides-pad">
      <div className="flex flex-1 min-h-0 w-full flex-col overflow-hidden bg-money-canvas text-money-ink lg:flex-row">
        <header className="money-chrome relative z-20 flex h-14 shrink-0 items-center justify-between border-b border-white/10 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] px-4 sm:px-5 md:px-6 text-white lg:hidden">
          <div className="flex min-w-0 items-center gap-2.5">
            <img src="/icon-192.png" alt="" className="size-7 shrink-0 rounded-lg ring-1 ring-white/15 shadow-xs" />
            <span className="truncate text-lg font-bold tracking-tight text-white">{tabTitles[activeTab]}</span>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {onOpenCommandPalette && (
              <button
                type="button"
                onClick={onOpenCommandPalette}
                aria-label="Search and commands"
                title="Command Palette (⌘K)"
                className="grid size-10 place-items-center rounded-xl text-slate-200 hover:bg-white/10 hover:text-white transition cursor-pointer"
              >
                <Search className="size-4.5" />
              </button>
            )}
            <button
              type="button"
              onClick={() => onChangeTab('review')}
              aria-current={activeTab === 'review' ? 'page' : undefined}
              className="hidden min-[700px]:flex min-h-10 items-center gap-1.5 rounded-xl px-2.5 text-xs font-semibold text-slate-200 hover:bg-white/10 hover:text-white aria-[current=page]:bg-white/16 aria-[current=page]:text-white transition cursor-pointer"
            >
              <ListChecks className="size-4" />
              <span>Review</span>
            </button>
            <button
              type="button"
              onClick={() => onChangeTab('scheduled')}
              aria-label={dueCount > 0 ? `Scheduled, ${dueCount} due` : 'Scheduled'}
              aria-current={activeTab === 'scheduled' ? 'page' : undefined}
              className="relative flex min-h-10 min-w-10 items-center justify-center gap-1.5 rounded-xl px-2.5 text-xs font-semibold text-slate-200 hover:bg-white/10 hover:text-white aria-[current=page]:bg-white/16 aria-[current=page]:text-white transition cursor-pointer"
            >
              <CalendarClock className="size-5 min-[700px]:size-4" />
              <span className="hidden min-[700px]:inline">Scheduled</span>
              {dueCount > 0 && (
                <span aria-hidden="true" className="max-[699px]:absolute max-[699px]:right-0.5 max-[699px]:top-1 rounded-full bg-money-danger px-1.5 text-[10px] font-bold leading-4 text-white max-[699px]:ring-2 max-[699px]:ring-money-navy">
                  {dueCount}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => onChangeTab('reports')}
              aria-current={activeTab === 'reports' ? 'page' : undefined}
              className="hidden min-[700px]:flex min-h-10 items-center gap-1.5 rounded-xl px-2.5 text-xs font-semibold text-slate-200 hover:bg-white/10 hover:text-white aria-[current=page]:bg-white/16 aria-[current=page]:text-white transition cursor-pointer"
            >
              <PieChart className="size-4" />
              <span>Reflect</span>
            </button>
            <span aria-hidden="true" className="hidden min-[700px]:block mx-1 h-5 w-px bg-white/15" />
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-expanded={drawerOpen}
              aria-controls={drawerOpen ? 'mobile-more' : undefined}
              className="flex min-h-10 items-center gap-1 rounded-xl px-2.5 text-xs font-semibold text-slate-200 hover:bg-white/10 hover:text-white transition cursor-pointer"
            >
              <Ellipsis className="size-5" />
              More
            </button>
          </div>
        </header>

        {/* iPhone Thumb-Reachable Bottom Sheet (< sm) & iPad Left Slide-Over Drawer (sm..lg) */}
        {drawerOpen && (
          <>
            {/* iPhone Bottom Action Sheet (< 640px) */}
            <div
              className="money-backdrop-in sm:hidden fixed inset-0 z-40 flex items-end bg-black/50 backdrop-blur-[2px]"
              onClick={() => {
                setMoreSheetDragY(0);
                setDrawerOpen(false);
              }}
            >
              <section
                role="dialog"
                aria-modal="true"
                aria-label="More destinations and accounts"
                onClick={(e) => e.stopPropagation()}
                style={
                  moreSheetDragY > 0
                    ? { transform: `translateY(${moreSheetDragY}px)`, transition: 'none' }
                    : undefined
                }
                className="money-modal-in w-full max-h-[86dvh] rounded-t-3xl bg-money-navy text-white border-t border-white/15 shadow-2xl flex flex-col overflow-hidden pb-[max(0.75rem,env(safe-area-inset-bottom))]"
              >
                <div
                  onTouchStart={(e) => {
                    const t = e.touches[0];
                    if (!t) return;
                    moreDragRef.current = { startY: t.clientY, startTime: Date.now() };
                  }}
                  onTouchMove={(e) => {
                    const st = moreDragRef.current;
                    const t = e.touches[0];
                    if (!st || !t) return;
                    const dy = t.clientY - st.startY;
                    if (dy > 0) setMoreSheetDragY(dy);
                  }}
                  onTouchEnd={() => {
                    const st = moreDragRef.current;
                    moreDragRef.current = null;
                    const dt = st ? Math.max(1, Date.now() - st.startTime) : 200;
                    const vel = moreSheetDragY / dt;
                    if (moreSheetDragY > 84 || (moreSheetDragY > 34 && vel > 0.45)) {
                      setMoreSheetDragY(0);
                      setDrawerOpen(false);
                    } else {
                      setMoreSheetDragY(0);
                    }
                  }}
                  className="shrink-0 px-4 pt-2.5 pb-3 border-b border-white/10 select-none"
                >
                  <div aria-hidden="true" className="mb-2.5 flex justify-center">
                    <span className="h-1 w-10 rounded-full bg-white/25" />
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <img src="/icon-192.png" alt="" className="size-8 rounded-xl ring-1 ring-white/15" />
                      <div className="min-w-0">
                        <div className="text-sm font-extrabold leading-tight truncate">Money</div>
                        <div className="text-[11px] text-indigo-200/75 truncate">
                          {user?.display_name} · Net Worth{' '}
                          <span className={`font-bold tabular-nums ${netWorth < 0 ? 'text-rose-300' : 'text-emerald-300'}`}>
                            {formatCurrency(netWorth)}
                          </span>
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setDrawerOpen(false)}
                      aria-label="Close menu"
                      className="grid size-9 place-items-center rounded-xl bg-white/10 text-indigo-100 active:scale-95 transition cursor-pointer"
                    >
                      <X className="size-4" />
                    </button>
                  </div>
                </div>

                <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3.5 py-3 space-y-3.5">
                  {/* Thumb-Reachable 2x3 Quick Destination Grid */}
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        { tab: 'review' as NavTab, label: 'Review', icon: ListChecks, badge: 0 },
                        { tab: 'reports' as NavTab, label: 'Reflect', icon: PieChart, badge: 0 },
                        { tab: 'scheduled' as NavTab, label: 'Scheduled', icon: CalendarClock, badge: dueCount },
                        { tab: 'payees' as NavTab, label: 'Payees', icon: Store, badge: 0 },
                        { tab: 'settings' as NavTab, label: 'Settings', icon: Settings, badge: 0 },
                      ] as const
                    ).map(({ tab, label, icon: Icon, badge }) => {
                      const active = activeTab === tab;
                      return (
                        <button
                          key={tab}
                          type="button"
                          onClick={() => navigateFromSidebar(tab)}
                          className={`relative flex flex-col items-center justify-center gap-1.5 py-3 px-2 rounded-2xl border text-xs font-bold active:scale-96 transition cursor-pointer ${
                            active
                              ? 'bg-money-primary border-white/20 text-white shadow-md'
                              : 'bg-white/7 border-white/10 text-indigo-50 hover:bg-white/12'
                          }`}
                        >
                          <Icon className="size-5 text-indigo-100" />
                          <span>{label}</span>
                          {badge > 0 && (
                            <span className="absolute top-1.5 right-1.5 px-1.5 py-0.2 rounded-full bg-money-danger text-[10px] font-bold text-white">
                              {badge}
                            </span>
                          )}
                        </button>
                      );
                    })}
                    {onOpenCommandPalette && (
                      <button
                        type="button"
                        onClick={() => {
                          setDrawerOpen(false);
                          onOpenCommandPalette();
                        }}
                        className="flex flex-col items-center justify-center gap-1.5 py-3 px-2 rounded-2xl border border-white/10 bg-white/7 text-xs font-bold text-indigo-50 active:scale-96 transition cursor-pointer"
                      >
                        <Search className="size-5 text-indigo-100" />
                        <span>Search</span>
                      </button>
                    )}
                  </div>

                  {/* Quick Accounts Section */}
                  <div className="rounded-2xl bg-white/5 border border-white/10 p-2.5 space-y-2">
                    <div className="flex items-center justify-between px-1.5">
                      <button
                        type="button"
                        onClick={() => selectAccountFromSidebar(null)}
                        className="text-[11px] font-bold uppercase tracking-wider text-indigo-200/80 flex items-center gap-1 cursor-pointer"
                      >
                        <span>Accounts</span>
                        <ChevronRight className="size-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setDrawerOpen(false);
                          onAddAccount();
                        }}
                        className="px-2.5 py-1 rounded-lg bg-white/10 text-[11px] font-bold text-white inline-flex items-center gap-1 active:scale-95 cursor-pointer"
                      >
                        <Plus className="size-3" /> Add Account
                      </button>
                    </div>

                    {openAccounts.length === 0 ? (
                      <div className="px-2 py-2 text-xs text-indigo-200/70">No open accounts yet.</div>
                    ) : (
                      <div className="divide-y divide-white/8">
                        {openAccounts.map((acc) => {
                          const isSelected = activeTab === 'accounts' && selectedAccountId === acc.id;
                          return (
                            <button
                              key={acc.id}
                              type="button"
                              onClick={() => selectAccountFromSidebar(acc.id)}
                              className={`w-full flex items-center justify-between gap-2 px-2.5 py-2.5 first:rounded-t-xl last:rounded-b-xl text-sm transition cursor-pointer ${
                                isSelected ? 'bg-money-primary text-white font-bold' : 'text-indigo-50 active:bg-white/10'
                              }`}
                            >
                              <span className="flex items-center gap-2.5 min-w-0">
                                <AccountLogo
                                  name={acc.name}
                                  type={acc.type}
                                  logoDomain={acc.logo_domain}
                                  size="xs"
                                  onDark
                                />
                                <span className="truncate font-semibold">{acc.name}</span>
                              </span>
                              <span
                                className={`tabular-nums text-xs font-bold shrink-0 ${
                                  isSelected
                                    ? 'text-white'
                                    : acc.balance < 0
                                      ? 'text-rose-300'
                                      : 'text-indigo-100'
                                }`}
                              >
                                {formatCurrency(acc.balance)}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              </section>
            </div>

            {/* iPad Portrait Left Slide-Over Drawer (640px..1023px) */}
            <div
              className="money-backdrop-in workspace-drawer hidden sm:flex fixed inset-0 z-40 bg-black/45 backdrop-blur-[2px]"
              onClick={() => setDrawerOpen(false)}
            >
              <aside
                id="mobile-more"
                aria-label="More navigation and accounts"
                onClick={(e) => e.stopPropagation()}
                className="money-drawer-sheet w-[288px] max-w-[82vw] h-full flex flex-col bg-money-navy text-white shadow-2xl border-r border-white/10 select-none safe-top-pad"
              >
                {renderSidebarInner(true)}
              </aside>
            </div>
          </>
        )}

        <nav aria-label="Workspace navigation" className="workspace-rail w-[76px] shrink-0 flex-col items-center gap-1 overflow-y-auto border-r border-white/10 bg-money-navy py-2 text-indigo-100">
          <img src="/icon-192.png" alt="Money" className="mb-1 size-9 rounded-lg" />
          {onOpenCommandPalette && (
            <button
              type="button"
              onClick={onOpenCommandPalette}
              aria-label="Command Palette"
              title="Search & Commands (⌘K)"
              className="grid min-h-11 w-16 place-content-center justify-items-center gap-0.5 rounded-xl text-[10px] font-semibold hover:bg-white/10 cursor-pointer"
            >
              <Search className="size-4.5" />
              Search
            </button>
          )}
          {railTabs.map(({ tab, icon: Icon }) => (
            <button
              key={tab}
              type="button"
              onClick={() => tab === 'accounts' ? onSelectAccount(null) : onChangeTab(tab)}
              aria-current={activeTab === tab ? 'page' : undefined}
              className="relative grid min-h-12 w-16 place-content-center justify-items-center gap-0.5 rounded-xl text-[10px] font-semibold hover:bg-white/10 aria-[current=page]:bg-money-primary aria-[current=page]:text-white cursor-pointer"
            >
              <Icon className="size-5" />
              {tabTitles[tab]}
              {tab === 'scheduled' && dueCount > 0 && (
                <span aria-label={`${dueCount} due`} className="absolute right-1 top-0.5 rounded-full bg-money-danger px-1 text-[10px]">
                  {dueCount}
                </span>
              )}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            aria-expanded={drawerOpen}
            className="grid min-h-12 w-16 place-content-center justify-items-center gap-0.5 rounded-xl text-[10px] font-semibold hover:bg-white/10 cursor-pointer"
          >
            <Ellipsis className="size-5" />
            More
          </button>
          <button
            type="button"
            onClick={onQuickAdd}
            aria-label="Add Transaction"
            className="mt-auto grid size-11 shrink-0 place-items-center rounded-xl bg-linear-to-b from-[#3b72c8] to-[#28539a] text-white shadow-md shadow-black/25 ring-1 ring-inset ring-white/20 hover:from-[#437bd3] hover:to-[#2d5ca8] active:scale-95 transition cursor-pointer"
          >
            <Plus className="size-6" />
          </button>
        </nav>

        {/* Permanent Desktop & iPad Landscape YNAB Navy Sidebar (lg+) */}
        <aside className="workspace-sidebar w-[248px] flex-col 2xl:w-[268px] bg-money-navy text-white shrink-0 select-none border-r border-white/10">
          {renderSidebarInner(false)}
        </aside>

        <main className="money-workspace relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          {(pullPx > 0 || refreshing) && (
            <div
              aria-live="polite"
              style={{
                transform: `translate(-50%, ${refreshing ? 12 : Math.min(44, pullPx * 0.7)}px)`,
              }}
              className="pointer-events-none absolute left-1/2 top-0 z-30 -translate-x-1/2 rounded-full bg-money-elevated border border-money-line px-3 py-1.5 shadow-lg flex items-center gap-1.5 text-xs font-bold text-money-ink transition-transform duration-150"
            >
              <RefreshCw
                className={`size-3.5 text-money-accent ${
                  refreshing ? 'animate-spin' : pullPx >= 50 ? 'rotate-180 transition-transform' : ''
                }`}
              />
              <span>
                {refreshing
                  ? 'Refreshing…'
                  : pullPx >= 50
                    ? 'Release to refresh'
                    : 'Pull to refresh'}
              </span>
            </div>
          )}
          <div
            ref={mainScrollRef}
            onTouchStart={(e) => {
              if (!onRefresh || refreshing || window.innerWidth >= 768) return;
              const scroller = mainScrollRef.current;
              if (!scroller || scroller.scrollTop > 0) return;
              const t = e.touches[0];
              if (!t) return;
              ptrTouchRef.current = { startX: t.clientX, startY: t.clientY, pulling: false };
            }}
            onTouchMove={(e) => {
              const st = ptrTouchRef.current;
              const scroller = mainScrollRef.current;
              const t = e.touches[0];
              if (!st || !scroller || !t || refreshing) return;
              if (scroller.scrollTop > 0) {
                ptrTouchRef.current = null;
                if (pullPx > 0) setPullPx(0);
                return;
              }
              const dx = t.clientX - st.startX;
              const dy = t.clientY - st.startY;
              if (dy > 16 && Math.abs(dy) > Math.abs(dx) * 1.4) {
                st.pulling = true;
                setPullPx(Math.min(76, Math.round((dy - 16) * 0.42)));
              } else if (st.pulling && dy <= 0) {
                setPullPx(0);
              }
            }}
            onTouchEnd={async () => {
              const st = ptrTouchRef.current;
              ptrTouchRef.current = null;
              if (!st || !st.pulling) {
                if (pullPx > 0) setPullPx(0);
                return;
              }
              if (pullPx >= 50 && onRefresh) {
                setRefreshing(true);
                setPullPx(0);
                try {
                  await onRefresh();
                } finally {
                  setTimeout(() => setRefreshing(false), 320);
                }
              } else {
                setPullPx(0);
              }
            }}
            onTouchCancel={() => {
              ptrTouchRef.current = null;
              setPullPx(0);
            }}
            className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain"
          >
            {children}
          </div>
        </main>

        <nav aria-label="Primary navigation" className="money-chrome z-20 shrink-0 border-t border-white/12 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] px-2 sm:px-5 pt-1.5 sm:pt-2 pb-[max(0.35rem,env(safe-area-inset-bottom))] lg:hidden">
          <div className="mx-auto grid max-w-xl sm:max-w-2xl grid-cols-5 items-center">
            {primaryTabs.map(({ tab, icon: Icon }, index) => (
              <React.Fragment key={tab}>
                {index === 2 && (
                  <button
                    onClick={onQuickAdd}
                    aria-label="Add Transaction"
                    className="grid size-11 place-items-center justify-self-center rounded-[15px] bg-linear-to-b from-[#3d74cc] to-[#265094] text-white shadow-lg shadow-black/35 ring-1 ring-inset ring-white/25 transition hover:from-[#467ed6] hover:to-[#2b5aa6] active:scale-95 cursor-pointer"
                  >
                    <Plus className="size-6 stroke-[2.5]" />
                  </button>
                )}
                <button
                  onClick={() => tab === 'accounts' ? onSelectAccount(null) : onChangeTab(tab)}
                  aria-current={activeTab === tab ? 'page' : undefined}
                  className="group flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-xl text-[11px] font-semibold text-slate-300/80 transition hover:text-white aria-[current=page]:text-white cursor-pointer"
                >
                  <span className="grid h-7 w-12 place-items-center rounded-full transition group-aria-[current=page]:bg-white/16 group-aria-[current=page]:text-white">
                    <Icon className="size-[19px]" />
                  </span>
                  {tabTitles[tab]}
                </button>
              </React.Fragment>
            ))}
          </div>
        </nav>
      </div>
    </div>
  );
}
