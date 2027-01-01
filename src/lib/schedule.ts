import type { ScheduledFrequency, ScheduledTransaction } from './types';

export const FREQUENCY_OPTIONS: Array<{ value: ScheduledFrequency; label: string; shortLabel: string }> = [
  { value: 'once', label: 'One-Time (Scheduled)', shortLabel: 'Once' },
  { value: 'weekly', label: 'Weekly', shortLabel: 'Weekly' },
  { value: 'biweekly', label: 'Every 2 Weeks (Biweekly)', shortLabel: 'Biweekly' },
  { value: 'semimonthly', label: 'Twice a Month (1st & 15th)', shortLabel: '1st & 15th' },
  { value: 'semimonthly_end', label: 'Twice a Month (15th & Last Day)', shortLabel: '15th & End' },
  { value: 'every_4_weeks', label: 'Every 4 Weeks', shortLabel: 'Every 4w' },
  { value: 'monthly', label: 'Monthly', shortLabel: 'Monthly' },
  { value: 'quarterly', label: 'Quarterly (Every 3 Months)', shortLabel: 'Quarterly' },
  { value: 'semiannually', label: 'Every 6 Months', shortLabel: 'Every 6M' },
  { value: 'yearly', label: 'Yearly', shortLabel: 'Yearly' },
];

export function formatFrequency(freq: ScheduledFrequency, short = false): string {
  const found = FREQUENCY_OPTIONS.find((f) => f.value === freq);
  if (!found) return freq;
  return short ? found.shortLabel : found.label;
}

function lastDayOfMonthUTC(year: number, monthIndex0: number): number {
  return new Date(Date.UTC(year, monthIndex0 + 1, 0)).getUTCDate();
}

function addMonthsClamped(dateStr: string, monthsToAdd: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const totalMonths = y * 12 + (m - 1) + monthsToAdd;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth0 = ((totalMonths % 12) + 12) % 12;
  const clampedDay = Math.min(d, lastDayOfMonthUTC(targetYear, targetMonth0));
  return `${targetYear}-${String(targetMonth0 + 1).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
}

export function advanceDateClient(
  dateStr: string,
  frequency: ScheduledFrequency,
  endDate?: string | null
): string | null {
  if (frequency === 'once') return null;
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  let nextStr: string;

  if (frequency === 'weekly') {
    dt.setUTCDate(dt.getUTCDate() + 7);
    nextStr = dt.toISOString().slice(0, 10);
  } else if (frequency === 'biweekly') {
    dt.setUTCDate(dt.getUTCDate() + 14);
    nextStr = dt.toISOString().slice(0, 10);
  } else if (frequency === 'every_4_weeks') {
    dt.setUTCDate(dt.getUTCDate() + 28);
    nextStr = dt.toISOString().slice(0, 10);
  } else if (frequency === 'semimonthly') {
    if (d < 15) {
      nextStr = `${y}-${String(m).padStart(2, '0')}-15`;
    } else {
      const nextMonth = m === 12 ? 1 : m + 1;
      const nextYear = m === 12 ? y + 1 : y;
      nextStr = `${nextYear}-${String(nextMonth).padStart(2, '0')}-01`;
    }
  } else if (frequency === 'semimonthly_end') {
    const lastDay = lastDayOfMonthUTC(y, m - 1);
    if (d < 15) {
      nextStr = `${y}-${String(m).padStart(2, '0')}-15`;
    } else if (d < lastDay) {
      nextStr = `${y}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
    } else {
      const nextMonth = m === 12 ? 1 : m + 1;
      const nextYear = m === 12 ? y + 1 : y;
      nextStr = `${nextYear}-${String(nextMonth).padStart(2, '0')}-15`;
    }
  } else if (frequency === 'monthly') {
    nextStr = addMonthsClamped(dateStr, 1);
  } else if (frequency === 'quarterly') {
    nextStr = addMonthsClamped(dateStr, 3);
  } else if (frequency === 'semiannually') {
    nextStr = addMonthsClamped(dateStr, 6);
  } else if (frequency === 'yearly') {
    nextStr = addMonthsClamped(dateStr, 12);
  } else {
    return null;
  }

  if (endDate && nextStr > endDate) return null;
  return nextStr;
}

/** Expand all scheduled occurrences falling inside [startDate, endDate] inclusive */
export function expandOccurrencesInRange(
  items: ScheduledTransaction[],
  startDate: string,
  endDate: string
): Array<{ item: ScheduledTransaction; date: string }> {
  const results: Array<{ item: ScheduledTransaction; date: string }> = [];
  for (const item of items) {
    if (!item.active) continue;
    let cursor: string | null = item.next_date;
    let guard = 0;
    while (cursor && cursor <= endDate && guard < 200) {
      if (cursor >= startDate) {
        results.push({ item, date: cursor });
      }
      cursor = advanceDateClient(cursor, item.frequency, item.end_date);
      guard++;
    }
  }
  results.sort((a, b) => a.date.localeCompare(b.date));
  return results;
}

/** Approximate monthly equivalent in cents for recurring summary KPIs */
export function monthlyEquivalentCents(amount: number, frequency: ScheduledFrequency): number {
  switch (frequency) {
    case 'weekly':
      return Math.round((amount * 52) / 12);
    case 'biweekly':
      return Math.round((amount * 26) / 12);
    case 'every_4_weeks':
      return Math.round((amount * 13) / 12);
    case 'semimonthly':
    case 'semimonthly_end':
      return amount * 2;
    case 'monthly':
      return amount;
    case 'quarterly':
      return Math.round(amount / 3);
    case 'semiannually':
      return Math.round(amount / 6);
    case 'yearly':
      return Math.round(amount / 12);
    case 'once':
    default:
      return 0;
  }
}

export function addDaysISO(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function daysBetweenISO(fromISO: string, toISO: string): number {
  const [fy, fm, fd] = fromISO.split('-').map(Number);
  const [ty, tm, td] = toISO.split('-').map(Number);
  const t0 = Date.UTC(fy, fm - 1, fd);
  const t1 = Date.UTC(ty, tm - 1, td);
  return Math.round((t1 - t0) / 86_400_000);
}
