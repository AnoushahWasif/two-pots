import { z } from 'zod';

import { formatDate, validDate } from './dates';
import { MAX_PAISA, rupees } from './money';

export const POTS = ['mine', 'other'] as const;
export type Pot = (typeof POTS)[number];
export const otherPot = (pot: Pot): Pot => (pot === 'mine' ? 'other' : 'mine');

export const CATEGORIES = ['Applications', 'Functions', 'Food', 'Travel', 'Shopping', 'Bills', 'Bank charges', 'Cash', 'Other'] as const;

const paisa = z.number().int().min(-MAX_PAISA).max(MAX_PAISA);
const id = z.string().regex(/^[A-Za-z0-9-]{1,64}$/);

// An entry stores what it did to each pot. Every kind works the same way in the sums,
// and one deposit split between both pots is one entry, like the one line in the bank statement.
export const EntrySchema = z
  .object({
    id,
    kind: z.enum(['opening', 'in', 'out', 'move']),
    mine: paisa,
    other: paisa,
    date: z.string().refine(validDate, 'Not a real date'),
    note: z.string().max(200),
    category: z.string().max(40),
    planId: id.nullable(),
    /** Only for moves: borrowed between the pots, or paying that back. */
    loan: z.boolean(),
    createdAt: z.number().int().nonnegative(),
  })
  .superRefine((entry, context) => {
    const { kind, mine, other } = entry;
    const problem =
      kind === 'move'
        ? mine + other !== 0 || mine === 0
          ? 'A move takes from one pot exactly what it gives the other'
          : null
        : kind === 'out'
          ? mine > 0 || other > 0 || (mine === 0) === (other === 0)
            ? 'Money out comes from exactly one pot'
            : null
          : mine < 0 || other < 0 || (kind === 'in' && mine + other === 0)
            ? 'Money in cannot be negative or zero'
            : null;
    if (problem) context.addIssue({ code: 'custom', message: problem });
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

export const SettingsSchema = z.object({
  mineName: z.string().trim().min(1).max(20),
  otherName: z.string().trim().min(1).max(20),
});
export type Settings = z.infer<typeof SettingsSchema>;
export const DEFAULT_SETTINGS: Settings = { mineName: 'Mine', otherName: "Amma's" };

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

/** Pots that saving this entry would push below zero, or further below. `next` replaces an entry with the same id. */
export function overdrawnBy(entries: readonly Entry[], next: readonly Entry[]): { pot: Pot; balance: number }[] {
  const ids = new Set(next.map((entry) => entry.id));
  const before = balances(entries);
  const after = balances([...entries.filter((entry) => !ids.has(entry.id)), ...next]);
  return POTS.filter((pot) => after[pot] < 0 && after[pot] < before[pot]).map((pot) => ({ pot, balance: after[pot] }));
}

/** An entry already saved with the same day, direction and amount: probably the same bank message. */
export function findDuplicate(entries: readonly Entry[], next: { kind: 'in' | 'out'; amount: number; date: string }): Entry | null {
  return (
    entries.find(
      (entry) => entry.kind === next.kind && entry.date === next.date && Math.abs(entry.mine + entry.other) === next.amount,
    ) ?? null
  );
}

export function newestFirst(entries: readonly Entry[]): Entry[] {
  return [...entries].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt || b.id.localeCompare(a.id));
}

export type HistoryFilter = { text: string; pot: Pot | null; category: string | null };

export function filterEntries(entries: readonly Entry[], filter: HistoryFilter): Entry[] {
  const words = filter.text.trim().toLowerCase();
  return newestFirst(entries).filter(
    (entry) =>
      (!filter.pot || entry[filter.pot] !== 0) &&
      (!filter.category || entry.category === filter.category) &&
      (!words || `${entry.note} ${entry.category}`.toLowerCase().includes(words)),
  );
}
