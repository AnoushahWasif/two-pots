import { z } from 'zod';

import { formatDate, validDate } from './dates';
import { MAX_PAISA, rupees } from './money';

export const POTS = ['mine', 'other'] as const;
export type Pot = (typeof POTS)[number];
export const otherPot = (pot: Pot): Pot => (pot === 'mine' ? 'other' : 'mine');

export const CATEGORIES = ['Applications', 'Functions', 'Food', 'Travel', 'Shopping', 'Bills', 'Health', 'Bank charges', 'Cash', 'Other'] as const;

export const NO_CATEGORY = 'No category';

const paisa = z.number().int().min(-MAX_PAISA).max(MAX_PAISA);
const id = z.string().regex(/^[A-Za-z0-9-]{1,64}$/);
/** The main bank is '', so everything saved before there were other banks belongs to it. */
export const MAIN = '';
const bankId = z.string().regex(/^[a-z0-9-]{0,30}$/, 'Not a bank');

// An entry stores what it did to each pot. Every kind works the same way in the sums,
// and one deposit split between both pots is one entry, like the one line in the bank statement.
export const EntrySchema = z
  .object({
    id,
    kind: z.enum(['opening', 'in', 'out', 'move', 'transfer']),
    mine: paisa,
    other: paisa,
    date: z.string().refine(validDate, 'Not a real date'),
    note: z.string().max(200),
    category: z.string().max(40),
    planId: id.nullable(),
    /** Only for moves: borrowed between the pots, or paying that back. */
    loan: z.boolean(),
    createdAt: z.number().int().nonnegative(),
    bank: bankId.default(MAIN),
    /** Only for transfers, which change what each bank holds and leave both pots alone. */
    toBank: bankId.default(MAIN),
    transfer: paisa.nonnegative().default(0),
  })
  .superRefine((entry, context) => {
    const { kind, mine, other } = entry;
    const problem =
      kind === 'transfer'
        ? mine !== 0 || other !== 0 || entry.transfer === 0 || entry.bank === entry.toBank
          ? 'A transfer moves an amount from one bank to another'
          : null
        : kind === 'move'
        ? mine + other !== 0 || mine === 0
          ? 'A move takes from one pot exactly what it gives the other'
          : null
        : kind === 'out'
          ? mine > 0 || other > 0 || (mine === 0) === (other === 0)
            ? 'Money out comes from exactly one pot'
            : null
          : kind === 'in' && (mine < 0 || other < 0 || mine + other === 0)
            ? 'Money in cannot be negative or zero'
            : null;
    if (problem) context.addIssue({ code: 'custom', message: problem });
    if (kind !== 'transfer' && (entry.transfer !== 0 || entry.toBank !== MAIN)) context.addIssue({ code: 'custom', message: 'Only a transfer goes to another bank' });
    if (entry.bank !== MAIN && (other !== 0 || kind === 'move')) context.addIssue({ code: 'custom', message: 'The second pot is only in the main bank' });
    if (entry.loan && kind !== 'move') context.addIssue({ code: 'custom', message: 'Only a move can be borrowed' });
    if (entry.planId && kind !== 'out') context.addIssue({ code: 'custom', message: 'Only money out can use a plan' });
  });
export type Entry = z.infer<typeof EntrySchema>;

export const PlanSchema = z.object({
  id,
  pot: z.enum(POTS),
  name: z.string().trim().min(1).max(60),
  budget: z.number().int().positive().max(MAX_PAISA),
  done: z.boolean(),
  createdAt: z.number().int().nonnegative(),
});
export type Plan = z.infer<typeof PlanSchema>;

export const BankSchema = z.object({ id: bankId.min(1), name: z.string().trim().min(1).max(20) });
export type Bank = z.infer<typeof BankSchema>;

export const SettingsSchema = z.object({
  mineName: z.string().trim().min(1).max(20),
  otherName: z.string().trim().min(1).max(20),
  /** The bank that holds both pots. */
  bankName: z.string().trim().min(1).max(20).default('BAHL'),
  /** Other banks. Their money is all the first pot's. */
  banks: z.array(BankSchema).max(10).default([]),
});
export type Settings = z.infer<typeof SettingsSchema>;
export const DEFAULT_SETTINGS: Settings = { mineName: 'Mine', otherName: "Amma's", bankName: 'BAHL', banks: [] };

/** A bank SMS the phone forwarded, waiting for a pot. */
export const MessageSchema = z.object({ id, receivedAt: z.number(), from: z.string(), text: z.string(), status: z.string() });
export type Message = z.infer<typeof MessageSchema>;

export type Ledger = { entries: Entry[]; plans: Plan[]; settings: Settings };

export const potName = (settings: Settings, pot: Pot) => (pot === 'mine' ? settings.mineName : settings.otherName);

export function balances(entries: readonly Entry[]): { mine: number; other: number; total: number } {
  let mine = 0;
  let other = 0;
  for (const entry of entries) {
    mine += entry.mine;
    other += entry.other;
  }
  return { mine, other, total: mine + other };
}

export const allBanks = (settings: Settings): Bank[] => [{ id: MAIN, name: settings.bankName }, ...settings.banks];
export const bankName = (settings: Settings, bank: string) => allBanks(settings).find((one) => one.id === bank)?.name ?? bank;

/** Letters and digits of the name, so the sheet stays readable. Never changes, even if the bank is renamed. */
export function newBankId(name: string, banks: readonly Bank[]): string {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 25) || 'bank';
  let next = base;
  for (let i = 2; banks.some((bank) => bank.id === next); i++) next = `${base}-${i}`;
  return next;
}

/** What one bank holds, whichever pot it belongs to. */
export function bankBalance(entries: readonly Entry[], bank: string): number {
  return entries.reduce(
    (sum, entry) =>
      sum + (entry.bank === bank ? entry.mine + entry.other - entry.transfer : 0) + (entry.toBank === bank ? entry.transfer : 0),
    0,
  );
}

type Transfer = { id?: string; createdAt?: number; from: string; to: string; amount: number; date: string; note: string };

export const transferEntry = ({ id, createdAt, from, to, amount, date, note }: Transfer): Entry =>
  EntrySchema.parse({
    id: id ?? crypto.randomUUID(),
    createdAt: createdAt ?? Date.now(),
    kind: 'transfer',
    mine: 0,
    other: 0,
    date,
    note: note.trim(),
    category: '',
    planId: null,
    loan: false,
    bank: from,
    toBank: to,
    transfer: amount,
  });

/** Who owes whom from borrowed moves. Null when it's settled. */
export function owed(entries: readonly Entry[]): { from: Pot; amount: number } | null {
  const net = entries.reduce((sum, entry) => (entry.loan ? sum + entry.mine : sum), 0);
  if (net === 0) return null;
  return { from: net > 0 ? 'mine' : 'other', amount: Math.abs(net) };
}

export function planSpent(plan: Plan, entries: readonly Entry[]): number {
  return entries.reduce((sum, entry) => (entry.planId === plan.id ? sum - entry.mine - entry.other : sum), 0);
}

/** A plan and its payments as plain text for a message, oldest first. Nothing else about the pot is in it. */
export function planText(plan: Plan, entries: readonly Entry[]): string {
  const spent = planSpent(plan, entries);
  const left = plan.budget - spent;
  const payments = newestFirst(entries.filter((entry) => entry.planId === plan.id)).reverse();
  return [
    plan.name,
    `Budget: ${rupees(plan.budget)}`,
    `Paid: ${rupees(spent)}`,
    left >= 0 ? `Left: ${rupees(left)}` : `Over by: ${rupees(-left)}`,
    ...(payments.length > 0 ? ['', 'Payments:'] : []),
    ...payments.map((entry) => `- ${formatDate(entry.date)}, ${entry.note || entry.category || 'No note'}: ${rupees(-entry.mine - entry.other)}`),
  ].join('\n');
}

/** Money in a pot that is promised to unfinished plans. */
export function setAside(pot: Pot, { plans, entries }: Pick<Ledger, 'plans' | 'entries'>): number {
  return plans
    .filter((plan) => plan.pot === pot && !plan.done)
    .reduce((sum, plan) => sum + Math.max(0, plan.budget - planSpent(plan, entries)), 0);
}

export type Overdrawn = { pot: Pot; bank: string; balance: number };

/**
 * Pots that saving this entry would push below zero, or further below. `next` replaces an entry with the same id.
 * Checked in each bank: money in another bank can't cover the second pot being spent from the main one.
 */
export function overdrawnBy(entries: readonly Entry[], next: readonly Entry[]): Overdrawn[] {
  const ids = new Set(next.map((entry) => entry.id));
  const all = [...entries.filter((entry) => !ids.has(entry.id)), ...next];
  const places: { pot: Pot; bank: string }[] = [
    ...[...new Set([MAIN, ...all.flatMap((entry) => [entry.bank, entry.toBank])])].map((bank) => ({ pot: 'mine' as const, bank })),
    { pot: 'other', bank: MAIN },
  ];
  const inPlace = (rows: readonly Entry[], { pot, bank }: { pot: Pot; bank: string }) => {
    const { other } = balances(rows);
    return pot === 'other' ? other : bankBalance(rows, bank) - (bank === MAIN ? other : 0);
  };
  return places
    .map((place) => ({ ...place, balance: inPlace(all, place) }))
    .filter((place) => place.balance < 0 && place.balance < inPlace(entries, place));
}

/** An entry already saved with the same day, direction and amount: probably the same bank message. */
export function findDuplicate(entries: readonly Entry[], next: { kind: 'in' | 'out'; amount: number; date: string; bank: string }): Entry | null {
  return (
    entries.find(
      (entry) =>
        entry.date === next.date &&
        (entry.kind === 'transfer'
          ? entry.transfer === next.amount && (next.kind === 'out' ? entry.bank : entry.toBank) === next.bank
          : entry.kind === next.kind && entry.bank === next.bank && Math.abs(entry.mine + entry.other) === next.amount),
    ) ?? null
  );
}

export function newestFirst(entries: readonly Entry[]): Entry[] {
  return [...entries].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt || b.id.localeCompare(a.id));
}

export type HistoryFilter = { text: string; pot: Pot | null; category: string | null; kind: 'in' | 'out' | null; bank: string | null; from: string; to: string };
export const NO_FILTER: HistoryFilter = { text: '', pot: null, category: null, kind: null, bank: null, from: '', to: '' };

export function filterEntries(entries: readonly Entry[], filter: HistoryFilter): Entry[] {
  const words = filter.text.trim().toLowerCase();
  // Days picked the wrong way round still mean the days between them.
  const [from, to] = filter.from && filter.to && filter.from > filter.to ? [filter.to, filter.from] : [filter.from, filter.to];
  return newestFirst(entries).filter(
    (entry) =>
      (!from || entry.date >= from) &&
      (!to || entry.date <= to) &&
      (!filter.kind || entry.kind === filter.kind) &&
      (filter.bank === null || entry.bank === filter.bank || (entry.kind === 'transfer' && entry.toBank === filter.bank)) &&
      (!filter.pot || entry[filter.pot] !== 0) &&
      (!filter.category || entry.category === filter.category || (filter.category === NO_CATEGORY && !entry.category && entry.kind === 'out')) &&
      (!words || `${entry.note} ${entry.category}`.toLowerCase().includes(words)),
  );
}

/** Money that came in and went out. Opening balances and moves aren't either. */
export function inAndOut(entries: readonly Entry[], pot: Pot | null): { in: number; out: number } {
  const total = { in: 0, out: 0 };
  for (const entry of entries) {
    const change = pot ? entry[pot] : entry.mine + entry.other;
    if (entry.kind === 'in') total.in += change;
    if (entry.kind === 'out') total.out -= change;
  }
  return total;
}

/** The payments in a list as plain text. With a pot, it leaves out the other one's amounts. */
export function listText(title: string, entries: readonly Entry[], pot: Pot | null): string {
  const total = inAndOut(entries, pot);
  const lines = entries
    .filter((entry) => entry.kind === 'in' || entry.kind === 'out')
    .map((entry) => {
      const change = pot ? entry[pot] : entry.mine + entry.other;
      return `${formatDate(entry.date)}: ${entry.note || entry.category || (entry.kind === 'in' ? 'Money in' : 'Money out')}, ${change > 0 ? '+' : ''}${rupees(change)}`;
    });
  return [title, `Came in: ${rupees(total.in)}`, `Went out: ${rupees(total.out)}`, ...(lines.length > 0 ? ['', ...lines] : [])].join('\n');
}
