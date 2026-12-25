import { beforeEach, describe, expect, it, vi } from 'vitest';

import { demoStorage } from '../src/data/demo';
import { bankRow, putSettings, readServerData, settingRows } from '../src/data/changes';
import { checkConnection, connectLink, readConnectLink } from '../src/data/connection';
import { readPhoneMessages } from '../src/data/phoneMessages';
import { Store } from '../src/data/store';
import { fakeSheet } from './fakeSheet';
import { makeEntry, opening } from './make';

const url = 'https://script.google.com/macros/s/abc_DEF-123/exec';
const put = (row: ReturnType<typeof makeEntry>) => ({ op: 'put', table: 'entries', row }) as const;

function memory(): Storage {
  const storage = demoStorage();
  storage.clear();
  return storage;
}

describe('sheet script', () => {
  let sheet: ReturnType<typeof fakeSheet>;
  beforeEach(() => (sheet = fakeSheet()));

  it('refuses a wrong or missing key, and the SMS key for reading', () => {
    expect(sheet.post('{"key":"nope"}')).toEqual({ ok: false, error: 'key' });
    expect(sheet.post('{}')).toEqual({ ok: false, error: 'key' });
    expect(sheet.post(JSON.stringify({ key: sheet.smsKey() }))).toEqual({ ok: false, error: 'key' });
    expect(sheet.post('text', { key: sheet.appKey() })).toEqual({ ok: false, error: 'key' });
  });

  it('stores rupees in the sheet and gives back exact paisa', () => {
    const row = makeEntry({ other: -123457, note: 'Lace' });
    sheet.sync([{ id: 'b1', changes: [put(row)] }]);
    expect(sheet.tab('Entries').rows[1]!.slice(0, 5)).toEqual(['2026-12-20', 'out', 0, -1234.57, 'Lace']);
    expect(readServerData(sheet.sync().data).entries).toEqual([row]);
  });

  it('applies a repeated batch once, so a later edit survives', () => {
    const row = makeEntry({ mine: -100 });
    const first = { id: 'b1', changes: [put(row)] };
    sheet.sync([first]);
    sheet.sync([{ id: 'b2', changes: [put({ ...row, mine: -200 })] }]);
    expect(sheet.sync([first]).data.entries[0].mine).toBe(-200);
  });

  it.each([false, true])('keeps formula-like text as text, even after later writes (apostrophe kept: %s)', (keeps) => {
    sheet.tab('Entries').keepsApostrophe = keeps;
    const row = makeEntry({ mine: -100, note: '=IMPORTXML("http://x")' });
    sheet.sync([{ id: 'b1', changes: [put(row)] }]);
    const after = sheet.sync([{ id: 'b2', changes: [put(makeEntry({ mine: -1 }))] }]);
    expect(after.data.entries[0].note).toBe(row.note);
  });

  it('deletes a row without leaving a copy at the bottom, and grows past the sheet size', () => {
    const rows = Array.from({ length: 12 }, () => makeEntry({ mine: -100 }));
    sheet.sync([{ id: 'b1', changes: rows.map(put) }]);
    const after = sheet.sync([{ id: 'b2', changes: [{ op: 'delete', table: 'entries', id: rows[0]!.id }] }]);
    expect(after.data.entries).toHaveLength(11);
    expect(sheet.sync().data.entries).toHaveLength(11);
  });

  it('accepts a row typed into the sheet and gives it a lasting id', () => {
    sheet.tab('Entries').rows.push([new Date('2026-12-19T19:00:00Z'), 'in', 500, '', 'By hand']);
    const first = readServerData(sheet.sync().data);
    expect(first.problems).toEqual([]);
    expect(first.entries[0]).toMatchObject({ date: '2026-12-20', kind: 'in', mine: 50000, other: 0, note: 'By hand' });
    expect(sheet.sync().data.entries[0].id).toBe(first.entries[0]!.id);
  });

  it('reports a row that cannot be read instead of dropping it', () => {
    sheet.tab('Entries').rows.push(['2026-12-20', 'out', 'abc', 0, 'Broken']);
    const data = readServerData(sheet.sync().data);
    expect(data.entries).toEqual([]);
    expect(data.problems[0]).toContain('Broken');
  });

  it('takes bank messages with the SMS key and hides them once handled', () => {
    const text = 'PKR 500 debited\n"quoted" & =odd';
    expect(sheet.post(text, { key: sheet.smsKey(), from: '8810' })).toEqual({ ok: true });
    expect(sheet.post('  ', { key: sheet.smsKey() })).toEqual({ ok: false, error: 'empty' });
    const [message] = readServerData(sheet.sync().data).messages;
    expect(message).toMatchObject({ text, from: '8810' });
    const after = sheet.sync([{ id: 'b1', changes: [{ op: 'status', table: 'messages', id: message!.id, status: 'saved' }] }]);
    expect(after.data.messages).toEqual([]);
  });

  it('replaces everything on restore and saves names', () => {
    sheet.sync([{ id: 'b1', changes: [put(makeEntry({ mine: -1 })), ...putSettings({ mineName: 'Me', otherName: 'Home', bankName: 'BAHL', banks: [] })] }]);
    expect(readServerData(sheet.sync().data).settings).toEqual({ mineName: 'Me', otherName: 'Home', bankName: 'BAHL', banks: [] });
    const kept = opening(100, 200);
    sheet.sync([{ id: 'b2', changes: [{ op: 'replace', data: { entries: [kept], plans: [], settings: settingRows({ mineName: 'A', otherName: 'B', bankName: 'BAHL', banks: [] }) } }] }]);
    expect(readServerData(sheet.sync().data)).toMatchObject({ entries: [kept], settings: { mineName: 'A' } });
  });

  it('adds the bank columns to a sheet made before them, and keeps its rows', () => {
    const tab = sheet.tab('Entries');
    const old = ['2026-12-20', 'opening', 10, 20, '', '', '', '', 5, 'old-1'];
    tab.rows = [['Date', 'Kind of thing', 'Mine (Rs)', 'Other pot (Rs)', 'Note', 'Category', 'Borrowed', 'Plan ID', 'Created', 'ID'], old];
    expect(readServerData(sheet.sync().data).entries).toMatchObject([{ id: 'old-1', mine: 1000, other: 2000, bank: '', toBank: '', transfer: 0 }]);
    const bank = { id: 'meezan', name: 'Meezan' };
    const added = [makeEntry({ mine: -550, bank: 'meezan' }), makeEntry({ kind: 'transfer', toBank: 'meezan', transfer: 12345 })];
    const reply = sheet.sync([{ id: 'b1', changes: [{ op: 'put', table: 'settings', row: bankRow(bank) }, ...added.map(put)] }]);
    const data = readServerData(reply.data);
    expect(data).toMatchObject({ version: 2, problems: [], settings: { banks: [bank] } });
    expect(data.entries.slice(1)).toEqual(added);
    // A heading she renamed stays, the new ones get names, and the sheet shows rupees.
    expect(tab.rows[0]).toEqual(['Date', 'Kind of thing', ...tab.rows[0]!.slice(2, 10), 'Bank', 'To bank', 'Between banks (Rs)']);
    expect(tab.rows[3]!.slice(10)).toEqual(['', 'meezan', 123.45]);
  });

  it('reports an entry whose bank was removed, and treats an answer without a version as the old script', () => {
    const reply = sheet.sync([{ id: 'b1', changes: [put(makeEntry({ mine: -5, bank: 'gone', note: 'Tea' }))] }]);
    expect(readServerData(reply.data)).toMatchObject({ entries: [], problems: ['Entries: 2026-12-20, Tea (No bank called gone)'] });
    expect(readServerData({ entries: [], plans: [], settings: [], messages: [] }).version).toBe(1);
  });

  it('locks out old keys after they are changed', () => {
    const old = sheet.appKey();
    sheet.script.changeKeys();
    expect(sheet.post(JSON.stringify({ key: old }))).toEqual({ ok: false, error: 'key' });
  });
});

describe('store', () => {
  let sheet: ReturnType<typeof fakeSheet>;
  beforeEach(() => (sheet = fakeSheet()));
  const connection = () => ({ url, key: sheet.appKey() });

  it('shows the same data on two devices', async () => {
    const phone = new Store(memory(), sheet.fetch);
    const laptop = new Store(memory(), sheet.fetch);
    await phone.connect(connection());
    await laptop.connect(connection());
    phone.commit([put(opening(1000, 2000))]);
    await vi.waitFor(() => expect(phone.getSnapshot().waiting).toBe(0));
    await laptop.sync();
    expect(laptop.getSnapshot().data.entries).toEqual(phone.getSnapshot().data.entries);
    expect(laptop.getSnapshot().data.entries).toHaveLength(1);
  });

  it('keeps offline changes through a restart and sends them later', async () => {
    const storage = memory();
    let online = true;
    const flaky: typeof fetch = (...args) => (online ? sheet.fetch(...args) : Promise.reject(new TypeError('offline')));
    const before = new Store(storage, flaky);
    await before.connect(connection());
    online = false;
    const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    before.commit([put(opening(1000, 0))]);
    before.commit([put(makeEntry({ mine: -100 }))]);
    await vi.waitFor(() => expect(before.getSnapshot().status).toBe('offline'));

    const after = new Store(storage, flaky);
    expect(after.getSnapshot()).toMatchObject({ waiting: 2 });
    expect(after.getSnapshot().data.entries).toHaveLength(2);
    online = true;
    onLine.mockReturnValue(true);
    await after.sync();
    expect(after.getSnapshot()).toMatchObject({ waiting: 0, status: 'idle' });
    expect(sheet.sync().data.entries).toHaveLength(2);
  });

  it('keeps a change made while a sync is on its way', async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const store = new Store(memory(), async (...args) => {
      const reply = await sheet.fetch(...args);
      await gate;
      return reply;
    });
    const connecting = store.connect(connection());
    store.commit([put(opening(5, 5))]);
    release();
    await connecting;
    expect(store.getSnapshot()).toMatchObject({ waiting: 0 });
    expect(store.getSnapshot().data.entries).toHaveLength(1);
  });

  it.each([
    ['wrong-key', '{"ok":false,"error":"key"}'],
    ['failed', '{"ok":false,"error":"failed"}'],
    ['failed', '<html>Sign in</html>'],
  ])('keeps unsent changes when the sheet answers %s', async (status, body) => {
    const store = new Store(memory(), async () => new Response(body));
    await store.connect(connection());
    store.commit([put(opening(5, 5))]);
    await vi.waitFor(() => expect(store.getSnapshot().status).toBe(status));
    expect(store.getSnapshot().waiting).toBe(1);
  });

  it('points at the script, not the internet, when only the sheet is unreachable', async () => {
    const store = new Store(memory(), async () => Promise.reject(new TypeError('Failed to fetch')));
    await store.connect(connection());
    expect(store.getSnapshot().status).toBe('blocked');
  });

  it('does not send one sheet\'s changes to another', async () => {
    const storage = memory();
    const store = new Store(storage, async () => Promise.reject(new TypeError('offline')));
    await store.connect(connection());
    store.commit([put(opening(5, 5))]);
    await store.connect({ url: url.replace('abc', 'xyz'), key: connection().key });
    expect(store.getSnapshot().waiting).toBe(0);
  });
});

describe('messages from the Android app', () => {
  const id = '7c9e6679-7425-40de-944b-e07fc1f90ae7';
  const hash = (messages: unknown) => `#sms=${encodeURIComponent(JSON.stringify(messages))}`;

  it('waits on every device, even when it came before the sheet was connected', async () => {
    const sheet = fakeSheet();
    const phone = new Store(memory(), sheet.fetch);
    phone.commit(readPhoneMessages(hash([{ id, at: 5, text: 'Rs.67.00 credited & "more" + 100%' }])));
    await phone.connect({ url, key: sheet.appKey() });
    await vi.waitFor(() => expect(phone.getSnapshot()).toMatchObject({ loaded: true, waiting: 0 }));
    const laptop = new Store(memory(), sheet.fetch);
    await laptop.connect({ url, key: sheet.appKey() });
    expect(laptop.getSnapshot().data.messages).toMatchObject([{ id, receivedAt: 5, text: 'Rs.67.00 credited & "more" + 100%' }]);
  });

  it.each([
    ['no messages', '#connect=x'],
    ['broken text', '#sms=%7B'],
    ['an id that is not one', hash([{ id: '../x', at: 5, text: 'a' }])],
    ['an empty message', hash([{ id, at: 5, text: ' ' }])],
    ['too many', hash(Array.from({ length: 21 }, () => ({ id, at: 5, text: 'a' })))],
  ])('ignores %s', (_name, text) => expect(readPhoneMessages(text)).toEqual([]));
});

describe('connection', () => {
  const key = 'a1'.repeat(32);
  it('survives the trip through a link, with the key after the #', () => {
    const link = new URL(connectLink({ url, key }, 'https://me.github.io/two-pots/?x=1#old'));
    expect(link.search).toBe('');
    expect(readConnectLink(link.hash)).toEqual({ url, key });
  });
  it.each([
    ['https://evil.example/macros/s/abc/exec', key],
    ['https://script.google.com.evil.example/macros/s/abc/exec', key],
    ['http://script.google.com/macros/s/abc/exec', key],
    ['https://script.google.com/macros/s/abc/dev', key],
    [url, 'short'],
  ])('refuses %s', (address, given) => expect(checkConnection(address, given)).toHaveProperty('error'));
});
