import type { Entry } from '../src/domain/ledger';

let count = 0;
export const makeEntry = (values: Partial<Entry> = {}): Entry => ({
  id: `entry-${++count}`,
  kind: 'out',
  mine: 0,
  other: 0,
  date: '2026-12-20',
  note: '',
  category: '',
  planId: null,
  loan: false,
  createdAt: count,
  bank: '',
  toBank: '',
  transfer: 0,
  ...values,
});
export const opening = (mine: number, other: number) => makeEntry({ kind: 'opening', mine, other });
