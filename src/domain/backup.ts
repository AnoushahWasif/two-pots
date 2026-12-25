import { z } from 'zod';

import { allBanks, EntrySchema, PlanSchema, SettingsSchema, type Ledger } from './ledger';

export const MAX_BACKUP_BYTES = 10 * 1024 * 1024;

const BackupSchema = z.object({
  format: z.literal('two-pots-backup'),
  version: z.literal(1),
  exportedAt: z.string(),
  settings: SettingsSchema,
  entries: z.array(EntrySchema).max(50_000),
  plans: z.array(PlanSchema).max(5_000),
});

export class BackupError extends Error {}

export function writeBackup(ledger: Ledger, now = new Date()): string {
  return JSON.stringify({ format: 'two-pots-backup', version: 1, exportedAt: now.toISOString(), ...ledger }, null, 1);
}

/** Checks the whole file before anything is replaced, so a damaged one can't half-restore. */
export function readBackup(text: string): Ledger {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new BackupError("This isn't a Two Pots backup file.");
  }
  const parsed = BackupSchema.safeParse(raw);
  if (!parsed.success) throw new BackupError("This file is damaged or isn't a Two Pots backup.");

  const { entries, plans, settings } = parsed.data;
  const planPots = new Map(plans.map((plan) => [plan.id, plan.pot]));
  if (new Set(entries.map((entry) => entry.id)).size !== entries.length || planPots.size !== plans.length) {
    throw new BackupError('This backup has the same item twice.');
  }
  const banks = new Set(allBanks(settings).map((bank) => bank.id));
  for (const entry of entries) {
    if (!banks.has(entry.bank) || !banks.has(entry.toBank)) throw new BackupError("This backup has money in a bank that isn't in it.");
    if (!entry.planId) continue;
    const pot = planPots.get(entry.planId);
    if (!pot || entry[pot] === 0) throw new BackupError("This backup has spending on a plan that isn't in it.");
  }
  return { entries, plans, settings };
}
