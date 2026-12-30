import React, { useCallback, useEffect, useState } from 'react';
import { App as KonstaApp } from 'konsta/react';
import { useAuth } from './context/AuthContext';
import { useTheme } from './context/ThemeContext';
import { useUndo } from './context/UndoContext';
import { api } from './lib/api';
import type { Account, CategoryGroup, PayeeInfo, ScheduledTransaction, Transaction } from './lib/types';
import { Layout, type NavTab } from './components/Layout';
import { AuthPage } from './pages/AuthPage';
import { DashboardPage } from './pages/DashboardPage';
import { BudgetPage } from './pages/BudgetPage';
import { AccountsPage } from './pages/AccountsPage';
import { TransactionsPage } from './pages/TransactionsPage';
import { ReportsPage } from './pages/ReportsPage';
import { PayeesPage } from './pages/PayeesPage';
import { ScheduledPage } from './pages/ScheduledPage';
import { SettingsPage } from './pages/SettingsPage';
import { AccountSheet } from './components/AccountSheet';
import { ReconcileSheet } from './components/ReconcileSheet';
import { TransactionSheet } from './components/TransactionSheet';
import { ScheduledSheet } from './components/ScheduledSheet';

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
  if (tab === 'scheduled') return '/scheduled';
  if (tab === 'payees') return '/payees';
  if (tab === 'reports') return '/reflect';
  if (tab === 'settings') return '/settings';
  return '/budget';
}

export default function App() {
  const { user, loading } = useAuth();
  const { resolved } = useTheme();
  const { showToast } = useUndo();

  const initialRoute = parseRouteFromLocation();
  const [activeTab, setActiveTabState] = useState<NavTab>(initialRoute.tab);
  const [selectedAccountId, setSelectedAccountIdState] = useState<number | null>(initialRoute.accountId);
  const [refreshKey, setRefreshKey] = useState(0);

  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categoryGroups, setCategoryGroups] = useState<CategoryGroup[]>([]);
  const [payees, setPayees] = useState<PayeeInfo[]>([]);
  const [scheduled, setScheduled] = useState<ScheduledTransaction[]>([]);

  const [filterCatId, setFilterCatId] = useState<number | null>(null);
  const [filterSearch, setFilterSearch] = useState<string | null>(null);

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
  }>({
    opened: false,
    item: null,
    defaultAccountId: null,
    defaultPreset: null,
  });

  const navigate = useCallback((nextTab: NavTab, nextAccountId: number | null = null, replace = false) => {
    setActiveTabState(nextTab);
    setSelectedAccountIdState(nextTab === 'accounts' ? nextAccountId : null);
    const nextPath = buildPathForRoute(nextTab, nextTab === 'accounts' ? nextAccountId : null);
    if (window.location.pathname !== nextPath) {
      if (replace) {
        window.history.replaceState(null, '', nextPath);
      } else {
        window.history.pushState(null, '', nextPath);
      }
    }
  }, []);

  // Support browser Back/Forward buttons
  useEffect(() => {
    const onPopState = () => {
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
      if (e.key === 'n' || e.key === 'N') {
        if (!txModal.opened && !accModal.opened && !reconcileModal.opened && !schedModal.opened) {
          e.preventDefault();
          openQuickAdd();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [user, openQuickAdd, txModal.opened, accModal.opened, reconcileModal.opened, schedModal.opened]);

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

  return (
    <KonstaApp theme="ios" dark={resolved === 'dark'} safeAreas>
      {loading ? (
        <div className="h-screen flex items-center justify-center bg-[#1E2952] text-indigo-100 text-sm font-medium">
          Loading Money...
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
                onSelectAccount={handleSelectAccount}
                refreshKey={refreshKey}
                onAddAccount={() => setAccModal({ opened: true, account: null })}
                onEditAccount={(account) => setAccModal({ opened: true, account })}
                onReconcileAccount={(account) => setReconcileModal({ opened: true, account })}
                onAddTransaction={(accountId) =>
                  setTxModal({ opened: true, transaction: null, defaultAccountId: accountId })
                }
                onEditTransaction={(tx) =>
                  setTxModal({ opened: true, transaction: tx, defaultAccountId: tx.account_id })
                }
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
                initialCategoryFilter={filterCatId}
                onClearInitialCategory={() => setFilterCatId(null)}
                initialSearch={filterSearch}
                onClearInitialSearch={() => setFilterSearch(null)}
                onAddTransaction={() => openQuickAdd()}
                onEditTransaction={(tx) =>
                  setTxModal({ opened: true, transaction: tx, defaultAccountId: tx.account_id })
                }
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

            {activeTab === 'scheduled' && (
              <ScheduledPage
                scheduled={scheduled}
                accounts={accounts}
                onAddScheduled={(preset) =>
                  setSchedModal({
                    opened: true,
                    item: null,
                    defaultAccountId:
                      accounts.find((a) => a.closed === 0 && a.on_budget === 1)?.id || accounts[0]?.id || null,
                    defaultPreset: preset ?? null,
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
                onFilterCategory={(catId) => {
                  setFilterCatId(catId);
                  navigate('transactions');
                }}
              />
            )}

            {activeTab === 'settings' && (
              <SettingsPage
                onOpenPayees={() => navigate('payees')}
                onOpenScheduled={() => navigate('scheduled')}
              />
            )}
          </Layout>

          <TransactionSheet
            opened={txModal.opened}
            transaction={txModal.transaction}
            defaultAccountId={txModal.defaultAccountId}
            accounts={accounts}
            categoryGroups={categoryGroups}
            payees={payees}
            onClose={() => setTxModal({ opened: false, transaction: null, defaultAccountId: null })}
            onSaved={handleDataChanged}
          />

          <AccountSheet
            opened={accModal.opened}
            account={accModal.account}
            onClose={() => setAccModal({ opened: false, account: null })}
            onSaved={handleDataChanged}
          />

          <ReconcileSheet
            opened={reconcileModal.opened}
            account={reconcileModal.account}
            onClose={() => setReconcileModal({ opened: false, account: null })}
            onReconciled={handleDataChanged}
          />

          <ScheduledSheet
            opened={schedModal.opened}
            item={schedModal.item}
            defaultAccountId={schedModal.defaultAccountId}
            defaultPreset={schedModal.defaultPreset}
            accounts={accounts}
            categoryGroups={categoryGroups}
            payees={payees}
            onClose={() =>
              setSchedModal({
                opened: false,
                item: null,
                defaultAccountId: null,
                defaultPreset: null,
              })
            }
            onSaved={handleDataChanged}
          />
        </>
      )}
    </KonstaApp>
  );
}
