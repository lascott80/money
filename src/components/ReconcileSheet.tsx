import React, { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { formatCurrency, evaluateCurrencyExpression, centsToInputString } from '../lib/format';
import type { Account } from '../lib/types';
import { ResponsiveModal } from './ResponsiveModal';

interface ReconcileSheetProps {
  opened: boolean;
  account: Account | null;
  onClose: () => void;
  onReconciled: () => void;
}

export function ReconcileSheet({ opened, account, onClose, onReconciled }: ReconcileSheetProps) {
  const [targetInput, setTargetInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (opened && account) {
      setTargetInput(centsToInputString(account.cleared_balance));
      setError('');
    }
  }, [opened, account]);

  if (!account) return null;

  const targetCents = evaluateCurrencyExpression(targetInput);
  const diff = targetCents - account.cleared_balance;

  const handleReconcile = async (createAdjustment: boolean) => {
    setSaving(true);
    setError('');
    try {
      await api.post(`/api/accounts/${account.id}/reconcile`, {
        target_balance: targetCents,
        create_adjustment: createAdjustment,
      });
      onReconciled();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Reconciliation failed');
    } finally {
      setSaving(false);
    }
  };

  return (
    <ResponsiveModal
      opened={opened}
      title={`Reconcile ${account.name}`}
      maxWidthClass="md:max-w-md"
      onClose={onClose}
    >
      <div className="p-5 space-y-4">
        <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2 text-xs">
          <div className="flex justify-between">
            <span className="text-slate-500">Cleared Balance in Money</span>
            <span className="font-bold tabular-nums">{formatCurrency(account.cleared_balance)}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-500">Uncleared Transactions</span>
            <span className="tabular-nums text-slate-600 dark:text-slate-400">
              {formatCurrency(account.uncleared_balance)}
            </span>
          </div>
          <div className="flex justify-between pt-2 border-t border-slate-200 dark:border-slate-800">
            <span className="font-semibold text-slate-600 dark:text-slate-300">Difference</span>
            <span
              className={`font-bold tabular-nums ${
                diff === 0 ? 'text-[#116A36] dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'
              }`}
            >
              {formatCurrency(diff, { showSign: true })}
            </span>
          </div>
        </div>

        {error && (
          <div className="p-3 rounded-lg bg-red-500/10 text-red-600 dark:text-red-400 text-xs font-semibold">
            {error}
          </div>
        )}

        <div>
          <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
            Current Cleared Balance at Bank ($)
          </label>
          <input
            autoFocus
            type="text"
            inputMode="decimal"
            placeholder="0.00"
            value={targetInput}
            onChange={(e) => setTargetInput(e.target.value)}
            className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-base font-bold tabular-nums outline-none focus:border-[#3B5EDA]"
          />
        </div>

        {diff === 0 ? (
          <div className="space-y-3">
            <p className="text-xs text-[#116A36] dark:text-emerald-400 text-center font-medium">
              Your cleared balance matches! Locking cleared transactions as Reconciled.
            </p>
            <button
              type="button"
              disabled={saving}
              onClick={() => handleReconcile(false)}
              className="w-full py-2.5 px-4 rounded-xl bg-[#1EA85C] hover:bg-[#178F4D] text-white text-xs font-bold shadow-xs cursor-pointer disabled:opacity-60"
            >
              {saving ? 'Reconciling...' : 'Finish & Lock Reconciled'}
            </button>
          </div>
        ) : (
          <div className="space-y-2.5">
            <p className="text-xs text-slate-500 dark:text-slate-400 text-center">
              Off by <span className="font-bold text-slate-800 dark:text-slate-200">{formatCurrency(Math.abs(diff))}</span>.
              Review uncleared items first, or create an automatic adjustment.
            </p>
            <button
              type="button"
              disabled={saving}
              onClick={() => handleReconcile(true)}
              className="w-full py-2.5 px-4 rounded-xl bg-[#3B5EDA] hover:bg-[#2F4EC8] text-white text-xs font-bold shadow-xs cursor-pointer disabled:opacity-60"
            >
              {saving ? 'Adjusting...' : `Create ${formatCurrency(diff, { showSign: true })} Adjustment & Reconcile`}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="w-full py-2 px-4 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold cursor-pointer"
            >
              Review Transactions First
            </button>
          </div>
        )}
      </div>
    </ResponsiveModal>
  );
}
