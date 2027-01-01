import React, { useCallback, useEffect, useState } from 'react';
import {
  Download,
  Database,
  UserPlus,
  LogOut,
  Trash2,
  Shield,
  Store,
  CalendarClock,
  KeyRound,
  ChevronRight,
  Check,
  Sun,
  Moon,
  Monitor,
  CreditCard,
} from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useTheme, type ThemeMode } from '../context/ThemeContext';
import { useUndo } from '../context/UndoContext';
import type { MonthlyBudgetResponse, User } from '../lib/types';
import { ResponsiveModal } from '../components/ResponsiveModal';

export function SettingsPage({
  onOpenPayees,
  onOpenScheduled,
  onDataChanged,
}: {
  onOpenPayees?: () => void;
  onOpenScheduled?: () => void;
  onDataChanged?: () => void;
}) {
  const { user, logout } = useAuth();
  const { mode: themeMode, setMode: setThemeMode } = useTheme();
  const { showToast } = useUndo();
  const [users, setUsers] = useState<User[]>([]);
  const [ccEnvelopesEnabled, setCcEnvelopesEnabled] = useState(true);
  const [ccBusy, setCcBusy] = useState(false);

  // Add user modal
  const [addUserOpen, setAddUserOpen] = useState(false);
  const [newUsername, setNewUsername] = useState('');
  const [newDisplayName, setNewDisplayName] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState<'member' | 'admin'>('member');
  const [userError, setUserError] = useState('');

  // Change password modal
  const [pwOpen, setPwOpen] = useState(false);
  const [currentPw, setCurrentPw] = useState('');
  const [nextPw, setNextPw] = useState('');
  const [pwMsg, setPwMsg] = useState('');

  const loadUsers = useCallback(async () => {
    const res = await api.get<{ users: User[] }>('/api/users');
    setUsers(res.users);
  }, []);

  useEffect(() => {
    loadUsers();
    api
      .get<MonthlyBudgetResponse>('/api/budget')
      .then((res) => setCcEnvelopesEnabled(res.cc_payments_enabled))
      .catch(() => {});
  }, [loadUsers]);

  const handleToggleCcEnvelopes = async () => {
    if (ccBusy) return;
    const next = !ccEnvelopesEnabled;
    setCcBusy(true);
    try {
      await api.put('/api/budget/cc-settings', { enabled: next });
      setCcEnvelopesEnabled(next);
      onDataChanged?.();
      showToast(
        next
          ? 'Enabled Credit Card Payment Envelopes'
          : 'Disabled Credit Card Payment Envelopes'
      );
    } finally {
      setCcBusy(false);
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setUserError('');
    try {
      await api.post('/api/users', {
        username: newUsername,
        display_name: newDisplayName || newUsername,
        password: newPassword,
        role: newRole,
      });
      setAddUserOpen(false);
      setNewUsername('');
      setNewDisplayName('');
      setNewPassword('');
      setNewRole('member');
      showToast(`Added household member "${newDisplayName || newUsername}"`);
      await loadUsers();
    } catch (err) {
      setUserError(err instanceof Error ? err.message : 'Failed to create user');
    }
  };

  const handleDeleteUser = async (u: User) => {
    if (!window.confirm(`Remove household member "${u.display_name}"?`)) return;
    await api.del(`/api/users/${u.id}`);
    showToast(`Removed "${u.display_name}"`);
    await loadUsers();
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwMsg('');
    try {
      await api.post('/api/auth/change-password', {
        current_password: currentPw,
        new_password: nextPw,
      });
      setPwOpen(false);
      setCurrentPw('');
      setNextPw('');
      showToast('Password updated');
    } catch (err) {
      setPwMsg(err instanceof Error ? err.message : 'Failed to update password');
    }
  };

  const userInitial = (user?.display_name?.[0] || user?.username?.[0] || '?').toUpperCase();

  return (
    <div className="money-page-surface flex flex-col h-full min-h-0 bg-money-canvas">
      <header className="money-page-header shrink-0 bg-money-paper border-b border-money-line px-4 sm:px-5 md:px-6 py-3.5">
        <div className="max-w-3xl mx-auto">
          <h1 className="money-page-title text-lg md:text-xl font-extrabold tracking-tight text-money-ink">Settings</h1>
          <p className="text-xs text-money-muted mt-0.5">
            Household access, payees, scheduled bills, and backups
          </p>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto px-4 sm:px-5 md:px-6 py-5">
        <div className="max-w-3xl mx-auto space-y-5">
          {/* Appearance & Budget Preferences Card */}
          <section className="money-card rounded-2xl bg-money-paper border border-money-line overflow-hidden">
            <div className="px-4 sm:px-5 py-3 bg-money-inset border-b border-money-line text-[11px] font-bold uppercase tracking-wider text-money-muted">
              Appearance & Budget Preferences
            </div>
            <div className="divide-y divide-money-divider dark:divide-slate-800">
              {/* Theme Switcher */}
              <div className="px-4 sm:px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Appearance
                  </div>
                  <div className="text-xs text-money-muted">
                    Choose Soft Porcelain light mode, Midnight Slate dark mode, or follow your device
                  </div>
                </div>
                <div
                  role="group"
                  aria-label="Theme mode"
                  className="inline-flex items-center p-0.5 rounded-xl bg-money-inset border border-money-line"
                >
                  {(
                    [
                      { id: 'light', label: 'Light', icon: Sun },
                      { id: 'dark', label: 'Dark', icon: Moon },
                      { id: 'system', label: 'System', icon: Monitor },
                    ] as Array<{ id: ThemeMode; label: string; icon: typeof Sun }>
                  ).map(({ id, label, icon: Icon }) => {
                    const active = themeMode === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setThemeMode(id)}
                        className={`h-8 px-3 rounded-[9px] text-xs font-bold flex items-center gap-1.5 transition cursor-pointer ${
                          active
                            ? 'bg-money-elevated text-money-ink shadow-2xs'
                            : 'text-money-muted hover:text-money-ink'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                        <span>{label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Credit Card Payment Envelopes Toggle */}
              <div className="px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="h-9 w-9 rounded-xl bg-money-accent-soft dark:bg-money-primary/15 text-money-accent flex items-center justify-center shrink-0">
                    <CreditCard className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Credit Card Payment Envelopes
                    </div>
                    <div className="text-xs text-money-muted">
                      Automatically track cash reserved from funded spending to pay off on-budget credit cards
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  disabled={ccBusy}
                  aria-checked={ccEnvelopesEnabled}
                  onClick={handleToggleCcEnvelopes}
                  className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer disabled:opacity-50 ${
                    ccEnvelopesEnabled ? 'bg-money-primary' : 'bg-slate-300 dark:bg-slate-700'
                  }`}
                >
                  <span
                    className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition-transform ${
                      ccEnvelopesEnabled ? 'translate-x-[22px]' : 'translate-x-0.5'
                    }`}
                  />
                </button>
              </div>
            </div>
          </section>

          {/* Your Account Card */}
          <section className="money-card rounded-2xl bg-money-paper border border-money-line overflow-hidden">
            <div className="px-4 sm:px-5 py-3 bg-money-inset border-b border-money-line text-[11px] font-bold uppercase tracking-wider text-money-muted">
              Your Account
            </div>
            <div className="divide-y divide-money-divider dark:divide-slate-800">
              <div className="px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="h-10 w-10 rounded-full bg-money-primary text-white font-extrabold text-sm flex items-center justify-center shrink-0">
                    {userInitial}
                  </div>
                  <div className="min-w-0">
                    <div className="font-bold text-sm text-slate-900 dark:text-white truncate">
                      {user?.display_name}
                    </div>
                    <div className="text-xs text-money-muted truncate">
                      @{user?.username} · {user?.role === 'admin' ? 'Household Admin' : 'Member'}
                    </div>
                  </div>
                </div>
                {user?.role === 'admin' && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-money-accent-soft dark:bg-money-primary/20 text-money-accent text-[11px] font-bold shrink-0">
                    <Shield className="w-3 h-3" /> Admin
                  </span>
                )}
              </div>

              <button
                type="button"
                onClick={() => {
                  setPwMsg('');
                  setPwOpen(true);
                }}
                className="w-full px-4 sm:px-5 py-3 flex items-center justify-between gap-3 hover:bg-money-field dark:hover:bg-slate-800/40 transition text-left cursor-pointer"
              >
                <div className="flex items-center gap-3">
                  <div className="h-8 w-8 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center">
                    <KeyRound className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                      Change Password
                    </div>
                    <div className="text-xs text-money-muted">Update your login credentials</div>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-money-muted shrink-0" />
              </button>
            </div>
          </section>

          {/* Household Members Card */}
          <section className="money-card rounded-2xl bg-money-paper border border-money-line overflow-hidden">
            <div className="px-4 sm:px-5 py-3 bg-money-inset border-b border-money-line flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-money-muted dark:text-slate-400">
                Household Members ({users.length})
              </span>
              {user?.role === 'admin' && (
                <button
                  type="button"
                  onClick={() => {
                    setUserError('');
                    setAddUserOpen(true);
                  }}
                  className="px-2.5 py-1 rounded-lg bg-money-accent-soft dark:bg-money-primary/20 text-money-accent text-xs font-bold flex items-center gap-1 hover:brightness-95 transition cursor-pointer"
                >
                  <UserPlus className="w-3.5 h-3.5" /> Add Member
                </button>
              )}
            </div>

            <div className="divide-y divide-money-divider dark:divide-slate-800">
              {users.map((u) => {
                const initial = (u.display_name?.[0] || u.username?.[0] || '?').toUpperCase();
                return (
                  <div
                    key={u.id}
                    className="px-4 sm:px-5 py-3 flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="h-8 w-8 rounded-full bg-slate-200/90 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold text-xs flex items-center justify-center shrink-0">
                        {initial}
                      </div>
                      <div className="min-w-0">
                        <div className="font-semibold text-sm text-slate-900 dark:text-slate-100 truncate">
                          {u.display_name}
                        </div>
                        <div className="text-xs text-money-muted truncate">@{u.username}</div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {u.role === 'admin' && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-money-primary/12 text-money-accent text-[11px] font-semibold">
                          <Shield className="w-3 h-3" /> Admin
                        </span>
                      )}
                      {user?.role === 'admin' && u.id !== user.id && (
                        <button
                          type="button"
                          onClick={() => handleDeleteUser(u)}
                          className="p-1.5 rounded-lg text-money-muted hover:text-money-danger-ink hover:bg-money-danger/10 transition cursor-pointer"
                          title="Remove user"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Data & Management Card */}
          <section className="money-card rounded-2xl bg-money-paper border border-money-line overflow-hidden">
            <div className="px-4 sm:px-5 py-3 bg-money-inset border-b border-money-line text-[11px] font-bold uppercase tracking-wider text-money-muted">
              Data & Management
            </div>
            <div className="divide-y divide-money-divider dark:divide-slate-800">
              {onOpenScheduled && (
                <button
                  type="button"
                  onClick={onOpenScheduled}
                  className="w-full px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3 hover:bg-money-field dark:hover:bg-slate-800/40 transition text-left cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="h-9 w-9 rounded-xl bg-money-accent-soft dark:bg-money-primary/15 text-money-accent flex items-center justify-center shrink-0">
                      <CalendarClock className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        Scheduled Bills & Paychecks
                      </div>
                      <div className="text-xs text-money-muted truncate">
                        Manage recurring bills, paychecks, auto-enter, and upcoming transfers
                      </div>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-money-muted shrink-0" />
                </button>
              )}

              {onOpenPayees && (
                <button
                  type="button"
                  onClick={onOpenPayees}
                  className="w-full px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3 hover:bg-money-field dark:hover:bg-slate-800/40 transition text-left cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="h-9 w-9 rounded-xl bg-money-accent-soft dark:bg-money-primary/15 text-money-accent flex items-center justify-center shrink-0">
                      <Store className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        Manage Payees
                      </div>
                      <div className="text-xs text-money-muted truncate">
                        Rename, set default categories, or merge & replace duplicates
                      </div>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-money-muted shrink-0" />
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  window.location.href = '/api/export/csv';
                }}
                className="w-full px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3 hover:bg-money-field dark:hover:bg-slate-800/40 transition text-left cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="h-9 w-9 rounded-xl bg-money-accent-soft dark:bg-money-primary/15 text-money-accent flex items-center justify-center shrink-0">
                    <Download className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Export Transactions (CSV)
                    </div>
                    <div className="text-xs text-money-muted truncate">
                      Download all transactions (including split lines) for spreadsheets
                    </div>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-money-muted shrink-0" />
              </button>

              {user?.role === 'admin' && (
                <button
                  type="button"
                  onClick={() => {
                    window.location.href = '/api/export/backup';
                  }}
                  className="w-full px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3 hover:bg-money-field dark:hover:bg-slate-800/40 transition text-left cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="h-9 w-9 rounded-xl bg-money-positive-soft dark:bg-money-positive/15 text-money-positive-ink flex items-center justify-center shrink-0">
                      <Database className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        Download SQLite Backup (.db)
                      </div>
                      <div className="text-xs text-money-muted truncate">
                        Full consistent snapshot of your Money database (Admin only)
                      </div>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-money-muted shrink-0" />
                </button>
              )}
            </div>
          </section>

          {/* Sign Out */}
          <div className="pt-1 pb-4">
            <button
              type="button"
              onClick={logout}
              className="money-card w-full py-3 px-4 rounded-2xl bg-money-paper border border-money-danger/25 hover:bg-money-danger-soft text-money-danger-ink text-sm font-bold flex items-center justify-center gap-2 transition cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              Sign Out
            </button>
          </div>
        </div>
      </div>

      {/* Add Household Member Modal */}
      <ResponsiveModal
        opened={addUserOpen}
        title="Add Household Member"
        maxWidthClass="sm:max-w-sm"
        alignTop
        onClose={() => setAddUserOpen(false)}
        headerRight={
          <button
            type="submit"
            form="add-user-form"
            className="px-3 py-1 rounded-lg bg-money-primary hover:bg-money-primary-hover text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
          >
            <Check className="w-3.5 h-3.5" /> Create
          </button>
        }
      >
        <form id="add-user-form" onSubmit={handleCreateUser} className="p-5 space-y-4">
          {userError && (
            <div className="p-3 rounded-lg bg-money-danger/10 text-money-danger-ink text-xs font-semibold">
              {userError}
            </div>
          )}
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-money-muted mb-1">
              Username
            </label>
            <input
              autoFocus
              type="text"
              placeholder="e.g. jordan"
              value={newUsername}
              onChange={(e) => setNewUsername(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-money-field dark:bg-slate-900 border border-money-line dark:border-slate-700 text-sm outline-none focus:border-money-focus"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-money-muted mb-1">
              Display Name
            </label>
            <input
              type="text"
              placeholder="e.g. Jordan"
              value={newDisplayName}
              onChange={(e) => setNewDisplayName(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-money-field dark:bg-slate-900 border border-money-line dark:border-slate-700 text-sm outline-none focus:border-money-focus"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-money-muted mb-1">
              Password
            </label>
            <input
              type="password"
              placeholder="At least 6 characters"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-money-field dark:bg-slate-900 border border-money-line dark:border-slate-700 text-sm outline-none focus:border-money-focus"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-money-muted mb-1">
              Role
            </label>
            <select
              value={newRole}
              onChange={(e) => setNewRole(e.target.value as 'member' | 'admin')}
              className="w-full px-3 py-2 rounded-lg bg-money-field dark:bg-slate-900 border border-money-line dark:border-slate-700 text-sm outline-none focus:border-money-focus"
            >
              <option value="member">Household Member</option>
              <option value="admin">Admin</option>
            </select>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setAddUserOpen(false)}
              className="px-3.5 py-2 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-money-primary hover:bg-money-primary-hover text-white text-xs font-bold shadow-xs cursor-pointer"
            >
              Create Member
            </button>
          </div>
        </form>
      </ResponsiveModal>

      {/* Change Password Modal */}
      <ResponsiveModal
        opened={pwOpen}
        title="Change Password"
        maxWidthClass="sm:max-w-sm"
        alignTop
        onClose={() => setPwOpen(false)}
        headerRight={
          <button
            type="submit"
            form="change-pw-form"
            className="px-3 py-1 rounded-lg bg-money-primary hover:bg-money-primary-hover text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
          >
            <Check className="w-3.5 h-3.5" /> Save
          </button>
        }
      >
        <form id="change-pw-form" onSubmit={handleChangePassword} className="p-5 space-y-4">
          {pwMsg && (
            <div className="p-3 rounded-lg bg-money-danger/10 text-money-danger-ink text-xs font-semibold">
              {pwMsg}
            </div>
          )}
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-money-muted mb-1">
              Current Password
            </label>
            <input
              autoFocus
              type="password"
              value={currentPw}
              onChange={(e) => setCurrentPw(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-money-field dark:bg-slate-900 border border-money-line dark:border-slate-700 text-sm outline-none focus:border-money-focus"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-money-muted mb-1">
              New Password
            </label>
            <input
              type="password"
              placeholder="At least 6 characters"
              value={nextPw}
              onChange={(e) => setNextPw(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-money-field dark:bg-slate-900 border border-money-line dark:border-slate-700 text-sm outline-none focus:border-money-focus"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setPwOpen(false)}
              className="px-3.5 py-2 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-money-primary hover:bg-money-primary-hover text-white text-xs font-bold shadow-xs cursor-pointer"
            >
              Update Password
            </button>
          </div>
        </form>
      </ResponsiveModal>
    </div>
  );
}
