import type { Entry } from './ledger';

/**
 * An opening balance is what the bank showed on its day, so it already includes everything before that day.
 * Adding an older payment therefore lowers or raises the opening balance by the same amount: history grows,
 * today's balance stays. The opening entry keeps its own day, which is what tells the two sides apart.
 */

type Effect = { bank: string; mine: number; other: number };

const effects = (entry: Entry): Effect[] =>
  entry.kind === 'transfer'
    ? [
        { bank: entry.bank, mine: -entry.transfer, other: 0 },
        { bank: entry.toBank, mine: entry.transfer, other: 0 },
      ]
    : [{ bank: entry.bank, mine: entry.mine, other: entry.other }];

const openingOf = (entries: readonly Entry[], bank: string) => entries.find((entry) => entry.kind === 'opening' && entry.bank === bank);

/** The day of the opening balance when this day is before it or the same, so the person can be told. */
export function openingDay(entries: readonly Entry[], bank: string, date: string): { day: string; same: boolean } | null {
  const opening = openingOf(entries, bank);
  return opening && date <= opening.date ? { day: opening.date, same: date === opening.date } : null;
}

/**
 * The opening balances to save together with a change, already corrected. `next` is null for a delete.
 * `sameDayIncluded`: a payment on the opening's own day can be on either side, and only the person knows.
 */
export function settleOpenings(entries: readonly Entry[], id: string, next: Entry | null, sameDayIncluded = false): Entry[] {
  const before = entries.find((entry) => entry.id === id);
  if (before?.kind === 'opening' || next?.kind === 'opening') return [];
  const changed = new Map<string, Entry>();
  const apply = (entry: Entry, sign: 1 | -1, sameDay: boolean) => {
    for (const effect of effects(entry)) {
      const opening = changed.get(effect.bank) ?? openingOf(entries, effect.bank);
      if (!opening || entry.date > opening.date || (entry.date === opening.date && !sameDay)) continue;
      changed.set(effect.bank, { ...opening, mine: opening.mine + sign * effect.mine, other: opening.other + sign * effect.other });
    }
  };
  if (before) apply(before, 1, false);
  if (next) apply(next, -1, sameDayIncluded);
  return [...changed.values()].filter((opening) => {
    const old = openingOf(entries, opening.bank)!;
    return old.mine !== opening.mine || old.other !== opening.other;
  });
}

/** For showing history: each opening balance on the day its bank's first entry was made. */
export function withEarlyOpenings(entries: readonly Entry[]): Entry[] {
  return entries.map((entry) => {
    if (entry.kind !== 'opening') return entry;
    const first = entries.reduce((min, one) => ((one.bank === entry.bank || (one.kind === 'transfer' && one.toBank === entry.bank)) && one.date < min ? one.date : min), entry.date);
    // createdAt 0 puts it below everything else on that day.
    return first < entry.date ? { ...entry, date: first, createdAt: 0 } : entry;
  });
}
