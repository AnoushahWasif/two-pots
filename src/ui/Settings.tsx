import qrcode from 'qrcode-generator';
import { useState, type ChangeEvent, type FormEvent } from 'react';

import { putSettings, settingRows, type Change } from '../data/changes';
import { checkConnection, connectLink, type Connection } from '../data/connection';
import type { Snapshot, Store } from '../data/store';
import { BackupError, MAX_BACKUP_BYTES, readBackup, writeBackup } from '../domain/backup';
import { localDate } from '../domain/dates';
import { SettingsSchema, type Ledger } from '../domain/ledger';
import { Field, Problem } from './parts';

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

export function SettingsView({ ledger, snapshot, store, commit }: { ledger: Ledger; snapshot: Snapshot; store: Store; commit: (changes: Change[]) => boolean }) {
  const [names, setNames] = useState(ledger.settings);
  const [showLink, setShowLink] = useState(false);
  const [message, setMessage] = useState('');
  const [problem, setProblem] = useState('');

  function saveNames(event: FormEvent) {
    event.preventDefault();
    const parsed = SettingsSchema.safeParse(names);
    if (!parsed.success) return setProblem('Both pots need a name of up to 20 letters.');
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
      const question = `Replace everything with this backup? It has ${backup.entries.length} entries. You have ${ledger.entries.length} now.`;
      if (window.confirm(question)) {
        const saved = commit([{ op: 'replace', data: { ...backup, settings: settingRows(backup.settings) } }]);
        if (saved) {
          setNames(backup.settings);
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
        <h2>Pot names</h2>
        <form onSubmit={saveNames} className="stack">
          <Field label="First pot">
            {(id) => <input id={id} maxLength={20} value={names.mineName} onChange={(e) => setNames({ ...names, mineName: e.target.value })} />}
          </Field>
          <Field label="Second pot">
            {(id) => <input id={id} maxLength={20} value={names.otherName} onChange={(e) => setNames({ ...names, otherName: e.target.value })} />}
          </Field>
          <button>Save names</button>
        </form>
      </section>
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
