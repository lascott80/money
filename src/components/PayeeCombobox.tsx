import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Check, Plus, X } from 'lucide-react';
import type { PayeeInfo } from '../lib/types';
import { isEscapeEvent, markEscapeHandledOnKeyDown } from '../lib/escapeKey';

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
  const [hasNavigated, setHasNavigated] = useState(false);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number; width: number; maxHeight: number; openUp: boolean } | null>(null);

  const triggerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const openRef = useRef(open);
  openRef.current = open;
  const interactingInsideRef = useRef(false);

  const markInteractingInside = () => {
    interactingInsideRef.current = true;
    const onRelease = () => {
      window.removeEventListener('pointerup', onRelease, true);
      window.removeEventListener('mouseup', onRelease, true);
      window.removeEventListener('touchend', onRelease, true);
      window.setTimeout(() => {
        interactingInsideRef.current = false;
        if (
          openRef.current &&
          inputRef.current &&
          document.activeElement !== inputRef.current &&
          inputRef.current.getClientRects().length > 0
        ) {
          inputRef.current.focus({ preventScroll: true });
        }
      }, 0);
    };
    window.addEventListener('pointerup', onRelease, true);
    window.addEventListener('mouseup', onRelease, true);
    window.addEventListener('touchend', onRelease, true);
  };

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
    if (rect.width === 0 && rect.height === 0) {
      setMenuPos(null);
      return;
    }
    const vv = window.visualViewport;
    const viewTop = vv ? vv.offsetTop : 0;
    const viewBottom = vv ? vv.offsetTop + vv.height : window.innerHeight;
    const viewWidth = vv ? vv.width : window.innerWidth;
    const spaceBelow = viewBottom - rect.bottom - 8;
    const spaceAbove = rect.top - viewTop - 8;
    const openUp = spaceBelow < 180 && spaceAbove > spaceBelow;
    const isPhone = viewWidth < 640;
    const minWidth = isPhone
      ? Math.min(viewWidth - 16, Math.max(rect.width, 260))
      : Math.max(rect.width, 230);
    const maxLeft = Math.max(8, viewWidth - minWidth - 8);
    const availSpace = openUp ? spaceAbove : spaceBelow;
    setMenuPos({
      top: openUp ? rect.top - 4 : rect.bottom + 4,
      left: isPhone ? Math.max(8, Math.min(rect.left, maxLeft)) : Math.min(rect.left, maxLeft),
      width: minWidth,
      maxHeight: Math.max(132, Math.min(264, availSpace)),
      openUp,
    });
  };

  const closeAndReset = () => {
    if (!openRef.current) return;
    openRef.current = false;
    setOpen(false);
    setHasNavigated(false);
    if (!allowCreate) setQuery(value);
    inputRef.current?.blur();
  };

  useEffect(() => {
    if (!open) return;
    if (!triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) return;

    type CloseWatcherLike = {
      onclose: (() => void) | null;
      destroy: () => void;
    };
    const CW = (window as unknown as { CloseWatcher?: new () => CloseWatcherLike }).CloseWatcher;
    if (!CW) return;

    let watcher: CloseWatcherLike | null = null;
    try {
      watcher = new CW();
      watcher.onclose = () => {
        markEscapeHandledOnKeyDown();
        closeAndReset();
      };
    } catch {
      watcher = null;
    }
    return () => {
      watcher?.destroy();
    };
  }, [open, allowCreate, value]);

  useEffect(() => {
    if (!open) return;
    const isVisible = () => {
      if (!triggerRef.current) return false;
      const rect = triggerRef.current.getBoundingClientRect();
      return rect.width > 0 || rect.height > 0;
    };
    const onKeyDownCapture = (e: KeyboardEvent) => {
      if (!isEscapeEvent(e) || !isVisible()) return;
      markEscapeHandledOnKeyDown();
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      closeAndReset();
    };
    const onKeyUpCapture = (e: KeyboardEvent) => {
      if (!isEscapeEvent(e) || !isVisible()) return;
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      closeAndReset();
    };
    window.addEventListener('keydown', onKeyDownCapture, true);
    window.addEventListener('keyup', onKeyUpCapture, true);
    return () => {
      window.removeEventListener('keydown', onKeyDownCapture, true);
      window.removeEventListener('keyup', onKeyUpCapture, true);
    };
  }, [open, allowCreate, value]);

  useEffect(() => {
    if (!open) return;
    updateMenuPosition();
    setHighlightIdx(0);
    setHasNavigated(false);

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
    window.visualViewport?.addEventListener('resize', onScrollOrResize);
    window.visualViewport?.addEventListener('scroll', onScrollOrResize);
    document.addEventListener('mousedown', onMouseDown);
    return () => {
      window.removeEventListener('resize', onScrollOrResize);
      window.removeEventListener('scroll', onScrollOrResize, true);
      window.visualViewport?.removeEventListener('resize', onScrollOrResize);
      window.visualViewport?.removeEventListener('scroll', onScrollOrResize);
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
    openRef.current = false;
    setQuery(p.name);
    onChange(p.name, p);
    setOpen(false);
  };

  const chooseCreate = () => {
    if (!trimmedQuery) return;
    openRef.current = false;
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
      setHasNavigated(true);
      setHighlightIdx((i) => Math.min(Math.max(0, totalItems - 1), i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHasNavigated(true);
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
    } else if (isEscapeEvent(e)) {
      markEscapeHandledOnKeyDown();
      e.preventDefault();
      e.stopPropagation();
      closeAndReset();
    } else if (e.key === 'Tab') {
      if (hasNavigated || (!allowCreate && trimmedQuery.length > 0)) {
        if (showCreateRow && highlightIdx === 0) {
          chooseCreate();
          return;
        }
        const listIdx = showCreateRow ? highlightIdx - 1 : highlightIdx;
        const target = filteredPayees[listIdx];
        if (target) {
          choosePayee(target);
          return;
        }
      }
      setOpen(false);
      setHasNavigated(false);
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
    <div
      ref={triggerRef}
      onPointerDownCapture={markInteractingInside}
      onMouseDownCapture={markInteractingInside}
      onTouchStartCapture={markInteractingInside}
      className={`relative ${className}`}
    >
      <div className="relative flex items-center">
        <input
          ref={inputRef}
          autoFocus={autoFocus}
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-autocomplete="list"
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          data-lpignore="true"
          data-1p-ignore="true"
          data-bwignore="true"
          data-keeper-ignore="true"
          data-form-type="other"
          disabled={disabled}
          value={query}
          placeholder={placeholder}
          onFocus={() => {
            if (!disabled) {
              openRef.current = true;
              setOpen(true);
            }
          }}
          onBlur={(e) => {
            if (!openRef.current) return;
            const next = e.relatedTarget as Node | null;
            if (
              interactingInsideRef.current ||
              (next && (triggerRef.current?.contains(next) || listRef.current?.contains(next)))
            ) {
              return;
            }
            closeAndReset();
          }}
          onClick={() => {
            if (!disabled && !open) {
              openRef.current = true;
              setOpen(true);
            }
          }}
          onChange={(e) => {
            const next = e.target.value;
            setQuery(next);
            if (!open) {
              openRef.current = true;
              setOpen(true);
            }
            if (allowCreate) {
              const exact = availablePayees.find((p) => p.name.toLowerCase() === next.trim().toLowerCase());
              onChange(next, exact);
            }
          }}
          onKeyDown={handleKeyDown}
          onKeyUp={(e) => {
            if (open && isEscapeEvent(e)) {
              e.preventDefault();
              e.stopPropagation();
              closeAndReset();
            }
          }}
          className={`w-full pr-7 bg-money-field dark:bg-slate-900 border border-money-line dark:border-slate-700 text-slate-900 dark:text-slate-100 outline-none focus:border-money-focus disabled:opacity-50 ${sizeClass}`}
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
            className="absolute right-2 text-money-muted hover:text-slate-600 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        ) : (
          <ChevronDown
            className={`w-3.5 h-3.5 text-money-muted absolute right-2 pointer-events-none transition ${
              open ? 'rotate-180 text-money-accent' : ''
            }`}
          />
        )}
      </div>

      {open &&
        menuPos &&
        createPortal(
          <div
            ref={listRef}
            onPointerDownCapture={markInteractingInside}
            onMouseDownCapture={markInteractingInside}
            onTouchStartCapture={markInteractingInside}
            style={{
              position: 'fixed',
              left: menuPos.left,
              width: menuPos.width,
              maxHeight: menuPos.maxHeight,
              ...(menuPos.openUp
                ? { bottom: window.innerHeight - menuPos.top }
                : { top: menuPos.top }),
            }}
            className="money-popover money-popover-in z-[80] overflow-y-auto overscroll-contain rounded-xl border border-money-line py-1 text-sm sm:text-xs"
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
                className={`w-full px-3 py-2 text-left flex items-center gap-1.5 border-b border-money-divider transition cursor-pointer ${
                  highlightIdx === 0
                    ? 'bg-money-accent-soft text-money-accent'
                    : 'text-money-accent'
                }`}
              >
                <Plus className="w-3.5 h-3.5 shrink-0" />
                <span className="font-semibold truncate">Create &ldquo;{trimmedQuery}&rdquo;</span>
              </button>
            )}

            {filteredPayees.length === 0 ? (
              !showCreateRow && (
                <div className="px-3 py-4 text-center text-money-muted">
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
                    className={`w-full px-3 py-2.5 sm:py-1.5 text-left flex items-center justify-between gap-2 transition cursor-pointer ${
                      isHighlighted
                        ? 'bg-money-accent-soft text-money-accent'
                        : 'text-money-ink-secondary hover:bg-money-inset'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className={`truncate ${isSelected ? 'font-bold' : 'font-medium'}`}>{p.name}</div>
                      {p.default_is_income === 1 ? (
                        <div className="text-[10px] text-money-positive-ink truncate">
                          Auto: Income
                        </div>
                      ) : p.default_category_name ? (
                        <div className="text-[10px] text-money-muted truncate">
                          Auto: {p.default_category_name}
                        </div>
                      ) : null}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {p.use_count > 0 && (
                        <span className="text-[10px] text-money-muted tabular-nums">{p.use_count}</span>
                      )}
                      {isSelected && <Check className="w-3.5 h-3.5 text-money-accent" />}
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
