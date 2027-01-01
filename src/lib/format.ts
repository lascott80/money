export function formatCurrency(cents: number, opts?: { showSign?: boolean }): string {
  const abs = Math.abs(cents) / 100;
  const formatted = new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(abs);

  if (cents < 0) return `\u2212${formatted}`;
  if (opts?.showSign && cents > 0) return `+${formatted}`;
  return formatted;
}

export function formatCurrencyParts(
  cents: number,
  opts?: { showSign?: boolean }
): { sign: string; whole: string; cents: string } {
  const absCents = Math.abs(Math.round(cents));
  const wholeDollars = Math.floor(absCents / 100);
  const remCents = String(absCents % 100).padStart(2, '0');
  const whole = `$${new Intl.NumberFormat('en-US').format(wholeDollars)}`;
  const sign = cents < 0 ? '\u2212' : opts?.showSign && cents > 0 ? '+' : '';
  return { sign, whole, cents: `.${remCents}` };
}

export function formatCompactCurrency(cents: number): string {
  const sign = cents < 0 ? '\u2212' : '';
  const abs = Math.abs(cents) / 100;
  if (abs >= 1_000_000) {
    const val = (abs / 1_000_000).toFixed(abs >= 10_000_000 ? 0 : 1).replace(/\.0$/, '');
    return `${sign}$${val}M`;
  }
  if (abs >= 1_000) {
    const val = (abs / 1_000).toFixed(abs >= 100_000 ? 0 : 1).replace(/\.0$/, '');
    return `${sign}$${val}k`;
  }
  return `${sign}$${Math.round(abs)}`;
}

export function parseCurrencyToCents(input: string): number {
  const normalized = input.replace(/[\u2212\u2013\u2014]/g, '-');
  const cleaned = normalized.replace(/[^0-9.-]/g, '').trim();
  if (!cleaned || cleaned === '-' || cleaned === '.') return 0;
  const num = Number.parseFloat(cleaned);
  if (Number.isNaN(num)) return 0;
  return Math.round(num * 100);
}

/**
 * Safely evaluates simple arithmetic expressions for YNAB-style inline budget math
 * (e.g. "200+45.50", "1200/2", "50*4", "(100+25)*2"). Falls back to parseCurrencyToCents.
 */
export function evaluateCurrencyExpression(input: string): number {
  const raw = input
    .replace(/[\u2212\u2013\u2014]/g, '-')
    .replace(/[$,\s]/g, '')
    .replace(/^=/, '');
  if (!raw) return 0;
  if (!/^[0-9.+\-*/()]+$/.test(raw)) {
    return parseCurrencyToCents(input);
  }

  let pos = 0;

  const parseNumber = (): number => {
    const start = pos;
    let hasDot = false;
    while (pos < raw.length) {
      const ch = raw[pos];
      if (ch >= '0' && ch <= '9') {
        pos++;
      } else if (ch === '.' && !hasDot) {
        hasDot = true;
        pos++;
      } else {
        break;
      }
    }
    if (start === pos) return NaN;
    return Number.parseFloat(raw.slice(start, pos));
  };

  const parseFactor = (): number => {
    if (raw[pos] === '+') {
      pos++;
      return parseFactor();
    }
    if (raw[pos] === '-') {
      pos++;
      return -parseFactor();
    }
    if (raw[pos] === '(') {
      pos++;
      const val = parseExpr();
      if (raw[pos] === ')') pos++;
      return val;
    }
    return parseNumber();
  };

  const parseTerm = (): number => {
    let left = parseFactor();
    while (pos < raw.length && (raw[pos] === '*' || raw[pos] === '/')) {
      const op = raw[pos++];
      const right = parseFactor();
      if (op === '*') left *= right;
      else left = right === 0 ? NaN : left / right;
    }
    return left;
  };

  const parseExpr = (): number => {
    let left = parseTerm();
    while (pos < raw.length && (raw[pos] === '+' || raw[pos] === '-')) {
      const op = raw[pos++];
      const right = parseTerm();
      left = op === '+' ? left + right : left - right;
    }
    return left;
  };

  const result = parseExpr();
  if (pos !== raw.length || !Number.isFinite(result)) {
    return parseCurrencyToCents(input);
  }
  return Math.round(result * 100);
}

export function centsToInputString(cents: number): string {
  if (cents === 0) return '';
  return (cents / 100).toFixed(2);
}

export function getCurrentMonth(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function getTodayISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function formatMonthLabel(month: string): string {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1, 1));
  return d.toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

export function formatShortMonth(month: string): string {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1, 1));
  return d.toLocaleDateString('en-US', { month: 'short', year: '2-digit', timeZone: 'UTC' });
}

export function formatDateShort(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

export function formatDateGroupLabel(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));

  const now = new Date();
  const todayISO = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const yest = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  const yestISO = `${yest.getFullYear()}-${String(yest.getMonth() + 1).padStart(2, '0')}-${String(yest.getDate()).padStart(2, '0')}`;

  const weekdayMonthDay = dt.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });

  if (dateStr === todayISO) return `Today · ${weekdayMonthDay}`;
  if (dateStr === yestISO) return `Yesterday · ${weekdayMonthDay}`;
  if (y === now.getFullYear()) return weekdayMonthDay;
  return dt.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export function getMonthRange(month: string): { start: string; end: string } {
  const [y, m] = month.split('-').map(Number);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return {
    start: `${month}-01`,
    end: `${month}-${String(lastDay).padStart(2, '0')}`,
  };
}

export const ACCOUNT_TYPE_LABELS: Record<string, string> = {
  checking: 'Checking',
  savings: 'Savings',
  cash: 'Cash',
  credit: 'Credit Card',
  investment: 'Investment',
  loan: 'Loan / Mortgage',
  asset: 'Asset',
};

export const ACCOUNT_TYPE_GROUPS: Array<{
  type: 'checking' | 'savings' | 'credit' | 'cash' | 'investment' | 'loan' | 'asset';
  label: string;
}> = [
  { type: 'checking', label: 'Checking' },
  { type: 'savings', label: 'Savings' },
  { type: 'credit', label: 'Credit Cards' },
  { type: 'cash', label: 'Cash' },
  { type: 'investment', label: 'Investments' },
  { type: 'loan', label: 'Loans & Mortgages' },
  { type: 'asset', label: 'Assets' },
];
