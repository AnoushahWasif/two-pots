import type { Entry, Pot } from './ledger';

export type Suggestion = { note: string; pot: Pot; category: string; planId: string | null; bank: string; amount: number; times: number };

/**
 * Earlier entries worth repeating, most used first, then newest. Details come from the latest one,
 * so a changed price or category is picked up. Split entries are left out: their parts rarely repeat.
 */
export function suggestEntries(entries: readonly Entry[], kind: 'in' | 'out', text: string, limit = 5): Suggestion[] {
  const words = text.trim().toLowerCase();
  const found = new Map<string, { latest: Entry; pot: Pot; times: number }>();
  for (const entry of entries) {
    const note = entry.note.trim().toLowerCase();
    if (entry.kind !== kind || !note || !note.includes(words) || (entry.mine !== 0 && entry.other !== 0)) continue;
    const pot: Pot = entry.mine !== 0 ? 'mine' : 'other';
    const key = `${pot} ${entry.bank} ${note}`;
    const old = found.get(key);
    found.set(key, { pot, times: (old?.times ?? 0) + 1, latest: old && isNewer(old.latest, entry) ? old.latest : entry });
  }
  return [...found.values()]
    .sort((a, b) => b.times - a.times || (isNewer(a.latest, b.latest) ? -1 : 1))
    .slice(0, limit)
    .map(({ latest, pot, times }) => ({
      note: latest.note.trim(),
      pot,
      category: latest.category,
      planId: latest.planId,
      bank: latest.bank,
      amount: Math.abs(latest[pot]),
      times,
    }));
}

const isNewer = (a: Entry, b: Entry) => a.date > b.date || (a.date === b.date && a.createdAt > b.createdAt);
