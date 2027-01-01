import React, { useEffect, useState } from 'react';
import { Check, Globe } from 'lucide-react';
import { api } from '../lib/api';
import { matchBankDomain, POPULAR_BANKS } from '../lib/brandLogos';
import { evaluateCurrencyExpression, getTodayISO } from '../lib/format';
import type { Account, AccountType } from '../lib/types';
import { AccountLogo } from './BrandLogo';
import { ResponsiveModal } from './ResponsiveModal';
import { TouchCurrencyField } from './TouchCurrencyField';

interface AccountSheetProps {
  opened: boolean;
  account: Account | null;
  onClose: () => void;
  onSaved: () => void;
}

const ACCOUNT_TYPES: Array<{ value: AccountType; label: string; defaultOnBudget: boolean }> = [
  { value: 'checking', label: 'Checking (On-Budget)', defaultOnBudget: true },
  { value: 'savings', label: 'Savings (On-Budget)', defaultOnBudget: true },
  { value: 'cash', label: 'Cash (On-Budget)', defaultOnBudget: true },
  { value: 'credit', label: 'Credit Card (On-Budget)', defaultOnBudget: true },
  { value: 'investment', label: 'Investment (Tracking)', defaultOnBudget: false },
  { value: 'loan', label: 'Loan / Mortgage (Tracking)', defaultOnBudget: false },
  { value: 'asset', label: 'Asset (Tracking)', defaultOnBudget: false },
];

export function AccountSheet({ opened, account, onClose, onSaved }: AccountSheetProps) {
  const [name, setName] = useState('');
  const [type, setType] = useState<AccountType>('checking');
  const [onBudget, setOnBudget] = useState(true);
  const [startingBalance, setStartingBalance] = useState('');
  const [logoDomain, setLogoDomain] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (opened) {
      setError('');
      if (account) {
        setName(account.name);
        setType(account.type);
        setOnBudget(account.on_budget === 1);
        setStartingBalance('');
        setLogoDomain(account.logo_domain || '');
        setNotes(account.notes || '');
      } else {
        setName('');
        setType('checking');
        setOnBudget(true);
        setStartingBalance('');
        setLogoDomain('');
        setNotes('');
      }
    }
  }, [opened, account]);

  const autoBankDomain = matchBankDomain(name);

  const handleTypeChange = (nextType: AccountType) => {
    setType(nextType);
    if (!account) {
      const found = ACCOUNT_TYPES.find((t) => t.value === nextType);
      if (found) setOnBudget(found.defaultOnBudget);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Account name is required');
      return;
    }
    setSaving(true);
    setError('');
    try {
      if (account) {
        await api.patch(`/api/accounts/${account.id}`, {
          name: name.trim(),
          type,
          on_budget: onBudget,
          logo_domain: logoDomain,
          notes,
        });
      } else {
        await api.post('/api/accounts', {
          name: name.trim(),
          type,
          on_budget: onBudget,
          starting_balance: evaluateCurrencyExpression(startingBalance),
          starting_date: getTodayISO(),
          logo_domain: logoDomain,
          notes,
        });
      }
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save account');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleClosed = async () => {
    if (!account) return;
    setSaving(true);
    try {
      await api.patch(`/api/accounts/${account.id}`, { closed: account.closed === 0 });
      onSaved();
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!account) return;
    if (!window.confirm(`Delete "${account.name}" and all its transactions? This cannot be undone.`)) {
      return;
    }
    setSaving(true);
    try {
      await api.del(`/api/accounts/${account.id}`);
      onSaved();
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <ResponsiveModal
      opened={opened}
      title={account ? 'Edit Account' : 'Add Account'}
      maxWidthClass="sm:max-w-md"
      alignTop
      onClose={onClose}
      headerRight={
        <button
          type="submit"
          form="account-sheet-form"
          disabled={saving}
          className="px-3 py-1 rounded-lg bg-money-primary hover:bg-money-primary-hover text-white text-xs font-bold flex items-center gap-1 cursor-pointer disabled:opacity-60"
        >
          <Check className="w-3.5 h-3.5" />
          <span>{saving ? 'Saving...' : 'Save'}</span>
        </button>
      }
    >
      <form id="account-sheet-form" onSubmit={handleSubmit} className="p-5 space-y-4">
        {error && (
          <div className="p-3 rounded-lg bg-money-danger/10 text-money-danger-ink text-xs font-semibold">
            {error}
          </div>
        )}

        <div>
          <label className="block text-[11px] font-bold uppercase tracking-wider text-money-muted mb-1">
            Account Name
          </label>
          <input
            autoFocus
            type="text"
            placeholder="e.g. Chase Checking, Sapphire Card"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full px-3 py-2 rounded-lg bg-money-field dark:bg-slate-900 border border-money-line dark:border-slate-700 text-sm outline-none focus:border-money-focus"
          />
        </div>

        <div>
          <label className="block text-[11px] font-bold uppercase tracking-wider text-money-muted mb-1">
            Account Type
          </label>
          <select
            value={type}
            onChange={(e) => handleTypeChange(e.target.value as AccountType)}
            className="w-full px-3 py-2 rounded-lg bg-money-field dark:bg-slate-900 border border-money-line dark:border-slate-700 text-sm outline-none focus:border-money-focus"
          >
            {ACCOUNT_TYPES.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-money-field dark:bg-slate-900 border border-money-line dark:border-slate-700">
          <div>
            <div className="text-xs font-semibold text-slate-800 dark:text-slate-100">
              On-Budget Account
            </div>
            <div className="text-[11px] text-money-muted">
              {onBudget ? 'Included in monthly budget & spending' : 'Tracking only (Net Worth)'}
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={onBudget}
            onClick={() => setOnBudget((v) => !v)}
            className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
              onBudget ? 'bg-money-primary' : 'bg-slate-200 dark:bg-slate-700'
            }`}
          >
            <span
              className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition-transform ${
                onBudget ? 'translate-x-[22px]' : 'translate-x-0.5'
              }`}
            />
          </button>
        </div>

        {!account && (
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-money-muted mb-1">
              Starting Balance ($)
            </label>
            <TouchCurrencyField
              title={name.trim() ? `${name.trim()} · Starting Balance` : 'Starting Balance'}
              subtitle={type === 'credit' || type === 'loan' ? 'Tap − for credit card or loan debt' : 'Opening account balance'}
              allowNegative
              placeholder="0.00 (use negative for credit card / loan debt)"
              value={startingBalance}
              onChange={setStartingBalance}
              className="w-full min-h-[38px] px-3 py-2 rounded-lg bg-money-field dark:bg-slate-900 border border-money-line dark:border-slate-700 text-sm"
            />
          </div>
        )}

        <div>
          <div className="flex items-center justify-between mb-1">
            <label className="block text-[11px] font-bold uppercase tracking-wider text-money-muted">
              Bank Logo (Website Domain)
            </label>
            {logoDomain && (
              <button
                type="button"
                onClick={() => setLogoDomain('')}
                className="text-[11px] font-semibold text-money-accent hover:underline cursor-pointer"
              >
                {logoDomain === 'none' ? 'Re-enable auto' : 'Reset to auto'}
              </button>
            )}
          </div>
          <div className="flex items-center gap-2.5">
            <AccountLogo
              name={name || 'Account'}
              type={type}
              logoDomain={logoDomain}
              size="lg"
            />
            <div className="relative flex-1 min-w-0">
              <Globe className="w-3.5 h-3.5 text-money-muted absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                inputMode="url"
                autoCapitalize="none"
                autoCorrect="off"
                placeholder={autoBankDomain ? `Auto: ${autoBankDomain}` : 'e.g. chase.com, navyfederal.org'}
                value={logoDomain === 'none' ? '' : logoDomain}
                onChange={(e) => setLogoDomain(e.target.value)}
                className="w-full pl-8 pr-3 py-2 rounded-lg bg-money-field border border-money-line text-sm outline-none focus:border-money-focus"
              />
            </div>
            {logoDomain !== 'none' && (autoBankDomain || logoDomain) && (
              <button
                type="button"
                onClick={() => setLogoDomain('none')}
                className="px-2.5 py-2 rounded-lg border border-money-line bg-money-paper text-[11px] font-semibold text-money-muted hover:text-slate-800 shrink-0 cursor-pointer"
                title="Use generic account icon instead of bank logo"
              >
                Hide
              </button>
            )}
          </div>
          <div className="flex items-center gap-1.5 overflow-x-auto pt-2 pb-0.5">
            {POPULAR_BANKS.map((bank) => {
              const active = logoDomain.toLowerCase() === bank.domain || (!logoDomain && autoBankDomain === bank.domain);
              return (
                <button
                  key={bank.domain}
                  type="button"
                  onClick={() => setLogoDomain(bank.domain)}
                  className={`px-2 py-1 rounded-md text-[11px] font-semibold whitespace-nowrap border transition cursor-pointer shrink-0 ${
                    active
                      ? 'bg-money-accent-soft border-money-focus/50 text-money-accent'
                      : 'bg-money-paper border-money-line text-money-muted hover:text-slate-800'
                  }`}
                >
                  {bank.label}
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <label className="block text-[11px] font-bold uppercase tracking-wider text-money-muted mb-1">
            Notes
          </label>
          <input
            type="text"
            placeholder="Optional notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="w-full px-3 py-2 rounded-lg bg-money-field dark:bg-slate-900 border border-money-line dark:border-slate-700 text-sm outline-none focus:border-money-focus"
          />
        </div>

        <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800 gap-2">
          {account ? (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleToggleClosed}
                disabled={saving}
                className="px-2.5 py-2 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                {account.closed ? 'Reopen' : 'Close'}
              </button>
              <button
                type="button"
                onClick={handleDelete}
                disabled={saving}
                className="px-2.5 py-2 rounded-lg text-xs font-semibold text-money-danger-ink hover:bg-money-danger/10 cursor-pointer"
              >
                Delete
              </button>
            </div>
          ) : (
            <span />
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-lg bg-money-primary hover:bg-money-primary-hover text-white text-xs font-bold shadow-xs cursor-pointer disabled:opacity-60"
            >
              {saving ? 'Saving...' : account ? 'Save Changes' : 'Create Account'}
            </button>
          </div>
        </div>
      </form>
    </ResponsiveModal>
  );
}
