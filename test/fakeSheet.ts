import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

type Cell = string | number | boolean | Date;

/** Enough of Google Sheets to run sheet/Code.gs for real, including turning "=..." text into a formula. */
class FakeTab {
  /** Whether a leading apostrophe stays in the cell's value. Both are handled, since it depends on Google. */
  keepsApostrophe = false;
  rows: Cell[][] = [];
  maxRows = 5;
  getLastRow = () => this.rows.findLastIndex((row) => row.some((cell) => cell !== '')) + 1;
  getMaxRows = () => this.maxRows;
  setFrozenRows = () => undefined;
  insertRowsAfter = (_after: number, count: number) => (this.maxRows += count);
  getRange = (top: number, left: number, height: number, width: number) => {
    if (top + height - 1 > this.maxRows) throw new Error('Range is outside the sheet');
    const each = (change: (row: number, col: number) => void) => {
      for (let r = 0; r < height; r++) for (let c = 0; c < width; c++) change(r, c);
    };
    const range = {
      getValues: () => Array.from({ length: height }, (_, r) => Array.from({ length: width }, (_, c) => this.rows[top - 1 + r]?.[left - 1 + c] ?? '')),
      setValues: (values: Cell[][]) => {
        each((r, c) => {
          const value = values[r]![c]!;
          const row = (this.rows[top - 1 + r] ??= []);
          row[left - 1 + c] = typeof value !== 'string' ? value : value.startsWith("'") ? (this.keepsApostrophe ? value : value.slice(1)) : value.startsWith('=') ? '#FORMULA' : value;
        });
        return range;
      },
      setNumberFormats: () => range,
      setFontWeight: () => range,
      clearContent: () => each((r, c) => { if (this.rows[top - 1 + r]) this.rows[top - 1 + r]![left - 1 + c] = ''; }),
    };
    return range;
  };
}

export function fakeSheet() {
  const tabs = new Map<string, FakeTab>();
  const props = new Map<string, string>();
  const book = {
    getSheetByName: (name: string) => tabs.get(name) ?? null,
    insertSheet: (name: string) => tabs.set(name, new FakeTab()).get(name),
    getSpreadsheetTimeZone: () => 'Asia/Karachi',
  };
  const store = {
    getProperty: (name: string) => props.get(name) ?? null,
    setProperty: (name: string, value: string) => props.set(name, value),
    setProperties: (all: Record<string, string>) => Object.entries(all).forEach(([name, value]) => props.set(name, value)),
  };
  const context = vm.createContext({
    // Shared with the test, so a Date a test puts in a cell is a Date to the script too.
    Date,
    SpreadsheetApp: {
      getActiveSpreadsheet: () => book,
      getUi: () => ({ alert: () => undefined, ButtonSet: {} }),
      flush: () => undefined,
    },
    PropertiesService: { getScriptProperties: () => store },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock: () => undefined }) },
    ContentService: { MimeType: {}, createTextOutput: (text: string) => ({ setMimeType: () => text }) },
    Utilities: { getUuid: () => randomUUID(), formatDate: (date: Date) => date.toLocaleDateString('en-CA', { timeZone: 'Asia/Karachi' }) },
    console: { error: () => undefined },
  });
  vm.runInContext(readFileSync('sheet/Code.gs', 'utf8'), context);
  const script = context as unknown as { setup(): void; changeKeys(): void; doPost(event: unknown): string };
  script.setup();

  const post = (body: string, parameter = {}) => JSON.parse(script.doPost({ parameter, postData: { contents: body } }));
  return {
    script,
    tab: (name: string) => tabs.get(name)!,
    appKey: () => props.get('APP_KEY')!,
    smsKey: () => props.get('SMS_KEY')!,
    post,
    sync: (batches: unknown[] = []) => post(JSON.stringify({ key: props.get('APP_KEY'), batches })),
    /** Stands in for the browser's fetch. */
    fetch: (async (_url: unknown, init?: RequestInit) => new Response(JSON.stringify(post(String(init?.body))))) as typeof fetch,
  };
}
