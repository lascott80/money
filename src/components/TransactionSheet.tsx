import React, { useEffect, useMemo, useState } from 'react';
import { Plus, Trash2, Flag } from 'lucide-react';
import { api } from '../lib/api';
import {
  centsToInputString,
  evaluateCurrencyExpression,
  formatCurrency,
  getTodayISO,
} from '../lib/format';
import {
  FLAG_COLORS,
  type Account,
  type CategoryGroup,
  type FlagColor,
  type PayeeInfo,
  type Transaction,
} from '../lib/types';
import { ResponsiveModal } from './ResponsiveModal';
import { CategoryCombobox } from './CategoryCombobox';
import { PayeeCombobox } from './PayeeCombobox';
import { useUndo } from '../context/UndoContext';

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

  useEffect(() => {
    if (!opened) return;
    setError('');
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
        await api.post('/api/transactions', payload);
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

  return (
    <ResponsiveModal
      opened={opened}
      title={transaction ? 'Edit Transaction' : 'New Transaction'}
      maxWidthClass="md:max-w-lg"
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} className="p-5 space-y-4">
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
          <div className="p-3 rounded-lg bg-red-500/10 text-red-600 dark:text-red-400 text-xs font-semibold">
            {error}
          </div>
        )}

        {/* Amount & Date Row */}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
              Amount ($)
            </label>
            <input
              autoFocus={!transaction}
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
              Date
            </label>
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm outline-none focus:border-[#3B5EDA]"
            />
          </div>
        </div>

        {/* Account(s) */}
        <div className={mode === 'transfer' ? 'grid grid-cols-1 sm:grid-cols-2 gap-3' : ''}>
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
              {mode === 'transfer' ? 'From Account' : 'Account'}
            </label>
            <select
              value={accountId}
              onChange={(e) => setAccountId(Number(e.target.value))}
              className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm outline-none focus:border-[#3B5EDA]"
            >
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} ({formatCurrency(a.balance)})
                </option>
              ))}
            </select>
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
        </div>

        {/* Payee with Searchable Combobox & Smart Auto-Categorization */}
        {mode !== 'transfer' && (
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
              Payee
            </label>
            <PayeeCombobox
              value={payee}
              onChange={handlePayeeChange}
              payees={payees}
              placeholder="Type to search or create payee..."
            />
          </div>
        )}

        {/* Category */}
        {((mode === 'expense' && !isSplit) || transferNeedsCategory) && (
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
              Category
            </label>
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
          </div>
        )}

        {/* Split Toggle */}
        {mode !== 'transfer' && (
          <label className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 cursor-pointer">
            <div>
              <div className="text-xs font-semibold">Split Transaction</div>
              <div className="text-[11px] text-slate-400">Divide across multiple categories</div>
            </div>
            <input
              type="checkbox"
              checked={isSplit}
              onChange={handleToggleSplit}
              className="h-4 w-4 accent-[#3B5EDA] cursor-pointer"
            />
          </label>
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

        {/* Memo & Status */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
              Status
            </label>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as 'uncleared' | 'cleared' | 'reconciled')}
              className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm outline-none focus:border-[#3B5EDA]"
            >
              <option value="uncleared">Uncleared</option>
              <option value="cleared">Cleared</option>
              <option value="reconciled">Reconciled (Locked)</option>
            </select>
          </div>
        </div>

        {/* Color Flag Picker */}
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1">
            <Flag className="w-3 h-3" /> Flag
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setFlag(null)}
              className={`px-2 py-0.5 rounded-full text-[11px] font-semibold transition cursor-pointer ${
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
                className={`h-5 w-5 rounded-full ${f.dotClass} transition cursor-pointer ${
                  flag === f.id ? 'ring-2 ring-offset-2 ring-[#3B5EDA] scale-110' : 'opacity-75 hover:opacity-100'
                }`}
              />
            ))}
          </div>
        </div>

        {/* Footer Buttons */}
        <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
          {transaction ? (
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
              className="px-4 py-2 rounded-lg bg-[#3B5EDA] hover:bg-[#2F4EC8] text-white text-xs font-bold shadow-xs transition cursor-pointer disabled:opacity-60"
            >
              {saving ? 'Saving...' : transaction ? 'Save Changes' : 'Add Transaction'}
            </button>
          </div>
        </div>
      </form>
    </ResponsiveModal>
  );
}
