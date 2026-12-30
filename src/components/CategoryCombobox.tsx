import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Check, X } from 'lucide-react';
import type { Account, CategoryGroup } from '../lib/types';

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
  const [menuPos, setMenuPos] = useState<{ top: number; left: number; width: number; openUp: boolean } | null>(null);

  const triggerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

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
    const spaceBelow = window.innerHeight - rect.bottom;
    const openUp = spaceBelow < 250 && rect.top > 250;
    const minWidth = Math.max(rect.width, 220);
    const maxLeft = Math.max(8, window.innerWidth - minWidth - 8);
    setMenuPos({
      top: openUp ? rect.top - 4 : rect.bottom + 4,
      left: Math.min(rect.left, maxLeft),
      width: minWidth,
      openUp,
    });
  };

  useEffect(() => {
    if (autoOpen && inputRef.current) {
      inputRef.current.focus();
    }
  }, [autoOpen]);

  useEffect(() => {
    if (!open) return;
    updateMenuPosition();
    setHighlightIdx(0);

    const onScrollOrResize = () => updateMenuPosition();
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || listRef.current?.contains(target)) return;
      setOpen(false);
      setQuery('');
      onCancel?.();
    };

    window.addEventListener('resize', onScrollOrResize);
    window.addEventListener('scroll', onScrollOrResize, true);
    document.addEventListener('mousedown', onMouseDown);
    return () => {
      window.removeEventListener('resize', onScrollOrResize);
      window.removeEventListener('scroll', onScrollOrResize, true);
      document.removeEventListener('mousedown', onMouseDown);
    };
  }, [open]);

  useEffect(() => {
    setHighlightIdx(0);
  }, [query]);

  // Keep highlighted option visible when navigating via keyboard
  useEffect(() => {
    if (!open || !listRef.current) return;
    const el = listRef.current.querySelector<HTMLElement>(`[data-opt-idx="${highlightIdx}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  }, [highlightIdx, open]);

  const choose = (opt: CategoryOption) => {
    onChange(opt.value);
    setOpen(false);
    setQuery('');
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
      setHighlightIdx((i) => Math.min(filteredOptions.length - 1, i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightIdx((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      const target = filteredOptions[highlightIdx];
      if (target) choose(target);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      setQuery('');
      inputRef.current?.blur();
      onCancel?.();
    } else if (e.key === 'Tab') {
      setOpen(false);
      setQuery('');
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
    <div ref={triggerRef} className={`relative ${className}`}>
      <div className="relative flex items-center">
        <input
          ref={inputRef}
          type="text"
          disabled={disabled}
          value={displayValue}
          placeholder={open ? 'Type to filter categories...' : placeholder}
          onFocus={() => {
            if (!disabled) {
              setOpen(true);
              setQuery('');
            }
          }}
          onClick={() => {
            if (!disabled && !open) {
              setOpen(true);
              setQuery('');
            }
          }}
          onChange={(e) => {
            if (!open) setOpen(true);
            setQuery(e.target.value);
          }}
          onKeyDown={handleKeyDown}
          className={`w-full pr-7 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 outline-none focus:border-[#3B5EDA] disabled:opacity-50 ${sizeClass}`}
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
            {filteredOptions.length === 0 ? (
              <div className="px-3 py-4 text-center text-slate-400">
                No category matching &ldquo;{query}&rdquo;
              </div>
            ) : (
              groupedRender.map((section) => (
                <div key={section.group || '__root__'}>
                  {section.group && (
                    <div className="px-3 pt-2 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 select-none">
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
                        className={`w-full px-3 py-1.5 text-left flex items-center justify-between gap-2 transition cursor-pointer ${
                          isHighlighted
                            ? 'bg-[#EEF2FF] dark:bg-[#24305A] text-[#3B5EDA] dark:text-[#8CA4FF]'
                            : 'text-slate-700 dark:text-slate-200'
                        }`}
                      >
                        <span className={`truncate ${isSelected ? 'font-bold' : 'font-medium'}`}>
                          {opt.label}
                        </span>
                        {isSelected && <Check className="w-3.5 h-3.5 text-[#3B5EDA] shrink-0" />}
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
