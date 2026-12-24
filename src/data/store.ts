import { applyChanges, EMPTY, readServerData, type AppData, type Batch, type Change } from './changes';
import type { Connection } from './connection';

const CONNECTION = 'two-pots.connection';
const SAVED = 'two-pots.saved';
const WAITING = 'two-pots.waiting.';
const TIMEOUT_MS = 30_000;

export type SyncStatus = 'idle' | 'syncing' | 'offline' | 'blocked' | 'wrong-key' | 'failed';
export type Snapshot = {
  data: AppData;
  connection: Connection | null;
  status: SyncStatus;
  /** Changes made here that the sheet doesn't have yet. */
  waiting: number;
  /** True once this device has had the sheet's data at least once. */
  loaded: boolean;
  demo: boolean;
};

type Fetch = typeof fetch;

/**
 * Keeps the last copy of the sheet plus a queue of unsent changes, both in localStorage.
 * Each queued batch has its own key, so two open tabs can't overwrite each other's queue.
 */
export class Store {
  private listeners = new Set<() => void>();
  private snapshot: Snapshot;
  private again = false;
  private running = false;

  constructor(
    private storage: Storage,
    private request: Fetch = (...args) => fetch(...args),
    private demo = false,
  ) {
    this.snapshot = this.build('idle');
  }

  getSnapshot = () => this.snapshot;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** Re-reads localStorage, for when another tab changed it. */
  refresh = () => this.update(this.snapshot.status);

  private update(status: SyncStatus) {
    this.snapshot = this.build(status);
    this.listeners.forEach((listener) => listener());
  }

  private waitingKeys(): string[] {
    return Array.from({ length: this.storage.length }, (_, i) => this.storage.key(i))
      .filter((key): key is string => key?.startsWith(WAITING) ?? false)
      .sort();
  }

  private read<T>(key: string): T | null {
    const text = this.storage.getItem(key);
    if (text === null) return null;
    try {
      return JSON.parse(text) as T;
    } catch {
      return null;
    }
  }

  private batches(keys = this.waitingKeys()): Batch[] {
    return keys.map((key) => this.read<Batch>(key)).filter((batch): batch is Batch => batch !== null);
  }

  private build(status: SyncStatus): Snapshot {
    const saved = this.read<unknown>(SAVED);
    const batches = this.batches();
    return {
      data: applyChanges(saved ? readServerData(saved) : EMPTY, batches.flatMap((batch) => batch.changes)),
      connection: this.read<Connection>(CONNECTION),
      status,
      waiting: batches.length,
      loaded: saved !== null,
      demo: this.demo,
    };
  }

  connect(connection: Connection) {
    const old = this.read<Connection>(CONNECTION);
    // The same sheet with a new key keeps unsent changes. A different sheet must not receive them.
    // Without an old sheet, what's waiting came from the Android app before setup, and belongs here.
    if (old && old.url !== connection.url) this.forget();
    this.storage.setItem(CONNECTION, JSON.stringify(connection));
    this.update('idle');
    return this.sync();
  }

  /** Removes this device's copy. The sheet isn't touched. */
  disconnect() {
    this.forget();
    this.update('idle');
  }

  private forget() {
    [...this.waitingKeys(), SAVED, CONNECTION].forEach((key) => this.storage.removeItem(key));
  }

  /** Shows the change at once and sends it when there's a connection. Throws if the device can't save it. */
  commit(changes: Change[]) {
    const id = crypto.randomUUID();
    const last = this.waitingKeys().at(-1);
    // Keys sort in the order they were made, even if the clock steps back between two changes.
    const lastTime = last ? Number(last.slice(WAITING.length).split('.')[0]) : 0;
    const order = String(Math.max(Date.now(), lastTime + 1)).padStart(15, '0');
    this.storage.setItem(`${WAITING}${order}.${id}`, JSON.stringify({ id, changes } satisfies Batch));
    this.update(this.snapshot.status);
    void this.sync();
  }

  async sync(): Promise<void> {
    if (this.demo) return;
    if (this.running) {
      this.again = true;
      return;
    }
    this.running = true;
    try {
      do {
        this.again = false;
        await this.oneTabAtATime(() => this.syncOnce());
      } while (this.again);
    } finally {
      this.running = false;
    }
  }

  private async oneTabAtATime(task: () => Promise<void>): Promise<void> {
    const locks = globalThis.navigator?.locks;
    await (locks ? locks.request('two-pots-sync', task) : task());
  }

  private async syncOnce() {
    const connection = this.read<Connection>(CONNECTION);
    if (!connection) return;
    this.update('syncing');
    const keys = this.waitingKeys();
    let reply: { ok?: boolean; error?: string; data?: unknown };
    try {
      const response = await this.request(connection.url, {
        method: 'POST',
        // text/plain, because Apps Script can't answer the check browsers send before a JSON request.
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        body: JSON.stringify({ key: connection.key, batches: this.batches(keys) }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      const text = await response.text();
      try {
        reply = JSON.parse(text) as typeof reply;
      } catch {
        // Google answers with a web page when the script isn't deployed for "Anyone".
        return this.update('failed');
      }
    } catch {
      // Online but no answer: usually Google sent the request to its sign-in page, which the browser blocks.
      return this.update(globalThis.navigator?.onLine === false ? 'offline' : 'blocked');
    }
    // Disconnected, or moved to another sheet, while waiting: this answer is for the old one.
    if (this.read<Connection>(CONNECTION)?.url !== connection.url) return this.update('idle');
    if (!reply.ok || !reply.data) return this.update(reply.error === 'key' ? 'wrong-key' : 'failed');

    this.storage.setItem(SAVED, JSON.stringify(reply.data));
    keys.forEach((key) => this.storage.removeItem(key));
    this.update('idle');
  }
}
