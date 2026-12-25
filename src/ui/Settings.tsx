import qrcode from 'qrcode-generator';
import { useState, type ChangeEvent, type FormEvent } from 'react';

import script from '../../sheet/Code.gs?raw';
import { bankRow, putSettings, settingRows, type Change } from '../data/changes';
import { checkConnection, connectLink, type Connection } from '../data/connection';
import type { Snapshot, Store } from '../data/store';
import { BackupError, MAX_BACKUP_BYTES, readBackup, writeBackup } from '../domain/backup';
import { localDate } from '../domain/dates';
import { BankSchema, bankBalance, EntrySchema, newBankId, potName, SettingsSchema, type Bank, type Ledger } from '../domain/ledger';
import { parseAmount, rupees } from '../domain/money';
import { AmountField, Field, Problem } from './parts';

export function ConnectForm({ onConnect }: { onConnect: (connection: Connection) => void }) {
  const [url, setUrl] = useState('');
  const [key, setKey] = useState('');
  const [problem, setProblem] = useState('');
  function submit(event: FormEvent) {
    event.preventDefault();
    const result = checkConnection(url, key);
    if ('error' in result) return setProblem(result.error);
    onConnect(result.connection);
  }
  return (
    <form onSubmit={submit} className="stack">
      <Field label="Web app address">
        {(id) => <input id={id} inputMode="url" autoComplete="off" placeholder="https://script.google.com/…/exec" value={url} onChange={(e) => setUrl(e.target.value)} />}
      </Field>
      <Field label="App key">
        {(id) => <input id={id} type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} />}
      </Field>
      <Problem>{problem}</Problem>
      <button className="primary">Connect</button>
    </form>
  );
}

function PhoneLink({ connection }: { connection: Connection }) {
  const link = connectLink(connection);
  const [copied, setCopied] = useState(false);
  const code = qrcode(0, 'L');
  code.addData(link);
  code.make();
  const size = code.getModuleCount();
  let path = '';
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) if (code.isDark(row, col)) path += `M${col} ${row}h1v1h-1z`;
  }
  return (
    <div className="stack">
      <svg className="qr" viewBox={`-4 -4 ${size + 8} ${size + 8}`} role="img" aria-label="Code that connects another device">
        <rect x="-4" y="-4" width={size + 8} height={size + 8} fill="#fff" />
        <path d={path} fill="#000" />
      </svg>
      <p className="hint">Scan this with your phone&apos;s camera and open it in Chrome. Don&apos;t share it: whoever has it can see and change your money records.</p>
      <button type="button" onClick={() => void navigator.clipboard.writeText(link).then(() => setCopied(true))}>
        {copied ? 'Copied' : 'Copy link instead'}
      </button>
    </div>
  );
}

function Banks({ ledger, ready, commit }: { ledger: Ledger; ready: boolean; commit: (changes: Change[]) => boolean }) {
  const { settings, entries } = ledger;
  const [name, setName] = useState('');
  const [balance, setBalance] = useState('');
  const [problem, setProblem] = useState('');
  const mine = potName(settings, 'mine');

  function add(event: FormEvent) {
    event.preventDefault();
    const bank = BankSchema.safeParse({ id: newBankId(name, settings.banks), name });
    const amount = parseAmount(balance);
    if (!bank.success) return setProblem('Give the bank a name of up to 20 letters.');
    if ([settings.bankName, ...settings.banks.map((one) => one.name)].some((one) => one.toLowerCase() === bank.data.name.toLowerCase())) {
      return setProblem('You already have a bank with this name.');
    }
    if (settings.banks.length >= 10) return setProblem('Ten other banks is the most.');
    if (amount === null) return setProblem('Type what is in it now, or 0.');
    const opening = EntrySchema.parse({
      id: crypto.randomUUID(),
      createdAt: Date.now(),
      kind: 'opening',
      mine: amount,
      other: 0,
      date: localDate(),
      note: `Opening balance, ${bank.data.name}`,
      category: '',
      planId: null,
      loan: false,
      bank: bank.data.id,
    });
    const changes: Change[] = [
      { op: 'put', table: 'settings', row: bankRow(bank.data) },
      { op: 'put', table: 'entries', row: opening },
    ];
    if (!commit(changes)) return;
    setName('');
    setBalance('');
    setProblem('');
  }

  const used = (bank: Bank) => entries.filter((entry) => entry.bank === bank.id || entry.toBank === bank.id);
  function remove(bank: Bank) {
    if (!window.confirm(`Remove ${bank.name} and its opening balance?`)) return;
    commit([
      ...used(bank).map((entry): Change => ({ op: 'delete', table: 'entries', id: entry.id })),
      { op: 'delete', table: 'settings', id: bankRow(bank).id },
    ]);
  }

  return (
    <section className="card stack" aria-label="Other banks">
      <h2>Other banks</h2>
      <p>Add a bank or wallet that only has {mine} money in it. {potName(settings, 'other')} stays in {settings.bankName}.</p>
      {settings.banks.map((bank) => (
        <div key={bank.id} className="line">
          <span>
            <strong>{bank.name}</strong> {rupees(bankBalance(entries, bank.id))}
          </span>
          {used(bank).every((entry) => entry.kind === 'opening') && (
            <button type="button" onClick={() => remove(bank)}>
              Remove {bank.name}
            </button>
          )}
        </div>
      ))}
      {ready ? (
        <form onSubmit={add} className="stack">
          <Field label="Bank name" hint="As it's written in its messages, like Meezan or JazzCash.">
            {(id) => <input id={id} maxLength={20} autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} />}
          </Field>
          <AmountField label="In it now" value={balance} onChange={setBalance} />
          <Problem>{problem}</Problem>
          <button>Add bank</button>
        </form>
      ) : (
        <UpdateScript />
      )}
    </section>
  );
}

function UpdateScript() {
  const [copied, setCopied] = useState(false);
  return (
    <div className="notice stack">
      <p>Your sheet needs a small update first. Do this on a laptop, once:</p>
      <ol>
        <li>Copy the new script with the button below.</li>
        <li>Open your Google Sheet, then Extensions → Apps Script.</li>
        <li>Select everything in Code.gs, paste over it and save.</li>
        <li>Deploy → Manage deployments → the pencil → Version: New version → Deploy.</li>
        <li>Come back here and press Sync now.</li>
      </ol>
      <button type="button" onClick={() => void navigator.clipboard.writeText(script).then(() => setCopied(true))}>
        {copied ? 'Copied' : 'Copy the new script'}
      </button>
    </div>
  );
}

export function SettingsView({ ledger, snapshot, store, commit }: { ledger: Ledger; snapshot: Snapshot; store: Store; commit: (changes: Change[]) => boolean }) {
  const { mineName, otherName, bankName, banks } = ledger.settings;
  const [names, setNames] = useState({ mineName, otherName, bankName });
  const [renamed, setRenamed] = useState<Record<string, string>>({});
  const [showLink, setShowLink] = useState(false);
  const [message, setMessage] = useState('');
  const [problem, setProblem] = useState('');

  function saveNames(event: FormEvent) {
    event.preventDefault();
    const parsed = SettingsSchema.safeParse({ ...names, banks: banks.map((bank) => ({ ...bank, name: renamed[bank.id] ?? bank.name })) });
    if (!parsed.success) return setProblem('Both pots and every bank need a name of up to 20 letters.');
    setProblem('');
    if (commit(putSettings(parsed.data))) setMessage('Names saved.');
  }

  function download() {
    const { entries, plans, settings } = ledger;
    const url = URL.createObjectURL(new Blob([writeBackup({ entries, plans, settings })], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `two-pots-${localDate()}.json`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  async function restore(event: ChangeEvent<HTMLInputElement>) {
    const input = event.target;
    const file = input.files?.[0];
    if (!file) return;
    setMessage('');
    setProblem('');
    try {
      if (file.size > MAX_BACKUP_BYTES) throw new BackupError('This file is too big to be a Two Pots backup.');
      const backup = readBackup(await file.text());
      if (backup.settings.banks.length > 0 && !snapshot.demo && snapshot.data.version < 2) {
        throw new BackupError("This backup has other banks in it. Update your sheet's script first, under Other banks.");
      }
      const question = `Replace everything with this backup? It has ${backup.entries.length} entries. You have ${ledger.entries.length} now.`;
      if (window.confirm(question)) {
        const saved = commit([{ op: 'replace', data: { ...backup, settings: settingRows(backup.settings) } }]);
        if (saved) {
          setNames({ mineName: backup.settings.mineName, otherName: backup.settings.otherName, bankName: backup.settings.bankName });
          setMessage('Backup restored.');
        }
      }
    } catch (error) {
      setProblem(error instanceof BackupError ? error.message : "Couldn't read that file.");
    } finally {
      input.value = '';
    }
  }

  function disconnect() {
    const unsent = snapshot.waiting > 0 ? `${snapshot.waiting} change(s) haven't reached the sheet and will be lost. ` : '';
    if (window.confirm(`${unsent}Remove your data from this device? The Google Sheet keeps its copy.`)) store.disconnect();
  }

  return (
    <div className="stack sections">
      {message && <p role="status" className="notice">{message}</p>}
      <Problem>{problem}</Problem>
      <section className="card">
        <h2>Names</h2>
        <form onSubmit={saveNames} className="stack">
          <Field label="First pot">
            {(id) => <input id={id} maxLength={20} value={names.mineName} onChange={(e) => setNames({ ...names, mineName: e.target.value })} />}
          </Field>
          <Field label="Second pot">
            {(id) => <input id={id} maxLength={20} value={names.otherName} onChange={(e) => setNames({ ...names, otherName: e.target.value })} />}
          </Field>
          <Field label="Main bank" hint="The one that holds both pots.">
            {(id) => <input id={id} maxLength={20} value={names.bankName} onChange={(e) => setNames({ ...names, bankName: e.target.value })} />}
          </Field>
          {banks.map((bank, i) => (
            <Field key={bank.id} label={`Other bank ${i + 1}`}>
              {(id) => (
                <input id={id} maxLength={20} value={renamed[bank.id] ?? bank.name} onChange={(e) => setRenamed({ ...renamed, [bank.id]: e.target.value })} />
              )}
            </Field>
          ))}
          <button>Save names</button>
        </form>
      </section>
      <Banks ledger={ledger} ready={snapshot.demo || snapshot.data.version >= 2} commit={commit} />
      {snapshot.connection && (
        <section className="card stack">
          <h2>Phone and laptop</h2>
          {showLink ? <PhoneLink connection={snapshot.connection} /> : <button type="button" onClick={() => setShowLink(true)}>Connect another device</button>}
          <button type="button" className="danger" onClick={disconnect}>
            Disconnect this device
          </button>
        </section>
      )}
      <section className="card stack">
        <h2>Backup</h2>
        <button type="button" onClick={download}>
          Download backup
        </button>
        <Field label="Restore from a file" hint="The file isn't encrypted, so keep it somewhere private.">
          {(id) => <input id={id} type="file" accept=".json,application/json" onChange={(e) => void restore(e)} />}
        </Field>
      </section>
    </div>
  );
}
