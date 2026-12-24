import {
  DEFAULT_SETTINGS,
  EntrySchema,
  MessageSchema,
  PlanSchema,
  SettingsSchema,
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
  | { op: 'delete'; table: 'entries' | 'plans'; id: string }
  | { op: 'status'; table: 'messages'; id: string; status: 'saved' | 'ignored' }
  | { op: 'replace'; data: { entries: Entry[]; plans: Plan[]; settings: SettingRow[] } };

export type Batch = { id: string; changes: Change[] };

export type AppData = Ledger & {
  messages: Message[];
  /** Rows in the sheet that can't be read, usually after a hand edit. Shown, never silently dropped. */
  problems: string[];
};

export const EMPTY: AppData = { entries: [], plans: [], settings: DEFAULT_SETTINGS, messages: [], problems: [] };

export const settingRows = (settings: Settings): SettingRow[] => [
  { id: 'mineName', name: 'First pot', value: settings.mineName },
  { id: 'otherName', name: 'Second pot', value: settings.otherName },
];

export const putSettings = (settings: Settings): Change[] =>
  settingRows(settings).map((row) => ({ op: 'put', table: 'settings', row }));

const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

function settingsFrom(rows: unknown[]): Settings {
  const values = Object.fromEntries(rows.map((row) => [(row as SettingRow)?.id, (row as SettingRow)?.value]));
  const parsed = SettingsSchema.safeParse({ ...DEFAULT_SETTINGS, ...values });
  return parsed.success ? parsed.data : DEFAULT_SETTINGS;
}

/** Checks everything that comes from the sheet, since anyone can type anything into a cell. */
export function readServerData(raw: unknown): AppData {
  const source = (raw ?? {}) as Record<string, unknown>;
  const problems: string[] = [];
  const entries: Entry[] = [];
  const plans: Plan[] = [];

  list(source.entries).forEach((row) => {
    const parsed = EntrySchema.safeParse(row);
    if (parsed.success) return entries.push(parsed.data);
    const { date, note } = (row ?? {}) as Partial<Entry>;
    return problems.push(`Entries: ${[date, note].filter(Boolean).join(', ') || 'a row'} (${parsed.error.issues[0]?.message})`);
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
  return { entries, plans, messages, problems, settings: settingsFrom(list(source.settings)) };
}

const upsert = <T extends { id: string }>(rows: T[], row: T): T[] =>
  rows.some((old) => old.id === row.id) ? rows.map((old) => (old.id === row.id ? row : old)) : [...rows, row];

/** What the sheet will look like after these changes, so the screen doesn't wait for the network. */
export function applyChanges(data: AppData, changes: readonly Change[]): AppData {
  return changes.reduce<AppData>((now, change) => {
    switch (change.op) {
      case 'put':
        if (change.table === 'entries') return { ...now, entries: upsert(now.entries, change.row) };
        if (change.table === 'messages') return { ...now, messages: upsert(now.messages, change.row) };
        if (change.table === 'plans') return { ...now, plans: upsert(now.plans, change.row) };
        return { ...now, settings: settingsFrom([...settingRows(now.settings), change.row]) };
      case 'delete':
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
