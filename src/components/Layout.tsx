import React, { useEffect, useState } from 'react';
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
  Layers,
  Store,
  CalendarClock,
  PanelLeft,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { api } from '../lib/api';
import { ACCOUNT_TYPE_GROUPS, formatCurrency } from '../lib/format';
import type { Account } from '../lib/types';

export type NavTab =
  | 'dashboard'
  | 'budget'
  | 'accounts'
  | 'transactions'
  | 'scheduled'
  | 'payees'
  | 'reports'
  | 'settings';

interface LayoutProps {
  activeTab: NavTab;
  onChangeTab: (tab: NavTab) => void;
  accounts: Account[];
  selectedAccountId: number | null;
  onSelectAccount: (accountId: number | null) => void;
  onAddAccount: () => void;
  onAccountsReordered: () => void;
  dueCount: number;
  onQuickAdd: () => void;
  children: React.ReactNode;
}

export function Layout({
  activeTab,
  onChangeTab,
  accounts,
  selectedAccountId,
  onSelectAccount,
  onAddAccount,
  onAccountsReordered,
  dueCount,
  onQuickAdd,
  children,
}: LayoutProps) {
  const { user } = useAuth();
  const [drawerOpen, setDrawerOpen] = useState(false);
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
              setDragOverId(acc.id);
            }}
            onDragLeave={() => setDragOverId((id) => (id === acc.id ? null : id))}
            onDrop={(e) => {
              e.preventDefault();
              handleDropSidebarAccount(items, acc.id);
            }}
            onDragEnd={() => {
              setDragAccId(null);
              setDragOverId(null);
            }}
            onClick={() => selectAccountFromSidebar(acc.id)}
            className={`w-full flex items-center justify-between gap-2 px-3 py-2 lg:py-1.5 rounded-lg text-[13px] transition cursor-pointer ${
              dragOverId === acc.id ? 'ring-1 ring-indigo-300' : ''
            } ${
              isSelected
                ? 'bg-[#4E60FF] text-white font-semibold shadow-xs'
                : 'text-indigo-100/85 hover:bg-white/10 hover:text-white'
            }`}
          >
            <span className="truncate text-left">{acc.name}</span>
            <span
              className={`tabular-nums shrink-0 text-[12px] font-medium ${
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
      <div className="flex items-center justify-between px-4 py-3.5 border-b border-white/10">
        <button
          onClick={() => navigateFromSidebar('dashboard')}
          className="flex items-center gap-2.5 min-w-0 cursor-pointer text-left"
        >
          <div className="h-8 w-8 rounded-lg bg-[#4E60FF] text-white flex items-center justify-center font-extrabold text-base shadow-sm shrink-0">
            $
          </div>
          <div className="min-w-0">
            <div className="font-bold text-[15px] leading-tight tracking-tight truncate">Money</div>
            <div className="text-[11px] text-indigo-200/75 truncate">{user?.display_name}</div>
          </div>
        </button>

        {isDrawer ? (
          <button
            onClick={() => setDrawerOpen(false)}
            aria-label="Close sidebar"
            className="h-8 w-8 rounded-lg flex items-center justify-center text-indigo-200 hover:bg-white/10 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        ) : (
          <button
            onClick={() => navigateFromSidebar('settings')}
            title="Settings"
            className={`h-8 w-8 rounded-lg flex items-center justify-center transition cursor-pointer ${
              activeTab === 'settings'
                ? 'bg-[#4E60FF] text-white'
                : 'text-indigo-200/80 hover:bg-white/10 hover:text-white'
            }`}
          >
            <Settings className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Core Navigation */}
      <nav className="px-2.5 pt-3 pb-2 space-y-0.5">
        <button
          onClick={() => navigateFromSidebar('dashboard')}
          className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-[14px] font-medium transition cursor-pointer ${
            activeTab === 'dashboard'
              ? 'bg-[#4E60FF] text-white font-semibold shadow-xs'
              : 'text-indigo-100/90 hover:bg-white/10 hover:text-white'
          }`}
        >
          <LayoutDashboard className="w-[17px] h-[17px] shrink-0" />
          <span>Dashboard</span>
        </button>

        <button
          onClick={() => navigateFromSidebar('budget')}
          className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-[14px] font-medium transition cursor-pointer ${
            activeTab === 'budget'
              ? 'bg-[#4E60FF] text-white font-semibold shadow-xs'
              : 'text-indigo-100/90 hover:bg-white/10 hover:text-white'
          }`}
        >
          <Wallet className="w-[17px] h-[17px] shrink-0" />
          <span>Budget</span>
        </button>

        <button
          onClick={() => navigateFromSidebar('reports')}
          className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-[14px] font-medium transition cursor-pointer ${
            activeTab === 'reports'
              ? 'bg-[#4E60FF] text-white font-semibold shadow-xs'
              : 'text-indigo-100/90 hover:bg-white/10 hover:text-white'
          }`}
        >
          <PieChart className="w-[17px] h-[17px] shrink-0" />
          <span>Reflect</span>
        </button>

        <button
          onClick={() => navigateFromSidebar('transactions')}
          className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-[14px] font-medium transition cursor-pointer ${
            activeTab === 'transactions'
              ? 'bg-[#4E60FF] text-white font-semibold shadow-xs'
              : 'text-indigo-100/90 hover:bg-white/10 hover:text-white'
          }`}
        >
          <span className="flex items-center gap-2.5">
            <Layers className="w-[17px] h-[17px] shrink-0" />
            <span>All Accounts</span>
          </span>
        </button>

        <button
          onClick={() => navigateFromSidebar('scheduled')}
          className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-[14px] font-medium transition cursor-pointer ${
            activeTab === 'scheduled'
              ? 'bg-[#4E60FF] text-white font-semibold shadow-xs'
              : 'text-indigo-100/90 hover:bg-white/10 hover:text-white'
          }`}
        >
          <span className="flex items-center gap-2.5">
            <CalendarClock className="w-[17px] h-[17px] shrink-0" />
            <span>Scheduled</span>
          </span>
          {dueCount > 0 && (
            <span className="px-1.5 py-0.5 text-[10px] font-bold rounded-full bg-rose-500 text-white leading-none">
              {dueCount}
            </span>
          )}
        </button>

        <button
          onClick={() => navigateFromSidebar('payees')}
          className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-[14px] font-medium transition cursor-pointer ${
            activeTab === 'payees'
              ? 'bg-[#4E60FF] text-white font-semibold shadow-xs'
              : 'text-indigo-100/90 hover:bg-white/10 hover:text-white'
          }`}
        >
          <Store className="w-[17px] h-[17px] shrink-0" />
          <span>Payees</span>
        </button>
      </nav>

      {/* Live Accounts Rail Grouped by Type */}
      <div className="flex-1 overflow-y-auto px-2.5 py-2 space-y-3 border-t border-white/10">
        {accountsByType.length === 0 ? (
          <div className="px-3 py-2 text-xs text-indigo-300/70">No accounts yet</div>
        ) : (
          accountsByType.map((section) => {
            const isOpen = !(collapsedSections[section.type] ?? false);
            const sectionTotal = section.items.reduce((s, a) => s + a.balance, 0);
            return (
              <div key={section.type}>
                <button
                  onClick={() => toggleSection(section.type)}
                  className="w-full flex items-center justify-between px-2 py-1 text-[11px] font-bold uppercase tracking-wider text-indigo-200/75 hover:text-white cursor-pointer"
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
                    className={`tabular-nums ${sectionTotal < 0 ? 'text-rose-300' : 'text-indigo-100/90'}`}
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
              className="w-full flex items-center justify-between px-2 py-1 text-[11px] font-bold uppercase tracking-wider text-indigo-300/60 hover:text-white cursor-pointer"
            >
              <span className="flex items-center gap-1">
                {!(collapsedSections.closed ?? true) ? (
                  <ChevronDown className="w-3.5 h-3.5" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5" />
                )}
                Closed
              </span>
              <span className="tabular-nums text-indigo-300/70">{formatCurrency(closedTotal)}</span>
            </button>
            {!(collapsedSections.closed ?? true) && renderSidebarAccountList(closedAccounts)}
          </div>
        )}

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
                ? 'bg-[#4E60FF] text-white'
                : 'bg-white/10 hover:bg-white/16 text-indigo-100'
            }`}
          >
            <Landmark className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Footer: Net Worth + Quick Add */}
      <div className="p-3 border-t border-white/10 space-y-2.5 bg-[#172042]/70 dark:bg-[#0E1428]/80 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <div className="flex items-center justify-between px-1 text-xs">
          <span className="text-indigo-200/75 font-medium">Net Worth</span>
          <span
            className={`font-bold tabular-nums ${
              netWorth < 0 ? 'text-rose-300' : 'text-emerald-300'
            }`}
          >
            {formatCurrency(netWorth)}
          </span>
        </div>
        <button
          onClick={() => {
            setDrawerOpen(false);
            onQuickAdd();
          }}
          className="w-full py-2 px-3 rounded-lg bg-[#4E60FF] hover:bg-[#3F51EB] active:scale-[0.99] text-white text-xs font-semibold flex items-center justify-between shadow-sm transition cursor-pointer"
        >
          <span className="flex items-center gap-1.5">
            <Plus className="w-4 h-4" />
            Add Transaction
          </span>
          <kbd className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-white/15 text-indigo-100">N</kbd>
        </button>
      </div>
    </>
  );

  return (
    /* Outer navy safe-area frame prevents iPad/iPhone status bar & window chrome from clipping or blurring content */
    <div className="flex flex-col h-[100dvh] w-full overflow-hidden bg-[#1E2952] dark:bg-[#131A33] safe-top-pad safe-sides-pad">
      <div className="flex flex-col lg:flex-row flex-1 min-h-0 w-full overflow-hidden bg-white dark:bg-[#0F1219] text-slate-900 dark:text-slate-100">
        {/* Compact & iPad Portrait YNAB Navy Top Bar (< lg) */}
        <header className="lg:hidden h-12 shrink-0 bg-[#1E2952] dark:bg-[#131A33] text-white px-3 sm:px-4 flex items-center justify-between border-b border-white/10 z-20">
          <div className="flex items-center gap-2">
            <button
              onClick={() => setDrawerOpen(true)}
              aria-label="Open Accounts Sidebar"
              title="Accounts & Navigation"
              className="h-8 w-8 rounded-lg flex items-center justify-center text-indigo-200 hover:bg-white/10 hover:text-white transition cursor-pointer"
            >
              <PanelLeft className="w-[18px] h-[18px]" />
            </button>
            <button
              onClick={() => onChangeTab('dashboard')}
              className="flex items-center gap-2 cursor-pointer"
            >
              <div className="h-7 w-7 rounded-lg bg-[#4E60FF] text-white flex items-center justify-center font-extrabold text-sm shadow-xs">
                $
              </div>
              <span className="font-bold text-[15px] tracking-tight">Money</span>
            </button>
          </div>

          <div className="flex items-center gap-1 sm:gap-1.5">
            <span className="hidden sm:inline text-xs text-indigo-200/80 mr-2 tabular-nums">
              Net Worth:{' '}
              <strong className={netWorth < 0 ? 'text-rose-300' : 'text-emerald-300'}>
                {formatCurrency(netWorth)}
              </strong>
            </span>
            <button
              onClick={() => onChangeTab('scheduled')}
              aria-label="Scheduled"
              title="Scheduled Bills & Paychecks"
              className={`relative h-8 px-2 rounded-lg flex items-center gap-1.5 text-xs font-semibold transition cursor-pointer ${
                activeTab === 'scheduled'
                  ? 'bg-[#4E60FF] text-white'
                  : 'text-indigo-200 hover:bg-white/10 hover:text-white'
              }`}
            >
              <CalendarClock className="w-4 h-4" />
              <span className="hidden sm:inline">Scheduled</span>
              {dueCount > 0 && (
                <span className="px-1 min-w-[15px] h-[15px] rounded-full bg-rose-500 text-white text-[9px] font-bold flex items-center justify-center leading-none">
                  {dueCount}
                </span>
              )}
            </button>
            <button
              onClick={() => onChangeTab('reports')}
              aria-label="Reflect"
              title="Reflect Reports"
              className={`h-8 px-2 rounded-lg flex items-center gap-1.5 text-xs font-semibold transition cursor-pointer ${
                activeTab === 'reports'
                  ? 'bg-[#4E60FF] text-white'
                  : 'text-indigo-200 hover:bg-white/10 hover:text-white'
              }`}
            >
              <PieChart className="w-4 h-4" />
              <span className="hidden sm:inline">Reflect</span>
            </button>
            <button
              onClick={() => onChangeTab('payees')}
              aria-label="Payees"
              title="Manage Payees"
              className={`h-8 px-2 rounded-lg flex items-center gap-1.5 text-xs font-semibold transition cursor-pointer ${
                activeTab === 'payees'
                  ? 'bg-[#4E60FF] text-white'
                  : 'text-indigo-200 hover:bg-white/10 hover:text-white'
              }`}
            >
              <Store className="w-4 h-4" />
              <span className="hidden sm:inline">Payees</span>
            </button>
            <button
              onClick={() => onChangeTab('settings')}
              aria-label="Settings"
              title="Settings"
              className={`h-8 w-8 rounded-lg flex items-center justify-center transition cursor-pointer ${
                activeTab === 'settings'
                  ? 'bg-[#4E60FF] text-white'
                  : 'text-indigo-200 hover:bg-white/10 hover:text-white'
              }`}
            >
              <Settings className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Slide-Over Navy Accounts Sidebar Drawer for iPad Portrait & iPhone (< lg) */}
        {drawerOpen && (
          <div
            className="lg:hidden fixed inset-0 z-40 flex bg-black/45 backdrop-blur-[2px]"
            onClick={() => setDrawerOpen(false)}
          >
            <aside
              onClick={(e) => e.stopPropagation()}
              className="w-[280px] max-w-[82vw] h-full flex flex-col bg-[#1E2952] dark:bg-[#131A33] text-white shadow-2xl select-none safe-top-pad"
            >
              {renderSidebarInner(true)}
            </aside>
          </div>
        )}

        {/* Permanent Desktop & iPad Landscape YNAB Navy Sidebar (lg+) */}
        <aside className="hidden lg:flex lg:w-[258px] xl:w-[268px] lg:flex-col bg-[#1E2952] dark:bg-[#131A33] text-white shrink-0 select-none border-r border-[#161F42] dark:border-slate-800/80">
          {renderSidebarInner(false)}
        </aside>

        {/* Main Workspace */}
        <main className="relative flex-1 flex flex-col min-w-0 min-h-0 h-full overflow-hidden">
          <div className="flex-1 min-h-0 overflow-y-auto pb-20 lg:pb-0">{children}</div>

          {/* Mobile & iPad Portrait Bottom Navigation Bar (< lg) */}
          <nav className="lg:hidden fixed bottom-0 left-0 right-0 z-20 bg-white/95 dark:bg-[#141824]/95 backdrop-blur-md border-t border-slate-200/90 dark:border-slate-800 px-2 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
            <div className="grid grid-cols-5 items-center max-w-xl mx-auto">
              <button
                onClick={() => onChangeTab('dashboard')}
                className={`flex flex-col items-center gap-0.5 py-1 text-[10px] sm:text-[11px] font-semibold transition cursor-pointer ${
                  activeTab === 'dashboard'
                    ? 'text-[#3B5EDA] dark:text-[#7A94FF]'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <LayoutDashboard className="w-5 h-5" />
                <span>Home</span>
              </button>

              <button
                onClick={() => onChangeTab('budget')}
                className={`flex flex-col items-center gap-0.5 py-1 text-[10px] sm:text-[11px] font-semibold transition cursor-pointer ${
                  activeTab === 'budget'
                    ? 'text-[#3B5EDA] dark:text-[#7A94FF]'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <Wallet className="w-5 h-5" />
                <span>Budget</span>
              </button>

              <div className="flex justify-center">
                <button
                  onClick={onQuickAdd}
                  aria-label="Add Transaction"
                  className="h-11 w-11 -mt-3 rounded-full bg-[#3B5EDA] active:scale-95 text-white shadow-md shadow-[#3B5EDA]/35 flex items-center justify-center transition cursor-pointer"
                >
                  <Plus className="w-6 h-6 stroke-[2.5]" />
                </button>
              </div>

              <button
                onClick={() => onSelectAccount(null)}
                className={`flex flex-col items-center gap-0.5 py-1 text-[10px] sm:text-[11px] font-semibold transition cursor-pointer ${
                  activeTab === 'accounts'
                    ? 'text-[#3B5EDA] dark:text-[#7A94FF]'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <Landmark className="w-5 h-5" />
                <span>Accounts</span>
              </button>

              <button
                onClick={() => onChangeTab('transactions')}
                className={`flex flex-col items-center gap-0.5 py-1 text-[10px] sm:text-[11px] font-semibold transition cursor-pointer relative ${
                  activeTab === 'transactions'
                    ? 'text-[#3B5EDA] dark:text-[#7A94FF]'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <div className="relative">
                  <ArrowLeftRight className="w-5 h-5" />
                  {dueCount > 0 && (
                    <span className="absolute -top-1 -right-2 min-w-[15px] h-[15px] px-1 rounded-full bg-rose-500 text-white text-[9px] font-bold flex items-center justify-center">
                      {dueCount}
                    </span>
                  )}
                </div>
                <span>Activity</span>
              </button>
            </div>
          </nav>
        </main>
      </div>
    </div>
  );
}
