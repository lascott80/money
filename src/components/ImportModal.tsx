import React, { useEffect, useEffectEvent, useState } from 'react';
import { Upload, CheckCircle2, AlertCircle, FileSpreadsheet, Sparkles } from 'lucide-react';
import { api } from '../lib/api';
import { formatCurrency, formatDateShort, parseCurrencyToCents } from '../lib/format';
import type { Account, CategoryGroup } from '../lib/types';
import { ResponsiveModal } from './ResponsiveModal';
import { CategoryCombobox } from './CategoryCombobox';
import { useUndo } from '../context/UndoContext';

interface ImportModalProps {
  opened: boolean;
  initialFile?: File;
  defaultAccountId?: number | null;
  accounts: Account[];
  categoryGroups: CategoryGroup[];
  onClose: () => void;
  onImported: () => void;
}

interface ParsedRow {
  date: string;
  payee: string;
  amount: number;
  memo: string;
}

interface PreviewItem extends ParsedRow {
  original_payee?: string;
  matched_rule_id?: number | null;
  selected: boolean;
  is_duplicate: boolean;
  categoryVal: string; // '' | 'income' | '<catId>'
}

function parseCsvLines(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field.trim());
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field.trim());
      if (row.some((cell) => cell !== '')) rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field !== '' || row.length > 0) {
    row.push(field.trim());
    if (row.some((cell) => cell !== '')) rows.push(row);
  }
  return rows;
}

function normalizeDate(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null;

  // YYYY-MM-DD
  let m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (m) {
    return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  }
  // MM/DD/YYYY or MM-DD-YYYY
  m = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/);
  if (m) {
    return `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`;
  }
  // MM/DD/YY
  m = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2})$/);
  if (m) {
    const yr = Number(m[3]) >= 70 ? `19${m[3]}` : `20${m[3]}`;
    return `${yr}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`;
  }
  // OFX YYYYMMDD...
  m = s.match(/^(\d{4})(\d{2})(\d{2})/);
  if (m) {
    return `${m[1]}-${m[2]}-${m[3]}`;
  }
  return null;
}

function parseOfx(text: string): ParsedRow[] {
  const results: ParsedRow[] = [];
  const blocks = text.split(/<STMTTRN>/i).slice(1);
  for (const block of blocks) {
    const endIdx = block.search(/<\/STMTTRN>/i);
    const body = endIdx >= 0 ? block.slice(0, endIdx) : block;
    const getTag = (tag: string) => {
      const m = body.match(new RegExp(`<${tag}>([^<\\r\\n]+)`, 'i'));
      return m ? m[1].trim() : '';
    };
    const date = normalizeDate(getTag('DTPOSTED'));
    const amount = parseCurrencyToCents(getTag('TRNAMT'));
    const payee = getTag('NAME') || getTag('PAYEE') || getTag('MEMO') || 'Imported Transaction';
    const memo = getTag('MEMO') && getTag('MEMO') !== payee ? getTag('MEMO') : '';
    if (date && amount !== 0) {
      results.push({ date, payee, amount, memo });
    }
  }
  return results;
}

export function ImportModal({
  opened,
  initialFile,
  defaultAccountId,
  accounts,
  categoryGroups,
  onClose,
  onImported,
}: ImportModalProps) {
  const { showToast } = useUndo();
  const [step, setStep] = useState<'upload' | 'map' | 'preview'>('upload');
  const [accountId, setAccountId] = useState<number>(0);
  const [fileName, setFileName] = useState('');
  const [csvHeaders, setCsvHeaders] = useState<string[]>([]);
  const [csvRows, setCsvRows] = useState<string[][]>([]);

  // CSV column mapping
  const [dateCol, setDateCol] = useState(0);
  const [payeeCol, setPayeeCol] = useState(1);
  const [memoCol, setMemoCol] = useState(-1);
  const [amountMode, setAmountMode] = useState<'single' | 'split'>('single');
  const [amountCol, setAmountCol] = useState(2);
  const [outflowCol, setOutflowCol] = useState(-1);
  const [inflowCol, setInflowCol] = useState(-1);
  const [flipSign, setFlipSign] = useState(false);

  const [previewItems, setPreviewItems] = useState<PreviewItem[]>([]);
  const [markCleared, setMarkCleared] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const initialAccountId = defaultAccountId || accounts.find((a) => a.closed === 0)?.id || accounts[0]?.id || 0;
  useEffect(() => {
    if (opened) {
      setStep('upload');
      setAccountId(initialAccountId);
      setFileName('');
      setCsvHeaders([]);
      setCsvRows([]);
      setPreviewItems([]);
      setRawParsedRows([]);
      setQuickRule(null);
      setError('');
      setFlipSign(false);
    }
  }, [opened, initialAccountId]);

  const [rawParsedRows, setRawParsedRows] = useState<ParsedRow[]>([]);
  const [quickRule, setQuickRule] = useState<{
    pattern: string;
    renameTo: string;
    categoryVal: string;
    saving: boolean;
  } | null>(null);

  const runPreview = async (parsed: ParsedRow[], targetAccountId: number) => {
    if (parsed.length === 0) {
      setError('No valid transactions with dates and non-zero amounts were found.');
      return;
    }
    setRawParsedRows(parsed);
    setLoading(true);
    setError('');
    try {
      const res = await api.post<{
        items: Array<{
          date: string;
          payee: string;
          original_payee?: string;
          matched_rule_id?: number | null;
          amount: number;
          memo?: string;
          is_duplicate: boolean;
          suggested_category_id: number | null;
          suggested_is_income: boolean;
        }>;
      }>('/api/transactions/import-preview', {
        account_id: targetAccountId,
        items: parsed,
      });

      setPreviewItems(
        res.items.map((item) => ({
          date: item.date,
          payee: item.payee,
          original_payee: item.original_payee,
          matched_rule_id: item.matched_rule_id,
          amount: item.amount,
          memo: item.memo || '',
          is_duplicate: item.is_duplicate,
          selected: !item.is_duplicate,
          categoryVal: item.suggested_is_income
            ? 'income'
            : item.suggested_category_id
              ? String(item.suggested_category_id)
              : '',
        }))
      );
      setStep('preview');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Preview failed');
    } finally {
      setLoading(false);
    }
  };

  const handleSaveQuickRule = async () => {
    if (!quickRule || !quickRule.pattern.trim() || !quickRule.renameTo.trim()) return;
    setQuickRule((r) => (r ? { ...r, saving: true } : null));
    try {
      await api.post('/api/payee-rules', {
        match_type: 'contains',
        pattern: quickRule.pattern.trim(),
        rename_to: quickRule.renameTo.trim(),
        is_income: quickRule.categoryVal === 'income',
        category_id:
          quickRule.categoryVal && quickRule.categoryVal !== 'income'
            ? Number(quickRule.categoryVal)
            : null,
      });
      showToast(`Saved import rule → "${quickRule.renameTo.trim()}"`);
      setQuickRule(null);
      if (rawParsedRows.length > 0) {
        await runPreview(rawParsedRows, accountId);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save rule');
      setQuickRule((r) => (r ? { ...r, saving: false } : null));
    }
  };

  const readFile = async (file: File, targetAccountId: number) => {
    setError('');
    setFileName(file.name);

    let text: string;
    try {
      text = await file.text();
    } catch {
      setError('Could not read this file. Choose it again to retry.');
      return;
    }
    const lower = file.name.toLowerCase();

    if (lower.endsWith('.ofx') || lower.endsWith('.qfx') || /<STMTTRN>/i.test(text)) {
      const parsed = parseOfx(text);
      if (parsed.length === 0) {
        setError('Could not find any transactions in this OFX/QFX file.');
        return;
      }
      await runPreview(parsed, targetAccountId);
      return;
    }

    const rows = parseCsvLines(text);
    if (rows.length < 2) {
      setError('CSV file must have a header row and at least one transaction row.');
      return;
    }

    const headers = rows[0];
    const dataRows = rows.slice(1);
    setCsvHeaders(headers);
    setCsvRows(dataRows);

    // Smart auto-detection of CSV headers
    const findIdx = (patterns: RegExp[]) =>
      headers.findIndex((h) => patterns.some((p) => p.test(h.toLowerCase())));

    const dIdx = findIdx([/date/, /posted/, /time/]);
    const pIdx = findIdx([/payee/, /description/, /merchant/, /name/, /title/]);
    const mIdx = findIdx([/memo/, /note/, /reference/]);
    const aIdx = findIdx([/^amount$/, /amount/, /value/, /total/]);
    const outIdx = findIdx([/outflow/, /debit/, /withdrawal/, /charge/]);
    const inIdx = findIdx([/inflow/, /credit/, /deposit/]);

    setDateCol(dIdx >= 0 ? dIdx : 0);
    setPayeeCol(pIdx >= 0 ? pIdx : Math.min(1, headers.length - 1));
    setMemoCol(mIdx);

    if (outIdx >= 0 && inIdx >= 0) {
      setAmountMode('split');
      setOutflowCol(outIdx);
      setInflowCol(inIdx);
    } else {
      setAmountMode('single');
      setAmountCol(aIdx >= 0 ? aIdx : Math.min(2, headers.length - 1));
      setOutflowCol(outIdx);
      setInflowCol(inIdx);
    }

    setStep('map');
  };

  const readDroppedFile = useEffectEvent((file: File) => {
    void readFile(file, initialAccountId);
  });

  useEffect(() => {
    if (opened && initialFile) readDroppedFile(initialFile);
  }, [opened, initialFile]);

  const handleBuildCsvPreview = async () => {
    const parsed: ParsedRow[] = [];
    for (const row of csvRows) {
      const date = normalizeDate(row[dateCol] || '');
      if (!date) continue;
      const payee = (row[payeeCol] || '').trim() || 'Imported Transaction';
      const memo = memoCol >= 0 ? (row[memoCol] || '').trim() : '';

      let amount = 0;
      if (amountMode === 'split') {
        const outCents = outflowCol >= 0 ? Math.abs(parseCurrencyToCents(row[outflowCol] || '')) : 0;
        const inCents = inflowCol >= 0 ? Math.abs(parseCurrencyToCents(row[inflowCol] || '')) : 0;
        amount = inCents > 0 ? inCents : -outCents;
      } else {
        amount = parseCurrencyToCents(row[amountCol] || '');
        if (flipSign) amount = -amount;
      }

      if (amount !== 0) {
        parsed.push({ date, payee, amount, memo });
      }
    }
    await runPreview(parsed, accountId);
  };

  const handleCommitImport = async () => {
    const chosen = previewItems.filter((i) => i.selected);
    if (chosen.length === 0) {
      setError('Select at least one transaction to import.');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const res = await api.post<{ imported_count: number; ids: number[] }>('/api/transactions/import', {
        account_id: accountId,
        items: chosen.map((item) => ({
          date: item.date,
          payee: item.payee,
          amount: item.amount,
          memo: item.memo,
          is_income: item.categoryVal === 'income',
          category_id: item.categoryVal && item.categoryVal !== 'income' ? Number(item.categoryVal) : null,
          status: markCleared ? 'cleared' : 'uncleared',
        })),
      });
      onImported();
      onClose();
      showToast(`Imported ${res.imported_count} transaction${res.imported_count === 1 ? '' : 's'}`, async () => {
        if (res.ids.length > 0) {
          await api.post('/api/transactions/bulk', { ids: res.ids, action: 'delete' });
          onImported();
        }
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Import failed');
    } finally {
      setLoading(false);
    }
  };

  const selectedCount = previewItems.filter((i) => i.selected).length;
  const dupCount = previewItems.filter((i) => i.is_duplicate).length;

  return (
    <ResponsiveModal
      opened={opened}
      title="Import Bank Statement"
      subtitle="Supports CSV, OFX, and QFX exports with duplicate detection"
      maxWidthClass="md:max-w-3xl"
      onClose={onClose}
    >
      <div className="p-5 space-y-4">
        {error && (
          <div className="p-3 rounded-lg bg-money-danger/10 text-money-danger-ink text-xs font-semibold flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            {error}
          </div>
        )}

        {/* Target Account Selector */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex-1 min-w-[200px]">
            <label className="block text-[11px] font-bold uppercase tracking-wider text-money-muted mb-1">
              Import Into Account
            </label>
            <select
              value={accountId}
              onChange={(e) => setAccountId(Number(e.target.value))}
              disabled={step === 'preview'}
              className="w-full px-3 py-2 rounded-lg bg-money-field dark:bg-slate-900 border border-money-line dark:border-slate-700 text-sm outline-none focus:border-money-focus disabled:opacity-60"
            >
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} ({formatCurrency(a.balance)})
                </option>
              ))}
            </select>
          </div>
          {fileName && (
            <div className="text-xs text-money-muted flex items-center gap-1.5 pt-4">
              <FileSpreadsheet className="w-4 h-4 text-money-accent" />
              <span className="font-medium truncate max-w-[200px]">{fileName}</span>
            </div>
          )}
        </div>

        {/* Step 1: Upload */}
        {step === 'upload' && (
          <label className="block border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-money-focus rounded-2xl p-8 text-center cursor-pointer transition bg-money-field/70 dark:bg-slate-900/40">
            <Upload className="w-8 h-8 text-money-accent mx-auto mb-2" />
            <div className="text-sm font-bold text-slate-800 dark:text-slate-100">
              Choose a CSV, OFX, or QFX file
            </div>
            <div className="text-xs text-money-muted mt-1">
              Export from Chase, Amex, Capital One, Bank of America, YNAB, etc.
            </div>
            <input
              type="file"
              accept=".csv,.ofx,.qfx,.txt"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void readFile(file, accountId);
              }}
              className="hidden"
            />
          </label>
        )}

        {/* Step 2: CSV Column Mapping */}
        {step === 'map' && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-money-muted mb-1">
                  Date Column
                </label>
                <select
                  value={dateCol}
                  onChange={(e) => setDateCol(Number(e.target.value))}
                  className="w-full px-2.5 py-2 rounded-lg bg-money-field dark:bg-slate-900 border border-money-line dark:border-slate-700 text-xs"
                >
                  {csvHeaders.map((h, i) => (
                    <option key={i} value={i}>
                      {h || `Column ${i + 1}`}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-money-muted mb-1">
                  Payee / Description
                </label>
                <select
                  value={payeeCol}
                  onChange={(e) => setPayeeCol(Number(e.target.value))}
                  className="w-full px-2.5 py-2 rounded-lg bg-money-field dark:bg-slate-900 border border-money-line dark:border-slate-700 text-xs"
                >
                  {csvHeaders.map((h, i) => (
                    <option key={i} value={i}>
                      {h || `Column ${i + 1}`}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-money-muted mb-1">
                  Memo (Optional)
                </label>
                <select
                  value={memoCol}
                  onChange={(e) => setMemoCol(Number(e.target.value))}
                  className="w-full px-2.5 py-2 rounded-lg bg-money-field dark:bg-slate-900 border border-money-line dark:border-slate-700 text-xs"
                >
                  <option value={-1}>None</option>
                  {csvHeaders.map((h, i) => (
                    <option key={i} value={i}>
                      {h || `Column ${i + 1}`}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-money-field dark:bg-slate-900/60 border border-money-line dark:border-slate-800 space-y-3">
              <div className="flex items-center gap-3 text-xs font-semibold">
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="radio"
                    checked={amountMode === 'single'}
                    onChange={() => setAmountMode('single')}
                    className="accent-money-focus"
                  />
                  Single Amount Column
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="radio"
                    checked={amountMode === 'split'}
                    onChange={() => setAmountMode('split')}
                    className="accent-money-focus"
                  />
                  Separate Outflow & Inflow Columns
                </label>
              </div>

              {amountMode === 'single' ? (
                <div className="flex flex-wrap items-center gap-4">
                  <select
                    value={amountCol}
                    onChange={(e) => setAmountCol(Number(e.target.value))}
                    className="px-2.5 py-1.5 rounded-lg bg-money-paper dark:bg-slate-900 border border-money-line dark:border-slate-700 text-xs"
                  >
                    {csvHeaders.map((h, i) => (
                      <option key={i} value={i}>
                        {h || `Column ${i + 1}`}
                      </option>
                    ))}
                  </select>
                  <label className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={flipSign}
                      onChange={(e) => setFlipSign(e.target.checked)}
                      className="accent-money-focus"
                    />
                    Flip signs (check if card charges are positive numbers)
                  </label>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-money-muted mb-1">Outflow / Debit</label>
                    <select
                      value={outflowCol}
                      onChange={(e) => setOutflowCol(Number(e.target.value))}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-money-paper dark:bg-slate-900 border border-money-line dark:border-slate-700 text-xs"
                    >
                      <option value={-1}>None</option>
                      {csvHeaders.map((h, i) => (
                        <option key={i} value={i}>
                          {h || `Column ${i + 1}`}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-money-muted mb-1">Inflow / Credit</label>
                    <select
                      value={inflowCol}
                      onChange={(e) => setInflowCol(Number(e.target.value))}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-money-paper dark:bg-slate-900 border border-money-line dark:border-slate-700 text-xs"
                    >
                      <option value={-1}>None</option>
                      {csvHeaders.map((h, i) => (
                        <option key={i} value={i}>
                          {h || `Column ${i + 1}`}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}
            </div>

            <div className="flex items-center justify-between pt-1">
              <button
                type="button"
                onClick={() => setStep('upload')}
                className="px-3 py-2 rounded-lg text-xs font-semibold text-money-muted hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                ← Back
              </button>
              <button
                type="button"
                disabled={loading}
                onClick={handleBuildCsvPreview}
                className="px-4 py-2 rounded-lg bg-money-primary hover:bg-money-primary-hover text-white text-xs font-bold cursor-pointer disabled:opacity-60"
              >
                {loading ? 'Checking duplicates...' : `Preview ${csvRows.length} Rows →`}
              </button>
            </div>
          </div>
        )}

        {/* Step 3: Preview & Import */}
        {step === 'preview' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-3">
                <span className="font-bold text-slate-800 dark:text-slate-100">
                  {selectedCount} of {previewItems.length} selected
                </span>
                {dupCount > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-money-caution-soft text-money-caution-ink dark:bg-money-caution/20 font-semibold">
                    {dupCount} likely duplicate{dupCount === 1 ? '' : 's'} skipped
                  </span>
                )}
              </div>

              <label className="flex items-center gap-1.5 font-medium text-slate-600 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={markCleared}
                  onChange={(e) => setMarkCleared(e.target.checked)}
                  className="accent-money-focus"
                />
                Mark imported as Cleared
              </label>
            </div>

            {quickRule && (
              <div className="p-3 rounded-xl bg-money-accent-soft/75 dark:bg-money-primary/15 border border-money-focus/35 space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-money-accent flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5" />
                    Auto-Clean Rule (applies to all matching rows now &amp; future imports)
                  </span>
                  <button
                    type="button"
                    onClick={() => setQuickRule(null)}
                    className="text-money-muted hover:text-slate-800 font-semibold cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-money-muted mb-0.5">
                      When bank text contains
                    </label>
                    <input
                      type="text"
                      value={quickRule.pattern}
                      onChange={(e) => setQuickRule({ ...quickRule, pattern: e.target.value })}
                      placeholder="e.g. AMZN"
                      className="w-full px-2.5 py-1.5 rounded-lg bg-money-paper dark:bg-slate-900 border border-money-line dark:border-slate-700 text-xs outline-none focus:border-money-focus"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-money-muted mb-0.5">
                      Rename Payee To
                    </label>
                    <input
                      type="text"
                      value={quickRule.renameTo}
                      onChange={(e) => setQuickRule({ ...quickRule, renameTo: e.target.value })}
                      placeholder="e.g. Amazon"
                      className="w-full px-2.5 py-1.5 rounded-lg bg-money-paper dark:bg-slate-900 border border-money-line dark:border-slate-700 text-xs outline-none focus:border-money-focus"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-money-muted mb-0.5">
                      Auto-Categorize As
                    </label>
                    <CategoryCombobox
                      size="xs"
                      value={quickRule.categoryVal}
                      onChange={(val) => setQuickRule({ ...quickRule, categoryVal: val })}
                      categoryGroups={categoryGroups}
                      includeUncategorized
                      uncategorizedLabel="Keep uncategorized"
                      includeIncome
                      incomeLabel="Income"
                    />
                  </div>
                </div>
                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={quickRule.saving || !quickRule.pattern.trim() || !quickRule.renameTo.trim()}
                    onClick={handleSaveQuickRule}
                    className="px-3 py-1.5 rounded-lg bg-money-primary hover:bg-money-primary-hover text-white font-bold cursor-pointer disabled:opacity-50"
                  >
                    {quickRule.saving ? 'Applying...' : 'Save Rule & Re-scan Preview'}
                  </button>
                </div>
              </div>
            )}

            <div className="max-h-72 overflow-y-auto rounded-xl border border-money-line dark:border-slate-700 divide-y divide-money-divider dark:divide-slate-800 text-xs">
              {previewItems.map((item, idx) => (
                <div
                  key={idx}
                  className={`px-3 py-2 flex items-center gap-2.5 ${
                    !item.selected ? 'opacity-50 bg-money-field/70 dark:bg-slate-900/40' : ''
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={item.selected}
                    onChange={(e) => {
                      const next = [...previewItems];
                      next[idx] = { ...next[idx], selected: e.target.checked };
                      setPreviewItems(next);
                    }}
                    className="accent-money-focus cursor-pointer shrink-0"
                  />
                  <span className="tabular-nums text-money-muted w-14 shrink-0">
                    {formatDateShort(item.date)}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <input
                        type="text"
                        value={item.payee}
                        onChange={(e) => {
                          const next = [...previewItems];
                          next[idx] = { ...next[idx], payee: e.target.value };
                          setPreviewItems(next);
                        }}
                        className="min-w-0 flex-1 bg-transparent font-semibold text-slate-900 dark:text-slate-100 rounded px-1 -ml-1 hover:bg-money-field focus:bg-money-paper focus:ring-1 focus:ring-money-focus outline-none truncate"
                      />
                      {item.matched_rule_id && (
                        <span
                          title={item.original_payee ? `Cleaned from: ${item.original_payee}` : 'Matched import rule'}
                          className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded bg-money-accent-soft text-money-accent text-[10px] font-bold shrink-0"
                        >
                          <Sparkles className="w-2.5 h-2.5" /> Cleaned
                        </span>
                      )}
                      {!item.matched_rule_id && (
                        <button
                          type="button"
                          onClick={() =>
                            setQuickRule({
                              pattern: (item.original_payee || item.payee).slice(0, 24).trim(),
                              renameTo: item.payee,
                              categoryVal: item.categoryVal,
                              saving: false,
                            })
                          }
                          title="Create an auto-clean rule from this bank row"
                          className="px-1.5 py-0.2 rounded bg-money-inset hover:bg-money-accent-soft text-money-muted hover:text-money-accent text-[10px] font-bold shrink-0 cursor-pointer transition"
                        >
                          + Rule
                        </button>
                      )}
                      {item.is_duplicate && (
                        <span className="px-1.5 py-0.2 rounded bg-money-caution/20 text-money-caution-ink text-[10px] font-bold shrink-0">
                          Duplicate
                        </span>
                      )}
                    </div>
                    {item.memo && <div className="text-[11px] text-money-muted truncate">{item.memo}</div>}
                  </div>
                  <CategoryCombobox
                    className="w-40 shrink-0"
                    size="xs"
                    value={item.categoryVal}
                    onChange={(val) => {
                      const next = [...previewItems];
                      next[idx] = { ...next[idx], categoryVal: val };
                      setPreviewItems(next);
                    }}
                    categoryGroups={categoryGroups}
                    includeUncategorized
                    uncategorizedLabel="Uncategorized"
                    includeIncome
                    incomeLabel="Income"
                    placeholder="Category..."
                  />
                  <span
                    className={`w-20 text-right font-bold tabular-nums shrink-0 ${
                      item.amount > 0 ? 'text-money-positive-ink' : ''
                    }`}
                  >
                    {formatCurrency(item.amount, { showSign: item.amount > 0 })}
                  </span>
                </div>
              ))}
            </div>

            <div className="flex items-center justify-between pt-2">
              <button
                type="button"
                onClick={() => setStep(csvRows.length > 0 ? 'map' : 'upload')}
                className="px-3 py-2 rounded-lg text-xs font-semibold text-money-muted hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                ← Back
              </button>
              <button
                type="button"
                disabled={loading || selectedCount === 0}
                onClick={handleCommitImport}
                className="px-4 py-2 rounded-lg bg-money-positive hover:bg-money-positive-hover text-white text-xs font-bold flex items-center gap-1.5 shadow-xs cursor-pointer disabled:opacity-50"
              >
                <CheckCircle2 className="w-4 h-4" />
                {loading ? 'Importing...' : `Import ${selectedCount} Transaction${selectedCount === 1 ? '' : 's'}`}
              </button>
            </div>
          </div>
        )}
      </div>
    </ResponsiveModal>
  );
}
