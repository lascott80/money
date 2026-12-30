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
  Sun,
  Moon,
  Monitor,
  KeyRound,
  ChevronRight,
  Check,
} from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useTheme, type ThemeMode } from '../context/ThemeContext';
import { useUndo } from '../context/UndoContext';
import type { User } from '../lib/types';
import { ResponsiveModal } from '../components/ResponsiveModal';

export function SettingsPage({
  onOpenPayees,
  onOpenScheduled,
}: {
  onOpenPayees?: () => void;
  onOpenScheduled?: () => void;
}) {
  const { user, logout } = useAuth();
  const { mode, setMode } = useTheme();
  const { showToast } = useUndo();
  const [users, setUsers] = useState<User[]>([]);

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
  }, [loadUsers]);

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

  const themeOptions: Array<{ id: ThemeMode; label: string; icon: React.ReactNode }> = [
    { id: 'system', label: 'System', icon: <Monitor className="w-3.5 h-3.5" /> },
    { id: 'light', label: 'Light', icon: <Sun className="w-3.5 h-3.5" /> },
    { id: 'dark', label: 'Dark', icon: <Moon className="w-3.5 h-3.5" /> },
  ];

  const userInitial = (user?.display_name?.[0] || user?.username?.[0] || '?').toUpperCase();

  return (
    <div className="flex flex-col h-full min-h-0 bg-[#F7F8FA] dark:bg-[#111520]">
      <header className="shrink-0 bg-white dark:bg-[#0F1219] border-b border-slate-200 dark:border-slate-800 px-4 md:px-6 py-3.5">
        <div className="max-w-3xl mx-auto">
          <h1 className="text-lg md:text-xl font-bold tracking-tight">Settings</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Appearance, household access, payees, and backups
          </p>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto px-4 md:px-6 py-5">
        <div className="max-w-3xl mx-auto space-y-5">
          {/* Appearance Card */}
          <section className="rounded-2xl bg-white dark:bg-[#161B26] border border-slate-200/90 dark:border-slate-800 shadow-2xs p-4 sm:p-5 space-y-3">
            <div>
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400">Appearance</h2>
              <p className="text-xs text-slate-500 mt-0.5">Choose how Money looks on this device</p>
            </div>
            <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-slate-900">
              {themeOptions.map((opt) => {
                const active = mode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setMode(opt.id)}
                    className={`py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer ${
                      active
                        ? 'bg-white dark:bg-[#1E263B] text-[#1E2952] dark:text-white shadow-2xs'
                        : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                    }`}
                  >
                    {opt.icon}
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Your Account Card */}
          <section className="rounded-2xl bg-white dark:bg-[#161B26] border border-slate-200/90 dark:border-slate-800 shadow-2xs overflow-hidden">
            <div className="px-4 sm:px-5 py-3 bg-[#F4F6FA] dark:bg-[#1A2030] border-b border-slate-200/80 dark:border-slate-800 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Your Account
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              <div className="px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="h-10 w-10 rounded-full bg-[#3B5EDA] text-white font-extrabold text-sm flex items-center justify-center shrink-0">
                    {userInitial}
                  </div>
                  <div className="min-w-0">
                    <div className="font-bold text-sm text-slate-900 dark:text-white truncate">
                      {user?.display_name}
                    </div>
                    <div className="text-xs text-slate-500 truncate">
                      @{user?.username} · {user?.role === 'admin' ? 'Household Admin' : 'Member'}
                    </div>
                  </div>
                </div>
                {user?.role === 'admin' && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#EEF2FF] dark:bg-indigo-500/20 text-[#3B5EDA] dark:text-[#8CA4FF] text-[11px] font-bold shrink-0">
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
                className="w-full px-4 sm:px-5 py-3 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition text-left cursor-pointer"
              >
                <div className="flex items-center gap-3">
                  <div className="h-8 w-8 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center">
                    <KeyRound className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                      Change Password
                    </div>
                    <div className="text-xs text-slate-400">Update your login credentials</div>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
              </button>
            </div>
          </section>

          {/* Household Members Card */}
          <section className="rounded-2xl bg-white dark:bg-[#161B26] border border-slate-200/90 dark:border-slate-800 shadow-2xs overflow-hidden">
            <div className="px-4 sm:px-5 py-3 bg-[#F4F6FA] dark:bg-[#1A2030] border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Household Members ({users.length})
              </span>
              {user?.role === 'admin' && (
                <button
                  type="button"
                  onClick={() => {
                    setUserError('');
                    setAddUserOpen(true);
                  }}
                  className="px-2.5 py-1 rounded-lg bg-[#EEF2FF] dark:bg-indigo-500/20 text-[#3B5EDA] dark:text-[#8CA4FF] text-xs font-bold flex items-center gap-1 hover:brightness-95 transition cursor-pointer"
                >
                  <UserPlus className="w-3.5 h-3.5" /> Add Member
                </button>
              )}
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-800">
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
                        <div className="text-xs text-slate-400 truncate">@{u.username}</div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {u.role === 'admin' && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#3B5EDA]/12 text-[#3B5EDA] dark:text-[#8CA4FF] text-[11px] font-semibold">
                          <Shield className="w-3 h-3" /> Admin
                        </span>
                      )}
                      {user?.role === 'admin' && u.id !== user.id && (
                        <button
                          type="button"
                          onClick={() => handleDeleteUser(u)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-red-500 hover:bg-red-500/10 transition cursor-pointer"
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
          <section className="rounded-2xl bg-white dark:bg-[#161B26] border border-slate-200/90 dark:border-slate-800 shadow-2xs overflow-hidden">
            <div className="px-4 sm:px-5 py-3 bg-[#F4F6FA] dark:bg-[#1A2030] border-b border-slate-200/80 dark:border-slate-800 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Data & Management
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {onOpenScheduled && (
                <button
                  type="button"
                  onClick={onOpenScheduled}
                  className="w-full px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition text-left cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="h-9 w-9 rounded-xl bg-[#EEF2FF] dark:bg-indigo-500/15 text-[#3B5EDA] dark:text-[#8CA4FF] flex items-center justify-center shrink-0">
                      <CalendarClock className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        Scheduled Bills & Paychecks
                      </div>
                      <div className="text-xs text-slate-400 truncate">
                        Manage recurring bills, paychecks, auto-enter, and upcoming transfers
                      </div>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                </button>
              )}

              {onOpenPayees && (
                <button
                  type="button"
                  onClick={onOpenPayees}
                  className="w-full px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition text-left cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="h-9 w-9 rounded-xl bg-[#EEF2FF] dark:bg-indigo-500/15 text-[#3B5EDA] dark:text-[#8CA4FF] flex items-center justify-center shrink-0">
                      <Store className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        Manage Payees
                      </div>
                      <div className="text-xs text-slate-400 truncate">
                        Rename, set default categories, or merge & replace duplicates
                      </div>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  window.location.href = '/api/export/csv';
                }}
                className="w-full px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition text-left cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="h-9 w-9 rounded-xl bg-[#EEF2FF] dark:bg-indigo-500/15 text-[#3B5EDA] dark:text-[#8CA4FF] flex items-center justify-center shrink-0">
                    <Download className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Export Transactions (CSV)
                    </div>
                    <div className="text-xs text-slate-400 truncate">
                      Download all transactions (including split lines) for spreadsheets
                    </div>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
              </button>

              {user?.role === 'admin' && (
                <button
                  type="button"
                  onClick={() => {
                    window.location.href = '/api/export/backup';
                  }}
                  className="w-full px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition text-left cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="h-9 w-9 rounded-xl bg-[#D7F5E3] dark:bg-emerald-500/15 text-[#116A36] dark:text-emerald-400 flex items-center justify-center shrink-0">
                      <Database className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        Download SQLite Backup (.db)
                      </div>
                      <div className="text-xs text-slate-400 truncate">
                        Full consistent snapshot of your Money database (Admin only)
                      </div>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                </button>
              )}
            </div>
          </section>

          {/* Sign Out */}
          <div className="pt-1 pb-4">
            <button
              type="button"
              onClick={logout}
              className="w-full py-3 px-4 rounded-2xl bg-white dark:bg-[#161B26] border border-red-200 dark:border-red-900/60 hover:bg-red-50 dark:hover:bg-red-500/10 text-[#B91C1C] dark:text-red-400 text-sm font-bold flex items-center justify-center gap-2 shadow-2xs transition cursor-pointer"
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
            className="px-3 py-1 rounded-lg bg-[#3B5EDA] hover:bg-[#4E6FF0] text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
          >
            <Check className="w-3.5 h-3.5" /> Create
          </button>
        }
      >
        <form id="add-user-form" onSubmit={handleCreateUser} className="p-5 space-y-4">
          {userError && (
            <div className="p-3 rounded-lg bg-red-500/10 text-red-600 dark:text-red-400 text-xs font-semibold">
              {userError}
            </div>
          )}
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
              Username
            </label>
            <input
              autoFocus
              type="text"
              placeholder="e.g. jordan"
              value={newUsername}
              onChange={(e) => setNewUsername(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm outline-none focus:border-[#3B5EDA]"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
              Display Name
            </label>
            <input
              type="text"
              placeholder="e.g. Jordan"
              value={newDisplayName}
              onChange={(e) => setNewDisplayName(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm outline-none focus:border-[#3B5EDA]"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
              Password
            </label>
            <input
              type="password"
              placeholder="At least 6 characters"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm outline-none focus:border-[#3B5EDA]"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
              Role
            </label>
            <select
              value={newRole}
              onChange={(e) => setNewRole(e.target.value as 'member' | 'admin')}
              className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm outline-none focus:border-[#3B5EDA]"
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
              className="px-4 py-2 rounded-lg bg-[#3B5EDA] hover:bg-[#2F4EC8] text-white text-xs font-bold shadow-xs cursor-pointer"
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
            className="px-3 py-1 rounded-lg bg-[#3B5EDA] hover:bg-[#4E6FF0] text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
          >
            <Check className="w-3.5 h-3.5" /> Save
          </button>
        }
      >
        <form id="change-pw-form" onSubmit={handleChangePassword} className="p-5 space-y-4">
          {pwMsg && (
            <div className="p-3 rounded-lg bg-red-500/10 text-red-600 dark:text-red-400 text-xs font-semibold">
              {pwMsg}
            </div>
          )}
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
              Current Password
            </label>
            <input
              autoFocus
              type="password"
              value={currentPw}
              onChange={(e) => setCurrentPw(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm outline-none focus:border-[#3B5EDA]"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
              New Password
            </label>
            <input
              type="password"
              placeholder="At least 6 characters"
              value={nextPw}
              onChange={(e) => setNextPw(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm outline-none focus:border-[#3B5EDA]"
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
              className="px-4 py-2 rounded-lg bg-[#3B5EDA] hover:bg-[#2F4EC8] text-white text-xs font-bold shadow-xs cursor-pointer"
            >
              Update Password
            </button>
          </div>
        </form>
      </ResponsiveModal>
    </div>
  );
}
