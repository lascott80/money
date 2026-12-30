import React, { useMemo, useState } from 'react';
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
} from 'lucide-react';
import { api } from '../lib/api';
import { formatDateShort } from '../lib/format';
import type { CategoryGroup, PayeeInfo } from '../lib/types';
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
  const [filterTab, setFilterTab] = useState<'all' | 'pinned' | 'unused'>('all');

  // Create / Rename modal
  const [editModal, setEditModal] = useState<{
    opened: boolean;
    payee: PayeeInfo | null;
    name: string;
    defaultCatVal: string; // '' | 'income' | '<catId>'
    saving: boolean;
    error: string;
  }>({
    opened: false,
    payee: null,
    name: '',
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
    <div className="flex flex-col h-full min-h-0 bg-[#F7F8FA] dark:bg-[#111520]">
      {/* Header */}
      <header className="shrink-0 bg-white dark:bg-[#0F1219] border-b border-slate-200 dark:border-slate-800 px-4 md:px-6 py-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-lg md:text-xl font-bold tracking-tight">Manage Payees</h1>
              <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-500">
                {payees.length}
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Rename payees, pin default categories, or merge & replace duplicates
            </p>
          </div>

          <button
            onClick={() => openEditModal(null)}
            className="px-3.5 py-2 rounded-lg bg-[#3B5EDA] hover:bg-[#2F4EC8] text-white text-xs font-bold flex items-center gap-1.5 shadow-xs cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            New Payee
          </button>
        </div>
      </header>

      {/* Filter Tabs + Search Toolbar */}
      <div className="shrink-0 px-4 md:px-6 pt-3 pb-1 flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-200/75 dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700/70">
          {(
            [
              { id: 'all', label: 'All', count: payees.length },
              { id: 'pinned', label: 'Has Default', count: tabCounts.pinned },
              { id: 'unused', label: 'Unused', count: tabCounts.unused },
            ] as const
          ).map((t) => {
            const active = filterTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setFilterTab(t.id)}
                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold whitespace-nowrap transition flex items-center gap-1 cursor-pointer ${
                  active
                    ? 'bg-white dark:bg-[#0F1219] text-[#1E2952] dark:text-white shadow-2xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <span>{t.label}</span>
                {t.count > 0 && (
                  <span
                    className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold tabular-nums ${
                      active
                        ? 'bg-[#EEF2FF] text-[#3B5EDA] dark:bg-indigo-500/25 dark:text-[#8CA4FF]'
                        : 'bg-white/80 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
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
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Filter payees..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-8 pr-7 py-1.5 rounded-lg bg-white dark:bg-[#161B26] border border-slate-200 dark:border-slate-700 text-xs outline-none focus:border-[#3B5EDA]"
          />
          {search && (
            <button
              onClick={() => setSearch('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Framed Payees Table */}
      <div className="flex-1 overflow-y-auto sm:px-4 md:px-6 py-2 sm:py-3">
        <div className="bg-white dark:bg-[#0F1219] sm:rounded-xl border-y sm:border border-slate-200/90 dark:border-slate-800 sm:shadow-2xs overflow-hidden">
          {filteredPayees.length === 0 ? (
            <div className="py-16 text-center space-y-2 text-slate-400">
              <Store className="w-8 h-8 mx-auto opacity-40" />
              <div className="text-sm">
                {search
                  ? `No payees matching "${search}"`
                  : filterTab !== 'all'
                    ? 'No payees match this filter.'
                    : 'No payees yet. Create one or record a transaction.'}
              </div>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {/* Tablet & Desktop Column Header (sm+) */}
              <div className="hidden sm:grid sm:grid-cols-[minmax(0,1fr)_220px_110px_88px_82px] md:grid-cols-[minmax(0,1fr)_240px_130px_100px_88px] items-center px-4 py-2.5 bg-[#F7F8FA] dark:bg-[#141824] border-b border-slate-200 dark:border-slate-800 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 select-none">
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
                const initial = (p.name.trim()[0] || '?').toUpperCase();

                return (
                  <div
                    key={p.id}
                    className="px-4 py-2.5 flex flex-col sm:grid sm:grid-cols-[minmax(0,1fr)_220px_110px_88px_82px] md:grid-cols-[minmax(0,1fr)_240px_130px_100px_88px] sm:items-center gap-2 hover:bg-slate-50/80 dark:hover:bg-slate-800/35 transition"
                  >
                    {/* Payee Name + Avatar */}
                    <div className="flex items-center justify-between sm:justify-start gap-2.5 min-w-0">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="h-7 w-7 rounded-full bg-[#EEF2FF] dark:bg-indigo-500/20 text-[#3B5EDA] dark:text-[#8CA4FF] text-xs font-extrabold flex items-center justify-center shrink-0">
                          {initial}
                        </div>
                        <span className="font-semibold text-sm text-slate-900 dark:text-slate-100 truncate">
                          {p.name}
                        </span>
                      </div>
                      {/* Phone quick actions */}
                      <div className="flex sm:hidden items-center gap-1 shrink-0">
                        <button
                          onClick={() => openEditModal(p)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                          title="Rename / Edit"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => openDeleteModal(p)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-red-500 cursor-pointer"
                          title="Delete / Replace"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Inline Auto-Category Picker */}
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

                    {/* Usage Count */}
                    <div className="flex sm:justify-end items-center gap-2 text-xs">
                      {p.use_count > 0 ? (
                        <button
                          onClick={() => onFilterPayeeTransactions(p.name)}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#EEF2FF] dark:bg-indigo-500/15 text-[#3B5EDA] dark:text-[#8CA4FF] font-semibold hover:underline cursor-pointer tabular-nums"
                          title="View transactions for this payee"
                        >
                          {p.use_count} tx
                          <ExternalLink className="w-2.5 h-2.5" />
                        </button>
                      ) : (
                        <span className="text-slate-400 tabular-nums">0 tx</span>
                      )}
                      {p.scheduled_count > 0 && (
                        <span className="text-[11px] text-slate-400 tabular-nums">
                          +{p.scheduled_count} sched
                        </span>
                      )}
                      <span className="sm:hidden text-slate-400 ml-auto">
                        {p.last_date ? formatDateShort(p.last_date) : 'Never'}
                      </span>
                    </div>

                    {/* Last Used (Tablet/Desktop) */}
                    <div className="hidden sm:block text-right text-xs text-slate-500 tabular-nums">
                      {p.last_date ? formatDateShort(p.last_date) : '—'}
                    </div>

                    {/* Actions (Tablet/Desktop) */}
                    <div className="hidden sm:flex items-center justify-end gap-1">
                      <button
                        onClick={() => openEditModal(p)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800 cursor-pointer"
                        title="Rename / Edit Payee"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => openDeleteModal(p)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-red-500 hover:bg-red-500/10 cursor-pointer"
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
                );
              })}
            </div>
          )}
        </div>
      </div>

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
            className="px-3 py-1 rounded-lg bg-[#3B5EDA] hover:bg-[#4E6FF0] text-white text-xs font-bold flex items-center gap-1 cursor-pointer disabled:opacity-60"
          >
            <Check className="w-3.5 h-3.5" /> Save
          </button>
        }
      >
        <form id="payee-edit-form" onSubmit={handleSaveEdit} className="p-5 space-y-4">
          {editModal.error && (
            <div className="p-3 rounded-lg bg-red-500/10 text-red-600 dark:text-red-400 text-xs font-semibold">
              {editModal.error}
            </div>
          )}

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
              Payee Name
            </label>
            <input
              autoFocus
              type="text"
              placeholder="e.g. Trader Joe's"
              value={editModal.name}
              onChange={(e) => setEditModal((m) => ({ ...m, name: e.target.value }))}
              className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm outline-none focus:border-[#3B5EDA]"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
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
              className="px-4 py-2 rounded-lg bg-[#3B5EDA] hover:bg-[#2F4EC8] text-white text-xs font-bold shadow-xs cursor-pointer disabled:opacity-60"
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
              <div className="p-3 rounded-lg bg-red-500/10 text-red-600 dark:text-red-400 text-xs font-semibold">
                {deleteModal.error}
              </div>
            )}

            {targetRefs > 0 ? (
              <>
                <div className="p-3.5 rounded-xl bg-[#FEF3C7] dark:bg-amber-500/15 border border-amber-300/80 dark:border-amber-500/30 text-amber-900 dark:text-amber-300 text-xs flex items-start gap-2.5">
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
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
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
                  <p className="text-[11px] text-slate-400 mt-1">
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
                className="px-4 py-2 rounded-lg bg-[#E11D48] hover:bg-rose-700 text-white text-xs font-bold shadow-xs cursor-pointer disabled:opacity-45"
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
