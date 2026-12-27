const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** The day on this device's clock as YYYY-MM-DD. toISOString() would give yesterday before 5 am in Pakistan. */
export function localDate(now = new Date()): string {
  return isoDate(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

function isoDate(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function validDate(text: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!match) return false;
  return realDate(Number(match[1]), Number(match[2]), Number(match[3])) === text;
}

/** Null for dates that don't exist, like 31 February. */
export function realDate(year: number, month: number, day: number): string | null {
  const date = new Date(Date.UTC(year, month - 1, day));
  const exists = date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
  return exists && year >= 2000 && year < 2100 ? isoDate(year, month, day) : null;
}

/** "2026-12-25" → "25 Dec 2026" */
export function formatDate(iso: string): string {
  const [year, month, day] = iso.split('-').map(Number);
  return `${day} ${MONTHS[month! - 1]} ${year}`;
}

export function monthNumber(name: string): number | null {
  const index = MONTHS.findIndex((month) => month.toLowerCase() === name.slice(0, 3).toLowerCase());
  return index === -1 ? null : index + 1;
}

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** "2026-12" → "December 2026" */
export function formatMonth(month: string): string {
  const [year, number] = month.split('-').map(Number);
  return `${MONTH_NAMES[number! - 1]} ${year}`;
}

export function addDays(iso: string, count: number): string {
  const [year, month, day] = iso.split('-').map(Number);
  return new Date(Date.UTC(year!, month! - 1, day! + count)).toISOString().slice(0, 10);
}

export type Period = 'all' | 'week' | 'month' | 'lastMonth' | 'dates';

/** First and last day, both included. Empty means no limit. */
export function periodDays(period: Exclude<Period, 'dates'>, today = localDate()): { from: string; to: string } {
  const month = today.slice(0, 7);
  if (period === 'week') return { from: addDays(today, -6), to: today };
  if (period === 'month') return { from: `${month}-01`, to: today };
  if (period === 'lastMonth') return { from: `${addMonths(month, -1)}-01`, to: addDays(`${month}-01`, -1) };
  return { from: '', to: '' };
}

export function addMonths(month: string, count: number): string {
  const [year, number] = month.split('-').map(Number);
  const total = year! * 12 + number! - 1 + count;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`;
}

/** Empty means no limit on that side. */
export function describeDays(from: string, to: string): string {
  if (!from && !to) return 'All payments';
  if (!from) return `Until ${formatDate(to)}`;
  if (!to) return `Since ${formatDate(from)}`;
  if (from === to) return formatDate(from);
  return from < to ? `${formatDate(from)} to ${formatDate(to)}` : `${formatDate(to)} to ${formatDate(from)}`;
}
