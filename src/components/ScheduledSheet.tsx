import React, { useEffect, useState } from 'react';
import { Check, Trash2, Sparkles } from 'lucide-react';
import { api } from '../lib/api';
import { centsToInputString, evaluateCurrencyExpression, formatCurrency, getTodayISO } from '../lib/format';
import { FREQUENCY_OPTIONS } from '../lib/schedule';
import type { Account, CategoryGroup, PayeeInfo, ScheduledFrequency, ScheduledTransaction } from '../lib/types';
import { ResponsiveModal } from './ResponsiveModal';
import { BudgetKeypad } from './BudgetKeypad';
import { CategoryCombobox } from './CategoryCombobox';
import { PayeeCombobox } from './PayeeCombobox';
import { useUndo } from '../context/UndoContext';

interface ScheduledSheetProps {
  opened: boolean;
  item: ScheduledTransaction | null;
  defaultAccountId?: number | null;
  defaultPreset?: 'paycheck' | 'bill' | null;
  defaultDate?: string | null;
  accounts: Account[];
  categoryGroups: CategoryGroup[];
  payees: PayeeInfo[];
  onClose: () => void;
  onSaved: () => void;
}

export function ScheduledSheet({
  opened,
  item,
  defaultAccountId,
  defaultPreset,
  defaultDate,
  accounts,
  categoryGroups,
  payees,
  onClose,
  onSaved,
}: ScheduledSheetProps) {
  const { showToast } = useUndo();
  const [mode, setMode] = useState<'expense' | 'income' | 'transfer'>('expense');
  const [accountId, setAccountId] = useState(0);
  const [transferAccountId, setTransferAccountId] = useState(0);
  const [nextDate, setNextDate] = useState(getTodayISO());
  const [endDate, setEndDate] = useState('');
  const [frequency, setFrequency] = useState<ScheduledFrequency>('monthly');
  const [amountStr, setAmountStr] = useState('');
  const [payee, setPayee] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [memo, setMemo] = useState('');
  const [autoPost, setAutoPost] = useState(false);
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
      setEndDate(item.end_date || '');
      setFrequency(item.frequency);
      setAmountStr(centsToInputString(Math.abs(item.amount)));
      setPayee(item.payee);
      setCategoryId(item.category_id ? String(item.category_id) : '');
      setMemo(item.memo || '');
      setAutoPost(item.auto_post === 1);
    } else {
      const firstAcc = defaultAccountId || accounts.find((a) => a.closed === 0)?.id || accounts[0]?.id || 0;
      const isPaycheckPreset = defaultPreset === 'paycheck';
      setMode(isPaycheckPreset ? 'income' : 'expense');
      setAccountId(firstAcc);
      setTransferAccountId(accounts.find((a) => a.id !== firstAcc)?.id || 0);
      setNextDate(defaultDate || getTodayISO());
      setEndDate('');
      setFrequency(isPaycheckPreset ? 'biweekly' : 'monthly');
      setAmountStr('');
      setPayee(isPaycheckPreset ? 'Paycheck' : '');
      setCategoryId('');
      setMemo('');
      setAutoPost(false);
    }
  }, [opened, item, defaultAccountId, defaultPreset, defaultDate, accounts]);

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

  const applyPreset = (preset: 'paycheck_biweekly' | 'paycheck_semimonthly' | 'monthly_bill') => {
    if (preset === 'paycheck_biweekly') {
      setMode('income');
      setFrequency('biweekly');
      if (!payee) setPayee('Paycheck');
      setCategoryId('');
    } else if (preset === 'paycheck_semimonthly') {
      setMode('income');
      setFrequency('semimonthly');
      if (!payee) setPayee('Paycheck');
      setCategoryId('');
    } else {
      setMode('expense');
      setFrequency('monthly');
      if (payee === 'Paycheck') setPayee('');
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accountId || absAmountCents <= 0) {
      setError('Account and non-zero amount are required');
      return;
    }
    if (mode === 'transfer' && (!transferAccountId || transferAccountId === accountId)) {
      setError('Choose a different destination account');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const payload = {
        account_id: accountId,
        next_date: nextDate,
        end_date: frequency === 'once' ? null : endDate || null,
        frequency,
        payee: mode === 'transfer' ? 'Transfer' : payee,
        category_id: mode === 'expense' && categoryId ? Number(categoryId) : null,
        is_income: mode === 'income',
        transfer_account_id: mode === 'transfer' ? transferAccountId : null,
        amount: mode === 'income' ? absAmountCents : -absAmountCents,
        memo,
        auto_post: autoPost,
      };
      if (item) {
        await api.patch(`/api/scheduled/${item.id}`, payload);
        showToast(`Updated scheduled "${payload.payee || 'item'}"`);
      } else {
        await api.post('/api/scheduled', payload);
        showToast(`Scheduled "${payload.payee || 'item'}"`);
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
    if (!window.confirm('Delete this scheduled transaction?')) return;
    setSaving(true);
    try {
      await api.del(`/api/scheduled/${item.id}`);
      showToast(`Deleted scheduled "${item.payee || 'item'}"`);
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
        title={item ? 'Edit Scheduled' : 'Schedule Bill or Paycheck'}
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
            className="px-3 py-1 rounded-lg bg-money-primary hover:bg-money-primary-hover text-white text-xs font-bold flex items-center gap-1 shadow-xs transition cursor-pointer disabled:opacity-60"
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
          {/* Quick Presets when creating a new scheduled item */}
          {!item && (
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-money-muted flex items-center gap-1 shrink-0 mr-0.5">
                <Sparkles className="w-3 h-3 text-money-accent" /> Quick:
              </span>
              <button
                type="button"
                onClick={() => applyPreset('paycheck_biweekly')}
                className="px-2.5 py-1 rounded-full bg-money-positive-soft/80 dark:bg-money-positive/20 text-money-positive-ink text-[11px] font-bold whitespace-nowrap hover:brightness-95 transition cursor-pointer"
              >
                + Biweekly Paycheck
              </button>
              <button
                type="button"
                onClick={() => applyPreset('paycheck_semimonthly')}
                className="px-2.5 py-1 rounded-full bg-money-positive-soft/80 dark:bg-money-positive/20 text-money-positive-ink text-[11px] font-bold whitespace-nowrap hover:brightness-95 transition cursor-pointer"
              >
                + 1st & 15th Paycheck
              </button>
              <button
                type="button"
                onClick={() => applyPreset('monthly_bill')}
                className="px-2.5 py-1 rounded-full bg-money-accent-soft dark:bg-money-primary/20 text-money-accent text-[11px] font-bold whitespace-nowrap hover:brightness-95 transition cursor-pointer"
              >
                + Monthly Bill
              </button>
            </div>
          )}

          {/* Mode Toggle */}
          <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-900">
            {(
              [
                { id: 'expense', label: 'Bill / Expense' },
                { id: 'income', label: 'Paycheck / Income' },
                { id: 'transfer', label: 'Transfer' },
              ] as const
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setMode(m.id)}
                className={`py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                  mode === m.id
                    ? m.id === 'income'
                      ? 'bg-money-positive text-white shadow-2xs'
                      : m.id === 'expense'
                        ? 'bg-money-navy dark:bg-money-primary text-white shadow-2xs'
                        : 'bg-money-primary text-white shadow-2xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          {error && (
            <div className="p-2.5 rounded-lg bg-money-danger/10 text-money-danger-ink text-xs font-semibold">
              {error}
            </div>
          )}

          {/* Hero Amount Bar */}
          <div
            className={`rounded-xl border px-3.5 py-2.5 flex items-center justify-between gap-3 transition ${
              keypadOpen
                ? 'border-money-focus ring-2 ring-money-focus/15 bg-money-accent-soft/60 dark:bg-money-primary/10'
                : mode === 'income'
                  ? 'border-money-positive/25 dark:border-money-positive/30 bg-money-positive-soft/35 dark:bg-money-positive/10'
                  : 'border-money-line dark:border-slate-700 bg-money-field/80 dark:bg-slate-900/80'
            }`}
          >
            <div className="shrink-0">
              <div className="text-[10px] font-bold uppercase tracking-wider text-money-muted leading-none">
                {mode === 'income' ? 'Paycheck / Inflow' : mode === 'transfer' ? 'Transfer Amount' : 'Bill Amount'}
              </div>
              <div className="text-[11px] text-money-muted mt-0.5 hidden sm:block">
                {shouldUseTouchKeypad() ? 'Tap to enter with keypad' : 'Supports math like 2400-150'}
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
                  ? 'text-money-positive-ink'
                  : absAmountCents === 0
                    ? 'text-money-muted'
                    : 'text-slate-900 dark:text-white'
              }`}
            >
              {mode === 'income' ? '+' : mode === 'expense' && absAmountCents > 0 ? '−' : ''}
              {formatCurrency(absAmountCents)}
            </button>

            <div className="hidden xl:flex items-center justify-end flex-1 gap-1">
              <span
                className={`text-xl font-extrabold ${
                  mode === 'income' ? 'text-money-positive-ink' : 'text-money-muted'
                }`}
              >
                {mode === 'income' ? '+$' : mode === 'expense' ? '−$' : '$'}
              </span>
              <input
                autoFocus={!item && typeof window !== 'undefined' && window.innerWidth >= 1280}
                type="text"
                inputMode="decimal"
                placeholder="0.00"
                value={amountStr}
                onFocus={(e) => e.currentTarget.select()}
                onChange={(e) => setAmountStr(e.target.value)}
                className={`w-36 bg-transparent text-right text-2xl font-extrabold tabular-nums outline-none ${
                  mode === 'income'
                    ? 'text-money-positive-ink'
                    : 'text-slate-900 dark:text-white'
                }`}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="min-w-0">
              <label className="block text-[11px] font-bold uppercase tracking-wider text-money-muted mb-1">
                Frequency
              </label>
              <select
                value={frequency}
                onFocus={() => setKeypadOpen(false)}
                onChange={(e) => setFrequency(e.target.value as ScheduledFrequency)}
                className="w-full min-w-0 px-3 py-2 rounded-lg bg-money-field dark:bg-slate-900 border border-money-line dark:border-slate-700 text-sm outline-none focus:border-money-focus"
              >
                {FREQUENCY_OPTIONS.map((f) => (
                  <option key={f.value} value={f.value}>
                    {f.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="min-w-0">
              <label className="block text-[11px] font-bold uppercase tracking-wider text-money-muted mb-1">
                Next Date
              </label>
              <input
                type="date"
                value={nextDate}
                onFocus={() => setKeypadOpen(false)}
                onChange={(e) => setNextDate(e.target.value)}
                className="w-full min-w-0 max-w-full appearance-none px-3 py-2 rounded-lg bg-money-field dark:bg-slate-900 border border-money-line dark:border-slate-700 text-sm outline-none focus:border-money-focus"
              />
            </div>
          </div>

          <div className={mode === 'transfer' ? 'grid grid-cols-1 sm:grid-cols-2 gap-3' : ''}>
            <div className="min-w-0">
              <label className="block text-[11px] font-bold uppercase tracking-wider text-money-muted mb-1">
                {mode === 'transfer' ? 'From Account' : mode === 'income' ? 'Deposit To Account' : 'Account'}
              </label>
              <select
                value={accountId}
                onFocus={() => setKeypadOpen(false)}
                onChange={(e) => setAccountId(Number(e.target.value))}
                className="w-full min-w-0 px-3 py-2 rounded-lg bg-money-field dark:bg-slate-900 border border-money-line dark:border-slate-700 text-sm outline-none focus:border-money-focus"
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
                <label className="block text-[11px] font-bold uppercase tracking-wider text-money-muted mb-1">
                  To Account
                </label>
                <select
                  value={transferAccountId}
                  onFocus={() => setKeypadOpen(false)}
                  onChange={(e) => setTransferAccountId(Number(e.target.value))}
                  className="w-full min-w-0 px-3 py-2 rounded-lg bg-money-field dark:bg-slate-900 border border-money-line dark:border-slate-700 text-sm outline-none focus:border-money-focus"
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
              <label className="block text-[11px] font-bold uppercase tracking-wider text-money-muted mb-1">
                {mode === 'income' ? 'Employer / Source' : 'Payee'}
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
                placeholder={mode === 'income' ? 'e.g. Acme Corp Paycheck' : 'e.g. Electric Co, Mortgage...'}
              />
            </div>
          )}

          {mode === 'expense' && (
            <div onFocus={() => setKeypadOpen(false)}>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-money-muted mb-1">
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

          {/* Auto-post toggle + Optional End Date */}
          <div className="rounded-xl bg-money-field dark:bg-slate-900 border border-money-line dark:border-slate-700 p-3 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                  Auto-enter on due date
                </div>
                <div className="text-[11px] text-money-muted">
                  {autoPost
                    ? 'Posts automatically into the register when due'
                    : 'Waits for your 1-tap approval when due'}
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={autoPost}
                onClick={() => setAutoPost((v) => !v)}
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                  autoPost ? 'bg-money-primary' : 'bg-slate-200 dark:bg-slate-700'
                }`}
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition-transform ${
                    autoPost ? 'translate-x-[22px]' : 'translate-x-0.5'
                  }`}
                />
              </button>
            </div>

            {frequency !== 'once' && (
              <div className="pt-2.5 border-t border-money-line/70 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="min-w-0">
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-money-muted mb-1">
                    End Date (Optional)
                  </label>
                  <input
                    type="date"
                    value={endDate}
                    onFocus={() => setKeypadOpen(false)}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="w-full min-w-0 max-w-full appearance-none px-2.5 py-1.5 rounded-lg bg-money-paper border border-money-line text-xs outline-none focus:border-money-focus"
                  />
                </div>
                <div className="min-w-0">
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-money-muted mb-1">
                    Memo
                  </label>
                  <input
                    type="text"
                    placeholder="Optional note"
                    value={memo}
                    onFocus={() => setKeypadOpen(false)}
                    onChange={(e) => setMemo(e.target.value)}
                    className="w-full min-w-0 px-2.5 py-1.5 rounded-lg bg-money-paper border border-money-line text-xs outline-none focus:border-money-focus"
                  />
                </div>
              </div>
            )}

            {frequency === 'once' && (
              <div className="pt-2.5 border-t border-money-line/70 dark:border-slate-800">
                <label className="block text-[10px] font-bold uppercase tracking-wider text-money-muted mb-1">
                  Memo
                </label>
                <input
                  type="text"
                  placeholder="Optional note"
                  value={memo}
                  onFocus={() => setKeypadOpen(false)}
                  onChange={(e) => setMemo(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-money-paper border border-money-line text-xs outline-none focus:border-money-focus"
                />
              </div>
            )}
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
            {item ? (
              <button
                type="button"
                onClick={handleDelete}
                disabled={saving}
                className="px-3 py-2 rounded-lg text-xs font-semibold text-money-danger-ink hover:bg-money-danger/10 flex items-center gap-1.5 cursor-pointer"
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
                className="px-4 py-2 rounded-lg bg-money-primary hover:bg-money-primary-hover text-white text-xs font-bold shadow-xs cursor-pointer disabled:opacity-60"
              >
                {saving ? 'Saving...' : item ? 'Save Changes' : 'Save Schedule'}
              </button>
            </div>
          </div>
        </form>
      </ResponsiveModal>

      <BudgetKeypad
        open={opened && keypadOpen}
        title={mode === 'income' ? 'Paycheck / Inflow' : mode === 'transfer' ? 'Transfer Amount' : 'Bill Amount'}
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
