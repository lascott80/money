import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { centsToInputString, evaluateCurrencyExpression, formatCurrency } from '../lib/format';
import { BudgetKeypad, type KeypadQuickAction } from './BudgetKeypad';
import { isEscapeEvent, markEscapeHandledOnKeyDown } from '../lib/escapeKey';

export function shouldUseTouchCurrencyKeypad(): boolean {
  return (
    typeof window !== 'undefined' &&
    (window.innerWidth < 1280 || window.matchMedia('(pointer: coarse)').matches)
  );
}

interface TouchCurrencyFieldProps {
  value: string;
  onChange: (next: string) => void;
  onCommit?: (cents: number) => void;
  onOpen?: () => void;
  title: string;
  subtitle?: string;
  placeholder?: string;
  allowNegative?: boolean;
  allowEmpty?: boolean;
  autoFocus?: boolean;
  commitOnEnter?: boolean;
  align?: 'left' | 'right';
  showDollarPrefix?: boolean;
  quickActions?: KeypadQuickAction[];
  bumps?: number[];
  className?: string;
}

export function TouchCurrencyField({
  value,
  onChange,
  onCommit,
  onOpen,
  title,
  subtitle,
  placeholder = '0.00',
  allowNegative = false,
  allowEmpty = true,
  autoFocus = false,
  commitOnEnter = false,
  align = 'left',
  showDollarPrefix = false,
  quickActions = [],
  bumps = [1000, 2500, 5000, 10000],
  className = '',
}: TouchCurrencyFieldProps) {
  const [open, setOpen] = useState(false);
  const [fresh, setFresh] = useState(true);
  const [initialVal, setInitialVal] = useState('');
  const btnRef = useRef<HTMLButtonElement>(null);

  const rawCents = evaluateCurrencyExpression(value);
  const previewCents = allowNegative ? rawCents : Math.max(0, rawCents);

  // Intercept Escape before ResponsiveModal closes the parent sheet (both keydown and keyup for macOS Safari Full-Screen)
  useEffect(() => {
    if (!open) return;
    const onKeyDownCapture = (e: KeyboardEvent) => {
      if (isEscapeEvent(e)) {
        markEscapeHandledOnKeyDown();
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        onChange(initialVal);
        setOpen(false);
      }
    };
    const onKeyUpCapture = (e: KeyboardEvent) => {
      if (isEscapeEvent(e)) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        onChange(initialVal);
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDownCapture, true);
    window.addEventListener('keyup', onKeyUpCapture, true);
    return () => {
      window.removeEventListener('keydown', onKeyDownCapture, true);
      window.removeEventListener('keyup', onKeyUpCapture, true);
    };
  }, [open, initialVal, onChange]);

  const openKeypad = () => {
    onOpen?.();
    setInitialVal(value);
    setFresh(true);
    setOpen(true);
    requestAnimationFrame(() => {
      btnRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  };

  const finishKeypad = (nextStr?: string) => {
    const strToEval = nextStr !== undefined ? nextStr : value;
    const evaluated = evaluateCurrencyExpression(strToEval);
    const finalCents = allowNegative ? evaluated : Math.max(0, evaluated);
    const normalized =
      allowEmpty && strToEval.trim() === ''
        ? ''
        : centsToInputString(finalCents);
    if (normalized !== value) {
      onChange(normalized);
    }
    setOpen(false);
    onCommit?.(finalCents);
  };

  const cancelKeypad = () => {
    onChange(initialVal);
    setOpen(false);
  };

  const handleKey = (token: string) => {
    if (token === 'clear') {
      setFresh(false);
      onChange('');
      return;
    }
    if (token === 'backspace') {
      setFresh(false);
      onChange(value.slice(0, -1));
      return;
    }
    if (token === '+' || token === '-') {
      setFresh(false);
      const trimmed = value.trim();
      if (!trimmed) {
        if (token === '-' && allowNegative) {
          onChange('-');
        }
        return;
      }
      if (trimmed === '-') {
        if (token === '+') onChange('');
        return;
      }
      if (trimmed.endsWith('+') || trimmed.endsWith('-')) {
        onChange(`${trimmed.slice(0, -1)}${token}`);
        return;
      }
      onChange(`${trimmed}${token}`);
      return;
    }

    const base = fresh ? '' : value;
    const unsigned = base.replace(/^-/, '');
    const parts = unsigned.split(/[+-]/);
    const currentSegment = parts[parts.length - 1] ?? '';

    if (token === '.') {
      if (currentSegment.includes('.')) {
        if (fresh) onChange('0.');
        setFresh(false);
        return;
      }
      onChange(currentSegment === '' ? `${base}0.` : `${base}.`);
      setFresh(false);
      return;
    }

    const dotIdx = currentSegment.indexOf('.');
    if (dotIdx !== -1) {
      const decimals = currentSegment.length - dotIdx - 1;
      if (decimals >= 2) return;
      if (token === '00') {
        onChange(decimals === 1 ? `${base}0` : `${base}00`);
        setFresh(false);
        return;
      }
    }

    if (currentSegment === '0' && (token === '0' || token === '00')) {
      setFresh(false);
      return;
    }
    if (currentSegment === '' && token === '00') {
      setFresh(false);
      return;
    }
    onChange(`${base}${token}`);
    setFresh(false);
  };

  const handleBump = (deltaCents: number) => {
    const next = allowNegative ? previewCents + deltaCents : Math.max(0, previewCents + deltaCents);
    onChange(centsToInputString(next));
    setFresh(false);
  };

  const handleQuickAmount = (cents: number) => {
    const nextStr = centsToInputString(cents);
    onChange(nextStr);
    setFresh(false);
  };

  const effectiveQuickActions: KeypadQuickAction[] = allowNegative && previewCents !== 0
    ? [
        {
          label: previewCents > 0 ? 'Make Negative (Debt)' : 'Make Positive',
          cents: -previewCents,
          tone: previewCents > 0 ? 'red' : 'indigo',
        },
        ...quickActions,
      ]
    : quickActions;

  const isTouch = shouldUseTouchCurrencyKeypad();
  const hasValue = value.trim() !== '';

  return (
    <>
      {isTouch ? (
        <button
          ref={btnRef}
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            if (open) finishKeypad();
            else openKeypad();
          }}
          className={`relative flex items-center ${
            align === 'right' ? 'justify-end text-right' : 'justify-between text-left'
          } tabular-nums transition cursor-pointer select-none touch-manipulation ${
            open
              ? 'border-money-focus ring-2 ring-money-focus/20 bg-money-accent-soft/60 dark:bg-money-primary/15'
              : ''
          } ${className}`}
        >
          {showDollarPrefix && (
            <span className="text-xs font-semibold text-money-muted mr-1.5 shrink-0">$</span>
          )}
          <span
            className={`truncate ${
              hasValue
                ? previewCents < 0
                  ? 'text-money-danger-ink dark:text-rose-300 font-bold'
                  : 'text-slate-900 dark:text-slate-100'
                : 'text-slate-400 dark:text-slate-500 font-normal'
            }`}
          >
            {hasValue
              ? open && /[+-]/.test(value.replace(/^-/, ''))
                ? `${value} = ${formatCurrency(previewCents)}`
                : centsToInputString(previewCents)
              : placeholder}
          </span>
        </button>
      ) : (
        <div className="relative">
          {showDollarPrefix && (
            <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-xs font-semibold text-money-muted">
              $
            </span>
          )}
          <input
            autoFocus={autoFocus}
            type="text"
            inputMode="decimal"
            placeholder={placeholder}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onBlur={() => {
              if (!onCommit) return;
              const evaluated = evaluateCurrencyExpression(value);
              const finalCents = allowNegative ? evaluated : Math.max(0, evaluated);
              onCommit(finalCents);
            }}
            onKeyDown={(e) => {
              if (commitOnEnter && e.key === 'Enter') {
                e.preventDefault();
                (e.currentTarget as HTMLInputElement).blur();
              }
            }}
            className={`${showDollarPrefix ? 'pl-6' : ''} ${
              align === 'right' ? 'text-right' : 'text-left'
            } tabular-nums outline-none focus:border-money-focus ${className}`}
          />
        </div>
      )}

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <>
            <div
              className="fixed inset-0 z-[59] bg-transparent"
              onClick={(e) => {
                e.stopPropagation();
                finishKeypad();
              }}
            />
            <BudgetKeypad
              open={open}
              title={title}
              subtitle={subtitle}
              expression={value}
              previewCents={previewCents}
              quickActions={effectiveQuickActions}
              bumps={bumps}
              zIndexClass="z-[60]"
              onKey={handleKey}
              onBump={bumps.length > 0 ? handleBump : undefined}
              onQuickAmount={handleQuickAmount}
              onDone={() => finishKeypad()}
              onCancel={cancelKeypad}
            />
          </>,
          document.body
        )}
    </>
  );
}
