import React, { useEffect, useMemo, useState } from 'react';
import { Plus, Trash2, Flag, Check, Lock, Split, CalendarClock } from 'lucide-react';
import { api } from '../lib/api';
import {
  centsToInputString,
  evaluateCurrencyExpression,
  formatCurrency,
  formatDateShort,
  getTodayISO,
} from '../lib/format';
import { advanceDateClient, FREQUENCY_OPTIONS, formatFrequency } from '../lib/schedule';
import {
  FLAG_COLORS,
  type Account,
  type CategoryGroup,
  type FlagColor,
  type PayeeInfo,
  type ScheduledFrequency,
  type Transaction,
} from '../lib/types';
import { ResponsiveModal } from './ResponsiveModal';
import { BudgetKeypad } from './BudgetKeypad';
import { CategoryCombobox } from './CategoryCombobox';
import { PayeeCombobox } from './PayeeCombobox';
import { useUndo } from '../context/UndoContext';

function getYesterdayISO(): string {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

interface TransactionSheetProps {
  opened: boolean;
  transaction: Transaction | null;
  defaultAccountId?: number | null;
  accounts: Account[];
  categoryGroups: CategoryGroup[];
  payees: PayeeInfo[];
  onClose: () => void;
  onSaved: () => void;
}

type TxMode = 'expense' | 'income' | 'transfer';

interface SplitDraft {
  categoryValue: string; // '' | 'income' | '<categoryId>'
  amountStr: string;
  memo: string;
}

export function TransactionSheet({
  opened,
  transaction,
  defaultAccountId,
  accounts,
  categoryGroups,
  payees,
  onClose,
  onSaved,
}: TransactionSheetProps) {
  const { showToast } = useUndo();
  const openAccounts = useMemo(() => accounts.filter((a) => a.closed === 0), [accounts]);

  const payeeLookup = useMemo(() => {
    const m = new Map<string, PayeeInfo>();
    for (const p of payees) {
      m.set(p.payee.trim().toLowerCase(), p);
    }
    return m;
  }, [payees]);

  const [mode, setMode] = useState<TxMode>('expense');
  const [accountId, setAccountId] = useState<number>(0);
  const [transferAccountId, setTransferAccountId] = useState<number>(0);
  const [date, setDate] = useState(getTodayISO());
  const [amountStr, setAmountStr] = useState('');
  const [payee, setPayee] = useState('');
  const [categoryId, setCategoryId] = useState<string>('');
  const [catTouched, setCatTouched] = useState(false);
  const [memo, setMemo] = useState('');
  const [status, setStatus] = useState<'uncleared' | 'cleared' | 'reconciled'>('uncleared');
  const [flag, setFlag] = useState<FlagColor | null>(null);
  const [isSplit, setIsSplit] = useState(false);
  const [splits, setSplits] = useState<SplitDraft[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [repeatFreq, setRepeatFreq] = useState<'none' | ScheduledFrequency>('none');
  const [autoPost, setAutoPost] = useState(false);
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
    setRepeatFreq('none');
    setAutoPost(false);
    setKeypadOpen(false);
    setKeypadFresh(true);
    if (transaction) {
      const isTransfer = Boolean(transaction.transfer_account_id);
      setMode(isTransfer ? 'transfer' : transaction.is_income || transaction.amount > 0 ? 'income' : 'expense');
      setAccountId(transaction.account_id);
      setTransferAccountId(transaction.transfer_account_id || 0);
      setDate(transaction.date);
      setAmountStr(centsToInputString(Math.abs(transaction.amount)));
      setPayee(transaction.payee);
      setCategoryId(transaction.category_id ? String(transaction.category_id) : '');
      setCatTouched(true);
      setMemo(transaction.memo || '');
      setStatus(transaction.status);
      setFlag(transaction.flag || null);
      setIsSplit(transaction.is_split === 1);
      if (transaction.is_split === 1 && transaction.splits.length > 0) {
        setSplits(
          transaction.splits.map((s) => ({
            categoryValue: s.is_income ? 'income' : s.category_id ? String(s.category_id) : '',
            amountStr: centsToInputString(Math.abs(s.amount)),
            memo: s.memo || '',
          }))
        );
      } else {
        setSplits([]);
      }
    } else {
      const fallbackAcc = defaultAccountId || openAccounts[0]?.id || accounts[0]?.id || 0;
      const otherAcc = openAccounts.find((a) => a.id !== fallbackAcc)?.id || 0;
      setMode('expense');
      setAccountId(fallbackAcc);
      setTransferAccountId(otherAcc);
      setDate(getTodayISO());
      setAmountStr('');
      setPayee('');
      setCategoryId('');
      setCatTouched(false);
      setMemo('');
      setStatus('uncleared');
      setFlag(null);
      setIsSplit(false);
      setSplits([
        { categoryValue: '', amountStr: '', memo: '' },
        { categoryValue: '', amountStr: '', memo: '' },
      ]);
    }
  }, [opened, transaction, defaultAccountId, openAccounts, accounts]);

  const handlePayeeChange = (val: string, matched?: PayeeInfo) => {
    setPayee(val);
    if (!transaction && !catTouched && !isSplit) {
      const match = matched || payeeLookup.get(val.trim().toLowerCase());
      if (match) {
        if (match.last_is_income === 1) {
          setMode('income');
          setCategoryId('');
        } else if (match.last_category_id) {
          setMode('expense');
          setCategoryId(String(match.last_category_id));
        }
      }
    }
  };

  const sourceAccount = accounts.find((a) => a.id === accountId);
  const targetAccount = accounts.find((a) => a.id === transferAccountId);
  const transferNeedsCategory =
    mode === 'transfer' &&
    sourceAccount &&
    targetAccount &&
    sourceAccount.on_budget !== targetAccount.on_budget;

  const absAmountCents = Math.abs(evaluateCurrencyExpression(amountStr));
  const isIncomingTransferEdit =
    mode === 'transfer' && Boolean(transaction?.transfer_account_id) && (transaction?.amount ?? 0) > 0;
  const signedAmount = mode === 'income' || isIncomingTransferEdit ? absAmountCents : -absAmountCents;

  const splitSumCents = splits.reduce((sum, s) => sum + Math.abs(evaluateCurrencyExpression(s.amountStr)), 0);
  const splitRemaining = absAmountCents - splitSumCents;

  const handleToggleSplit = () => {
    setIsSplit((prev) => {
      const next = !prev;
      if (next && splits.length < 2) {
        setSplits([
          { categoryValue: categoryId, amountStr: amountStr, memo: '' },
          { categoryValue: '', amountStr: '', memo: '' },
        ]);
      }
      return next;
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accountId) {
      setError('Please select an account (create one in Accounts first if needed)');
      return;
    }
    if (absAmountCents <= 0) {
      setError('Please enter a non-zero amount');
      return;
    }

    if (mode === 'transfer' && (!transferAccountId || transferAccountId === accountId)) {
      setError('Please select a different destination account for the transfer');
      return;
    }

    let splitPayload: Array<{ category_id: number | null; is_income: boolean; amount: number; memo: string }> | undefined;
    if (isSplit && mode !== 'transfer') {
      if (splits.length < 2) {
        setError('A split transaction must have at least 2 lines');
        return;
      }
      if (splitRemaining !== 0) {
        setError(`Split lines must add up to ${formatCurrency(absAmountCents)} (remaining: ${formatCurrency(splitRemaining)})`);
        return;
      }
      splitPayload = splits.map((s) => {
        const lineAbs = Math.abs(evaluateCurrencyExpression(s.amountStr));
        const isInc = s.categoryValue === 'income';
        return {
          category_id: !isInc && s.categoryValue ? Number(s.categoryValue) : null,
          is_income: isInc,
          amount: mode === 'income' ? lineAbs : -lineAbs,
          memo: s.memo,
        };
      });
    }

    setSaving(true);
    setError('');
    try {
      const payload = {
        account_id: accountId,
        date,
        payee: mode === 'transfer' ? undefined : payee,
        category_id:
          mode === 'income'
            ? null
            : mode === 'transfer'
              ? transferNeedsCategory && categoryId
                ? Number(categoryId)
                : null
              : isSplit
                ? null
                : categoryId
                  ? Number(categoryId)
                  : null,
        is_income: mode === 'income' && !isSplit,
        amount: signedAmount,
        memo,
        status,
        flag,
        transfer_account_id: mode === 'transfer' ? transferAccountId : null,
        splits: splitPayload,
      };

      if (transaction) {
        await api.patch(`/api/transactions/${transaction.id}`, payload);
      } else {
        const today = getTodayISO();
        const isFuture = date > today;
        const wantsRepeat = repeatFreq !== 'none' && !isSplit;

        if (isFuture && !isSplit) {
          // Future-dated transaction saves cleanly as a Scheduled item (one-time or recurring)
          await api.post('/api/scheduled', {
            account_id: accountId,
            next_date: date,
            frequency: wantsRepeat ? repeatFreq : 'once',
            payee: mode === 'transfer' ? 'Transfer' : payee,
            category_id: payload.category_id,
            is_income: mode === 'income',
            transfer_account_id: payload.transfer_account_id,
            amount: signedAmount,
            memo,
            auto_post: autoPost,
          });
          showToast(
            wantsRepeat
              ? `Scheduled ${formatFrequency(repeatFreq, true).toLowerCase()} "${payee || mode}" starting ${formatDateShort(date)}`
              : `Scheduled "${payee || mode}" for ${formatDateShort(date)}`
          );
        } else {
          await api.post('/api/transactions', payload);
          if (wantsRepeat) {
            const nextOccurrence = advanceDateClient(date, repeatFreq);
            if (nextOccurrence) {
              await api.post('/api/scheduled', {
                account_id: accountId,
                next_date: nextOccurrence,
                frequency: repeatFreq,
                payee: mode === 'transfer' ? 'Transfer' : payee,
                category_id: payload.category_id,
                is_income: mode === 'income',
                transfer_account_id: payload.transfer_account_id,
                amount: signedAmount,
                memo,
                auto_post: autoPost,
              });
              showToast(
                `Entered now & scheduled next ${formatFrequency(repeatFreq, true).toLowerCase()} on ${formatDateShort(nextOccurrence)}`
              );
            }
          }
        }
      }
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save transaction');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!transaction) return;
    if (!window.confirm('Delete this transaction?')) return;
    const snap = transaction;
    setSaving(true);
    try {
      await api.del(`/api/transactions/${snap.id}`);
      onSaved();
      onClose();
      showToast(
        `Deleted "${snap.payee || 'transaction'}"`,
        !snap.transfer_account_id
          ? async () => {
              await api.post('/api/transactions', {
                account_id: snap.account_id,
                date: snap.date,
                payee: snap.payee,
                category_id: snap.category_id,
                is_income: snap.is_income === 1,
                amount: snap.amount,
                memo: snap.memo,
                status: snap.status,
                flag: snap.flag,
                splits:
                  snap.is_split === 1
                    ? snap.splits.map((s) => ({
                        category_id: s.category_id,
                        is_income: Boolean(s.is_income),
                        amount: s.amount,
                        memo: s.memo,
                      }))
                    : undefined,
              });
              onSaved();
            }
          : undefined
      );
    } finally {
      setSaving(false);
    }
  };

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
        if (token === '00') {
          return decimals === 1 ? `${base}0` : `${base}00`;
        }
      }

      if (currentSegment === '0' && (token === '0' || token === '00')) return base;
      if (currentSegment === '' && token === '00') return base;
      return `${base}${token}`;
    });
    setKeypadFresh(false);
  };

  const todayISO = getTodayISO();
  const yesterdayISO = getYesterdayISO();

  return (
    <>
      <ResponsiveModal
        opened={opened}
        title={transaction ? 'Edit Transaction' : 'New Transaction'}
        maxWidthClass="sm:max-w-lg"
        alignTop
        onClose={() => {
          setKeypadOpen(false);
          onClose();
        }}
        headerRight={
          <button
            type="submit"
            form="tx-sheet-form"
            disabled={saving}
            className="px-3 py-1 rounded-lg bg-[#3B5EDA] hover:bg-[#4E6FF0] text-white text-xs font-bold flex items-center gap-1 shadow-xs transition cursor-pointer disabled:opacity-60"
          >
            <Check className="w-3.5 h-3.5" />
            <span>{saving ? 'Saving...' : 'Save'}</span>
          </button>
        }
      >
        <form
          id="tx-sheet-form"
          onSubmit={handleSubmit}
          className={`p-4 sm:p-5 space-y-3.5 ${keypadOpen ? 'pb-60' : ''}`}
        >
          {/* Mode Segmented Toggle */}
          <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-900">
            {(['expense', 'income', 'transfer'] as const).map((m) => {
              const disabled = m === 'transfer' && Boolean(transaction && !transaction.transfer_account_id);
              const active = mode === m;
              return (
                <button
                  key={m}
                  type="button"
                  disabled={disabled}
                  onClick={() => {
                    setMode(m);
                    if (m === 'transfer') setIsSplit(false);
                  }}
                  className={`py-1.5 rounded-lg text-xs font-bold capitalize transition cursor-pointer disabled:opacity-40 ${
                    active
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
              );
            })}
          </div>

          {error && (
            <div className="p-2.5 rounded-lg bg-red-500/10 text-red-600 dark:text-red-400 text-xs font-semibold">
              {error}
            </div>
          )}

          {/* Hero Amount Bar (opens custom touch calculator keypad on iPad/phone) */}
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
                {mode === 'income' ? 'Inflow Amount' : mode === 'transfer' ? 'Transfer Amount' : 'Amount'}
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5 hidden sm:block">
                {shouldUseTouchKeypad() ? 'Tap to enter with keypad' : 'Supports math like 40+4.50'}
              </div>
            </div>

            {/* Touch button (prevents giant iPadOS symbols keyboard) */}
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

            {/* Desktop direct keyboard input */}
            <div className="hidden xl:flex items-center justify-end flex-1 gap-1">
              <span
                className={`text-xl font-extrabold ${
                  mode === 'income'
                    ? 'text-[#116A36] dark:text-emerald-400'
                    : 'text-slate-400'
                }`}
              >
                {mode === 'income' ? '+$' : mode === 'expense' ? '−$' : '$'}
              </span>
              <input
                autoFocus={!transaction}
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

          {/* Account & Date Row (with min-w-0 to prevent iPadOS date input overflow) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
                    {a.name} ({formatCurrency(a.balance)})
                  </option>
                ))}
              </select>
            </div>

            <div className="min-w-0">
              <div className="flex items-center justify-between gap-1 mb-1">
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  Date
                </label>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setDate(todayISO)}
                    className={`px-1.5 py-0.5 rounded text-[10px] font-semibold transition cursor-pointer ${
                      date === todayISO
                        ? 'bg-[#EEF2FF] text-[#3B5EDA] dark:bg-indigo-500/20 dark:text-[#8CA4FF]'
                        : 'text-slate-400 hover:text-slate-600'
                    }`}
                  >
                    Today
                  </button>
                  <button
                    type="button"
                    onClick={() => setDate(yesterdayISO)}
                    className={`px-1.5 py-0.5 rounded text-[10px] font-semibold transition cursor-pointer ${
                      date === yesterdayISO
                        ? 'bg-[#EEF2FF] text-[#3B5EDA] dark:bg-indigo-500/20 dark:text-[#8CA4FF]'
                        : 'text-slate-400 hover:text-slate-600'
                    }`}
                  >
                    Yesterday
                  </button>
                </div>
              </div>
              <input
                type="date"
                value={date}
                onFocus={() => setKeypadOpen(false)}
                onChange={(e) => setDate(e.target.value)}
                className="w-full min-w-0 max-w-full appearance-none px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm outline-none focus:border-[#3B5EDA]"
              />
            </div>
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
                <option value={0}>Select account...</option>
                {accounts
                  .filter((a) => a.id !== accountId)
                  .map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} ({a.on_budget ? 'Budget' : 'Tracking'})
                    </option>
                  ))}
              </select>
            </div>
          )}

          {/* Payee with Searchable Combobox & Smart Auto-Categorization */}
          {mode !== 'transfer' && (
            <div onFocus={() => setKeypadOpen(false)}>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  Payee
                </label>
                {mode === 'income' && (
                  <button
                    type="button"
                    onClick={handleToggleSplit}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold transition cursor-pointer ${
                      isSplit
                        ? 'bg-[#3B5EDA] text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:text-[#3B5EDA]'
                    }`}
                  >
                    <Split className="w-3 h-3" />
                    {isSplit ? 'Split On' : '+ Split'}
                  </button>
                )}
              </div>
              <PayeeCombobox
                value={payee}
                onChange={handlePayeeChange}
                payees={payees}
                placeholder="Type to search or create payee..."
              />
            </div>
          )}

          {/* Category + Compact Inline Split Toggle */}
          {((mode === 'expense') || transferNeedsCategory) && (
            <div onFocus={() => setKeypadOpen(false)}>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  Category
                </label>
                {mode === 'expense' && (
                  <button
                    type="button"
                    onClick={handleToggleSplit}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold transition cursor-pointer ${
                      isSplit
                        ? 'bg-[#3B5EDA] text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:text-[#3B5EDA]'
                    }`}
                  >
                    <Split className="w-3 h-3" />
                    {isSplit ? 'Split On' : '+ Split'}
                  </button>
                )}
              </div>
              {!isSplit && (
                <CategoryCombobox
                  value={categoryId}
                  onChange={(val) => {
                    setCategoryId(val);
                    setCatTouched(true);
                  }}
                  categoryGroups={categoryGroups}
                  includeUncategorized
                  uncategorizedLabel="Uncategorized"
                  placeholder="Type to search categories..."
                />
              )}
            </div>
          )}

        {/* Split Lines Editor */}
        {isSplit && mode !== 'transfer' && (
          <div className="space-y-2.5 p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Split Lines
              </span>
              <span
                className={`text-xs font-bold tabular-nums ${
                  splitRemaining === 0 ? 'text-[#116A36] dark:text-emerald-400' : 'text-amber-600'
                }`}
              >
                Remaining: {formatCurrency(splitRemaining)}
              </span>
            </div>

            {splits.map((line, idx) => (
              <div
                key={idx}
                className="p-2.5 rounded-lg bg-white dark:bg-[#161B26] border border-slate-200 dark:border-slate-700 space-y-2"
              >
                <div className="flex items-center gap-2">
                  <CategoryCombobox
                    className="flex-1"
                    size="sm"
                    value={line.categoryValue}
                    onChange={(val) => {
                      const next = [...splits];
                      next[idx] = { ...next[idx], categoryValue: val };
                      setSplits(next);
                    }}
                    categoryGroups={categoryGroups}
                    includeUncategorized
                    uncategorizedLabel="Uncategorized"
                    includeIncome
                    incomeLabel="Income"
                    placeholder="Select category..."
                  />
                  <input
                    type="text"
                    inputMode="decimal"
                    placeholder="0.00"
                    className="w-24 text-xs text-right tabular-nums bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md px-2 py-1.5 outline-none"
                    value={line.amountStr}
                    onChange={(e) => {
                      const next = [...splits];
                      next[idx] = { ...next[idx], amountStr: e.target.value };
                      setSplits(next);
                    }}
                  />
                  {splits.length > 2 && (
                    <button
                      type="button"
                      onClick={() => setSplits(splits.filter((_, i) => i !== idx))}
                      className="p-1 text-slate-400 hover:text-red-500 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                <input
                  type="text"
                  placeholder="Line memo (optional)"
                  className="w-full text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md px-2 py-1 outline-none"
                  value={line.memo}
                  onChange={(e) => {
                    const next = [...splits];
                    next[idx] = { ...next[idx], memo: e.target.value };
                    setSplits(next);
                  }}
                />
              </div>
            ))}

            <button
              type="button"
              onClick={() => setSplits([...splits, { categoryValue: '', amountStr: '', memo: '' }])}
              className="w-full py-1.5 rounded-lg border border-dashed border-slate-300 dark:border-slate-600 text-xs font-semibold text-[#3B5EDA] dark:text-[#7A94FF] flex items-center justify-center gap-1 hover:bg-white dark:hover:bg-slate-800 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Add Split Line
            </button>
          </div>
        )}

        {/* Schedule / Repeat Controls (New Transaction only, non-split) */}
        {!transaction && !isSplit && (
          <div className="rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 shrink-0">
                <CalendarClock className="w-3.5 h-3.5 text-[#3B5EDA]" />
                Repeat
              </label>
              <select
                value={repeatFreq}
                onFocus={() => setKeypadOpen(false)}
                onChange={(e) => setRepeatFreq(e.target.value as 'none' | ScheduledFrequency)}
                className="flex-1 max-w-[230px] px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#161B26] border border-slate-200 dark:border-slate-700 text-xs font-semibold outline-none focus:border-[#3B5EDA]"
              >
                <option value="none">Never (One-time)</option>
                {FREQUENCY_OPTIONS.filter((f) => f.value !== 'once').map((f) => (
                  <option key={f.value} value={f.value}>
                    {f.label}
                  </option>
                ))}
              </select>
            </div>

            {(date > todayISO || repeatFreq !== 'none') && (
              <>
                <div className="text-[11px] text-[#3B5EDA] dark:text-[#8CA4FF] font-medium">
                  {date > todayISO && repeatFreq === 'none'
                    ? `Future date — will save as a scheduled transaction for ${formatDateShort(date)}.`
                    : date > todayISO && repeatFreq !== 'none'
                      ? `Will save as a ${formatFrequency(repeatFreq, true).toLowerCase()} scheduled transaction starting ${formatDateShort(date)}.`
                      : `Enters now and schedules the next ${formatFrequency(repeatFreq as ScheduledFrequency, true).toLowerCase()} occurrence automatically.`}
                </div>
                <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200/70 dark:border-slate-800">
                  <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                    Auto-enter on due date
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={autoPost}
                    onClick={() => setAutoPost((v) => !v)}
                    className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                      autoPost ? 'bg-[#3B5EDA]' : 'bg-slate-200 dark:bg-slate-700'
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${
                        autoPost ? 'translate-x-[18px]' : 'translate-x-0.5'
                      }`}
                    />
                  </button>
                </div>
              </>
            )}
          </div>
        )}

        {/* Memo & 1-Tap Cleared Status */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
          <div className="min-w-0">
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
              Memo
            </label>
            <input
              type="text"
              placeholder="Optional note"
              value={memo}
              onFocus={() => setKeypadOpen(false)}
              onChange={(e) => setMemo(e.target.value)}
              className="w-full min-w-0 px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm outline-none focus:border-[#3B5EDA]"
            />
          </div>
          <div className="min-w-0">
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
              Status
            </label>
            {status === 'reconciled' ? (
              <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#D7F5E3]/60 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-500/30 text-xs font-bold text-[#116A36] dark:text-emerald-300">
                <span className="flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5" /> Reconciled
                </span>
                <button
                  type="button"
                  onClick={() => setStatus('cleared')}
                  className="text-[11px] underline opacity-80 hover:opacity-100 cursor-pointer"
                >
                  Unlock
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700">
                <button
                  type="button"
                  onClick={() => setStatus('uncleared')}
                  className={`py-1.5 rounded-md text-xs font-semibold transition cursor-pointer ${
                    status === 'uncleared'
                      ? 'bg-white dark:bg-[#181D2B] text-slate-800 dark:text-white shadow-2xs'
                      : 'text-slate-500 hover:text-slate-700 dark:text-slate-400'
                  }`}
                >
                  Uncleared
                </button>
                <button
                  type="button"
                  onClick={() => setStatus('cleared')}
                  className={`py-1.5 rounded-md text-xs font-bold transition flex items-center justify-center gap-1 cursor-pointer ${
                    status === 'cleared'
                      ? 'bg-[#1EA85C] text-white shadow-2xs'
                      : 'text-slate-500 hover:text-slate-700 dark:text-slate-400'
                  }`}
                >
                  <Check className="w-3 h-3" />
                  Cleared
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Color Flag Picker */}
        <div className="flex items-center justify-between gap-2 pt-0.5">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1">
            <Flag className="w-3 h-3" /> Flag
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setFlag(null)}
              className={`px-2.5 py-1 rounded-full text-[11px] font-semibold transition cursor-pointer ${
                flag === null
                  ? 'bg-slate-800 text-white dark:bg-slate-200 dark:text-slate-900'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-500'
              }`}
            >
              None
            </button>
            {FLAG_COLORS.map((f) => (
              <button
                key={f.id}
                type="button"
                title={f.label}
                onClick={() => setFlag(f.id)}
                className={`h-6 w-6 rounded-full ${f.dotClass} transition cursor-pointer touch-manipulation ${
                  flag === f.id ? 'ring-2 ring-offset-2 ring-[#3B5EDA] scale-110' : 'opacity-75 hover:opacity-100'
                }`}
              />
            ))}
          </div>
        </div>

        {/* Footer Buttons */}
        <div className="flex items-center justify-between pt-2.5 border-t border-slate-100 dark:border-slate-800">
          {transaction ? (
            <button
              type="button"
              onClick={handleDelete}
              disabled={saving}
              className="px-3 py-2 rounded-lg text-xs font-semibold text-red-600 hover:bg-red-500/10 flex items-center gap-1.5 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Delete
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
              className="px-4 py-2 rounded-lg bg-[#3B5EDA] hover:bg-[#2F4EC8] text-white text-xs font-bold shadow-xs transition cursor-pointer disabled:opacity-60"
            >
              {saving ? 'Saving...' : transaction ? 'Save Changes' : 'Add Transaction'}
            </button>
          </div>
        </div>
        </form>
      </ResponsiveModal>

      {/* Custom Touch Calculator Keypad for Amount on iPad/phone */}
      <BudgetKeypad
        open={opened && keypadOpen}
        title={mode === 'income' ? 'Inflow Amount' : mode === 'transfer' ? 'Transfer Amount' : 'Transaction Amount'}
        subtitle={payee || sourceAccount?.name}
        expression={amountStr}
        previewCents={absAmountCents}
        bumps={[]}
        zIndexClass="z-[60]"
        onKey={handleKeypadKey}
        onDone={() => {
          if (absAmountCents > 0) {
            setAmountStr(centsToInputString(absAmountCents));
          }
          setKeypadOpen(false);
        }}
        onCancel={() => setKeypadOpen(false)}
      />
    </>
  );
}
