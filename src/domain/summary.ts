import { addDays, addMonths, localDate } from './dates';
import { NO_CATEGORY, type Entry, type Pot } from './ledger';
import { rupees } from './money';

export type PotPeriod = {
  start: number;
  /** Opening balance entered in these days. */
  opening: number;
  in: number;
  out: number;
  /** Positive when more came from the other pot than went to it. */
  moved: number;
  end: number;
  categories: { name: string; amount: number }[];
};

export const monthDays = (month: string) => ({ from: `${month}-01`, to: addDays(`${addMonths(month, 1)}-01`, -1) });

/** `month` is YYYY-MM. */
export const potMonth = (entries: readonly Entry[], pot: Pot, month: string) => potPeriod(entries, pot, monthDays(month));

/** start + opening + in - out + moved = end, always. Both days are included, and an empty one means no limit. */
export function potPeriod(entries: readonly Entry[], pot: Pot, { from, to }: { from: string; to: string }): PotPeriod {
  const result = { start: 0, opening: 0, in: 0, out: 0, moved: 0 };
  const categories = new Map<string, number>();
  for (const entry of entries) {
    const change = entry[pot];
    if (change === 0 || (to && entry.date > to)) continue;
    if (entry.date < from) result.start += change;
    else if (entry.kind === 'move' || entry.kind === 'transfer') result.moved += change;
    else if (entry.kind === 'out') {
      result.out -= change;
      const name = entry.category || NO_CATEGORY;
      categories.set(name, (categories.get(name) ?? 0) - change);
    } else result[entry.kind] += change;
  }
  return {
    ...result,
    end: result.start + result.opening + result.in - result.out + result.moved,
    categories: [...categories].map(([name, amount]) => ({ name, amount })).sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name)),
  };
}

/**
 * How much more (or less, below zero) was spent than the month before. A month that isn't over is
 * compared with the same days of the last one. Null when there is nothing to compare with.
 */
export function comparedToLastMonth(entries: readonly Entry[], pot: Pot, month: string, today = localDate()): { more: number; previous: string; sameDays: boolean } | null {
  const previous = addMonths(month, -1);
  const sameDays = month === today.slice(0, 7);
  const spent = (wanted: string) =>
    entries
      .filter((entry) => entry.kind === 'out' && entry.date.slice(0, 7) === wanted && (!sameDays || entry.date.slice(8) <= today.slice(8)))
      .reduce((sum, entry) => sum - entry[pot], 0);
  if (!entries.some((entry) => entry.kind === 'out' && entry[pot] !== 0 && entry.date.slice(0, 7) === previous)) return null;
  return { more: spent(month) - spent(previous), previous, sameDays };
}

/** One pot's summary as plain text for a message. It never mentions the other pot's amounts. */
export function summaryText(name: string, period: string, data: PotPeriod): string {
  return [
    `${name}, ${period}`,
    ...summaryLines(data).map(([label, amount]) => `${label}: ${rupees(amount)}`),
    ...(data.categories.length > 0 ? ['', 'Spent on:', ...data.categories.map((item) => `- ${item.name}: ${rupees(item.amount)}`)] : []),
  ].join('\n');
}

/** The lines worth showing: spent and left always, the rest only when they say something. */
export function summaryLines(data: PotPeriod): [string, number][] {
  const lines: [string, number][] = [
    ['At the start', data.start],
    ['Opening balance', data.opening],
    ['Came in', data.in],
    ['Spent', data.out],
    [data.moved < 0 ? 'Moved to the other pot' : 'Moved from the other pot', Math.abs(data.moved)],
    ['Left', data.end],
  ];
  return lines.filter(([label, amount]) => amount !== 0 || label === 'Spent' || label === 'Left' || (label === 'At the start' && data.opening === 0));
}
