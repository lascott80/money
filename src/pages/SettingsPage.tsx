import React, { useCallback, useEffect, useState } from 'react';
import {
  List,
  ListItem,
  Block,
  BlockTitle,
  Button,
  Segmented,
  SegmentedButton,
} from 'konsta/react';
import { Download, Database, UserPlus, LogOut, Trash2, Shield, Store } from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useTheme, type ThemeMode } from '../context/ThemeContext';
import type { User } from '../lib/types';
import { ResponsiveModal } from '../components/ResponsiveModal';

export function SettingsPage({ onOpenPayees }: { onOpenPayees?: () => void }) {
  const { user, logout } = useAuth();
  const { mode, setMode } = useTheme();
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
      await loadUsers();
    } catch (err) {
      setUserError(err instanceof Error ? err.message : 'Failed to create user');
    }
  };

  const handleDeleteUser = async (u: User) => {
    if (!window.confirm(`Remove household member "${u.display_name}"?`)) return;
    await api.del(`/api/users/${u.id}`);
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
    } catch (err) {
      setPwMsg(err instanceof Error ? err.message : 'Failed to update password');
    }
  };

  return (
    <div className="min-h-full bg-[#F7F8FA] dark:bg-[#131722] py-5 md:py-6">
      <div className="max-w-3xl mx-auto">
        <div className="px-4 md:px-6 mb-2">
          <h1 className="text-xl md:text-2xl font-bold tracking-tight">Settings</h1>
        </div>

        {/* Appearance */}
        <BlockTitle>Appearance</BlockTitle>
        <Block>
          <Segmented strong rounded>
            {(['system', 'light', 'dark'] as ThemeMode[]).map((t) => (
              <SegmentedButton key={t} active={mode === t} onClick={() => setMode(t)}>
                {t.charAt(0).toUpperCase() + t.slice(1)}
              </SegmentedButton>
            ))}
          </Segmented>
        </Block>

        {/* Account & Security */}
        <BlockTitle>Your Account</BlockTitle>
        <List strongIos insetIos>
          <ListItem
            title={user?.display_name}
            subtitle={`@${user?.username} · ${user?.role === 'admin' ? 'Household Admin' : 'Member'}`}
          />
          <ListItem
            link
            title="Change Password"
            onClick={() => {
              setPwMsg('');
              setPwOpen(true);
            }}
          />
        </List>

        {/* Household Members */}
        <div className="flex items-center justify-between pr-4">
          <BlockTitle>Household Members</BlockTitle>
          {user?.role === 'admin' && (
            <button
              onClick={() => {
                setUserError('');
                setAddUserOpen(true);
              }}
              className="text-xs font-bold text-[#3B5EDA] dark:text-[#7A94FF] flex items-center gap-1 mt-4 cursor-pointer"
            >
              <UserPlus className="w-3.5 h-3.5" /> Add Member
            </button>
          )}
        </div>
        <List strongIos insetIos>
          {users.map((u) => (
            <ListItem
              key={u.id}
              title={u.display_name}
              subtitle={`@${u.username}`}
              after={
                <div className="flex items-center gap-2">
                  {u.role === 'admin' && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#3B5EDA]/12 text-[#3B5EDA] dark:text-[#8CA4FF] text-xs font-semibold">
                      <Shield className="w-3 h-3" /> Admin
                    </span>
                  )}
                  {user?.role === 'admin' && u.id !== user.id && (
                    <button
                      onClick={() => handleDeleteUser(u)}
                      className="p-1.5 text-slate-400 hover:text-red-500 cursor-pointer"
                      title="Remove user"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              }
            />
          ))}
        </List>

        {/* Exports & Backups */}
        <BlockTitle>Data & Management</BlockTitle>
        <List strongIos insetIos>
          {onOpenPayees && (
            <ListItem
              link
              title="Manage Payees"
              subtitle="Rename, set default categories, or merge & replace payees"
              media={<Store className="w-5 h-5 text-[#3B5EDA]" />}
              onClick={onOpenPayees}
            />
          )}
          <ListItem
            link
            title="Export Transactions (CSV)"
            subtitle="Download all transactions (including split lines) for spreadsheets"
            media={<Download className="w-5 h-5 text-[#3B5EDA]" />}
            onClick={() => {
              window.location.href = '/api/export/csv';
            }}
          />
          {user?.role === 'admin' && (
            <ListItem
              link
              title="Download SQLite Backup (.db)"
              subtitle="Full consistent snapshot of your Money database (Admin only)"
              media={<Database className="w-5 h-5 text-[#1EA85C]" />}
              onClick={() => {
                window.location.href = '/api/export/backup';
              }}
            />
          )}
        </List>

        <Block className="pt-2">
          <Button
            large
            outline
            rounded
            colors={{ textIos: 'text-red-500', outlineBorderIos: 'border-red-500' }}
            onClick={logout}
          >
            <LogOut className="w-4 h-4 mr-2" /> Sign Out
          </Button>
        </Block>
      </div>

      {/* Add Household Member Modal */}
      <ResponsiveModal
        opened={addUserOpen}
        title="Add Household Member"
        maxWidthClass="md:max-w-sm"
        onClose={() => setAddUserOpen(false)}
      >
        <form onSubmit={handleCreateUser} className="p-5 space-y-4">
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
        maxWidthClass="md:max-w-sm"
        onClose={() => setPwOpen(false)}
      >
        <form onSubmit={handleChangePassword} className="p-5 space-y-4">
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
