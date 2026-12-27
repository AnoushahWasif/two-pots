import type { Statement } from '../domain/statement';
import display from './fonts/bodoni-600.ttf?url';
import regular from './fonts/hanken-400.ttf?url';
import bold from './fonts/hanken-650.ttf?url';
import { drawStatement } from './statement';

async function base64(url: string): Promise<string> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Font: ${response.status}`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}

export async function makePdf(statement: Statement): Promise<File> {
  const [a, b, c] = await Promise.all([regular, bold, display].map(base64));
  return new File([drawStatement(statement, { regular: a!, bold: b!, display: c! })], statement.file, { type: 'application/pdf' });
}
