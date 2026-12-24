export type Connection = { url: string; key: string };

const SHEET_URL = /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/;
const KEY = /^[0-9a-f]{64}$/;

export function checkConnection(url: string, key: string): { connection: Connection } | { error: string } {
  const cleanUrl = url.trim();
  const cleanKey = key.trim();
  if (!SHEET_URL.test(cleanUrl)) {
    return { error: 'The address should start with https://script.google.com/macros/s/ and end with /exec.' };
  }
  if (!KEY.test(cleanKey)) return { error: 'The app key should be 64 letters and numbers. Copy the whole key.' };
  return { connection: { url: cleanUrl, key: cleanKey } };
}

// After the #, so the key isn't sent to the web host when the link is opened.
export function connectLink(connection: Connection, page = window.location.href): string {
  const link = new URL(page);
  link.search = '';
  link.hash = `connect=${encodeURIComponent(connection.url)}&key=${connection.key}`;
  return link.href;
}

export function readConnectLink(hash: string): Connection | null {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const result = checkConnection(params.get('connect') ?? '', params.get('key') ?? '');
  return 'connection' in result ? result.connection : null;
}
