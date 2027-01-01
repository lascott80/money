import React, { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { App as KonstaApp } from 'konsta/react';
import { useAuth } from './context/AuthContext';
import { useTheme } from './context/ThemeContext';
import { useUndo } from './context/UndoContext';
import { api } from './lib/api';
import type { Account, CategoryGroup, PayeeInfo, ScheduledTransaction, Transaction } from './lib/types';
import { Layout, type NavTab } from './components/Layout';
import { CommandPalette } from './components/CommandPalette';
import { AuthPage } from './pages/AuthPage';
import { DashboardPage } from './pages/DashboardPage';
import { BudgetPage } from './pages/BudgetPage';
import { AccountsPage } from './pages/AccountsPage';
import { TransactionsPage } from './pages/TransactionsPage';
import { AccountSheet } from './components/AccountSheet';
import { ReconcileSheet } from './components/ReconcileSheet';
import { TransactionSheet } from './components/TransactionSheet';
import { ScheduledSheet } from './components/ScheduledSheet';
import { ImportModal } from './components/ImportModal';
import type { ReviewBudgetTarget } from './pages/ReviewPage';
import { useWideWorkspace } from './lib/useWideWorkspace';

const ReportsPage = lazy(() =>
  import('./pages/ReportsPage').then((m) => ({ default: m.ReportsPage }))
);
const PayeesPage = lazy(() =>
  import('./pages/PayeesPage').then((m) => ({ default: m.PayeesPage }))
);
const ScheduledPage = lazy(() =>
  import('./pages/ScheduledPage').then((m) => ({ default: m.ScheduledPage }))
);
const SettingsPage = lazy(() =>
  import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage }))
);
const ReviewPage = lazy(() =>
  import('./pages/ReviewPage').then((m) => ({ default: m.ReviewPage }))
);

function isAppleTouchOrCompactDevice(): boolean {
  if (typeof window === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const isIOS =
    /iPad|iPhone|iPod/i.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  return isIOS || window.innerWidth < 1024;
}

function parseRouteFromLocation(): { tab: NavTab; accountId: number | null } {
  const path = window.location.pathname.replace(/\/+$/, '') || '/';
  const accMatch = path.match(/^\/accounts\/(\d+)$/);
  if (accMatch) {
    return { tab: 'accounts', accountId: Number(accMatch[1]) };
  }
  if (path === '/dashboard' || path === '/home') return { tab: 'dashboard', accountId: null };
  if (path === '/budget') return { tab: 'budget', accountId: null };
  if (path === '/accounts') return { tab: 'accounts', accountId: null };
  if (path === '/activity' || path === '/transactions') return { tab: 'transactions', accountId: null };
  if (path === '/review') return { tab: 'review', accountId: null };
  if (path === '/scheduled' || path === '/recurring') return { tab: 'scheduled', accountId: null };
  if (path === '/payees') return { tab: 'payees', accountId: null };
  if (path === '/reflect' || path === '/reports') return { tab: 'reports', accountId: null };
  if (path === '/settings') return { tab: 'settings', accountId: null };
  return { tab: isAppleTouchOrCompactDevice() ? 'dashboard' : 'budget', accountId: null };
}

function buildPathForRoute(tab: NavTab, accountId: number | null): string {
  if (tab === 'dashboard') return '/dashboard';
  if (tab === 'accounts') return accountId ? `/accounts/${accountId}` : '/accounts';
  if (tab === 'transactions') return '/activity';
  if (tab === 'review') return '/review';
  if (tab === 'scheduled') return '/scheduled';
  if (tab === 'payees') return '/payees';
  if (tab === 'reports') return '/reflect';
  if (tab === 'settings') return '/settings';
  return '/budget';
}

export default function App() {
  const { user, loading } = useAuth();
  const { resolvedTheme } = useTheme();
  const { showToast } = useUndo();
  const wideWorkspace = useWideWorkspace();
  const [cmdOpen, setCmdOpen] = useState(false);

  const initialRoute = parseRouteFromLocation();
  const [activeTab, setActiveTabState] = useState<NavTab>(initialRoute.tab);
  const [selectedAccountId, setSelectedAccountIdState] = useState<number | null>(initialRoute.accountId);
  const [refreshKey, setRefreshKey] = useState(0);

  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categoryGroups, setCategoryGroups] = useState<CategoryGroup[]>([]);
  const [payees, setPayees] = useState<PayeeInfo[]>([]);
  const [scheduled, setScheduled] = useState<ScheduledTransaction[]>([]);

  const [filterCatId, setFilterCatId] = useState<number | null>(null);
  const [filterMonth, setFilterMonth] = useState<string | null>(null);
  const [filterSearch, setFilterSearch] = useState<string | null>(null);
  const [reviewBudgetTarget, setReviewBudgetTarget] = useState<ReviewBudgetTarget | null>(null);
  const [droppedImport, setDroppedImport] = useState<{ accountId: number; file: File } | null>(null);

  // Global modals
  const [txModal, setTxModal] = useState<{
    opened: boolean;
    transaction: Transaction | null;
    defaultAccountId: number | null;
  }>({ opened: false, transaction: null, defaultAccountId: null });

  const [accModal, setAccModal] = useState<{ opened: boolean; account: Account | null }>({
    opened: false,
    account: null,
  });

  const [reconcileModal, setReconcileModal] = useState<{ opened: boolean; account: Account | null }>({
    opened: false,
    account: null,
  });

  const [schedModal, setSchedModal] = useState<{
    opened: boolean;
    item: ScheduledTransaction | null;
    defaultAccountId: number | null;
    defaultPreset: 'paycheck' | 'bill' | null;
    defaultDate?: string | null;
  }>({
    opened: false,
    item: null,
    defaultAccountId: null,
    defaultPreset: null,
    defaultDate: null,
  });

  const handleAccountFileDrop = (accountId: number, file: File) => {
    if (!/\.(csv|ofx|qfx|txt)$/i.test(file.name)) {
      showToast('Choose a CSV, OFX, or QFX bank export.');
      return;
    }
    setDroppedImport({ accountId, file });
  };

  const navigate = useCallback((nextTab: NavTab, nextAccountId: number | null = null, replace = false) => {
    setTxModal({ opened: false, transaction: null, defaultAccountId: null });
    setReconcileModal({ opened: false, account: null });
    if (nextTab !== 'budget') setReviewBudgetTarget(null);
    setActiveTabState(nextTab);
    setSelectedAccountIdState(nextTab === 'accounts' ? nextAccountId : null);
    if (window.scrollY !== 0 || window.scrollX !== 0) {
      window.scrollTo(0, 0);
    }
    const nextPath = buildPathForRoute(nextTab, nextTab === 'accounts' ? nextAccountId : null);
    if (window.location.pathname !== nextPath) {
      if (replace) {
        window.history.replaceState(null, '', nextPath);
      } else {
        window.history.pushState(null, '', nextPath);
      }
    }
  }, []);

  // Guard against iOS Safari shifting the outer window scroll on virtual keyboard close / history back
  useEffect(() => {
    const resetWindowScroll = () => {
      if (window.scrollY !== 0 || window.scrollX !== 0) {
        window.scrollTo(0, 0);
      }
    };
    const onFocusOut = () => {
      setTimeout(resetWindowScroll, 50);
    };
    window.addEventListener('focusout', onFocusOut);
    window.addEventListener('popstate', resetWindowScroll);
    return () => {
      window.removeEventListener('focusout', onFocusOut);
      window.removeEventListener('popstate', resetWindowScroll);
    };
  }, []);

  // Support browser Back/Forward buttons
  useEffect(() => {
    const onPopState = () => {
      setTxModal({ opened: false, transaction: null, defaultAccountId: null });
      setReconcileModal({ opened: false, account: null });
      setReviewBudgetTarget(null);
      const r = parseRouteFromLocation();
      setActiveTabState(r.tab);
      setSelectedAccountIdState(r.accountId);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const loadSharedData = useCallback(async () => {
    if (!user) return;
    // Call /api/scheduled first so any due auto-post bills/paychecks land before fetching balances
    const schedRes = await api.get<{ scheduled: ScheduledTransaction[]; auto_posted_count?: number }>(
      '/api/scheduled'
    );
    const [accRes, catRes, payeeRes] = await Promise.all([
      api.get<{ accounts: Account[] }>('/api/accounts'),
      api.get<{ groups: CategoryGroup[] }>('/api/categories'),
      api.get<{ payees: PayeeInfo[] }>('/api/payees'),
    ]);
    setAccounts(accRes.accounts);
    setCategoryGroups(catRes.groups);
    setPayees(payeeRes.payees);
    setScheduled(schedRes.scheduled);
    if (schedRes.auto_posted_count && schedRes.auto_posted_count > 0) {
      showToast(
        `Auto-entered ${schedRes.auto_posted_count} scheduled transaction${
          schedRes.auto_posted_count === 1 ? '' : 's'
        }`
      );
      setRefreshKey((k) => k + 1);
    }
  }, [user, showToast]);

  useEffect(() => {
    loadSharedData();
  }, [loadSharedData, refreshKey]);

  const handleDataChanged = useCallback(() => {
    setRefreshKey((k) => k + 1);
  }, []);

  const openQuickAdd = useCallback(() => {
    const defaultAcc =
      (activeTab === 'accounts' && selectedAccountId) ||
      accounts.find((a) => a.closed === 0 && a.on_budget === 1)?.id ||
      accounts[0]?.id ||
      null;
    setTxModal({ opened: true, transaction: null, defaultAccountId: defaultAcc });
  }, [activeTab, selectedAccountId, accounts]);

  // Global keyboard shortcut: press "n" to add a transaction
  useEffect(() => {
    if (!user) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen((open) => !open);
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === '/' && !txModal.opened && !accModal.opened && !reconcileModal.opened && !schedModal.opened && !droppedImport) {
        const search = document.querySelector<HTMLInputElement>('[data-workspace-search]');
        if (search) {
          e.preventDefault();
          search.focus();
        }
      }
      if (e.key === 'n' || e.key === 'N') {
        if (!txModal.opened && !accModal.opened && !reconcileModal.opened && !schedModal.opened && !droppedImport) {
          e.preventDefault();
          openQuickAdd();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [user, openQuickAdd, txModal.opened, accModal.opened, reconcileModal.opened, schedModal.opened, droppedImport]);

  const handleChangeTab = useCallback(
    (tab: NavTab) => {
      navigate(tab, tab === 'accounts' ? selectedAccountId : null);
    },
    [navigate, selectedAccountId]
  );

  const handleSelectAccount = useCallback(
    (accountId: number | null) => {
      navigate('accounts', accountId);
    },
    [navigate]
  );

  const dueCount = scheduled.filter((s) => s.is_due).length;

  const inlineTransaction = wideWorkspace && txModal.opened &&
    (activeTab === 'transactions' || (activeTab === 'accounts' && selectedAccountId !== null)) &&
    !reconcileModal.opened;
  const inlineReconcile = wideWorkspace && activeTab === 'accounts' && reconcileModal.opened;
  const reconcileAccount = accounts.find((account) => account.id === reconcileModal.account?.id) ?? reconcileModal.account;

  const editTransaction = (transaction: Transaction) =>
    setTxModal({ opened: true, transaction, defaultAccountId: transaction.account_id });

  const transactionEditor = (inline: boolean) => (
    <TransactionSheet
      opened={txModal.opened}
      inline={inline}
      transaction={txModal.transaction}
      defaultAccountId={txModal.defaultAccountId}
      accounts={accounts}
      categoryGroups={categoryGroups}
      payees={payees}
      onClose={() => setTxModal({ opened: false, transaction: null, defaultAccountId: null })}
      onSaved={handleDataChanged}
    />
  );

  const reconcileEditor = (inline: boolean) => (
    <ReconcileSheet
      opened={reconcileModal.opened}
      inline={inline}
      account={reconcileAccount}
      initialClearedBalance={reconcileModal.account?.cleared_balance}
      onClose={() => setReconcileModal({ opened: false, account: null })}
      onReconciled={handleDataChanged}
    />
  );

  return (
    <KonstaApp theme="ios" dark={resolvedTheme === 'dark'} safeAreas>
      {loading ? (
        <div
          className="h-screen flex flex-col items-center justify-center gap-3 bg-money-navy-deep text-indigo-100 text-sm font-medium"
          style={{
            backgroundImage:
              'radial-gradient(75% 50% at 50% 0%, rgba(59, 113, 199, 0.28) 0%, transparent 65%)',
          }}
        >
          <img
            src="/icon-192.png"
            alt="Money"
            className="size-12 rounded-2xl ring-1 ring-white/20 shadow-xl animate-pulse"
          />
          <span className="text-xs font-semibold tracking-wide text-indigo-200/80">Opening Money…</span>
        </div>
      ) : !user ? (
        <AuthPage />
      ) : (
        <>
          <Layout
            activeTab={activeTab}
            onChangeTab={handleChangeTab}
            accounts={accounts}
            selectedAccountId={selectedAccountId}
            onSelectAccount={handleSelectAccount}
            onAddAccount={() => setAccModal({ opened: true, account: null })}
            onAccountsReordered={handleDataChanged}
            dueCount={dueCount}
            onQuickAdd={openQuickAdd}
            onOpenCommandPalette={() => setCmdOpen(true)}
            onAccountFileDrop={handleAccountFileDrop}
            onRefresh={handleDataChanged}
          >
            <div className="flex h-full min-h-0">
              <div key={activeTab} className="money-view-in min-w-0 flex-1 h-full">
                <Suspense
                  fallback={
                    <div className="h-full bg-money-canvas p-4 sm:p-6 space-y-4">
                      <div className="money-shimmer h-10 w-48 rounded-xl" />
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div className="money-shimmer h-20 rounded-xl" />
                        <div className="money-shimmer h-20 rounded-xl" />
                        <div className="money-shimmer h-20 rounded-xl" />
                      </div>
                      <div className="money-shimmer h-64 rounded-2xl" />
                    </div>
                  }
                >
                {activeTab === 'dashboard' && (
                  <DashboardPage
                    accounts={accounts}
                    scheduled={scheduled}
                    refreshKey={refreshKey}
                    onDataChanged={handleDataChanged}
                    onQuickAdd={openQuickAdd}
                    onSelectAccount={handleSelectAccount}
                    onEditTransaction={(tx) =>
                      setTxModal({ opened: true, transaction: tx, defaultAccountId: tx.account_id })
                    }
                    onOpenBudget={() => navigate('budget')}
                    onOpenActivity={() => navigate('transactions')}
                    onOpenReview={() => navigate('review')}
                    onOpenScheduled={() => navigate('scheduled')}
                    onOpenReflect={() => navigate('reports')}
                    onAddScheduled={() =>
                      setSchedModal({
                        opened: true,
                        item: null,
                        defaultAccountId:
                          accounts.find((a) => a.closed === 0 && a.on_budget === 1)?.id || accounts[0]?.id || null,
                        defaultPreset: null,
                      })
                    }
                    onEditScheduled={(item) =>
                      setSchedModal({
                        opened: true,
                        item,
                        defaultAccountId: item.account_id,
                        defaultPreset: null,
                      })
                    }
                  />
                )}

                {activeTab === 'budget' && (
                  <BudgetPage
                    initialTarget={reviewBudgetTarget}
                    onReturnToReview={() => navigate('review')}
                    refreshKey={refreshKey}
                    scheduled={scheduled}
                    onDataChanged={handleDataChanged}
                    onFilterCategory={(catId) => {
                      setFilterCatId(catId);
                      navigate('transactions');
                    }}
                    onOpenAllActivity={() => navigate('transactions')}
                  />
                )}

                {activeTab === 'accounts' && (
                  <AccountsPage
                    accounts={accounts}
                    categoryGroups={categoryGroups}
                    payees={payees}
                    scheduled={scheduled}
                    selectedAccountId={selectedAccountId}
                    reconciling={inlineReconcile}
                    compactRegister={inlineReconcile || inlineTransaction}
                    selectedTransactionId={txModal.transaction?.id}
                    onAccountFileDrop={handleAccountFileDrop}
                    onSelectAccount={handleSelectAccount}
                    refreshKey={refreshKey}
                    onAddAccount={() => setAccModal({ opened: true, account: null })}
                    onEditAccount={(account) => setAccModal({ opened: true, account })}
                    onReconcileAccount={(account) => {
                      setTxModal({ opened: false, transaction: null, defaultAccountId: null });
                      setReconcileModal({ opened: true, account });
                    }}
                    onAddTransaction={(accountId) =>
                      setTxModal({ opened: true, transaction: null, defaultAccountId: accountId })
                    }
                    onEditTransaction={editTransaction}
                    onAddScheduled={(accountId) =>
                      setSchedModal({
                        opened: true,
                        item: null,
                        defaultAccountId: accountId,
                        defaultPreset: null,
                      })
                    }
                    onEditScheduled={(item) =>
                      setSchedModal({
                        opened: true,
                        item,
                        defaultAccountId: item.account_id,
                        defaultPreset: null,
                      })
                    }
                    onDataChanged={handleDataChanged}
                  />
                )}

                {activeTab === 'transactions' && (
                  <TransactionsPage
                    accounts={accounts}
                    categoryGroups={categoryGroups}
                    payees={payees}
                    scheduled={scheduled}
                    refreshKey={refreshKey}
                    compactRegister={inlineTransaction}
                    selectedTransactionId={txModal.transaction?.id}
                    initialCategoryFilter={filterCatId}
                    initialMonthFilter={filterMonth}
                    onClearInitialMonth={() => setFilterMonth(null)}
                    onClearInitialCategory={() => setFilterCatId(null)}
                    initialSearch={filterSearch}
                    onClearInitialSearch={() => setFilterSearch(null)}
                    onAddTransaction={() => openQuickAdd()}
                    onEditTransaction={editTransaction}
                    onAddScheduled={() =>
                      setSchedModal({
                        opened: true,
                        item: null,
                        defaultAccountId: null,
                        defaultPreset: null,
                      })
                    }
                    onEditScheduled={(item) =>
                      setSchedModal({
                        opened: true,
                        item,
                        defaultAccountId: item.account_id,
                        defaultPreset: null,
                      })
                    }
                    onDataChanged={handleDataChanged}
                  />
                )}

                {activeTab === 'review' && (
                  <ReviewPage
                    scheduled={scheduled}
                    categoryGroups={categoryGroups}
                    refreshKey={refreshKey}
                    onDataChanged={handleDataChanged}
                    onEditTransaction={editTransaction}
                    onOpenBudget={(target) => {
                      setReviewBudgetTarget(target);
                      navigate('budget');
                    }}
                  />
                )}

                {activeTab === 'scheduled' && (
                  <ScheduledPage
                    scheduled={scheduled}
                    accounts={accounts}
                    refreshKey={refreshKey}
                    onAddScheduled={(preset, defaultDate) =>
                      setSchedModal({
                        opened: true,
                        item: null,
                        defaultAccountId:
                          accounts.find((a) => a.closed === 0 && a.on_budget === 1)?.id || accounts[0]?.id || null,
                        defaultPreset: preset ?? null,
                        defaultDate: defaultDate ?? null,
                      })
                    }
                    onEditScheduled={(item) =>
                      setSchedModal({
                        opened: true,
                        item,
                        defaultAccountId: item.account_id,
                        defaultPreset: null,
                        defaultDate: null,
                      })
                    }
                    onEditTransaction={editTransaction}
                    onDataChanged={handleDataChanged}
                  />
                )}

                {activeTab === 'payees' && (
                  <PayeesPage
                    payees={payees}
                    categoryGroups={categoryGroups}
                    onFilterPayeeTransactions={(payeeName) => {
                      setFilterSearch(payeeName);
                      navigate('transactions');
                    }}
                    onDataChanged={handleDataChanged}
                  />
                )}

                {activeTab === 'reports' && (
                  <ReportsPage
                    refreshKey={refreshKey}
                    accounts={accounts}
                    onFilterCategory={(catId, month) => {
                      setFilterMonth(month);
                      setFilterCatId(catId);
                      navigate('transactions');
                    }}
                    onFilterPayee={(payeeName) => {
                      setFilterSearch(payeeName);
                      navigate('transactions');
                    }}
                  />
                )}

                {activeTab === 'settings' && (
                  <SettingsPage
                    onOpenPayees={() => navigate('payees')}
                    onOpenScheduled={() => navigate('scheduled')}
                    onDataChanged={handleDataChanged}
                  />
                )}
                </Suspense>
              </div>
              <div className={inlineReconcile || inlineTransaction ? 'money-detail-pane money-transaction-pane w-[350px] shrink-0 2xl:w-[410px]' : 'contents'}>
                {transactionEditor(inlineTransaction)}
                {reconcileEditor(inlineReconcile)}
              </div>
            </div>
          </Layout>

          <CommandPalette
            open={cmdOpen}
            onClose={() => setCmdOpen(false)}
            accounts={accounts}
            categoryGroups={categoryGroups}
            payees={payees}
            onNavigateTab={handleChangeTab}
            onSelectAccount={handleSelectAccount}
            onFilterCategory={(catId) => {
              setFilterCatId(catId);
              navigate('transactions');
            }}
            onFilterPayee={(payeeName) => {
              setFilterSearch(payeeName);
              navigate('transactions');
            }}
            onQuickAddTransaction={openQuickAdd}
            onQuickAddScheduled={() =>
              setSchedModal({
                opened: true,
                item: null,
                defaultAccountId:
                  accounts.find((a) => a.closed === 0 && a.on_budget === 1)?.id ||
                  accounts[0]?.id ||
                  null,
                defaultPreset: null,
              })
            }
            onQuickAddAccount={() => setAccModal({ opened: true, account: null })}
          />

          <AccountSheet
            opened={accModal.opened}
            account={accModal.account}
            onClose={() => setAccModal({ opened: false, account: null })}
            onSaved={handleDataChanged}
          />

          {droppedImport && (
            <ImportModal
              opened
              defaultAccountId={droppedImport.accountId}
              initialFile={droppedImport.file}
              accounts={accounts}
              categoryGroups={categoryGroups}
              onClose={() => setDroppedImport(null)}
              onImported={handleDataChanged}
            />
          )}

          <ScheduledSheet
            opened={schedModal.opened}
            item={schedModal.item}
            defaultAccountId={schedModal.defaultAccountId}
            defaultPreset={schedModal.defaultPreset}
            defaultDate={schedModal.defaultDate}
            accounts={accounts}
            categoryGroups={categoryGroups}
            payees={payees}
            onClose={() =>
              setSchedModal({
                opened: false,
                item: null,
                defaultAccountId: null,
                defaultPreset: null,
                defaultDate: null,
              })
            }
            onSaved={handleDataChanged}
          />
        </>
      )}
    </KonstaApp>
  );
}
