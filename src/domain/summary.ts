import { formatMonth } from './dates';
import type { Entry, Pot } from './ledger';
import { rupees } from './money';

export type PotMonth = {
  start: number;
  /** Opening balance entered this month. */
  opening: number;
  in: number;
  out: number;
  /** Positive when more came from the other pot than went to it. */
  moved: number;
  end: number;
  categories: { name: string; amount: number }[];
};

/** start + opening + in - out + moved = end, always. `month` is YYYY-MM. */
export function potMonth(entries: readonly Entry[], pot: Pot, month: string): PotMonth {
  const result = { start: 0, opening: 0, in: 0, out: 0, moved: 0 };
  const categories = new Map<string, number>();
  for (const entry of entries) {
    const change = entry[pot];
    const entryMonth = entry.date.slice(0, 7);
    if (change === 0 || entryMonth > month) continue;
    if (entryMonth < month) result.start += change;
    else if (entry.kind === 'move' || entry.kind === 'transfer') result.moved += change;
    else if (entry.kind === 'out') {
      result.out -= change;
      const name = entry.category || 'No category';
      categories.set(name, (categories.get(name) ?? 0) - change);
    } else result[entry.kind] += change;
  }
  return {
    ...result,
    end: result.start + result.opening + result.in - result.out + result.moved,
    categories: [...categories].map(([name, amount]) => ({ name, amount })).sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name)),
  };
}

/** One pot's month as plain text for a message. It never mentions the other pot's amounts. */
export function monthText(name: string, month: string, data: PotMonth): string {
  return [
    `${name}, ${formatMonth(month)}`,
    ...summaryLines(data).map(([label, amount]) => `${label}: ${rupees(amount)}`),
    ...(data.categories.length > 0 ? ['', 'Spent on:', ...data.categories.map((item) => `- ${item.name}: ${rupees(item.amount)}`)] : []),
  ].join('\n');
}

/** The lines worth showing: spent and left always, the rest only when they say something. */
export function summaryLines(data: PotMonth): [string, number][] {
  const lines: [string, number][] = [
    ['Start of month', data.start],
    ['Opening balance', data.opening],
    ['Came in', data.in],
    ['Spent', data.out],
    [data.moved < 0 ? 'Moved to the other pot' : 'Moved from the other pot', Math.abs(data.moved)],
    ['Left', data.end],
  ];
  return lines.filter(([label, amount]) => amount !== 0 || label === 'Spent' || label === 'Left' || (label === 'Start of month' && data.opening === 0));
}
