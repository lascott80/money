import React, { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { centsToInputString, evaluateCurrencyExpression, getTodayISO } from '../lib/format';
import type { Account, CategoryGroup, PayeeInfo, ScheduledTransaction } from '../lib/types';
import { ResponsiveModal } from './ResponsiveModal';
import { CategoryCombobox } from './CategoryCombobox';
import { PayeeCombobox } from './PayeeCombobox';

interface ScheduledSheetProps {
  opened: boolean;
  item: ScheduledTransaction | null;
  accounts: Account[];
  categoryGroups: CategoryGroup[];
  payees: PayeeInfo[];
  onClose: () => void;
  onSaved: () => void;
}

export function ScheduledSheet({
  opened,
  item,
  accounts,
  categoryGroups,
  payees,
  onClose,
  onSaved,
}: ScheduledSheetProps) {
  const [mode, setMode] = useState<'expense' | 'income' | 'transfer'>('expense');
  const [accountId, setAccountId] = useState(0);
  const [transferAccountId, setTransferAccountId] = useState(0);
  const [nextDate, setNextDate] = useState(getTodayISO());
  const [frequency, setFrequency] = useState<'once' | 'weekly' | 'biweekly' | 'monthly' | 'yearly'>('monthly');
  const [amountStr, setAmountStr] = useState('');
  const [payee, setPayee] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [memo, setMemo] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!opened) return;
    setError('');
    if (item) {
      setMode(item.transfer_account_id ? 'transfer' : item.is_income || item.amount > 0 ? 'income' : 'expense');
      setAccountId(item.account_id);
      setTransferAccountId(item.transfer_account_id || 0);
      setNextDate(item.next_date);
      setFrequency(item.frequency);
      setAmountStr(centsToInputString(Math.abs(item.amount)));
      setPayee(item.payee);
      setCategoryId(item.category_id ? String(item.category_id) : '');
      setMemo(item.memo || '');
    } else {
      const firstAcc = accounts.find((a) => a.closed === 0)?.id || accounts[0]?.id || 0;
      setMode('expense');
      setAccountId(firstAcc);
      setTransferAccountId(accounts.find((a) => a.id !== firstAcc)?.id || 0);
      setNextDate(getTodayISO());
      setFrequency('monthly');
      setAmountStr('');
      setPayee('');
      setCategoryId('');
      setMemo('');
    }
  }, [opened, item, accounts]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const absCents = Math.abs(evaluateCurrencyExpression(amountStr));
    if (!accountId || absCents <= 0) {
      setError('Account and non-zero amount are required');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const payload = {
        account_id: accountId,
        next_date: nextDate,
        frequency,
        payee: mode === 'transfer' ? 'Transfer' : payee,
        category_id: mode === 'expense' && categoryId ? Number(categoryId) : null,
        is_income: mode === 'income',
        transfer_account_id: mode === 'transfer' ? transferAccountId : null,
        amount: mode === 'income' ? absCents : -absCents,
        memo,
      };
      if (item) {
        await api.patch(`/api/scheduled/${item.id}`, payload);
      } else {
        await api.post('/api/scheduled', payload);
      }
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save scheduled transaction');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!item) return;
    if (!window.confirm('Delete this recurring transaction?')) return;
    setSaving(true);
    try {
      await api.del(`/api/scheduled/${item.id}`);
      onSaved();
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <ResponsiveModal
      opened={opened}
      title={item ? 'Edit Recurring' : 'New Recurring Transaction'}
      maxWidthClass="md:max-w-md"
      onClose={onClose}
    >
      <form onSubmit={handleSave} className="p-5 space-y-4">
        <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-900">
          {(['expense', 'income', 'transfer'] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setMode(m)}
              className={`py-1.5 rounded-lg text-xs font-bold capitalize transition cursor-pointer ${
                mode === m
                  ? 'bg-[#3B5EDA] text-white shadow-2xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {m}
            </button>
          ))}
        </div>

        {error && (
          <div className="p-3 rounded-lg bg-red-500/10 text-red-600 dark:text-red-400 text-xs font-semibold">
            {error}
          </div>
        )}

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
              Amount ($)
            </label>
            <input
              autoFocus={!item}
              type="text"
              inputMode="decimal"
              placeholder="0.00"
              value={amountStr}
              onChange={(e) => setAmountStr(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-base font-bold tabular-nums outline-none focus:border-[#3B5EDA]"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
              Frequency
            </label>
            <select
              value={frequency}
              onChange={(e) => setFrequency(e.target.value as ScheduledTransaction['frequency'])}
              className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm outline-none focus:border-[#3B5EDA]"
            >
              <option value="monthly">Monthly</option>
              <option value="biweekly">Every 2 Weeks</option>
              <option value="weekly">Weekly</option>
              <option value="yearly">Yearly</option>
              <option value="once">One-Time</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
              Next Due Date
            </label>
            <input
              type="date"
              value={nextDate}
              onChange={(e) => setNextDate(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm outline-none focus:border-[#3B5EDA]"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
              Account
            </label>
            <select
              value={accountId}
              onChange={(e) => setAccountId(Number(e.target.value))}
              className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm outline-none focus:border-[#3B5EDA]"
            >
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {mode === 'transfer' && (
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
              To Account
            </label>
            <select
              value={transferAccountId}
              onChange={(e) => setTransferAccountId(Number(e.target.value))}
              className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm outline-none focus:border-[#3B5EDA]"
            >
              {accounts
                .filter((a) => a.id !== accountId)
                .map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
            </select>
          </div>
        )}

        {mode !== 'transfer' && (
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
              Payee
            </label>
            <PayeeCombobox
              value={payee}
              onChange={(val, matched) => {
                setPayee(val);
                if (!item && matched) {
                  if (matched.last_is_income === 1) {
                    setMode('income');
                    setCategoryId('');
                  } else if (matched.last_category_id && !categoryId) {
                    setCategoryId(String(matched.last_category_id));
                  }
                }
              }}
              payees={payees}
              placeholder="Type to search or create payee..."
            />
          </div>
        )}

        {mode === 'expense' && (
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
              Category
            </label>
            <CategoryCombobox
              value={categoryId}
              onChange={setCategoryId}
              categoryGroups={categoryGroups}
              includeUncategorized
              uncategorizedLabel="Uncategorized"
              placeholder="Type to search categories..."
            />
          </div>
        )}

        <div>
          <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
            Memo
          </label>
          <input
            type="text"
            placeholder="Optional note"
            value={memo}
            onChange={(e) => setMemo(e.target.value)}
            className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm outline-none focus:border-[#3B5EDA]"
          />
        </div>

        <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
          {item ? (
            <button
              type="button"
              onClick={handleDelete}
              disabled={saving}
              className="px-3 py-2 rounded-lg text-xs font-semibold text-red-600 hover:bg-red-500/10 cursor-pointer"
            >
              Delete
            </button>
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
              className="px-4 py-2 rounded-lg bg-[#3B5EDA] hover:bg-[#2F4EC8] text-white text-xs font-bold shadow-xs cursor-pointer disabled:opacity-60"
            >
              {saving ? 'Saving...' : item ? 'Save Changes' : 'Create Recurring'}
            </button>
          </div>
        </div>
      </form>
    </ResponsiveModal>
  );
}
