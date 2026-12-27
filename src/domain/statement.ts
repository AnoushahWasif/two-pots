import { describeDays, formatDate, localDate } from './dates';
import { bankBalance, bankName, balances, allBanks, MAIN, POTS, potName, type Entry, type Ledger, type Pot } from './ledger';
import { rupees } from './money';
import { withEarlyOpenings } from './opening';
import { potPeriod, summaryLines, type PotPeriod } from './summary';

export type StatementRow = { date: string; what: string; detail: string; in: number; out: number; balance: number };
export type Statement = {
  title: string;
  period: string;
  made: string;
  file: string;
  pots: { pot: Pot; name: string; lines: [string, number][]; /** Part still left of everything it had, 0 to 1. */ left: number }[];
  categories: { name: string; amount: number }[];
  facts: [string, string][];
  start: number;
  rows: StatementRow[];
  notes: string[];
};

const MOST_CATEGORIES = 8;

/** Everything a printed statement says, for one pot or both together. One pot's never has the other's amounts. */
export function makeStatement(ledger: Ledger, pot: Pot | null, days: { from: string; to: string }, today = localDate()): Statement {
  const { settings } = ledger;
  const entries = withEarlyOpenings(ledger.entries);
  const pots: readonly Pot[] = pot ? [pot] : POTS;
  const change = (entry: Entry) => pots.reduce<number>((sum, one) => sum + entry[one], 0);
  const first = entries.reduce((min, entry) => (entry.date < min ? entry.date : min), today);
  // This month isn't over yet, so its statement ends today.
  const to = days.to && days.to < today ? days.to : today;
  const from = days.from || (to < first ? to : first);
  const inside = entries.filter((entry) => entry.date >= from && entry.date <= to).sort((a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt || a.id.localeCompare(b.id));

  const data = pots.map((one) => ({ pot: one, name: potName(settings, one), data: potPeriod(entries, one, { from, to }) }));
  const start = data.reduce((sum, one) => sum + one.data.start, 0);

  let balance = start;
  const rows: StatementRow[] = [];
  for (const entry of inside) {
    const amount = change(entry);
    if (amount === 0) continue;
    balance += amount;
    rows.push({ date: entry.date, ...describe(entry, pot, ledger), in: Math.max(0, amount), out: Math.max(0, -amount), balance });
  }

  const spent = inside.filter((entry) => entry.kind === 'out' && change(entry) !== 0);
  const out = data.reduce((sum, one) => sum + one.data.out, 0);
  const dayCount = Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;
  const biggest = spent.reduce<Entry | null>((max, entry) => (!max || change(entry) < change(max) ? entry : max), null);
  const upTo = entries.filter((entry) => entry.date <= to);
  const facts: [string, string][] = [['Payments out', String(spent.length)]];
  if (biggest) facts.push(['Biggest payment', `${rupees(-change(biggest))}, ${biggest.note || biggest.category || 'no name'}, ${formatDate(biggest.date)}`]);
  if (out > 0 && dayCount > 1) facts.push(['Spent per day', `${rupees(Math.round(out / dayCount / 100) * 100)} on average over ${dayCount} days`]);
  if (settings.banks.length > 0 && pot !== 'other') {
    const main = bankBalance(upTo, MAIN) - (pot === 'mine' ? balances(upTo).other : 0);
    facts.push(['In each bank', allBanks(settings).map((bank) => `${bank.name} ${rupees(bank.id === MAIN ? main : bankBalance(upTo, bank.id))}`).join(', ')]);
  }

  const notes: string[] = [];
  if (inside.some((entry) => entry.kind === 'transfer') && pot !== 'other') notes.push("Money moved between your own banks isn't listed, because it doesn't change the balance.");
  if (!pot && inside.some((entry) => entry.kind === 'move')) notes.push("Moves between the two pots aren't listed, because they don't change the total.");

  const title = pot ? potName(settings, pot) : POTS.map((one) => potName(settings, one)).join(' and ');
  return {
    title,
    period: describeDays(from, to),
    made: formatDate(today),
    file: `two-pots-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'statement'}-${from}-to-${to}.pdf`,
    pots: data.map((one) => ({ pot: one.pot, name: one.name, lines: summaryLines(one.data), left: leftOf(one.data) })),
    categories: joinCategories(data.map((one) => one.data)),
    facts,
    start,
    rows,
    notes,
  };
}

function describe(entry: Entry, pot: Pot | null, { settings, plans }: Ledger): { what: string; detail: string } {
  const kinds: Record<Entry['kind'], string> = { opening: 'Opening balance', in: 'Money in', out: 'Money out', move: 'Moved', transfer: 'Moved' };
  const moved = pot && entry.kind === 'move' ? `${entry[pot] > 0 ? 'From' : 'To'} the other pot${entry.loan ? ', borrowed or paid back' : ''}` : '';
  const whose = pot ? '' : POTS.filter((one) => entry[one] !== 0).map((one) => potName(settings, one)).join(' + ');
  const bank = settings.banks.length > 0 && pot !== 'other' ? bankName(settings, entry.bank) : '';
  const plan = plans.find((one) => one.id === entry.planId)?.name;
  return {
    what: entry.note || entry.category || kinds[entry.kind],
    detail: [moved, whose, entry.note && entry.category, plan && `Plan: ${plan}`, bank].filter(Boolean).join(' · '),
  };
}

function leftOf(data: PotPeriod): number {
  const had = data.start + data.opening + data.in + Math.max(0, data.moved);
  return had > 0 ? Math.min(1, Math.max(0, data.end / had)) : 0;
}

function joinCategories(all: PotPeriod[]): { name: string; amount: number }[] {
  const sums = new Map<string, number>();
  for (const { name, amount } of all.flatMap((one) => one.categories)) sums.set(name, (sums.get(name) ?? 0) + amount);
  const sorted = [...sums].map(([name, amount]) => ({ name, amount })).sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name));
  if (sorted.length <= MOST_CATEGORIES) return sorted;
  const rest = sorted.slice(MOST_CATEGORIES - 1);
  return [...sorted.slice(0, MOST_CATEGORIES - 1), { name: `${rest.length} smaller ones`, amount: rest.reduce((sum, item) => sum + item.amount, 0) }];
}
