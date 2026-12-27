import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { DEFAULT_SETTINGS, type Entry } from '../src/domain/ledger';
import { makeStatement } from '../src/domain/statement';
import { drawStatement } from '../src/pdf/statement';
import { makeEntry, opening } from './make';

const font = (name: string) => readFileSync(`src/pdf/fonts/${name}.ttf`).toString('base64');
const fonts = { regular: font('hanken-400'), bold: font('hanken-650'), display: font('bodoni-600') };
const read = (blob: Blob) =>
  new Promise<string>((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.readAsText(blob, 'latin1');
  });
const draw = async (entries: Entry[]) => {
  const text = await read(drawStatement(makeStatement({ settings: DEFAULT_SETTINGS, plans: [], entries }, null, { from: '', to: '' }, '2026-12-27'), fonts));
  return { text, pages: text.match(/\/Type \/Page\b(?!s)/g)?.length };
};

describe('PDF', () => {
  it('fits a short list on one page', async () => {
    const { text, pages } = await draw([opening(100000, 5), makeEntry({ mine: -5, note: 'Tea' })]);
    expect(text.startsWith('%PDF-')).toBe(true);
    expect(pages).toBe(1);
  });
  it('goes on over as many pages as it needs', async () => {
    const { pages } = await draw([opening(100000, 5), ...Array.from({ length: 200 }, (_, i) => makeEntry({ mine: -5, note: `Tea ${i}`, category: 'Food' }))]);
    expect(pages).toBeGreaterThan(8);
    expect(pages).toBeLessThan(12);
  });
  it('is made even when nothing happened, or a name has letters the fonts lack', async () => {
    expect((await draw([])).pages).toBe(1);
    expect((await draw([opening(1, 1), makeEntry({ mine: -5, note: 'درزی 🎂' })])).pages).toBe(1);
  });
});
