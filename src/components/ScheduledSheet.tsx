import React, { useEffect, useState } from 'react';
import { Check, Trash2 } from 'lucide-react';
import { api } from '../lib/api';
import { centsToInputString, evaluateCurrencyExpression, formatCurrency, getTodayISO } from '../lib/format';
import type { Account, CategoryGroup, PayeeInfo, ScheduledTransaction } from '../lib/types';
import { ResponsiveModal } from './ResponsiveModal';
import { BudgetKeypad } from './BudgetKeypad';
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
  const [keypadOpen, setKeypadOpen] = useState(false);
  const [keypadFresh, setKeypadFresh] = useState(true);

  const shouldUseTouchKeypad = () =>
    typeof window !== 'undefined' &&
    (window.innerWidth < 1280 || window.matchMedia('(pointer: coarse)').matches);

  useEffect(() => {
    if (!opened) {
      setKeypadOpen(false);
      return;
    }
    setError('');
    setKeypadOpen(false);
    setKeypadFresh(true);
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

  const absAmountCents = Math.abs(evaluateCurrencyExpression(amountStr));

  const handleKeypadKey = (token: string) => {
    if (token === 'clear') {
      setAmountStr('');
      setKeypadFresh(false);
      return;
    }
    if (token === 'backspace') {
      setKeypadFresh(false);
      setAmountStr((prev) => prev.slice(0, -1));
      return;
    }
    if (token === '+' || token === '-') {
      setKeypadFresh(false);
      setAmountStr((prev) => {
        const trimmed = prev.trim();
        if (!trimmed) return '';
        if (trimmed.endsWith('+') || trimmed.endsWith('-')) return `${trimmed.slice(0, -1)}${token}`;
        return `${trimmed}${token}`;
      });
      return;
    }
    setAmountStr((prev) => {
      const base = keypadFresh ? '' : prev;
      const parts = base.split(/[+-]/);
      const currentSegment = parts[parts.length - 1] ?? '';
      if (token === '.') {
        if (currentSegment.includes('.')) return base;
        return currentSegment === '' ? `${base}0.` : `${base}.`;
      }
      const dotIdx = currentSegment.indexOf('.');
      if (dotIdx !== -1) {
        const decimals = currentSegment.length - dotIdx - 1;
        if (decimals >= 2) return base;
        if (token === '00') return decimals === 1 ? `${base}0` : `${base}00`;
      }
      if (currentSegment === '0' && (token === '0' || token === '00')) return base;
      if (currentSegment === '' && token === '00') return base;
      return `${base}${token}`;
    });
    setKeypadFresh(false);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accountId || absAmountCents <= 0) {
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
        amount: mode === 'income' ? absAmountCents : -absAmountCents,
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
    <>
      <ResponsiveModal
        opened={opened}
        title={item ? 'Edit Recurring' : 'New Recurring Transaction'}
        maxWidthClass="sm:max-w-lg"
        alignTop
        onClose={() => {
          setKeypadOpen(false);
          onClose();
        }}
        headerRight={
          <button
            type="submit"
            form="scheduled-sheet-form"
            disabled={saving}
            className="px-3 py-1 rounded-lg bg-[#3B5EDA] hover:bg-[#4E6FF0] text-white text-xs font-bold flex items-center gap-1 shadow-xs transition cursor-pointer disabled:opacity-60"
          >
            <Check className="w-3.5 h-3.5" />
            <span>{saving ? 'Saving...' : 'Save'}</span>
          </button>
        }
      >
        <form
          id="scheduled-sheet-form"
          onSubmit={handleSave}
          className={`p-4 sm:p-5 space-y-3.5 ${keypadOpen ? 'pb-60' : ''}`}
        >
          <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-900">
            {(['expense', 'income', 'transfer'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMode(m)}
                className={`py-1.5 rounded-lg text-xs font-bold capitalize transition cursor-pointer ${
                  mode === m
                    ? m === 'income'
                      ? 'bg-[#1EA85C] text-white shadow-2xs'
                      : m === 'expense'
                        ? 'bg-[#1E2952] dark:bg-[#4E60FF] text-white shadow-2xs'
                        : 'bg-[#3B5EDA] text-white shadow-2xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {m}
              </button>
            ))}
          </div>

          {error && (
            <div className="p-2.5 rounded-lg bg-red-500/10 text-red-600 dark:text-red-400 text-xs font-semibold">
              {error}
            </div>
          )}

          {/* Hero Amount Bar */}
          <div
            className={`rounded-xl border px-3.5 py-2.5 flex items-center justify-between gap-3 transition ${
              keypadOpen
                ? 'border-[#3B5EDA] ring-2 ring-[#3B5EDA]/15 bg-[#EEF2FF]/60 dark:bg-indigo-500/10'
                : mode === 'income'
                  ? 'border-emerald-200 dark:border-emerald-500/30 bg-[#D7F5E3]/35 dark:bg-emerald-500/10'
                  : 'border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-900/80'
            }`}
          >
            <div className="shrink-0">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 leading-none">
                {mode === 'income' ? 'Recurring Inflow' : mode === 'transfer' ? 'Transfer Amount' : 'Recurring Amount'}
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5 hidden sm:block">
                {shouldUseTouchKeypad() ? 'Tap to enter with keypad' : 'Supports math like 40+4.50'}
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                (document.activeElement as HTMLElement | null)?.blur?.();
                setKeypadFresh(true);
                setKeypadOpen(true);
              }}
              className={`xl:hidden flex-1 text-right text-2xl font-extrabold tabular-nums tracking-tight py-0.5 cursor-pointer select-none touch-manipulation ${
                mode === 'income'
                  ? 'text-[#116A36] dark:text-emerald-400'
                  : absAmountCents === 0
                    ? 'text-slate-400'
                    : 'text-slate-900 dark:text-white'
              }`}
            >
              {mode === 'income' ? '+' : mode === 'expense' && absAmountCents > 0 ? '−' : ''}
              {formatCurrency(absAmountCents)}
            </button>

            <div className="hidden xl:flex items-center justify-end flex-1 gap-1">
              <span
                className={`text-xl font-extrabold ${
                  mode === 'income' ? 'text-[#116A36] dark:text-emerald-400' : 'text-slate-400'
                }`}
              >
                {mode === 'income' ? '+$' : mode === 'expense' ? '−$' : '$'}
              </span>
              <input
                autoFocus={!item}
                type="text"
                inputMode="decimal"
                placeholder="0.00"
                value={amountStr}
                onFocus={(e) => e.currentTarget.select()}
                onChange={(e) => setAmountStr(e.target.value)}
                className={`w-36 bg-transparent text-right text-2xl font-extrabold tabular-nums outline-none ${
                  mode === 'income'
                    ? 'text-[#116A36] dark:text-emerald-400'
                    : 'text-slate-900 dark:text-white'
                }`}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="min-w-0">
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                Frequency
              </label>
              <select
                value={frequency}
                onFocus={() => setKeypadOpen(false)}
                onChange={(e) => setFrequency(e.target.value as ScheduledTransaction['frequency'])}
                className="w-full min-w-0 px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm outline-none focus:border-[#3B5EDA]"
              >
                <option value="monthly">Monthly</option>
                <option value="biweekly">Every 2 Weeks</option>
                <option value="weekly">Weekly</option>
                <option value="yearly">Yearly</option>
                <option value="once">One-Time</option>
              </select>
            </div>
            <div className="min-w-0">
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                Next Due Date
              </label>
              <input
                type="date"
                value={nextDate}
                onFocus={() => setKeypadOpen(false)}
                onChange={(e) => setNextDate(e.target.value)}
                className="w-full min-w-0 max-w-full appearance-none px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm outline-none focus:border-[#3B5EDA]"
              />
            </div>
          </div>

          <div className={mode === 'transfer' ? 'grid grid-cols-1 sm:grid-cols-2 gap-3' : ''}>
            <div className="min-w-0">
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                {mode === 'transfer' ? 'From Account' : 'Account'}
              </label>
              <select
                value={accountId}
                onFocus={() => setKeypadOpen(false)}
                onChange={(e) => setAccountId(Number(e.target.value))}
                className="w-full min-w-0 px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm outline-none focus:border-[#3B5EDA]"
              >
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </div>

            {mode === 'transfer' && (
              <div className="min-w-0">
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  To Account
                </label>
                <select
                  value={transferAccountId}
                  onFocus={() => setKeypadOpen(false)}
                  onChange={(e) => setTransferAccountId(Number(e.target.value))}
                  className="w-full min-w-0 px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm outline-none focus:border-[#3B5EDA]"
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
          </div>

          {mode !== 'transfer' && (
            <div onFocus={() => setKeypadOpen(false)}>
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
            <div onFocus={() => setKeypadOpen(false)}>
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
              onFocus={() => setKeypadOpen(false)}
              onChange={(e) => setMemo(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm outline-none focus:border-[#3B5EDA]"
            />
          </div>

          <div className="flex items-center justify-between pt-2.5 border-t border-slate-100 dark:border-slate-800">
            {item ? (
              <button
                type="button"
                onClick={handleDelete}
                disabled={saving}
                className="px-3 py-2 rounded-lg text-xs font-semibold text-red-600 hover:bg-red-500/10 flex items-center gap-1.5 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" /> Delete
              </button>
            ) : (
              <span />
            )}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setKeypadOpen(false);
                  onClose();
                }}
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

      <BudgetKeypad
        open={opened && keypadOpen}
        title={mode === 'income' ? 'Recurring Inflow' : mode === 'transfer' ? 'Transfer Amount' : 'Recurring Amount'}
        subtitle={payee || undefined}
        expression={amountStr}
        previewCents={absAmountCents}
        bumps={[]}
        zIndexClass="z-[60]"
        onKey={handleKeypadKey}
        onDone={() => {
          if (absAmountCents > 0) setAmountStr(centsToInputString(absAmountCents));
          setKeypadOpen(false);
        }}
        onCancel={() => setKeypadOpen(false)}
      />
    </>
  );
}
