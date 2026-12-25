import {
  allBanks,
  BankSchema,
  DEFAULT_SETTINGS,
  EntrySchema,
  MAIN,
  MessageSchema,
  PlanSchema,
  SettingsSchema,
  type Bank,
  type Entry,
  type Ledger,
  type Message,
  type Plan,
  type Settings,
} from '../domain/ledger';

type SettingRow = { id: string; name: string; value: string };

export type Change =
  | { op: 'put'; table: 'entries'; row: Entry }
  | { op: 'put'; table: 'plans'; row: Plan }
  | { op: 'put'; table: 'settings'; row: SettingRow }
  | { op: 'put'; table: 'messages'; row: Message }
  | { op: 'delete'; table: 'entries' | 'plans' | 'settings'; id: string }
  | { op: 'status'; table: 'messages'; id: string; status: 'saved' | 'ignored' }
  | { op: 'replace'; data: { entries: Entry[]; plans: Plan[]; settings: SettingRow[] } };

export type Batch = { id: string; changes: Change[] };

export type AppData = Ledger & {
  messages: Message[];
  /** Rows in the sheet that can't be read, usually after a hand edit. Shown, never silently dropped. */
  problems: string[];
  /** Which script the sheet runs. Other banks need 2: an older one would drop which bank an entry belongs to. */
  version: number;
};

export const EMPTY: AppData = { entries: [], plans: [], settings: DEFAULT_SETTINGS, messages: [], problems: [], version: 1 };

const BANK = 'bank:';
export const bankRow = (bank: Bank): SettingRow => ({ id: `${BANK}${bank.id}`, name: 'Other bank', value: bank.name });

export const settingRows = (settings: Settings): SettingRow[] => [
  { id: 'mineName', name: 'First pot', value: settings.mineName },
  { id: 'otherName', name: 'Second pot', value: settings.otherName },
  { id: 'bankName', name: 'Main bank', value: settings.bankName },
  ...settings.banks.map((bank) => bankRow(bank)),
];

export const putSettings = (settings: Settings): Change[] =>
  settingRows(settings).map((row) => ({ op: 'put', table: 'settings', row }));

const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

function settingsFrom(rows: unknown[]): Settings {
  const values = Object.fromEntries(rows.map((row) => [(row as SettingRow)?.id, (row as SettingRow)?.value]));
  const banks = Object.entries(values).flatMap(([id, name]) => {
    const bank = BankSchema.safeParse({ id: id.startsWith(BANK) ? id.slice(BANK.length) : '', name });
    return bank.success ? [bank.data] : [];
  });
  const parsed = SettingsSchema.safeParse({ ...DEFAULT_SETTINGS, ...values, banks });
  return parsed.success ? parsed.data : DEFAULT_SETTINGS;
}

/** Checks everything that comes from the sheet, since anyone can type anything into a cell. */
export function readServerData(raw: unknown): AppData {
  const source = (raw ?? {}) as Record<string, unknown>;
  const problems: string[] = [];
  const entries: Entry[] = [];
  const plans: Plan[] = [];
  const settings = settingsFrom(list(source.settings));
  const known = new Set(allBanks(settings).map((bank) => bank.id));

  list(source.entries).forEach((row) => {
    const parsed = EntrySchema.safeParse(row);
    const strange = parsed.success ? [parsed.data.bank, parsed.data.toBank].find((bank) => !known.has(bank)) : undefined;
    if (parsed.success && strange === undefined) return entries.push(parsed.data);
    const { date, note } = (row ?? {}) as Partial<Entry>;
    const why = parsed.success ? `No bank called ${strange}` : parsed.error.issues[0]?.message;
    return problems.push(`Entries: ${[date, note].filter(Boolean).join(', ') || 'a row'} (${why})`);
  });
  list(source.plans).forEach((row) => {
    const parsed = PlanSchema.safeParse(row);
    if (parsed.success) return plans.push(parsed.data);
    return problems.push(`Plans: ${(row as Partial<Plan>)?.name || 'a row'} (${parsed.error.issues[0]?.message})`);
  });
  const messages = list(source.messages).flatMap((row) => {
    const parsed = MessageSchema.safeParse(row);
    return parsed.success ? [parsed.data] : [];
  });
  return { entries, plans, messages, problems, settings, version: Number(source.version) || 1 };
}

// For an entry that was already waiting on this device when the app learned about banks.
const NO_BANK = { bank: MAIN, toBank: MAIN, transfer: 0 };

const upsert = <T extends { id: string }>(rows: T[], row: T): T[] =>
  rows.some((old) => old.id === row.id) ? rows.map((old) => (old.id === row.id ? row : old)) : [...rows, row];

/** What the sheet will look like after these changes, so the screen doesn't wait for the network. */
export function applyChanges(data: AppData, changes: readonly Change[]): AppData {
  return changes.reduce<AppData>((now, change) => {
    switch (change.op) {
      case 'put':
        if (change.table === 'entries') return { ...now, entries: upsert(now.entries, { ...NO_BANK, ...change.row }) };
        if (change.table === 'messages') return { ...now, messages: upsert(now.messages, change.row) };
        if (change.table === 'plans') return { ...now, plans: upsert(now.plans, change.row) };
        return { ...now, settings: settingsFrom([...settingRows(now.settings), change.row]) };
      case 'delete':
        if (change.table === 'settings') return { ...now, settings: settingsFrom(settingRows(now.settings).filter((row) => row.id !== change.id)) };
        return change.table === 'entries'
          ? { ...now, entries: now.entries.filter((row) => row.id !== change.id) }
          : { ...now, plans: now.plans.filter((row) => row.id !== change.id) };
      case 'status':
        return { ...now, messages: now.messages.filter((row) => row.id !== change.id) };
      case 'replace':
        return { ...now, entries: change.data.entries, plans: change.data.plans, settings: settingsFrom(change.data.settings), problems: [] };
    }
  }, data);
}
