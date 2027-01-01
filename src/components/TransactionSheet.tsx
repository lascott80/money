import React, { useEffect, useId, useMemo, useState } from 'react';
import {
  Plus,
  Trash2,
  Flag,
  Check,
  Lock,
  Split,
  CalendarClock,
  Paperclip,
  ExternalLink,
  FileText,
} from 'lucide-react';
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
  type TransactionAttachment,
} from '../lib/types';
import { ResponsiveModal } from './ResponsiveModal';
import { BudgetKeypad } from './BudgetKeypad';
import { TouchCurrencyField } from './TouchCurrencyField';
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
  inline?: boolean;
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
  inline = false,
  transaction,
  defaultAccountId,
  accounts,
  categoryGroups,
  payees,
  onClose,
  onSaved,
}: TransactionSheetProps) {
  const { showToast } = useUndo();
  const formId = useId();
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
  const [attachments, setAttachments] = useState<TransactionAttachment[]>([]);
  const [pendingReceipt, setPendingReceipt] = useState<File | null>(null);
  const [uploadingReceipt, setUploadingReceipt] = useState(false);

  useEffect(() => {
    if (opened) {
      setAttachments(transaction?.attachments || []);
      setPendingReceipt(null);
    }
  }, [opened, transaction]);

  const uploadAttachmentFile = async (txId: number, file: File) => {
    const form = new FormData();
    form.append('file', file);
    const res = await fetch(`/api/transactions/${txId}/attachments`, {
      method: 'POST',
      credentials: 'include',
      body: form,
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error((data as { error?: string }).error || 'Failed to upload receipt');
    }
    const data = (await res.json()) as { attachment: TransactionAttachment };
    return data.attachment;
  };

  const handleSelectAttachment = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!transaction) {
      setPendingReceipt(file);
      return;
    }
    setUploadingReceipt(true);
    setError('');
    try {
      const created = await uploadAttachmentFile(transaction.id, file);
      setAttachments((prev) => [...prev, created]);
      onSaved();
      showToast(`Attached "${created.original_name}"`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not upload receipt');
    } finally {
      setUploadingReceipt(false);
    }
  };

  const handleDeleteAttachment = async (att: TransactionAttachment) => {
    await api.del(`/api/attachments/${att.id}`);
    setAttachments((prev) => prev.filter((a) => a.id !== att.id));
    onSaved();
    showToast(`Removed "${att.original_name}"`);
  };

  const shouldUseTouchKeypad = () =>
    typeof window !== 'undefined' &&
    (window.innerWidth < 1280 || window.matchMedia('(pointer: coarse)').matches);

  const fallbackAccountId = defaultAccountId || openAccounts[0]?.id || accounts[0]?.id || 0;
  const fallbackTransferId = openAccounts.find((account) => account.id !== fallbackAccountId)?.id || 0;
  useEffect(() => {
    if (!opened) {
      setKeypadOpen(false);
      return;
    }
    setError('');
    setRepeatFreq('none');
    setAutoPost(false);
    const autoOpenPhoneKeypad =
      !transaction &&
      !inline &&
      typeof window !== 'undefined' &&
      window.innerWidth < 640 &&
      window.matchMedia('(pointer: coarse)').matches;
    setKeypadOpen(autoOpenPhoneKeypad);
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
      setMode('expense');
      setAccountId(fallbackAccountId);
      setTransferAccountId(fallbackTransferId);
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
  }, [opened, transaction, fallbackAccountId, fallbackTransferId]);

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
          const createdRes = await api.post<{ transaction?: { id: number } }>('/api/transactions', payload);
          if (pendingReceipt && createdRes.transaction?.id) {
            await uploadAttachmentFile(createdRes.transaction.id, pendingReceipt);
          }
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
        inline={inline}
        title={transaction ? 'Edit Transaction' : 'New Transaction'}
        subtitle={
          transaction?.created_by_name
            ? `Recorded by ${transaction.created_by_name}`
            : undefined
        }
        maxWidthClass="sm:max-w-lg"
        alignTop
        onClose={() => {
          setKeypadOpen(false);
          onClose();
        }}
        footer={
          <div className="space-y-2">
            {error && (
              <p role="alert" className="rounded-lg bg-money-danger-soft px-3 py-2 text-xs font-semibold text-money-danger-ink dark:bg-money-danger/10">
                {error}
              </p>
            )}
            <div className="flex items-center gap-3">
              {transaction && (
                <button
                  type="button"
                  onClick={handleDelete}
                  disabled={saving}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-xl px-3 text-sm font-semibold text-money-danger-ink hover:bg-money-danger-soft dark:hover:bg-money-danger/10 cursor-pointer disabled:opacity-60"
                >
                  <Trash2 className="size-4" />
                  Delete
                </button>
              )}
              <button
                type="submit"
                form={formId}
                disabled={saving}
                className="min-h-11 flex-1 rounded-xl bg-money-primary px-4 text-sm font-bold text-white shadow-xs hover:bg-money-primary-hover transition cursor-pointer disabled:opacity-60"
              >
                {saving ? 'Saving…' : transaction ? 'Save Changes' : 'Add Transaction'}
              </button>
            </div>
          </div>
        }
      >
        <form
          id={formId}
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
                        ? 'bg-money-positive text-white shadow-2xs'
                        : m === 'expense'
                          ? 'bg-money-navy dark:bg-money-primary text-white shadow-2xs'
                          : 'bg-money-primary text-white shadow-2xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {m}
                </button>
              );
            })}
          </div>


          {/* Hero Amount Bar (opens custom touch calculator keypad on iPad/phone) */}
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
                {mode === 'income' ? 'Inflow Amount' : mode === 'transfer' ? 'Transfer Amount' : 'Amount'}
              </div>
              <div className="text-[11px] text-money-muted mt-0.5 hidden sm:block">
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
                  ? 'text-money-positive-ink'
                  : absAmountCents === 0
                    ? 'text-money-muted'
                    : 'text-slate-900 dark:text-white'
              }`}
            >
              {mode === 'income' ? '+' : mode === 'expense' && absAmountCents > 0 ? '−' : ''}
              {formatCurrency(absAmountCents)}
            </button>

            {/* Desktop direct keyboard input */}
            <div className="hidden min-w-0 flex-1 items-center justify-end gap-1 xl:flex">
              <span
                aria-hidden="true"
                className={`shrink-0 whitespace-nowrap text-xl font-extrabold ${
                  mode === 'income'
                    ? 'text-money-positive-ink'
                    : 'text-money-muted'
                }`}
              >
                {mode === 'income' ? '+$' : mode === 'expense' ? '−$' : '$'}
              </span>
              <input
                autoFocus={!transaction && !inline && typeof window !== 'undefined' && window.innerWidth >= 1280}
                type="text"
                inputMode="decimal"
                aria-label="Amount"
                style={{ width: `${Math.max(4, amountStr.length)}ch` }}
                placeholder="0.00"
                value={amountStr}
                onFocus={(e) => e.currentTarget.select()}
                onChange={(e) => setAmountStr(e.target.value)}
                className={`min-w-0 max-w-full bg-transparent text-right text-2xl font-extrabold tabular-nums outline-none ${
                  mode === 'income'
                    ? 'text-money-positive-ink'
                    : 'text-slate-900 dark:text-white'
                }`}
              />
            </div>
          </div>

          {/* Account & Date Row (with min-w-0 to prevent iPadOS date input overflow) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="min-w-0">
              <label className="block text-[11px] font-bold uppercase tracking-wider text-money-muted mb-1">
                {mode === 'transfer' ? 'From Account' : 'Account'}
              </label>
              <select
                value={accountId}
                onFocus={() => setKeypadOpen(false)}
                onChange={(e) => setAccountId(Number(e.target.value))}
                className="w-full min-w-0 px-3 py-2 rounded-lg bg-money-field dark:bg-slate-900 border border-money-line dark:border-slate-700 text-sm outline-none focus:border-money-focus"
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
                <label className="block text-[11px] font-bold uppercase tracking-wider text-money-muted">
                  Date
                </label>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setDate(todayISO)}
                    className={`px-1.5 py-0.5 rounded text-[10px] font-semibold transition cursor-pointer ${
                      date === todayISO
                        ? 'bg-money-accent-soft text-money-accent dark:bg-money-primary/20'
                        : 'text-money-muted hover:text-slate-600'
                    }`}
                  >
                    Today
                  </button>
                  <button
                    type="button"
                    onClick={() => setDate(yesterdayISO)}
                    className={`px-1.5 py-0.5 rounded text-[10px] font-semibold transition cursor-pointer ${
                      date === yesterdayISO
                        ? 'bg-money-accent-soft text-money-accent dark:bg-money-primary/20'
                        : 'text-money-muted hover:text-slate-600'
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
                className="w-full min-w-0 max-w-full appearance-none px-3 py-2 rounded-lg bg-money-field dark:bg-slate-900 border border-money-line dark:border-slate-700 text-sm outline-none focus:border-money-focus"
              />
            </div>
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
                <label className="block text-[11px] font-bold uppercase tracking-wider text-money-muted">
                  Payee
                </label>
                {mode === 'income' && (
                  <button
                    type="button"
                    onClick={handleToggleSplit}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold transition cursor-pointer ${
                      isSplit
                        ? 'bg-money-primary text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:text-money-accent'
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
                <label className="block text-[11px] font-bold uppercase tracking-wider text-money-muted">
                  Category
                </label>
                {mode === 'expense' && (
                  <button
                    type="button"
                    onClick={handleToggleSplit}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold transition cursor-pointer ${
                      isSplit
                        ? 'bg-money-primary text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:text-money-accent'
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
          <div className="space-y-2.5 p-3 rounded-xl bg-money-field dark:bg-slate-900/60 border border-money-line dark:border-slate-800">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-money-muted">
                Split Lines
              </span>
              <span
                className={`text-xs font-bold tabular-nums ${
                  splitRemaining === 0 ? 'text-money-positive-ink' : 'text-money-caution-ink'
                }`}
              >
                Remaining: {formatCurrency(splitRemaining)}
              </span>
            </div>

            {splits.map((line, idx) => {
              const lineCents = Math.max(0, evaluateCurrencyExpression(line.amountStr));
              const fillRemainingCents = Math.max(0, splitRemaining + lineCents);
              return (
              <div
                key={idx}
                className="p-2.5 rounded-lg bg-money-paper border border-money-line space-y-2"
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
                  <TouchCurrencyField
                    title={`Split Line ${idx + 1}`}
                    subtitle={`Remaining to split: ${formatCurrency(splitRemaining)}`}
                    align="right"
                    placeholder="0.00"
                    value={line.amountStr}
                    onOpen={() => setKeypadOpen(false)}
                    quickActions={
                      fillRemainingCents > 0 && fillRemainingCents !== lineCents
                        ? [
                            {
                              label: `Remaining (${formatCurrency(fillRemainingCents)})`,
                              cents: fillRemainingCents,
                              tone: 'indigo',
                            },
                          ]
                        : []
                    }
                    onChange={(val) => {
                      const next = [...splits];
                      next[idx] = { ...next[idx], amountStr: val };
                      setSplits(next);
                    }}
                    className="w-24 min-h-[32px] text-xs font-semibold bg-money-field dark:bg-slate-900 border border-money-line dark:border-slate-700 rounded-md px-2 py-1.5"
                  />
                  {splits.length > 2 && (
                    <button
                      type="button"
                      onClick={() => setSplits(splits.filter((_, i) => i !== idx))}
                      className="p-1 text-money-muted hover:text-money-danger-ink cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                <input
                  type="text"
                  placeholder="Line memo (optional)"
                  className="w-full text-xs bg-money-field dark:bg-slate-900 border border-money-line dark:border-slate-700 rounded-md px-2 py-1 outline-none"
                  value={line.memo}
                  onChange={(e) => {
                    const next = [...splits];
                    next[idx] = { ...next[idx], memo: e.target.value };
                    setSplits(next);
                  }}
                />
              </div>
              );
            })}

            <button
              type="button"
              onClick={() => setSplits([...splits, { categoryValue: '', amountStr: '', memo: '' }])}
              className="w-full py-1.5 rounded-lg border border-dashed border-slate-300 dark:border-slate-600 text-xs font-semibold text-money-accent flex items-center justify-center gap-1 hover:bg-money-paper dark:hover:bg-slate-800 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Add Split Line
            </button>
          </div>
        )}

        {/* Schedule / Repeat Controls (New Transaction only, non-split) */}
        {!transaction && !isSplit && (
          <div className="rounded-xl bg-money-field dark:bg-slate-900 border border-money-line dark:border-slate-700 p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 shrink-0">
                <CalendarClock className="w-3.5 h-3.5 text-money-accent" />
                Repeat
              </label>
              <select
                value={repeatFreq}
                onFocus={() => setKeypadOpen(false)}
                onChange={(e) => setRepeatFreq(e.target.value as 'none' | ScheduledFrequency)}
                className="flex-1 max-w-[230px] px-2.5 py-1.5 rounded-lg bg-money-paper border border-money-line text-xs font-semibold outline-none focus:border-money-focus"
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
                <div className="text-[11px] text-money-accent font-medium">
                  {date > todayISO && repeatFreq === 'none'
                    ? `Future date — will save as a scheduled transaction for ${formatDateShort(date)}.`
                    : date > todayISO && repeatFreq !== 'none'
                      ? `Will save as a ${formatFrequency(repeatFreq, true).toLowerCase()} scheduled transaction starting ${formatDateShort(date)}.`
                      : `Enters now and schedules the next ${formatFrequency(repeatFreq as ScheduledFrequency, true).toLowerCase()} occurrence automatically.`}
                </div>
                <div className="flex items-center justify-between gap-2 pt-2 border-t border-money-line/70 dark:border-slate-800">
                  <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                    Auto-enter on due date
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={autoPost}
                    onClick={() => setAutoPost((v) => !v)}
                    className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                      autoPost ? 'bg-money-primary' : 'bg-slate-200 dark:bg-slate-700'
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
            <label className="block text-[11px] font-bold uppercase tracking-wider text-money-muted mb-1">
              Memo
            </label>
            <input
              type="text"
              placeholder="Optional note"
              value={memo}
              onFocus={() => setKeypadOpen(false)}
              onChange={(e) => setMemo(e.target.value)}
              className="w-full min-w-0 px-3 py-2 rounded-lg bg-money-field dark:bg-slate-900 border border-money-line dark:border-slate-700 text-sm outline-none focus:border-money-focus"
            />
          </div>
          <div className="min-w-0">
            <label className="block text-[11px] font-bold uppercase tracking-wider text-money-muted mb-1">
              Status
            </label>
            {status === 'reconciled' ? (
              <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-money-positive-soft/60 dark:bg-money-positive/15 border border-money-positive/25 dark:border-money-positive/30 text-xs font-bold text-money-positive-ink">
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
              <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-money-line/80 dark:border-slate-700">
                <button
                  type="button"
                  onClick={() => setStatus('uncleared')}
                  className={`py-1.5 rounded-md text-xs font-semibold transition cursor-pointer ${
                    status === 'uncleared'
                      ? 'bg-money-elevated text-money-ink shadow-2xs'
                      : 'text-money-muted hover:text-money-ink'
                  }`}
                >
                  Uncleared
                </button>
                <button
                  type="button"
                  onClick={() => setStatus('cleared')}
                  className={`py-1.5 rounded-md text-xs font-bold transition flex items-center justify-center gap-1 cursor-pointer ${
                    status === 'cleared'
                      ? 'bg-money-positive text-white shadow-2xs'
                      : 'text-money-muted hover:text-slate-700 dark:text-slate-400'
                  }`}
                >
                  <Check className="w-3 h-3" />
                  Cleared
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Receipt & Document Attachments */}
        <div className="rounded-xl bg-money-field/80 dark:bg-slate-900/70 border border-money-line dark:border-slate-800 p-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-money-muted flex items-center gap-1.5">
              <Paperclip className="w-3.5 h-3.5 text-money-accent" />
              Receipts &amp; Attachments
            </span>
            <label className="px-2.5 py-1 rounded-lg bg-money-paper dark:bg-slate-800 border border-money-line dark:border-slate-700 hover:border-money-focus text-xs font-bold text-money-accent flex items-center gap-1 transition cursor-pointer">
              <Plus className="w-3 h-3" />
              <span>{uploadingReceipt ? 'Uploading...' : 'Attach'}</span>
              <input
                type="file"
                accept="image/*,application/pdf"
                disabled={uploadingReceipt}
                onChange={handleSelectAttachment}
                className="hidden"
              />
            </label>
          </div>

          {pendingReceipt && !transaction && (
            <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-money-paper border border-money-line text-xs">
              <span className="flex items-center gap-1.5 min-w-0 truncate font-medium">
                <FileText className="w-3.5 h-3.5 text-money-accent shrink-0" />
                <span className="truncate">{pendingReceipt.name}</span>
              </span>
              <button
                type="button"
                onClick={() => setPendingReceipt(null)}
                className="text-money-muted hover:text-money-danger-ink text-[11px] font-semibold cursor-pointer"
              >
                Remove
              </button>
            </div>
          )}

          {attachments.length > 0 && (
            <div className="space-y-1.5">
              {attachments.map((att) => (
                <div
                  key={att.id}
                  className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-money-paper border border-money-line text-xs"
                >
                  <a
                    href={`/api/attachments/${att.id}`}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center gap-1.5 min-w-0 flex-1 font-semibold text-money-accent hover:underline"
                  >
                    <FileText className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{att.original_name}</span>
                    <ExternalLink className="w-3 h-3 shrink-0 opacity-75" />
                  </a>
                  <span className="text-[10px] text-money-muted tabular-nums shrink-0">
                    {Math.max(1, Math.round(att.size_bytes / 1024))} KB
                  </span>
                  <button
                    type="button"
                    onClick={() => handleDeleteAttachment(att)}
                    className="p-1 rounded text-money-muted hover:text-money-danger-ink cursor-pointer"
                    title="Delete attachment"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Color Flag Picker */}
        <div className="flex items-center justify-between gap-2 pt-0.5">
          <span className="text-[11px] font-bold uppercase tracking-wider text-money-muted flex items-center gap-1">
            <Flag className="w-3 h-3" /> Flag
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setFlag(null)}
              className={`px-2.5 py-1 rounded-full text-[11px] font-semibold transition cursor-pointer ${
                flag === null
                  ? 'bg-slate-800 text-white dark:bg-slate-200 dark:text-slate-900'
                  : 'bg-slate-100 dark:bg-slate-800 text-money-muted'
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
                  flag === f.id ? 'ring-2 ring-offset-2 ring-money-focus scale-110' : 'opacity-75 hover:opacity-100'
                }`}
              />
            ))}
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
