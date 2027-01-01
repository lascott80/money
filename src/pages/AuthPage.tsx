import React, { useState } from 'react';
import { useAuth } from '../context/AuthContext';

export function AuthPage() {
  const { hasUsers, login, setup } = useAuth();
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const isSetup = !hasUsers;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (isSetup && password !== confirmPassword) {
      setError('Passwords do not match');
      return;
    }
    setLoading(true);
    try {
      if (isSetup) {
        await setup(username, displayName || username, password);
      } else {
        await login(username, password);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="h-full w-full flex items-center justify-center bg-money-navy-deep px-4 py-10 relative overflow-y-auto"
      style={{
        backgroundImage:
          'radial-gradient(80% 55% at 50% -8%, rgba(59, 113, 199, 0.34) 0%, transparent 65%), radial-gradient(60% 50% at 85% 95%, rgba(42, 89, 162, 0.2) 0%, transparent 65%)',
      }}
    >
      <div className="w-full max-w-sm relative z-10 money-modal-in">
        <div className="text-center mb-6">
          <div className="mx-auto mb-3.5 size-16 rounded-[18px] p-1 bg-white/8 ring-1 ring-white/20 shadow-2xl shadow-black/40 backdrop-blur-xs">
            <img
              src="/icon-192.png"
              alt="Money"
              className="size-full rounded-[14px] object-cover"
            />
          </div>
          <h1 className="text-2xl font-extrabold tracking-tight text-white">Money</h1>
          <p className="text-sm text-indigo-200/80 mt-1">
            {isSetup
              ? 'Create your household admin account to get started'
              : 'Sign in to your shared household budget'}
          </p>
        </div>

        <form
          onSubmit={handleSubmit}
          className="money-card rounded-2xl bg-money-paper border border-money-line dark:border-white/12 shadow-2xl p-6 space-y-4"
        >
          {error && (
            <div className="p-3 rounded-xl bg-money-danger-soft text-money-danger-ink text-xs font-semibold text-center border border-money-danger/20">
              {error}
            </div>
          )}

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-money-muted mb-1">
              Username
            </label>
            <input
              type="text"
              autoComplete="username"
              placeholder="e.g. alex"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl bg-money-field border border-money-line text-sm text-money-ink outline-none transition focus:border-money-focus focus:ring-3 focus:ring-money-focus/15"
            />
          </div>

          {isSetup && (
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-money-muted mb-1">
                Display Name
              </label>
              <input
                type="text"
                placeholder="e.g. Alex"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl bg-money-field border border-money-line text-sm text-money-ink outline-none transition focus:border-money-focus focus:ring-3 focus:ring-money-focus/15"
              />
            </div>
          )}

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-money-muted mb-1">
              Password
            </label>
            <input
              type="password"
              autoComplete={isSetup ? 'new-password' : 'current-password'}
              placeholder={isSetup ? 'At least 6 characters' : 'Your password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl bg-money-field border border-money-line text-sm text-money-ink outline-none transition focus:border-money-focus focus:ring-3 focus:ring-money-focus/15"
            />
          </div>

          {isSetup && (
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-money-muted mb-1">
                Confirm Password
              </label>
              <input
                type="password"
                autoComplete="new-password"
                placeholder="Repeat password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl bg-money-field border border-money-line text-sm text-money-ink outline-none transition focus:border-money-focus focus:ring-3 focus:ring-money-focus/15"
              />
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 px-4 rounded-xl bg-linear-to-b from-[#3569bc] to-money-primary hover:from-[#3d72c9] hover:to-money-primary-hover text-white text-sm font-bold shadow-md shadow-money-primary/20 ring-1 ring-inset ring-white/15 active:scale-[0.99] transition cursor-pointer disabled:opacity-60"
          >
            {loading ? 'Signing in…' : isSetup ? 'Create Admin Account' : 'Sign In'}
          </button>
        </form>
      </div>
    </div>
  );
}
