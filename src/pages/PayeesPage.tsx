import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Search,
  Plus,
  Pencil,
  Trash2,
  X,
  Store,
  AlertTriangle,
  ExternalLink,
  Check,
  Globe,
  Sparkles,
  ArrowRight,
} from 'lucide-react';
import { api } from '../lib/api';
import { matchMerchantDomain } from '../lib/brandLogos';
import { formatDateShort } from '../lib/format';
import type { CategoryGroup, PayeeInfo, PayeeRule } from '../lib/types';
import { PayeeLogo } from '../components/BrandLogo';
import { EmptyState } from '../components/VisualPrimitives';
import { CategoryCombobox } from '../components/CategoryCombobox';
import { PayeeCombobox } from '../components/PayeeCombobox';
import { ResponsiveModal } from '../components/ResponsiveModal';
import { useUndo } from '../context/UndoContext';

interface PayeesPageProps {
  payees: PayeeInfo[];
  categoryGroups: CategoryGroup[];
  onFilterPayeeTransactions: (payeeName: string) => void;
  onDataChanged: () => void;
}

export function PayeesPage({
  payees,
  categoryGroups,
  onFilterPayeeTransactions,
  onDataChanged,
}: PayeesPageProps) {
  const { showToast } = useUndo();
  const [search, setSearch] = useState('');
  const [filterTab, setFilterTab] = useState<'all' | 'pinned' | 'unused' | 'rules'>('all');
  const [rules, setRules] = useState<PayeeRule[]>([]);
  const [ruleModal, setRuleModal] = useState<{
    opened: boolean;
    rule: PayeeRule | null;
    matchType: 'contains' | 'starts_with' | 'exact';
    pattern: string;
    renameTo: string;
    catVal: string;
    applyExisting: boolean;
    saving: boolean;
    error: string;
  }>({
    opened: false,
    rule: null,
    matchType: 'contains',
    pattern: '',
    renameTo: '',
    catVal: '',
    applyExisting: true,
    saving: false,
    error: '',
  });

  const loadRules = useCallback(async () => {
    try {
      const res = await api.get<{ rules: PayeeRule[] }>('/api/payee-rules');
      setRules(res.rules);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    void loadRules();
  }, [loadRules]);

  const openRuleModal = (rule: PayeeRule | null) => {
    setRuleModal({
      opened: true,
      rule,
      matchType: rule?.match_type || 'contains',
      pattern: rule?.pattern || '',
      renameTo: rule?.rename_to || '',
      catVal: rule
        ? rule.is_income === 1
          ? 'income'
          : rule.category_id
            ? String(rule.category_id)
            : ''
        : '',
      applyExisting: !rule,
      saving: false,
      error: '',
    });
  };

  const handleSaveRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ruleModal.pattern.trim() || !ruleModal.renameTo.trim()) {
      setRuleModal((m) => ({ ...m, error: 'Both bank pattern and clean payee name are required.' }));
      return;
    }
    setRuleModal((m) => ({ ...m, saving: true, error: '' }));
    try {
      const payload = {
        match_type: ruleModal.matchType,
        pattern: ruleModal.pattern.trim(),
        rename_to: ruleModal.renameTo.trim(),
        is_income: ruleModal.catVal === 'income',
        category_id:
          ruleModal.catVal && ruleModal.catVal !== 'income' ? Number(ruleModal.catVal) : null,
        apply_to_existing: !ruleModal.rule && ruleModal.applyExisting,
      };
      if (ruleModal.rule) {
        await api.patch(`/api/payee-rules/${ruleModal.rule.id}`, payload);
        showToast(`Updated rule → "${payload.rename_to}"`);
      } else {
        const res = await api.post<{ updated_transactions: number }>('/api/payee-rules', payload);
        showToast(
          res.updated_transactions > 0
            ? `Created rule → "${payload.rename_to}" (cleaned ${res.updated_transactions} existing tx)`
            : `Created import rule → "${payload.rename_to}"`
        );
      }
      setRuleModal((m) => ({ ...m, opened: false, saving: false }));
      await loadRules();
      onDataChanged();
    } catch (err) {
      setRuleModal((m) => ({
        ...m,
        saving: false,
        error: err instanceof Error ? err.message : 'Failed to save rule',
      }));
    }
  };

  const handleDeleteRule = async (rule: PayeeRule) => {
    await api.del(`/api/payee-rules/${rule.id}`);
    showToast(`Deleted rule "${rule.pattern}"`);
    await loadRules();
  };

  // Create / Rename modal
  const [editModal, setEditModal] = useState<{
    opened: boolean;
    payee: PayeeInfo | null;
    name: string;
    logoDomain: string;
    defaultCatVal: string; // '' | 'income' | '<catId>'
    saving: boolean;
    error: string;
  }>({
    opened: false,
    payee: null,
    name: '',
    logoDomain: '',
    defaultCatVal: '',
    saving: false,
    error: '',
  });

  // Delete / Replace modal
  const [deleteModal, setDeleteModal] = useState<{
    opened: boolean;
    payee: PayeeInfo | null;
    replacementName: string;
    replacementId: number | null;
    saving: boolean;
    error: string;
  }>({
    opened: false,
    payee: null,
    replacementName: '',
    replacementId: null,
    saving: false,
    error: '',
  });

  const tabCounts = useMemo(() => {
    let pinned = 0;
    let unused = 0;
    for (const p of payees) {
      if (p.default_category_id || p.default_is_income === 1) pinned++;
      if (p.use_count === 0 && p.scheduled_count === 0) unused++;
    }
    return { pinned, unused };
  }, [payees]);

  const filteredPayees = useMemo(() => {
    const q = search.trim().toLowerCase();
    return payees.filter((p) => {
      if (filterTab === 'pinned' && !p.default_category_id && p.default_is_income !== 1) {
        return false;
      }
      if (filterTab === 'unused' && (p.use_count > 0 || p.scheduled_count > 0)) {
        return false;
      }
      if (!q) return true;
      const hay = `${p.name} ${p.default_category_name || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [payees, search, filterTab]);

  const openEditModal = (p: PayeeInfo | null) => {
    setEditModal({
      opened: true,
      payee: p,
      name: p?.name || '',
      logoDomain: p?.logo_domain || '',
      defaultCatVal: p
        ? p.default_is_income === 1
          ? 'income'
          : p.default_category_id
            ? String(p.default_category_id)
            : ''
        : '',
      saving: false,
      error: '',
    });
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = editModal.name.trim();
    if (!trimmed) {
      setEditModal((m) => ({ ...m, error: 'Payee name is required' }));
      return;
    }

    const payload = {
      name: trimmed,
      logo_domain: editModal.logoDomain,
      default_is_income: editModal.defaultCatVal === 'income',
      default_category_id:
        editModal.defaultCatVal && editModal.defaultCatVal !== 'income'
          ? Number(editModal.defaultCatVal)
          : null,
    };

    setEditModal((m) => ({ ...m, saving: true, error: '' }));
    try {
      if (editModal.payee) {
        await api.patch(`/api/payees/${editModal.payee.id}`, payload);
        showToast(`Updated payee "${trimmed}"`);
      } else {
        await api.post('/api/payees', payload);
        showToast(`Created payee "${trimmed}"`);
      }
      setEditModal((m) => ({ ...m, opened: false, saving: false }));
      onDataChanged();
    } catch (err) {
      setEditModal((m) => ({
        ...m,
        saving: false,
        error: err instanceof Error ? err.message : 'Failed to save payee',
      }));
    }
  };

  const handleInlineDefaultCategory = async (p: PayeeInfo, nextVal: string) => {
    await api.patch(`/api/payees/${p.id}`, {
      default_is_income: nextVal === 'income',
      default_category_id: nextVal && nextVal !== 'income' ? Number(nextVal) : null,
    });
    onDataChanged();
  };

  const openDeleteModal = (p: PayeeInfo) => {
    setDeleteModal({
      opened: true,
      payee: p,
      replacementName: '',
      replacementId: null,
      saving: false,
      error: '',
    });
  };

  const handleConfirmDelete = async (e: React.FormEvent) => {
    e.preventDefault();
    const target = deleteModal.payee;
    if (!target) return;

    const totalRefs = target.use_count + target.scheduled_count;
    const trimmedRep = deleteModal.replacementName.trim();

    if (totalRefs > 0 && !deleteModal.replacementId && !trimmedRep) {
      setDeleteModal((m) => ({ ...m, error: 'Please select or enter a replacement payee.' }));
      return;
    }

    setDeleteModal((m) => ({ ...m, saving: true, error: '' }));
    try {
      const body =
        totalRefs > 0
          ? deleteModal.replacementId
            ? { replacement_id: deleteModal.replacementId }
            : { replacement_name: trimmedRep }
          : undefined;

      const res = await api.del<{
        reassigned_transactions: number;
        reassigned_scheduled: number;
        replacement_name?: string;
      }>(`/api/payees/${target.id}`, body);

      setDeleteModal((m) => ({ ...m, opened: false, saving: false }));
      onDataChanged();
      if (res.reassigned_transactions > 0 || res.reassigned_scheduled > 0) {
        showToast(
          `Reassigned ${res.reassigned_transactions + res.reassigned_scheduled} item(s) to "${res.replacement_name}" and deleted "${target.name}"`
        );
      } else {
        showToast(`Deleted payee "${target.name}"`);
      }
    } catch (err) {
      setDeleteModal((m) => ({
        ...m,
        saving: false,
        error: err instanceof Error ? err.message : 'Failed to delete payee',
      }));
    }
  };

  const targetRefs = deleteModal.payee
    ? deleteModal.payee.use_count + deleteModal.payee.scheduled_count
    : 0;

  return (
    <div className="money-page-surface flex flex-col h-full min-h-0 bg-money-canvas">
      {/* Header */}
      <header className="money-page-header shrink-0 bg-money-paper border-b border-money-line px-4 sm:px-5 md:px-6 py-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="money-page-title text-lg md:text-xl font-extrabold tracking-tight text-money-ink">Manage Payees</h1>
              <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-money-inset border border-money-line text-money-muted tabular-nums">
                {payees.length}
              </span>
            </div>
            <p className="text-xs text-money-muted mt-0.5">
              Rename payees, pin default categories, or merge & replace duplicates
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => openRuleModal(null)}
              className="h-9 px-3 rounded-xl bg-money-paper border border-money-line hover:border-money-focus text-money-accent text-xs font-bold flex items-center gap-1.5 shadow-2xs cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              New Import Rule
            </button>
            <button
              onClick={() => openEditModal(null)}
              className="h-9 px-3.5 rounded-xl bg-money-primary hover:bg-money-primary-hover text-white text-xs font-bold flex items-center gap-1.5 shadow-xs cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              New Payee
            </button>
          </div>
        </div>
      </header>

      {/* Filter Tabs + Search Toolbar */}
      <div className="shrink-0 px-3 sm:px-5 md:px-6 pt-2.5 pb-1 flex flex-wrap items-center justify-between gap-2">
        <div className="no-scrollbar inline-flex items-center p-0.5 rounded-xl bg-money-inset border border-money-line overflow-x-auto max-w-full">
          {(
            [
              { id: 'all', label: 'All', count: payees.length },
              { id: 'pinned', label: 'Has Default', count: tabCounts.pinned },
              { id: 'unused', label: 'Unused', count: tabCounts.unused },
              { id: 'rules', label: 'Import Rules', count: rules.length },
            ] as const
          ).map((t) => {
            const active = filterTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setFilterTab(t.id)}
                className={`px-2.5 py-1 rounded-[9px] text-[11px] font-semibold whitespace-nowrap transition flex items-center gap-1 cursor-pointer ${
                  active
                    ? 'bg-money-elevated text-money-ink shadow-2xs'
                    : 'text-money-muted hover:text-money-ink'
                }`}
              >
                <span>{t.label}</span>
                {t.count > 0 && (
                  <span
                    className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold tabular-nums ${
                      active
                        ? 'bg-money-accent-soft text-money-accent'
                        : 'bg-money-paper text-money-muted'
                    }`}
                  >
                    {t.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="relative flex-1 sm:flex-initial sm:w-60">
          <Search className="w-3.5 h-3.5 text-money-muted absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Filter payees..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-8 pr-7 py-1.5 rounded-xl bg-money-paper border border-money-line text-xs outline-none focus:border-money-focus"
          />
          {search && (
            <button
              onClick={() => setSearch('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-money-muted hover:text-money-ink cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Framed Payees or Import Rules Card */}
      <div className="flex-1 overflow-y-auto px-3 sm:px-4 md:px-6 py-2.5 sm:py-3">
        <div className="money-card bg-money-paper rounded-2xl border border-money-line overflow-hidden">
          {filterTab === 'rules' ? (
            rules.length === 0 ? (
              <EmptyState
                icon={<Sparkles className="w-5 h-5" />}
                title="No import cleaning rules yet"
                description='Create rules like contains "AMZN" → Amazon (Shopping) to automatically clean raw CSV/OFX bank descriptions on import.'
                action={
                  <button
                    type="button"
                    onClick={() => openRuleModal(null)}
                    className="px-3.5 py-2 rounded-xl bg-money-primary hover:bg-money-primary-hover text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" /> Create First Rule
                  </button>
                }
              />
            ) : (
              <div className="divide-y divide-money-divider dark:divide-slate-800">
                {rules
                  .filter((r) => {
                    const q = search.trim().toLowerCase();
                    if (!q) return true;
                    return `${r.pattern} ${r.rename_to} ${r.category_name || ''}`.toLowerCase().includes(q);
                  })
                  .map((rule) => (
                    <div
                      key={rule.id}
                      className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 hover:bg-money-field/80 dark:hover:bg-slate-800/35 transition"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <PayeeLogo name={rule.rename_to} size="md" />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5 text-sm">
                            <span className="px-1.5 py-0.5 rounded bg-money-inset border border-money-line text-[10px] font-bold uppercase text-money-muted">
                              {rule.match_type === 'starts_with'
                                ? 'Starts with'
                                : rule.match_type === 'exact'
                                  ? 'Equals'
                                  : 'Contains'}
                            </span>
                            <code className="px-1.5 py-0.5 rounded bg-money-field font-mono text-xs font-semibold text-slate-800 dark:text-slate-200">
                              {rule.pattern}
                            </code>
                            <ArrowRight className="w-3.5 h-3.5 text-money-muted shrink-0" />
                            <span className="font-bold text-slate-900 dark:text-white">
                              {rule.rename_to}
                            </span>
                          </div>
                          <div className="mt-0.5 text-xs text-money-muted">
                            {rule.is_income === 1
                              ? 'Auto-categorize: Inflow (Ready to Assign)'
                              : rule.category_name
                                ? `Auto-categorize: ${rule.group_name ? `${rule.group_name} · ` : ''}${rule.category_name}`
                                : 'Uses payee default category'}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => openRuleModal(rule)}
                          className="p-2 rounded-lg text-money-muted hover:text-slate-800 hover:bg-money-inset dark:hover:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                          title="Edit rule"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteRule(rule)}
                          className="p-2 rounded-lg text-money-muted hover:text-money-danger-ink hover:bg-money-danger/10 cursor-pointer"
                          title="Delete rule"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
              </div>
            )
          ) : filteredPayees.length === 0 ? (
            <EmptyState
              icon={<Store className="w-5 h-5" />}
              title={
                search
                  ? `No payees matching "${search}"`
                  : filterTab !== 'all'
                    ? 'No payees match this filter'
                    : 'No payees yet'
              }
              description={
                search || filterTab !== 'all'
                  ? 'Try clearing your search or switching tabs.'
                  : 'Create a payee manually or record your first transaction.'
              }
            />
          ) : (
            <div className="divide-y divide-money-divider">
              {/* Desktop & iPad Landscape Column Header (lg+) */}
              <div className="hidden lg:grid lg:grid-cols-[minmax(200px,1.4fr)_240px_130px_100px_88px] items-center px-4 py-2.5 bg-money-inset border-b border-money-line text-[11px] font-bold uppercase tracking-wider text-money-muted select-none">
                <span>Payee</span>
                <span>Default Auto-Category</span>
                <span className="text-right">Transactions</span>
                <span className="text-right">Last Used</span>
                <span className="text-right">Actions</span>
              </div>

              {filteredPayees.map((p) => {
                const catVal =
                  p.default_is_income === 1
                    ? 'income'
                    : p.default_category_id
                      ? String(p.default_category_id)
                      : '';

                return (
                  <div
                    key={p.id}
                    className="px-4 py-3 lg:py-2.5 hover:bg-money-field/80 dark:hover:bg-slate-800/35 transition"
                  >
                    {/* Roomy iPad Portrait & Mobile 2-Row Card (< lg) */}
                    <div className="lg:hidden space-y-2.5">
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <PayeeLogo
                            name={p.name}
                            logoDomain={p.logo_domain}
                            size="md"
                          />
                          <div className="min-w-0">
                            <div className="font-bold text-sm text-slate-900 dark:text-slate-100 truncate">
                              {p.name}
                            </div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-money-muted">
                              {p.use_count > 0 ? (
                                <button
                                  type="button"
                                  onClick={() => onFilterPayeeTransactions(p.name)}
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-money-accent-soft dark:bg-money-primary/15 text-money-accent font-semibold hover:underline cursor-pointer tabular-nums"
                                >
                                  {p.use_count} tx
                                  <ExternalLink className="w-2.5 h-2.5" />
                                </button>
                              ) : (
                                <span className="tabular-nums">0 tx</span>
                              )}
                              {p.scheduled_count > 0 && (
                                <span className="text-[11px] tabular-nums">
                                  +{p.scheduled_count} sched
                                </span>
                              )}
                              <span>·</span>
                              <span className="tabular-nums">
                                {p.last_date ? `Last ${formatDateShort(p.last_date)}` : 'Never used'}
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => openEditModal(p)}
                            className="p-2 rounded-lg text-money-muted hover:text-slate-800 hover:bg-money-inset dark:hover:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                            title="Rename / Edit Payee"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openDeleteModal(p)}
                            className="p-2 rounded-lg text-money-muted hover:text-money-danger-ink hover:bg-money-danger/10 cursor-pointer"
                            title={
                              p.use_count + p.scheduled_count > 0
                                ? 'Delete & Reassign Transactions'
                                : 'Delete Payee'
                            }
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-3 sm:pl-12">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-money-muted shrink-0">
                          Default Category
                        </span>
                        <div className="flex-1 sm:max-w-xs">
                          <CategoryCombobox
                            size="xs"
                            value={catVal}
                            onChange={(val) => handleInlineDefaultCategory(p, val)}
                            categoryGroups={categoryGroups}
                            includeUncategorized
                            uncategorizedLabel="Auto-learn from last tx"
                            includeIncome
                            incomeLabel="Inflow: Ready to Assign"
                            placeholder="Auto-learn from last tx"
                          />
                        </div>
                      </div>
                    </div>

                    {/* Desktop & iPad Landscape 5-Column Row (lg+) */}
                    <div className="hidden lg:grid lg:grid-cols-[minmax(200px,1.4fr)_240px_130px_100px_88px] lg:items-center gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <PayeeLogo
                          name={p.name}
                          logoDomain={p.logo_domain}
                          size="sm"
                        />
                        <span className="font-semibold text-sm text-slate-900 dark:text-slate-100 truncate">
                          {p.name}
                        </span>
                      </div>

                      <div>
                        <CategoryCombobox
                          size="xs"
                          value={catVal}
                          onChange={(val) => handleInlineDefaultCategory(p, val)}
                          categoryGroups={categoryGroups}
                          includeUncategorized
                          uncategorizedLabel="Auto-learn from last tx"
                          includeIncome
                          incomeLabel="Inflow: Ready to Assign"
                          placeholder="Auto-learn from last tx"
                        />
                      </div>

                      <div className="flex justify-end items-center gap-2 text-xs">
                        {p.use_count > 0 ? (
                          <button
                            type="button"
                            onClick={() => onFilterPayeeTransactions(p.name)}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-money-accent-soft dark:bg-money-primary/15 text-money-accent font-semibold hover:underline cursor-pointer tabular-nums"
                            title="View transactions for this payee"
                          >
                            {p.use_count} tx
                            <ExternalLink className="w-2.5 h-2.5" />
                          </button>
                        ) : (
                          <span className="text-money-muted tabular-nums">0 tx</span>
                        )}
                        {p.scheduled_count > 0 && (
                          <span className="text-[11px] text-money-muted tabular-nums">
                            +{p.scheduled_count} sched
                          </span>
                        )}
                      </div>

                      <div className="text-right text-xs text-money-muted tabular-nums">
                        {p.last_date ? formatDateShort(p.last_date) : '—'}
                      </div>

                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => openEditModal(p)}
                          className="p-1.5 rounded-lg text-money-muted hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800 cursor-pointer"
                          title="Rename / Edit Payee"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openDeleteModal(p)}
                          className="p-1.5 rounded-lg text-money-muted hover:text-money-danger-ink hover:bg-money-danger/10 cursor-pointer"
                          title={
                            p.use_count + p.scheduled_count > 0
                              ? 'Delete & Reassign Transactions'
                              : 'Delete Payee'
                          }
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Add / Edit Import Rule Modal */}
      <ResponsiveModal
        opened={ruleModal.opened}
        title={ruleModal.rule ? 'Edit Import Rule' : 'New Import Cleaning Rule'}
        subtitle="Automatically clean raw bank descriptions & assign categories on CSV/OFX import"
        maxWidthClass="sm:max-w-md"
        alignTop
        onClose={() => setRuleModal((m) => ({ ...m, opened: false }))}
      >
        <form onSubmit={handleSaveRule} className="p-5 space-y-4">
          {ruleModal.error && (
            <div className="p-3 rounded-lg bg-money-danger/10 text-money-danger-ink text-xs font-semibold">
              {ruleModal.error}
            </div>
          )}

          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-money-muted mb-1">
                Match
              </label>
              <select
                value={ruleModal.matchType}
                onChange={(e) =>
                  setRuleModal((m) => ({
                    ...m,
                    matchType: e.target.value as 'contains' | 'starts_with' | 'exact',
                  }))
                }
                className="w-full px-2.5 py-2 rounded-lg bg-money-field dark:bg-slate-900 border border-money-line dark:border-slate-700 text-xs outline-none focus:border-money-focus"
              >
                <option value="contains">Contains</option>
                <option value="starts_with">Starts with</option>
                <option value="exact">Exact match</option>
              </select>
            </div>
            <div className="col-span-2">
              <label className="block text-[11px] font-bold uppercase tracking-wider text-money-muted mb-1">
                Bank Text Pattern
              </label>
              <input
                autoFocus
                type="text"
                placeholder="e.g. AMZN Mktp, SQ *BLUE BOTTLE"
                value={ruleModal.pattern}
                onChange={(e) => setRuleModal((m) => ({ ...m, pattern: e.target.value }))}
                className="w-full px-3 py-2 rounded-lg bg-money-field dark:bg-slate-900 border border-money-line dark:border-slate-700 text-sm outline-none focus:border-money-focus"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-money-muted mb-1">
              Clean Payee Name
            </label>
            <div className="flex items-center gap-2.5">
              <PayeeLogo name={ruleModal.renameTo || 'Payee'} size="md" />
              <div className="flex-1">
                <PayeeCombobox
                  value={ruleModal.renameTo}
                  onChange={(val) => setRuleModal((m) => ({ ...m, renameTo: val }))}
                  payees={payees}
                  placeholder="e.g. Amazon"
                />
              </div>
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-money-muted mb-1">
              Auto-Assign Category (Optional)
            </label>
            <CategoryCombobox
              value={ruleModal.catVal}
              onChange={(val) => setRuleModal((m) => ({ ...m, catVal: val }))}
              categoryGroups={categoryGroups}
              includeUncategorized
              uncategorizedLabel="Use payee default category"
              includeIncome
              incomeLabel="Inflow: Ready to Assign"
            />
          </div>

          {!ruleModal.rule && (
            <label className="flex items-center gap-2 p-3 rounded-xl bg-money-field dark:bg-slate-900 border border-money-line dark:border-slate-700 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={ruleModal.applyExisting}
                onChange={(e) => setRuleModal((m) => ({ ...m, applyExisting: e.target.checked }))}
                className="accent-money-focus"
              />
              <span>Also clean &amp; categorize matching transactions already in my register</span>
            </label>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setRuleModal((m) => ({ ...m, opened: false }))}
              className="px-3.5 py-2 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={ruleModal.saving}
              className="px-4 py-2 rounded-lg bg-money-primary hover:bg-money-primary-hover text-white text-xs font-bold shadow-xs cursor-pointer disabled:opacity-60"
            >
              {ruleModal.saving ? 'Saving...' : ruleModal.rule ? 'Save Rule' : 'Create Rule'}
            </button>
          </div>
        </form>
      </ResponsiveModal>

      {/* Add / Rename Payee Modal */}
      <ResponsiveModal
        opened={editModal.opened}
        title={editModal.payee ? 'Edit Payee' : 'New Payee'}
        subtitle={
          editModal.payee && editModal.payee.use_count > 0
            ? `Renaming will update ${editModal.payee.use_count} existing transaction(s)`
            : undefined
        }
        maxWidthClass="sm:max-w-sm"
        alignTop
        onClose={() => setEditModal((m) => ({ ...m, opened: false }))}
        headerRight={
          <button
            type="submit"
            form="payee-edit-form"
            disabled={editModal.saving}
            className="px-3 py-1 rounded-lg bg-money-primary hover:bg-money-primary-hover text-white text-xs font-bold flex items-center gap-1 cursor-pointer disabled:opacity-60"
          >
            <Check className="w-3.5 h-3.5" /> Save
          </button>
        }
      >
        <form id="payee-edit-form" onSubmit={handleSaveEdit} className="p-5 space-y-4">
          {editModal.error && (
            <div className="p-3 rounded-lg bg-money-danger/10 text-money-danger-ink text-xs font-semibold">
              {editModal.error}
            </div>
          )}

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-money-muted mb-1">
              Payee Name
            </label>
            <input
              autoFocus
              type="text"
              placeholder="e.g. Trader Joe's"
              value={editModal.name}
              onChange={(e) => setEditModal((m) => ({ ...m, name: e.target.value }))}
              className="w-full px-3 py-2 rounded-lg bg-money-field dark:bg-slate-900 border border-money-line dark:border-slate-700 text-sm outline-none focus:border-money-focus"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-[11px] font-bold uppercase tracking-wider text-money-muted">
                Merchant Logo (Website Domain)
              </label>
              {editModal.logoDomain && (
                <button
                  type="button"
                  onClick={() => setEditModal((m) => ({ ...m, logoDomain: '' }))}
                  className="text-[11px] font-semibold text-money-accent hover:underline cursor-pointer"
                >
                  {editModal.logoDomain === 'none' ? 'Re-enable auto' : 'Reset to auto'}
                </button>
              )}
            </div>
            {(() => {
              const autoDomain = matchMerchantDomain(editModal.name);
              return (
                <div className="flex items-center gap-2.5">
                  <PayeeLogo
                    name={editModal.name || 'Payee'}
                    logoDomain={editModal.logoDomain}
                    size="md"
                  />
                  <div className="relative flex-1 min-w-0">
                    <Globe className="w-3.5 h-3.5 text-money-muted absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      inputMode="url"
                      autoCapitalize="none"
                      autoCorrect="off"
                      placeholder={autoDomain ? `Auto: ${autoDomain}` : 'e.g. target.com'}
                      value={editModal.logoDomain === 'none' ? '' : editModal.logoDomain}
                      onChange={(e) => setEditModal((m) => ({ ...m, logoDomain: e.target.value }))}
                      className="w-full pl-8 pr-3 py-2 rounded-lg bg-money-field border border-money-line text-sm outline-none focus:border-money-focus"
                    />
                  </div>
                  {editModal.logoDomain !== 'none' && (autoDomain || editModal.logoDomain) && (
                    <button
                      type="button"
                      onClick={() => setEditModal((m) => ({ ...m, logoDomain: 'none' }))}
                      className="px-2.5 py-2 rounded-lg border border-money-line bg-money-paper text-[11px] font-semibold text-money-muted hover:text-slate-800 shrink-0 cursor-pointer"
                      title="Use initial badge instead of merchant logo"
                    >
                      Hide
                    </button>
                  )}
                </div>
              );
            })()}
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-money-muted mb-1">
              Default Auto-Category
            </label>
            <CategoryCombobox
              value={editModal.defaultCatVal}
              onChange={(val) => setEditModal((m) => ({ ...m, defaultCatVal: val }))}
              categoryGroups={categoryGroups}
              includeUncategorized
              uncategorizedLabel="Auto-learn from last transaction"
              includeIncome
              incomeLabel="Inflow: Ready to Assign"
              placeholder="Search categories..."
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setEditModal((m) => ({ ...m, opened: false }))}
              className="px-3.5 py-2 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={editModal.saving}
              className="px-4 py-2 rounded-lg bg-money-primary hover:bg-money-primary-hover text-white text-xs font-bold shadow-xs cursor-pointer disabled:opacity-60"
            >
              {editModal.saving ? 'Saving...' : editModal.payee ? 'Save Changes' : 'Create Payee'}
            </button>
          </div>
        </form>
      </ResponsiveModal>

      {/* Delete / Replace Payee Modal */}
      <ResponsiveModal
        opened={deleteModal.opened}
        title={targetRefs > 0 ? 'Replace & Delete Payee' : 'Delete Payee'}
        maxWidthClass="sm:max-w-md"
        alignTop
        onClose={() => setDeleteModal((m) => ({ ...m, opened: false }))}
      >
        {deleteModal.payee && (
          <form onSubmit={handleConfirmDelete} className="p-5 space-y-4">
            {deleteModal.error && (
              <div className="p-3 rounded-lg bg-money-danger/10 text-money-danger-ink text-xs font-semibold">
                {deleteModal.error}
              </div>
            )}

            {targetRefs > 0 ? (
              <>
                <div className="p-3.5 rounded-xl bg-money-caution-soft dark:bg-money-caution/15 border border-amber-300/80 dark:border-money-caution/30 text-money-caution-ink text-xs flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <div>
                    <strong>&ldquo;{deleteModal.payee.name}&rdquo;</strong> is currently used in{' '}
                    <strong>{deleteModal.payee.use_count}</strong> transaction
                    {deleteModal.payee.use_count === 1 ? '' : 's'}
                    {deleteModal.payee.scheduled_count > 0
                      ? ` and ${deleteModal.payee.scheduled_count} recurring item(s)`
                      : ''}
                    . Choose a replacement payee to reassign them before deleting.
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-money-muted mb-1">
                    Replacement Payee (Required)
                  </label>
                  <PayeeCombobox
                    autoFocus
                    value={deleteModal.replacementName}
                    onChange={(val, matched) =>
                      setDeleteModal((m) => ({
                        ...m,
                        replacementName: val,
                        replacementId: matched ? matched.id : null,
                        error: '',
                      }))
                    }
                    payees={payees}
                    excludeId={deleteModal.payee.id}
                    allowCreate
                    placeholder="Type to search or enter replacement payee..."
                  />
                  <p className="text-[11px] text-money-muted mt-1">
                    Pick an existing payee to merge into it, or type a brand-new payee name.
                  </p>
                </div>
              </>
            ) : (
              <p className="text-sm text-slate-600 dark:text-slate-300">
                Delete <strong>&ldquo;{deleteModal.payee.name}&rdquo;</strong>? This payee has no transactions.
              </p>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setDeleteModal((m) => ({ ...m, opened: false }))}
                className="px-3.5 py-2 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={
                  deleteModal.saving ||
                  (targetRefs > 0 && !deleteModal.replacementId && !deleteModal.replacementName.trim())
                }
                className="px-4 py-2 rounded-lg bg-money-danger hover:bg-money-danger text-white text-xs font-bold shadow-xs cursor-pointer disabled:opacity-45"
              >
                {deleteModal.saving
                  ? 'Deleting...'
                  : targetRefs > 0
                    ? 'Reassign & Delete'
                    : 'Delete Payee'}
              </button>
            </div>
          </form>
        )}
      </ResponsiveModal>
    </div>
  );
}
