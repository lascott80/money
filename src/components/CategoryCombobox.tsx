import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Check, X } from 'lucide-react';
import type { Account, CategoryGroup } from '../lib/types';
import { isEscapeEvent, markEscapeHandledOnKeyDown } from '../lib/escapeKey';

export interface CategoryOption {
  value: string;
  label: string;
  group: string;
  searchText: string;
}

interface CategoryComboboxProps {
  value: string;
  onChange: (value: string) => void;
  categoryGroups: CategoryGroup[];
  /** Prefix category values with e.g. 'cat:' or leave '' for raw category id */
  categoryValuePrefix?: string;
  includeUncategorized?: boolean;
  uncategorizedLabel?: string;
  includeIncome?: boolean;
  incomeValue?: string;
  incomeLabel?: string;
  transferAccounts?: Account[];
  transferValuePrefix?: string;
  placeholder?: string;
  size?: 'xs' | 'sm' | 'md';
  className?: string;
  disabled?: boolean;
  autoOpen?: boolean;
  onCancel?: () => void;
}

export function CategoryCombobox({
  value,
  onChange,
  categoryGroups,
  categoryValuePrefix = '',
  includeUncategorized = true,
  uncategorizedLabel = 'Uncategorized',
  includeIncome = false,
  incomeValue = 'income',
  incomeLabel = 'Inflow: Ready to Assign',
  transferAccounts,
  transferValuePrefix = 'xfer:',
  placeholder = 'Select category...',
  size = 'md',
  className = '',
  disabled = false,
  autoOpen = false,
  onCancel,
}: CategoryComboboxProps) {
  const [open, setOpen] = useState(autoOpen);
  const [query, setQuery] = useState('');
  const [highlightIdx, setHighlightIdx] = useState(0);
  const [hasNavigated, setHasNavigated] = useState(false);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number; width: number; maxHeight: number; openUp: boolean } | null>(null);

  const triggerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const onCancelRef = useRef(onCancel);
  onCancelRef.current = onCancel;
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

  const allOptions = useMemo<CategoryOption[]>(() => {
    const opts: CategoryOption[] = [];
    if (includeUncategorized) {
      opts.push({
        value: '',
        label: uncategorizedLabel,
        group: '',
        searchText: uncategorizedLabel.toLowerCase(),
      });
    }
    if (includeIncome) {
      opts.push({
        value: incomeValue,
        label: incomeLabel,
        group: 'Income',
        searchText: `income inflow ready to assign ${incomeLabel}`.toLowerCase(),
      });
    }
    for (const g of categoryGroups) {
      for (const c of g.categories) {
        opts.push({
          value: `${categoryValuePrefix}${c.id}`,
          label: c.name,
          group: g.name,
          searchText: `${g.name} ${c.name}`.toLowerCase(),
        });
      }
    }
    if (transferAccounts && transferAccounts.length > 0) {
      for (const a of transferAccounts) {
        opts.push({
          value: `${transferValuePrefix}${a.id}`,
          label: `Transfer: ${a.name}`,
          group: 'Transfers',
          searchText: `transfer ${a.name}`.toLowerCase(),
        });
      }
    }
    return opts;
  }, [
    categoryGroups,
    categoryValuePrefix,
    includeUncategorized,
    uncategorizedLabel,
    includeIncome,
    incomeValue,
    incomeLabel,
    transferAccounts,
    transferValuePrefix,
  ]);

  const selectedOption = useMemo(
    () => allOptions.find((o) => o.value === value) ?? null,
    [allOptions, value]
  );

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return allOptions;
    const tokens = q.split(/\s+/);
    return allOptions.filter((o) => tokens.every((t) => o.searchText.includes(t)));
  }, [allOptions, query]);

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
      : Math.max(rect.width, 220);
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

  useEffect(() => {
    if (!autoOpen) return;
    const focusIfVisible = () => {
      if (inputRef.current && inputRef.current.getClientRects().length > 0) {
        inputRef.current.focus({ preventScroll: true });
      }
    };
    focusIfVisible();
    const raf = requestAnimationFrame(focusIfVisible);
    return () => cancelAnimationFrame(raf);
  }, [autoOpen]);

  const closeAndCancel = () => {
    if (!openRef.current) return;
    openRef.current = false;
    setOpen(false);
    setQuery('');
    setHasNavigated(false);
    inputRef.current?.blur();
    onCancelRef.current?.();
  };

  // Native Chromium CloseWatcher integration: catches Escape close requests directly from
  // Chrome's C++ close-signal stack even when extensions or fullscreen mode swallow DOM keydown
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
        closeAndCancel();
      };
    } catch {
      watcher = null;
    }
    return () => {
      watcher?.destroy();
    };
  }, [open]);

  // Intercept Escape globally in capture phase (both keydown and keyup)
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
      closeAndCancel();
    };
    const onKeyUpCapture = (e: KeyboardEvent) => {
      if (!isEscapeEvent(e) || !isVisible()) return;
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      closeAndCancel();
    };
    window.addEventListener('keydown', onKeyDownCapture, true);
    window.addEventListener('keyup', onKeyUpCapture, true);
    return () => {
      window.removeEventListener('keydown', onKeyDownCapture, true);
      window.removeEventListener('keyup', onKeyUpCapture, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    updateMenuPosition();
    setHasNavigated(false);
    if (!query.trim()) {
      const currentIdx = allOptions.findIndex((o) => o.value === value);
      setHighlightIdx(currentIdx >= 0 ? currentIdx : 0);
    }

    const onScrollOrResize = () => updateMenuPosition();
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || listRef.current?.contains(target)) return;
      closeAndCancel();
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
  }, [open]);

  useEffect(() => {
    const q = query.trim().toLowerCase();
    if (!q) {
      const currentIdx = filteredOptions.findIndex((o) => o.value === value);
      setHighlightIdx(currentIdx >= 0 ? currentIdx : 0);
      return;
    }
    const exactIdx = filteredOptions.findIndex((o) => o.label.toLowerCase() === q);
    if (exactIdx >= 0) {
      setHighlightIdx(exactIdx);
      return;
    }
    const prefixIdx = filteredOptions.findIndex((o) => o.label.toLowerCase().startsWith(q));
    if (prefixIdx >= 0) {
      setHighlightIdx(prefixIdx);
      return;
    }
    const labelMatchIdx = filteredOptions.findIndex((o) => o.label.toLowerCase().includes(q));
    setHighlightIdx(labelMatchIdx >= 0 ? labelMatchIdx : 0);
  }, [query, filteredOptions, value]);

  // Keep highlighted option visible when navigating via keyboard
  useEffect(() => {
    if (!open || !listRef.current) return;
    const el = listRef.current.querySelector<HTMLElement>(`[data-opt-idx="${highlightIdx}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  }, [highlightIdx, open]);

  const choose = (opt: CategoryOption) => {
    openRef.current = false;
    onChange(opt.value);
    setOpen(false);
    setQuery('');
    setHasNavigated(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!open) {
      if (e.key === 'ArrowDown' || e.key === 'Enter') {
        e.preventDefault();
        setOpen(true);
      }
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHasNavigated(true);
      setHighlightIdx((i) => Math.min(filteredOptions.length - 1, i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHasNavigated(true);
      setHighlightIdx((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      const target = filteredOptions[highlightIdx];
      if (target) choose(target);
    } else if (isEscapeEvent(e)) {
      markEscapeHandledOnKeyDown();
      e.preventDefault();
      e.stopPropagation();
      closeAndCancel();
    } else if (e.key === 'Tab') {
      if (query.trim().length > 0 || hasNavigated) {
        const target = filteredOptions[highlightIdx];
        if (target) {
          choose(target);
          return;
        }
      }
      openRef.current = false;
      setOpen(false);
      setQuery('');
      setHasNavigated(false);
      onCancelRef.current?.();
    }
  };

  const sizeClass =
    size === 'xs'
      ? 'px-2 py-1 text-[11px] rounded'
      : size === 'sm'
        ? 'px-2 py-1 text-xs rounded'
        : 'px-3 py-2 text-sm rounded-lg';

  const displayValue = open ? query : selectedOption ? selectedOption.label : '';

  // Group filtered options while preserving index for keyboard navigation
  const groupedRender = useMemo(() => {
    const sections: Array<{ group: string; items: Array<{ opt: CategoryOption; flatIdx: number }> }> = [];
    const byGroup = new Map<string, Array<{ opt: CategoryOption; flatIdx: number }>>();
    filteredOptions.forEach((opt, flatIdx) => {
      let arr = byGroup.get(opt.group);
      if (!arr) {
        arr = [];
        byGroup.set(opt.group, arr);
        sections.push({ group: opt.group, items: arr });
      }
      arr.push({ opt, flatIdx });
    });
    return sections;
  }, [filteredOptions]);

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
          value={displayValue}
          placeholder={open ? 'Type to filter categories...' : placeholder}
          onFocus={() => {
            if (!disabled) {
              openRef.current = true;
              setOpen(true);
              setQuery('');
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
            closeAndCancel();
          }}
          onClick={() => {
            if (!disabled && !open) {
              openRef.current = true;
              setOpen(true);
              setQuery('');
            }
          }}
          onChange={(e) => {
            if (!open) {
              openRef.current = true;
              setOpen(true);
            }
            setQuery(e.target.value);
          }}
          onKeyDown={handleKeyDown}
          onKeyUp={(e) => {
            if (open && isEscapeEvent(e)) {
              e.preventDefault();
              e.stopPropagation();
              closeAndCancel();
            }
          }}
          className={`w-full pr-7 bg-money-field dark:bg-slate-900 border border-money-line dark:border-slate-700 text-slate-900 dark:text-slate-100 outline-none focus:border-money-focus disabled:opacity-50 ${sizeClass}`}
        />
        {open && query ? (
          <button
            type="button"
            tabIndex={-1}
            onMouseDown={(e) => {
              e.preventDefault();
              setQuery('');
              inputRef.current?.focus();
            }}
            className="absolute right-2 text-money-muted hover:text-slate-600 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        ) : (
          <button
            type="button"
            tabIndex={-1}
            aria-label={open ? 'Close category menu' : 'Open category menu'}
            onMouseDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              if (open) {
                closeAndCancel();
              } else if (!disabled) {
                openRef.current = true;
                setOpen(true);
                setQuery('');
                inputRef.current?.focus();
              }
            }}
            className="absolute right-2 text-money-muted hover:text-money-ink cursor-pointer"
          >
            <ChevronDown
              className={`w-3.5 h-3.5 transition ${open ? 'rotate-180 text-money-accent' : ''}`}
            />
          </button>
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
            {filteredOptions.length === 0 ? (
              <div
                onMouseDown={(e) => e.preventDefault()}
                className="px-3 py-4 text-center text-money-muted"
              >
                No category matching &ldquo;{query}&rdquo;
              </div>
            ) : (
              groupedRender.map((section) => (
                <div key={section.group || '__root__'}>
                  {section.group && (
                    <div
                      onMouseDown={(e) => e.preventDefault()}
                      className="px-3 pt-2 pb-1 text-[10px] font-bold uppercase tracking-wider text-money-muted select-none"
                    >
                      {section.group}
                    </div>
                  )}
                  {section.items.map(({ opt, flatIdx }) => {
                    const isHighlighted = flatIdx === highlightIdx;
                    const isSelected = opt.value === value;
                    return (
                      <button
                        key={opt.value || '__empty__'}
                        type="button"
                        data-opt-idx={flatIdx}
                        onMouseEnter={() => setHighlightIdx(flatIdx)}
                        onMouseDown={(e) => {
                          e.preventDefault();
                          choose(opt);
                        }}
                        className={`w-full px-3 py-2.5 sm:py-1.5 text-left flex items-center justify-between gap-2 transition cursor-pointer ${
                          isHighlighted
                            ? 'bg-money-accent-soft text-money-accent'
                            : 'text-money-ink-secondary hover:bg-money-inset'
                        }`}
                      >
                        <span className={`truncate ${isSelected ? 'font-bold' : 'font-medium'}`}>
                          {opt.label}
                        </span>
                        {isSelected && <Check className="w-3.5 h-3.5 text-money-accent shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              ))
            )}
          </div>,
          document.body
        )}
    </div>
  );
}
