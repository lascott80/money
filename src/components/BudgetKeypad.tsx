import React, { useEffect } from 'react';
import { ArrowDown, ArrowUp, Check, Delete, Minus, Plus, X } from 'lucide-react';
import { formatCurrency } from '../lib/format';

export interface KeypadQuickAction {
  label: string;
  cents: number;
  tone?: 'red' | 'amber' | 'indigo';
}

interface BudgetKeypadProps {
  open: boolean;
  title: string;
  subtitle?: string;
  expression: string;
  previewCents: number;
  rtaPreviewCents?: number;
  quickActions?: KeypadQuickAction[];
  bumps?: number[];
  zIndexClass?: string;
  canPrev?: boolean;
  canNext?: boolean;
  onKey: (token: string) => void;
  onBump?: (deltaCents: number) => void;
  onQuickAmount?: (cents: number) => void;
  onPrev?: () => void;
  onNext?: () => void;
  onDone: () => void;
  onCancel: () => void;
}

export function BudgetKeypad({
  open,
  title,
  subtitle,
  expression,
  previewCents,
  rtaPreviewCents,
  quickActions = [],
  bumps = [1000, 2500, 5000, 10000, 50000],
  zIndexClass = 'z-40',
  canPrev = false,
  canNext = false,
  onKey,
  onBump,
  onQuickAmount,
  onPrev,
  onNext,
  onDone,
  onCancel,
}: BudgetKeypadProps) {
  // Support physical hardware keyboards (e.g. iPad Magic Keyboard) seamlessly while keypad is open
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.key >= '0' && e.key <= '9') {
        e.preventDefault();
        onKey(e.key);
      } else if (e.key === '.' || e.key === '+' || e.key === '-') {
        e.preventDefault();
        onKey(e.key);
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        onKey('backspace');
      } else if (e.key === 'Delete') {
        e.preventDefault();
        onKey('clear');
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (canNext && onNext) onNext();
        else onDone();
      } else if (e.key === 'Tab') {
        e.preventDefault();
        if (e.shiftKey) {
          if (canPrev && onPrev) onPrev();
        } else if (canNext && onNext) {
          onNext();
        } else {
          onDone();
        }
      } else if (e.key === 'ArrowDown' && canNext && onNext) {
        e.preventDefault();
        onNext();
      } else if (e.key === 'ArrowUp' && canPrev && onPrev) {
        e.preventDefault();
        onPrev();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, canPrev, canNext, onKey, onPrev, onNext, onDone, onCancel]);

  if (!open) return null;

  const hasMath = /[+-]/.test(expression.replace(/^-/, ''));

  const keyBtnClass =
    'h-11 rounded-xl bg-white dark:bg-[#1B2132] border border-slate-200/90 dark:border-slate-700/80 shadow-2xs text-[17px] font-bold text-slate-800 dark:text-slate-100 flex items-center justify-center select-none touch-manipulation active:scale-[0.96] active:bg-slate-100 dark:active:bg-slate-800 transition cursor-pointer';

  const opBtnClass =
    'h-11 rounded-xl bg-[#EEF2FF] dark:bg-indigo-500/20 border border-indigo-200/70 dark:border-indigo-500/30 text-[#3B5EDA] dark:text-[#8CA4FF] font-bold flex items-center justify-center select-none touch-manipulation active:scale-[0.96] transition cursor-pointer';

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      className={`fixed inset-x-0 bottom-0 ${zIndexClass} bg-[#F7F8FA]/98 dark:bg-[#131824]/98 backdrop-blur-md border-t-2 border-[#3B5EDA] shadow-[0_-12px_36px_rgba(15,23,42,0.18)] pb-[env(safe-area-inset-bottom,0px)]`}
    >
      <div className="max-w-lg mx-auto px-3 sm:px-4 pt-2.5 pb-3 space-y-2">
        {/* Top Context Row: Active Category + Live RTA + Row Stepper */}
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0 flex items-center gap-2">
            <div className="min-w-0">
              <div className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white truncate leading-tight">
                {title}
              </div>
              {subtitle && (
                <div className="text-[11px] text-slate-400 truncate leading-tight">{subtitle}</div>
              )}
            </div>
            {rtaPreviewCents !== undefined && (
              <span
                className={`px-2 py-0.5 rounded-full text-[11px] font-bold tabular-nums shrink-0 ${
                  rtaPreviewCents > 0
                    ? 'bg-[#D7F5E3] text-[#116A36] dark:bg-emerald-500/20 dark:text-emerald-300'
                    : rtaPreviewCents < 0
                      ? 'bg-[#FDE2E2] text-[#B91C1C] dark:bg-red-500/20 dark:text-red-300'
                      : 'bg-slate-200/80 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                RTA {formatCurrency(rtaPreviewCents)}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {(onPrev || onNext) && (
              <>
                <button
                  type="button"
                  disabled={!canPrev}
                  onClick={onPrev}
                  className="h-8 px-2.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold flex items-center gap-1 disabled:opacity-35 select-none touch-manipulation active:scale-95 cursor-pointer"
                  aria-label="Previous row"
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Prev</span>
                </button>
                <button
                  type="button"
                  disabled={!canNext}
                  onClick={onNext}
                  className="h-8 px-2.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold flex items-center gap-1 disabled:opacity-35 select-none touch-manipulation active:scale-95 cursor-pointer"
                  aria-label="Next row"
                >
                  <ArrowDown className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Next</span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onCancel}
              aria-label="Cancel editing"
              className="h-8 w-8 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-700 dark:text-slate-300 flex items-center justify-center select-none touch-manipulation cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Live Amount Display Strip */}
        <div className="rounded-xl bg-white dark:bg-[#0F1219] border border-slate-200 dark:border-slate-700 px-3.5 py-2 flex items-center justify-between gap-3">
          <div className="min-w-0">
            {hasMath ? (
              <div className="text-xs font-semibold text-slate-500 dark:text-slate-400 tabular-nums truncate">
                {expression}
              </div>
            ) : (
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Amount
              </div>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span className="text-xl font-extrabold tabular-nums text-[#1E2952] dark:text-white tracking-tight">
              {formatCurrency(previewCents)}
            </span>
            {expression !== '' && (
              <button
                type="button"
                onClick={() => onKey('clear')}
                className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-[11px] font-semibold text-slate-500 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 select-none touch-manipulation cursor-pointer"
              >
                Clear
              </button>
            )}
          </div>
        </div>

        {/* One-Tap Quick-Assign Chips */}
        {(quickActions.length > 0 || (bumps.length > 0 && onBump)) && (
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {quickActions.map((qa) => (
              <button
                key={qa.label}
                type="button"
                onClick={() => onQuickAmount?.(qa.cents)}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap select-none touch-manipulation active:scale-95 transition cursor-pointer ${
                  qa.tone === 'red'
                    ? 'bg-[#FDE2E2] dark:bg-red-500/20 text-[#B91C1C] dark:text-red-300'
                    : qa.tone === 'amber'
                      ? 'bg-[#FEF0C7] dark:bg-amber-500/20 text-[#9A5B04] dark:text-amber-300'
                      : 'bg-[#EEF2FF] dark:bg-indigo-500/20 text-[#3B5EDA] dark:text-[#8CA4FF]'
                }`}
              >
                {qa.label}
              </button>
            ))}
            {onBump &&
              bumps.map((inc) => (
                <button
                  key={inc}
                  type="button"
                  onClick={() => onBump(inc)}
                  className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200/90 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold tabular-nums whitespace-nowrap select-none touch-manipulation active:scale-95 transition cursor-pointer"
                >
                  +${inc / 100}
                </button>
              ))}
          </div>
        )}

        {/* Crisp 4x4 Calculator Grid */}
        <div className="grid grid-cols-4 gap-1.5">
          {['7', '8', '9'].map((d) => (
            <button key={d} type="button" onClick={() => onKey(d)} className={keyBtnClass}>
              {d}
            </button>
          ))}
          <button type="button" onClick={() => onKey('+')} aria-label="Add" className={opBtnClass}>
            <Plus className="w-4 h-4" />
          </button>

          {['4', '5', '6'].map((d) => (
            <button key={d} type="button" onClick={() => onKey(d)} className={keyBtnClass}>
              {d}
            </button>
          ))}
          <button type="button" onClick={() => onKey('-')} aria-label="Subtract" className={opBtnClass}>
            <Minus className="w-4 h-4" />
          </button>

          {['1', '2', '3'].map((d) => (
            <button key={d} type="button" onClick={() => onKey(d)} className={keyBtnClass}>
              {d}
            </button>
          ))}
          <button
            type="button"
            onClick={() => onKey('backspace')}
            aria-label="Backspace"
            className="h-11 rounded-xl bg-slate-200/80 dark:bg-slate-800 border border-slate-300/60 dark:border-slate-700 text-slate-700 dark:text-slate-200 flex items-center justify-center select-none touch-manipulation active:scale-[0.96] transition cursor-pointer"
          >
            <Delete className="w-4 h-4" />
          </button>

          <button type="button" onClick={() => onKey('.')} className={keyBtnClass}>
            .
          </button>
          <button type="button" onClick={() => onKey('0')} className={keyBtnClass}>
            0
          </button>
          <button type="button" onClick={() => onKey('00')} className={keyBtnClass}>
            00
          </button>
          <button
            type="button"
            onClick={onDone}
            className="h-11 rounded-xl bg-[#3B5EDA] hover:bg-[#2F4EC8] text-white text-sm font-bold flex items-center justify-center gap-1 shadow-xs select-none touch-manipulation active:scale-[0.96] transition cursor-pointer"
          >
            <Check className="w-4 h-4" />
            <span>Done</span>
          </button>
        </div>
      </div>
    </div>
  );
}
