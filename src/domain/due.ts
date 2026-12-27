import { addMonths, localDate } from './dates';
import type { Entry, Pot } from './ledger';

export type Due = { note: string; pot: Pot; bank: string; category: string; amount: number; day: number };

const DAYS_EARLY = 5;

/**
 * Payments that were made once in each of the last two months and not yet in this one, from a few days
 * before their usual day. Worked out from the entries, so there is nothing to set up, and one that
 * stops being paid drops off by itself the month after.
 */
export function dueAgain(entries: readonly Entry[], today = localDate()): Due[] {
  const month = today.slice(0, 7);
  const [last, before] = [addMonths(month, -1), addMonths(month, -2)];
  const groups = new Map<string, Entry[]>();
  for (const entry of entries) {
    const note = entry.note.trim().toLowerCase();
    // A plan has its own page and its own budget.
    if (entry.kind !== 'out' || !note || entry.planId || entry.date.slice(0, 7) < before) continue;
    const key = [entry.mine !== 0 ? 'mine' : 'other', entry.bank, note].join(' ');
    groups.set(key, [...(groups.get(key) ?? []), entry]);
  }
  const found: Due[] = [];
  for (const group of groups.values()) {
    const inMonth = (wanted: string) => group.filter((entry) => entry.date.slice(0, 7) === wanted);
    const [latest] = inMonth(last);
    if (!latest || inMonth(last).length !== 1 || inMonth(before).length !== 1 || inMonth(month).length > 0) continue;
    const day = Number(latest.date.slice(8));
    if (Number(today.slice(8)) < day - DAYS_EARLY) continue;
    const pot: Pot = latest.mine !== 0 ? 'mine' : 'other';
    found.push({ note: latest.note.trim(), pot, bank: latest.bank, category: latest.category, amount: -latest[pot], day });
  }
  return found.sort((a, b) => a.day - b.day || a.note.localeCompare(b.note));
}
