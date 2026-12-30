import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Check, Plus, X } from 'lucide-react';
import type { PayeeInfo } from '../lib/types';

interface PayeeComboboxProps {
  value: string;
  onChange: (value: string, matchedPayee?: PayeeInfo) => void;
  payees: PayeeInfo[];
  /** Optional payee ID to exclude (e.g. when picking a replacement for deletion) */
  excludeId?: number;
  allowCreate?: boolean;
  placeholder?: string;
  size?: 'xs' | 'sm' | 'md';
  className?: string;
  disabled?: boolean;
  autoFocus?: boolean;
}

export function PayeeCombobox({
  value,
  onChange,
  payees,
  excludeId,
  allowCreate = true,
  placeholder = 'Type or select payee...',
  size = 'md',
  className = '',
  disabled = false,
  autoFocus = false,
}: PayeeComboboxProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState(value);
  const [highlightIdx, setHighlightIdx] = useState(0);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number; width: number; openUp: boolean } | null>(null);

  const triggerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  // Sync external value changes when dropdown isn't actively being typed into
  useEffect(() => {
    if (!open) {
      setQuery(value);
    }
  }, [value, open]);

  const availablePayees = useMemo(
    () => (excludeId ? payees.filter((p) => p.id !== excludeId) : payees),
    [payees, excludeId]
  );

  const trimmedQuery = query.trim();

  const filteredPayees = useMemo(() => {
    const q = trimmedQuery.toLowerCase();
    if (!q) return availablePayees;
    const tokens = q.split(/\s+/);
    return availablePayees.filter((p) => {
      const hay = `${p.name} ${p.default_category_name || ''}`.toLowerCase();
      return tokens.every((t) => hay.includes(t));
    });
  }, [availablePayees, trimmedQuery]);

  const hasExactMatch = useMemo(() => {
    if (!trimmedQuery) return true;
    const lower = trimmedQuery.toLowerCase();
    return availablePayees.some((p) => p.name.toLowerCase() === lower);
  }, [availablePayees, trimmedQuery]);

  const showCreateRow = allowCreate && trimmedQuery.length > 0 && !hasExactMatch;
  const totalItems = filteredPayees.length + (showCreateRow ? 1 : 0);

  const updateMenuPosition = () => {
    if (!triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    const openUp = spaceBelow < 250 && rect.top > 250;
    const minWidth = Math.max(rect.width, 230);
    const maxLeft = Math.max(8, window.innerWidth - minWidth - 8);
    setMenuPos({
      top: openUp ? rect.top - 4 : rect.bottom + 4,
      left: Math.min(rect.left, maxLeft),
      width: minWidth,
      openUp,
    });
  };

  useEffect(() => {
    if (!open) return;
    updateMenuPosition();
    setHighlightIdx(0);

    const onScrollOrResize = () => updateMenuPosition();
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || listRef.current?.contains(target)) return;
      setOpen(false);
      if (!allowCreate) {
        setQuery(value);
      }
    };

    window.addEventListener('resize', onScrollOrResize);
    window.addEventListener('scroll', onScrollOrResize, true);
    document.addEventListener('mousedown', onMouseDown);
    return () => {
      window.removeEventListener('resize', onScrollOrResize);
      window.removeEventListener('scroll', onScrollOrResize, true);
      document.removeEventListener('mousedown', onMouseDown);
    };
  }, [open, allowCreate, value]);

  useEffect(() => {
    setHighlightIdx(0);
  }, [query]);

  useEffect(() => {
    if (!open || !listRef.current) return;
    const el = listRef.current.querySelector<HTMLElement>(`[data-payee-idx="${highlightIdx}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  }, [highlightIdx, open]);

  const choosePayee = (p: PayeeInfo) => {
    setQuery(p.name);
    onChange(p.name, p);
    setOpen(false);
  };

  const chooseCreate = () => {
    if (!trimmedQuery) return;
    setQuery(trimmedQuery);
    onChange(trimmedQuery, undefined);
    setOpen(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!open) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setOpen(true);
      }
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightIdx((i) => Math.min(Math.max(0, totalItems - 1), i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightIdx((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      if (showCreateRow && highlightIdx === 0) {
        chooseCreate();
      } else {
        const listIdx = showCreateRow ? highlightIdx - 1 : highlightIdx;
        const target = filteredPayees[listIdx];
        if (target) choosePayee(target);
        else if (allowCreate) chooseCreate();
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      if (!allowCreate) setQuery(value);
      inputRef.current?.blur();
    } else if (e.key === 'Tab') {
      setOpen(false);
      if (!allowCreate) setQuery(value);
    }
  };

  const sizeClass =
    size === 'xs'
      ? 'px-2 py-1 text-[11px] rounded'
      : size === 'sm'
        ? 'px-2 py-1 text-xs rounded'
        : 'px-3 py-2 text-sm rounded-lg';

  return (
    <div ref={triggerRef} className={`relative ${className}`}>
      <div className="relative flex items-center">
        <input
          ref={inputRef}
          autoFocus={autoFocus}
          type="text"
          disabled={disabled}
          value={query}
          placeholder={placeholder}
          onFocus={() => {
            if (!disabled) setOpen(true);
          }}
          onClick={() => {
            if (!disabled && !open) setOpen(true);
          }}
          onChange={(e) => {
            const next = e.target.value;
            setQuery(next);
            if (!open) setOpen(true);
            if (allowCreate) {
              const exact = availablePayees.find((p) => p.name.toLowerCase() === next.trim().toLowerCase());
              onChange(next, exact);
            }
          }}
          onKeyDown={handleKeyDown}
          className={`w-full pr-7 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 outline-none focus:border-[#3B5EDA] disabled:opacity-50 ${sizeClass}`}
        />
        {query && !disabled ? (
          <button
            type="button"
            tabIndex={-1}
            onMouseDown={(e) => {
              e.preventDefault();
              setQuery('');
              onChange('', undefined);
              setOpen(true);
              inputRef.current?.focus();
            }}
            className="absolute right-2 text-slate-400 hover:text-slate-600 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        ) : (
          <ChevronDown
            className={`w-3.5 h-3.5 text-slate-400 absolute right-2 pointer-events-none transition ${
              open ? 'rotate-180 text-[#3B5EDA]' : ''
            }`}
          />
        )}
      </div>

      {open &&
        menuPos &&
        createPortal(
          <div
            ref={listRef}
            style={{
              position: 'fixed',
              left: menuPos.left,
              width: menuPos.width,
              ...(menuPos.openUp
                ? { bottom: window.innerHeight - menuPos.top }
                : { top: menuPos.top }),
            }}
            className="z-[80] max-h-64 overflow-y-auto rounded-xl bg-white dark:bg-[#181D2B] border border-slate-200 dark:border-slate-700 shadow-xl py-1 text-xs"
          >
            {showCreateRow && (
              <button
                type="button"
                data-payee-idx={0}
                onMouseEnter={() => setHighlightIdx(0)}
                onMouseDown={(e) => {
                  e.preventDefault();
                  chooseCreate();
                }}
                className={`w-full px-3 py-2 text-left flex items-center gap-1.5 border-b border-slate-100 dark:border-slate-800 transition cursor-pointer ${
                  highlightIdx === 0
                    ? 'bg-[#EEF2FF] dark:bg-[#24305A] text-[#3B5EDA] dark:text-[#8CA4FF]'
                    : 'text-[#3B5EDA] dark:text-[#7A94FF]'
                }`}
              >
                <Plus className="w-3.5 h-3.5 shrink-0" />
                <span className="font-semibold truncate">Create &ldquo;{trimmedQuery}&rdquo;</span>
              </button>
            )}

            {filteredPayees.length === 0 ? (
              !showCreateRow && (
                <div className="px-3 py-4 text-center text-slate-400">
                  {trimmedQuery ? `No payee matching "${trimmedQuery}"` : 'No saved payees yet'}
                </div>
              )
            ) : (
              filteredPayees.map((p, i) => {
                const flatIdx = showCreateRow ? i + 1 : i;
                const isHighlighted = flatIdx === highlightIdx;
                const isSelected = p.name.toLowerCase() === value.trim().toLowerCase();
                return (
                  <button
                    key={p.id}
                    type="button"
                    data-payee-idx={flatIdx}
                    onMouseEnter={() => setHighlightIdx(flatIdx)}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      choosePayee(p);
                    }}
                    className={`w-full px-3 py-1.5 text-left flex items-center justify-between gap-2 transition cursor-pointer ${
                      isHighlighted
                        ? 'bg-[#EEF2FF] dark:bg-[#24305A] text-[#3B5EDA] dark:text-[#8CA4FF]'
                        : 'text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className={`truncate ${isSelected ? 'font-bold' : 'font-medium'}`}>{p.name}</div>
                      {p.default_is_income === 1 ? (
                        <div className="text-[10px] text-emerald-600 dark:text-emerald-400 truncate">
                          Auto: Income
                        </div>
                      ) : p.default_category_name ? (
                        <div className="text-[10px] text-slate-400 truncate">
                          Auto: {p.default_category_name}
                        </div>
                      ) : null}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {p.use_count > 0 && (
                        <span className="text-[10px] text-slate-400 tabular-nums">{p.use_count}</span>
                      )}
                      {isSelected && <Check className="w-3.5 h-3.5 text-[#3B5EDA]" />}
                    </div>
                  </button>
                );
              })
            )}
          </div>,
          document.body
        )}
    </div>
  );
}
