import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  CalendarClock,
  CornerDownLeft,
  Landmark,
  LayoutDashboard,
  ListChecks,
  Moon,
  PieChart,
  Plus,
  Search,
  Settings,
  Store,
  Sun,
  Tag,
  Undo2,
  Wallet,
  X,
} from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import { useUndo } from '../context/UndoContext';
import { formatCurrency } from '../lib/format';
import type { Account, CategoryGroup, PayeeInfo } from '../lib/types';
import { isEscapeEvent, markEscapeHandledOnKeyDown } from '../lib/escapeKey';
import { AccountLogo, PayeeLogo } from './BrandLogo';
import type { NavTab } from './Layout';

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  accounts: Account[];
  categoryGroups: CategoryGroup[];
  payees: PayeeInfo[];
  onNavigateTab: (tab: NavTab) => void;
  onSelectAccount: (accountId: number | null) => void;
  onFilterCategory: (categoryId: number) => void;
  onFilterPayee: (payeeName: string) => void;
  onQuickAddTransaction: () => void;
  onQuickAddScheduled: () => void;
  onQuickAddAccount: () => void;
}

interface CommandItem {
  id: string;
  section: string;
  title: string;
  subtitle?: string;
  rightText?: string;
  rightNegative?: boolean;
  shortcut?: string;
  searchText: string;
  renderIcon: () => React.ReactNode;
  onSelect: () => void;
}

export function CommandPalette({
  open,
  onClose,
  accounts,
  categoryGroups,
  payees,
  onNavigateTab,
  onSelectAccount,
  onFilterCategory,
  onFilterPayee,
  onQuickAddTransaction,
  onQuickAddScheduled,
  onQuickAddAccount,
}: CommandPaletteProps) {
  const { resolvedTheme, toggleTheme } = useTheme();
  const { canUndo, lastUndoLabel, triggerUndo } = useUndo();
  const [query, setQuery] = useState('');
  const [highlightIdx, setHighlightIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setHighlightIdx(0);
    requestAnimationFrame(() => inputRef.current?.focus());
  }, [open]);

  const items = useMemo<CommandItem[]>(() => {
    const list: CommandItem[] = [];

    // Quick Actions
    list.push({
      id: 'act:add-tx',
      section: 'Quick Actions',
      title: 'Add Transaction',
      subtitle: 'Record an expense, income, or transfer',
      shortcut: 'N',
      searchText: 'add new transaction expense income transfer spend',
      renderIcon: () => (
        <span className="h-7 w-7 rounded-lg bg-money-primary text-white flex items-center justify-center shrink-0">
          <Plus className="w-4 h-4" />
        </span>
      ),
      onSelect: () => {
        onClose();
        onQuickAddTransaction();
      },
    });

    list.push({
      id: 'act:add-sched',
      section: 'Quick Actions',
      title: 'Schedule Bill or Paycheck',
      subtitle: 'Create a recurring scheduled transaction',
      searchText: 'schedule recurring bill paycheck subscription',
      renderIcon: () => (
        <span className="h-7 w-7 rounded-lg bg-money-accent-soft text-money-accent flex items-center justify-center shrink-0">
          <CalendarClock className="w-4 h-4" />
        </span>
      ),
      onSelect: () => {
        onClose();
        onQuickAddScheduled();
      },
    });

    list.push({
      id: 'act:add-acc',
      section: 'Quick Actions',
      title: 'Add Account',
      subtitle: 'Connect a checking, savings, credit card, or loan account',
      searchText: 'add new account checking savings credit card',
      renderIcon: () => (
        <span className="h-7 w-7 rounded-lg bg-money-accent-soft text-money-accent flex items-center justify-center shrink-0">
          <Landmark className="w-4 h-4" />
        </span>
      ),
      onSelect: () => {
        onClose();
        onQuickAddAccount();
      },
    });

    if (canUndo) {
      list.push({
        id: 'act:undo',
        section: 'Quick Actions',
        title: 'Undo Last Action',
        subtitle: lastUndoLabel ?? undefined,
        shortcut: '⌘Z',
        searchText: `undo revert ${lastUndoLabel || ''}`,
        renderIcon: () => (
          <span className="h-7 w-7 rounded-lg bg-money-caution-soft text-money-caution-ink flex items-center justify-center shrink-0">
            <Undo2 className="w-4 h-4" />
          </span>
        ),
        onSelect: () => {
          onClose();
          void triggerUndo();
        },
      });
    }

    list.push({
      id: 'act:theme',
      section: 'Quick Actions',
      title: resolvedTheme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode',
      subtitle: 'Toggle workspace appearance',
      searchText: 'theme dark light mode appearance night',
      renderIcon: () => (
        <span className="h-7 w-7 rounded-lg bg-money-inset text-slate-700 dark:text-slate-200 flex items-center justify-center shrink-0">
          {resolvedTheme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
        </span>
      ),
      onSelect: () => {
        toggleTheme();
        onClose();
      },
    });

    // Views
    const navItems: Array<{ tab: NavTab; label: string; sub: string; icon: typeof LayoutDashboard }> = [
      { tab: 'dashboard', label: 'Go to Home', sub: 'Overview, pace & recent activity', icon: LayoutDashboard },
      { tab: 'budget', label: 'Go to Budget', sub: 'Monthly category allocations & goals', icon: Wallet },
      { tab: 'accounts', label: 'Go to Accounts Overview', sub: 'Net worth, assets & debts', icon: Landmark },
      { tab: 'transactions', label: 'Go to Activity', sub: 'All accounts transaction register', icon: ArrowLeftRight },
      { tab: 'review', label: 'Go to Review', sub: 'Overspent, due bills & uncategorized queue', icon: ListChecks },
      { tab: 'scheduled', label: 'Go to Scheduled', sub: 'Recurring calendar, bills & paychecks', icon: CalendarClock },
      { tab: 'reports', label: 'Go to Reflect', sub: 'Spending donut, cash flow & net worth', icon: PieChart },
      { tab: 'payees', label: 'Go to Manage Payees', sub: 'Payee logos, defaults & import rules', icon: Store },
      { tab: 'settings', label: 'Go to Settings', sub: 'Appearance, household members & backups', icon: Settings },
    ];
    for (const n of navItems) {
      const Icon = n.icon;
      list.push({
        id: `nav:${n.tab}`,
        section: 'Navigation',
        title: n.label,
        subtitle: n.sub,
        searchText: `go to ${n.label} ${n.sub}`.toLowerCase(),
        renderIcon: () => (
          <span className="h-7 w-7 rounded-lg bg-money-inset text-money-accent flex items-center justify-center shrink-0">
            <Icon className="w-4 h-4" />
          </span>
        ),
        onSelect: () => {
          onClose();
          if (n.tab === 'accounts') onSelectAccount(null);
          else onNavigateTab(n.tab);
        },
      });
    }

    // Accounts
    for (const acc of accounts.filter((a) => a.closed === 0)) {
      list.push({
        id: `acc:${acc.id}`,
        section: 'Accounts',
        title: acc.name,
        subtitle: acc.on_budget ? 'On-Budget Account' : 'Tracking Account',
        rightText: formatCurrency(acc.balance),
        rightNegative: acc.balance < 0,
        searchText: `account ${acc.name} ${acc.type}`.toLowerCase(),
        renderIcon: () => (
          <AccountLogo name={acc.name} type={acc.type} logoDomain={acc.logo_domain} size="sm" />
        ),
        onSelect: () => {
          onClose();
          onSelectAccount(acc.id);
        },
      });
    }

    // Categories
    for (const g of categoryGroups.filter((gr) => !gr.archived)) {
      for (const c of g.categories.filter((ct) => !ct.archived)) {
        list.push({
          id: `cat:${c.id}`,
          section: 'Categories',
          title: c.name,
          subtitle: `${g.name} · View category activity`,
          searchText: `category ${c.name} ${g.name}`.toLowerCase(),
          renderIcon: () => (
            <span className="h-7 w-7 rounded-lg bg-money-inset text-money-muted flex items-center justify-center shrink-0">
              <Tag className="w-3.5 h-3.5" />
            </span>
          ),
          onSelect: () => {
            onClose();
            onFilterCategory(c.id);
          },
        });
      }
    }

    // Payees
    for (const p of payees) {
      list.push({
        id: `payee:${p.id}`,
        section: 'Payees',
        title: p.name,
        subtitle: p.default_category_name
          ? `Default: ${p.default_category_name}`
          : 'Search transactions for payee',
        rightText: p.use_count > 0 ? `${p.use_count} tx` : undefined,
        searchText: `payee ${p.name} ${p.default_category_name || ''}`.toLowerCase(),
        renderIcon: () => <PayeeLogo name={p.name} logoDomain={p.logo_domain} size="sm" />,
        onSelect: () => {
          onClose();
          onFilterPayee(p.name);
        },
      });
    }

    return list;
  }, [
    accounts,
    categoryGroups,
    payees,
    canUndo,
    lastUndoLabel,
    resolvedTheme,
    onClose,
    onQuickAddTransaction,
    onQuickAddScheduled,
    onQuickAddAccount,
    onNavigateTab,
    onSelectAccount,
    onFilterCategory,
    onFilterPayee,
    toggleTheme,
    triggerUndo,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) {
      // Show top curated items when empty so the palette feels crisp and fast
      return items.filter(
        (i) => i.section === 'Quick Actions' || i.section === 'Accounts' || i.section === 'Navigation'
      );
    }
    const tokens = q.split(/\s+/);
    return items
      .filter((item) => tokens.every((t) => item.searchText.includes(t)))
      .slice(0, 40);
  }, [items, query]);

  useEffect(() => {
    setHighlightIdx(0);
  }, [query]);

  useEffect(() => {
    if (!open || !listRef.current) return;
    const el = listRef.current.querySelector<HTMLElement>(`[data-cmd-idx="${highlightIdx}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  }, [highlightIdx, open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (isEscapeEvent(e)) {
        markEscapeHandledOnKeyDown();
        e.preventDefault();
        onClose();
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (isEscapeEvent(e)) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [open, onClose]);

  if (!open) return null;

  const grouped = (() => {
    const sections: Array<{ name: string; entries: Array<{ item: CommandItem; idx: number }> }> = [];
    const map = new Map<string, Array<{ item: CommandItem; idx: number }>>();
    filtered.forEach((item, idx) => {
      let arr = map.get(item.section);
      if (!arr) {
        arr = [];
        map.set(item.section, arr);
        sections.push({ name: item.section, entries: arr });
      }
      arr.push({ item, idx });
    });
    return sections;
  })();

  return (
    <div
      className="money-backdrop-in fixed inset-0 z-[90] flex items-start justify-center bg-black/50 backdrop-blur-[2px] px-4 pt-12 sm:pt-20 pb-6"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        onClick={(e) => e.stopPropagation()}
        className="money-modal-in money-popover w-full max-w-xl rounded-2xl border border-money-line overflow-hidden flex flex-col max-h-[75dvh]"
      >
        {/* Search Input Bar */}
        <div className="flex items-center gap-3 px-4 py-3 border-b border-money-line bg-money-inset/50">
          <Search className="w-4 h-4 text-money-accent shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setHighlightIdx((i) => Math.min(Math.max(0, filtered.length - 1), i + 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setHighlightIdx((i) => Math.max(0, i - 1));
              } else if (e.key === 'Enter') {
                e.preventDefault();
                const target = filtered[highlightIdx];
                if (target) target.onSelect();
              }
            }}
            placeholder="Jump to account, category, payee, or command..."
            className="flex-1 bg-transparent text-sm text-slate-900 dark:text-slate-100 placeholder:text-money-muted outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                inputRef.current?.focus();
              }}
              className="p-1 rounded-md text-money-muted hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          <kbd className="hidden sm:inline-block px-1.5 py-0.5 rounded bg-money-inset border border-money-line text-[10px] font-bold text-money-muted">
            ESC
          </kbd>
        </div>

        {/* Results */}
        <div ref={listRef} className="flex-1 overflow-y-auto p-2 space-y-2">
          {filtered.length === 0 ? (
            <div className="py-10 text-center text-xs text-money-muted">
              No commands, accounts, categories, or payees matching &ldquo;{query}&rdquo;
            </div>
          ) : (
            grouped.map((sec) => (
              <div key={sec.name}>
                <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-money-muted select-none">
                  {sec.name}
                </div>
                <div className="space-y-0.5">
                  {sec.entries.map(({ item, idx }) => {
                    const active = idx === highlightIdx;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        data-cmd-idx={idx}
                        onMouseEnter={() => setHighlightIdx(idx)}
                        onClick={item.onSelect}
                        className={`w-full px-2.5 py-2 rounded-xl flex items-center justify-between gap-3 text-left transition cursor-pointer ${
                          active
                            ? 'bg-money-accent-soft text-money-accent dark:bg-money-primary/25 dark:text-white'
                            : 'text-slate-800 dark:text-slate-200 hover:bg-money-field'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          {item.renderIcon()}
                          <div className="min-w-0">
                            <div className="text-xs sm:text-[13px] font-semibold truncate">
                              {item.title}
                            </div>
                            {item.subtitle && (
                              <div className="text-[11px] text-money-muted truncate">
                                {item.subtitle}
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          {item.rightText && (
                            <span
                              className={`text-xs font-bold tabular-nums ${
                                item.rightNegative
                                  ? 'text-money-danger-ink'
                                  : 'text-slate-700 dark:text-slate-200'
                              }`}
                            >
                              {item.rightText}
                            </span>
                          )}
                          {item.shortcut ? (
                            <kbd className="px-1.5 py-0.5 rounded bg-money-inset border border-money-line text-[10px] font-bold text-money-muted">
                              {item.shortcut}
                            </kbd>
                          ) : (
                            active && <CornerDownLeft className="w-3.5 h-3.5 opacity-70" />
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
