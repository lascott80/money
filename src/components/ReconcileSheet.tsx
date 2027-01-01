import React, { useEffect, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { api } from '../lib/api';
import { formatCurrency, evaluateCurrencyExpression, centsToInputString } from '../lib/format';
import type { Account } from '../lib/types';
import { ResponsiveModal } from './ResponsiveModal';
import { BudgetKeypad } from './BudgetKeypad';

interface ReconcileSheetProps {
  opened: boolean;
  inline?: boolean;
  initialClearedBalance?: number;
  account: Account | null;
  onClose: () => void;
  onReconciled: () => void;
}

export function ReconcileSheet({ opened, inline = false, initialClearedBalance, account, onClose, onReconciled }: ReconcileSheetProps) {
  const [targetInput, setTargetInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [keypadOpen, setKeypadOpen] = useState(false);
  const [keypadFresh, setKeypadFresh] = useState(true);

  const startingBalance = initialClearedBalance ?? account?.cleared_balance;
  useEffect(() => {
    if (!opened) {
      setKeypadOpen(false);
      return;
    }
    if (startingBalance !== undefined) {
      setTargetInput(centsToInputString(startingBalance));
      setError('');
      setKeypadOpen(false);
      setKeypadFresh(true);
    }
  }, [opened, startingBalance]);

  if (!account) return null;

  const targetCents = evaluateCurrencyExpression(targetInput);
  const diff = targetCents - account.cleared_balance;

  const handleKeypadKey = (token: string) => {
    if (token === 'clear') {
      setTargetInput('');
      setKeypadFresh(false);
      return;
    }
    if (token === 'backspace') {
      setKeypadFresh(false);
      setTargetInput((prev) => prev.slice(0, -1));
      return;
    }
    if (token === '+' || token === '-') {
      setKeypadFresh(false);
      setTargetInput((prev) => {
        const trimmed = prev.trim();
        if (!trimmed) return token === '-' ? '-' : '';
        if (trimmed.endsWith('+') || trimmed.endsWith('-')) return `${trimmed.slice(0, -1)}${token}`;
        return `${trimmed}${token}`;
      });
      return;
    }
    setTargetInput((prev) => {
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
    <>
      <ResponsiveModal
        opened={opened}
        inline={inline}
        title={`Reconcile ${account.name}`}
        maxWidthClass="sm:max-w-md"
        alignTop
        onClose={() => {
          setKeypadOpen(false);
          onClose();
        }}
      >
        <div className={`p-5 space-y-4 ${keypadOpen ? 'pb-60' : ''}`}>
          <div className="sticky top-0 z-10 p-4 rounded-xl bg-money-field dark:bg-slate-900 border border-money-line dark:border-slate-800 space-y-2 text-xs">
            <div className="flex justify-between">
              <span className="text-money-muted">Cleared Balance in Money</span>
              <span className="font-bold tabular-nums">{formatCurrency(account.cleared_balance)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-money-muted">Uncleared Transactions</span>
              <span className="tabular-nums text-slate-600 dark:text-slate-400">
                {formatCurrency(account.uncleared_balance)}
              </span>
            </div>
            <div className="flex justify-between pt-2 border-t border-money-line dark:border-slate-800">
              <span className="font-semibold text-slate-600 dark:text-slate-300">Difference</span>
              <span
                className={`font-bold tabular-nums ${
                  diff === 0 ? 'text-money-positive-ink' : 'text-money-caution-ink'
                }`}
              >
                {formatCurrency(diff, { showSign: true })}
              </span>
            </div>
          </div>

          {error && (
            <div className="p-3 rounded-lg bg-money-danger/10 text-money-danger-ink text-xs font-semibold">
              {error}
            </div>
          )}

          {/* Hero Bank Balance Input (uses custom touch keypad on iPad/phone) */}
          <div
            className={`rounded-xl border px-3.5 py-2.5 flex items-center justify-between gap-3 transition ${
              keypadOpen
                ? 'border-money-focus ring-2 ring-money-focus/15 bg-money-accent-soft/60 dark:bg-money-primary/10'
                : 'border-money-line dark:border-slate-700 bg-money-field dark:bg-slate-900'
            }`}
          >
            <div>
              <div className="text-[10px] font-bold uppercase tracking-wider text-money-muted leading-none">
                Bank Cleared Balance
              </div>
              <div className="text-[11px] text-money-muted mt-0.5 hidden sm:block">
                Tap to match your bank statement
              </div>
            </div>

            {!inline && (
              <button
                type="button"
                onClick={() => {
                  setKeypadFresh(true);
                  setKeypadOpen(true);
                }}
                className="xl:hidden flex-1 text-right text-xl font-extrabold tabular-nums text-slate-900 dark:text-white cursor-pointer select-none touch-manipulation"
              >
                {formatCurrency(targetCents)}
              </button>
            )}

            <input
              autoFocus={inline || (typeof window !== 'undefined' && window.innerWidth >= 1280)}
              aria-label="Statement balance"
              type="text"
              inputMode="decimal"
              placeholder="0.00"
              value={targetInput}
              onFocus={(e) => e.currentTarget.select()}
              onChange={(e) => setTargetInput(e.target.value)}
              className={`w-32 min-w-0 rounded-sm bg-transparent text-right text-xl font-extrabold tabular-nums ${inline ? 'block' : 'hidden xl:block'}`}
            />
          </div>

          {diff === 0 ? (
            <div className="space-y-3">
              <div className="p-3 rounded-xl bg-money-positive-soft/60 dark:bg-money-positive/15 text-money-positive-ink text-xs font-semibold flex items-center justify-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                Cleared balance matches! Ready to lock as Reconciled.
              </div>
              <button
                type="button"
                disabled={saving}
                onClick={() => handleReconcile(false)}
                className="w-full py-2.5 px-4 rounded-xl bg-money-positive hover:bg-money-positive-hover text-white text-xs font-bold shadow-xs cursor-pointer disabled:opacity-60"
              >
                {saving ? 'Reconciling...' : 'Finish & Lock Reconciled'}
              </button>
            </div>
          ) : (
            <div className="space-y-2.5">
              <p className="text-xs text-money-muted dark:text-slate-400 text-center">
                Off by{' '}
                <span className="font-bold text-slate-800 dark:text-slate-200">
                  {formatCurrency(Math.abs(diff))}
                </span>
                . Review uncleared items first, or create an automatic adjustment.
              </p>
              <button
                type="button"
                disabled={saving}
                onClick={() => handleReconcile(true)}
                className="w-full py-2.5 px-4 rounded-xl bg-money-primary hover:bg-money-primary-hover text-white text-xs font-bold shadow-xs cursor-pointer disabled:opacity-60"
              >
                {saving
                  ? 'Adjusting...'
                  : `Create ${formatCurrency(diff, { showSign: true })} Adjustment & Reconcile`}
              </button>
              <button
                type="button"
                onClick={() => {
                  setKeypadOpen(false);
                  onClose();
                }}
                className="w-full py-2 px-4 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold cursor-pointer"
              >
                Review Transactions First
              </button>
            </div>
          )}
        </div>
      </ResponsiveModal>

      <BudgetKeypad
        open={opened && keypadOpen}
        title="Bank Cleared Balance"
        subtitle={account.name}
        expression={targetInput}
        previewCents={targetCents}
        bumps={[]}
        zIndexClass="z-[60]"
        onKey={handleKeypadKey}
        onDone={() => {
          setTargetInput(centsToInputString(targetCents));
          setKeypadOpen(false);
        }}
        onCancel={() => setKeypadOpen(false)}
      />
    </>
  );
}
