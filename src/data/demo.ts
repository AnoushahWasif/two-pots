import { addMonths, localDate } from '../domain/dates';
import type { Entry } from '../domain/ledger';
import { settingRows } from './changes';

/** Made-up numbers for ?demo. Kept in memory, so it can't touch real data and a reload resets it. */
export function demoStorage(): Storage {
  const now = Date.now();
  const day = (ago: number) => localDate(new Date(now - ago * 86_400_000));
  const entry = (id: number, ago: number, values: Partial<Entry>): Entry => ({
    id: `demo-${id}`,
    kind: 'out',
    mine: 0,
    other: 0,
    date: day(ago),
    note: '',
    category: '',
    planId: null,
    loan: false,
    createdAt: id,
    bank: '',
    toBank: '',
    transfer: 0,
    ...values,
  });
  const saved = {
    version: 2,
    settings: settingRows({ mineName: 'Mine', otherName: "Amma's", bankName: 'BAHL', banks: [{ id: 'meezan', name: 'Meezan' }] }),
    plans: [
      { id: 'plan-fee', pot: 'mine', name: 'Application fee', budget: 25_000_00, done: false, createdAt: 1 },
      { id: 'plan-mehndi', pot: 'other', name: 'Mehndi function', budget: 120_000_00, done: false, createdAt: 2 },
    ],
    entries: [
      entry(1, 20, { kind: 'opening', mine: 67_000_00, other: 240_000_00, note: 'Opening balance' }),
      entry(2, 12, { other: -45_000_00, note: 'Decor advance', category: 'Functions', planId: 'plan-mehndi' }),
      entry(3, 9, { mine: -14_200_00, note: 'University application', category: 'Applications', planId: 'plan-fee' }),
      entry(4, 5, { kind: 'move', mine: 5_000_00, other: -5_000_00, note: 'Until payday', loan: true }),
      entry(5, 2, { other: -18_750_00, note: 'Fabric and lace', category: 'Shopping', planId: 'plan-mehndi' }),
      entry(10, 0, { mine: -3_500_00, note: 'Internet', category: 'Bills', date: `${addMonths(day(0).slice(0, 7), -2)}-01` }),
      entry(11, 0, { mine: -3_500_00, note: 'Internet', category: 'Bills', date: `${addMonths(day(0).slice(0, 7), -1)}-01` }),
      entry(7, 20, { kind: 'opening', mine: 18_000_00, note: 'Opening balance, Meezan', bank: 'meezan' }),
      entry(8, 3, { mine: -1_650_00, note: 'Groceries', category: 'Food', bank: 'meezan' }),
      entry(9, 2, { kind: 'transfer', bank: '', toBank: 'meezan', transfer: 10_000_00 }),
      entry(6, 1, { kind: 'in', mine: 35_000_00, note: 'Freelance payment' }),
    ],
    messages: [
      {
        id: 'demo-message',
        receivedAt: now,
        from: 'Bank',
        status: 'new',
        text: `Your debit card was used for PKR 2,450.00 at Bakery on ${day(0)}. Available balance PKR 244,600.00`,
      },
    ],
  };
  const values = new Map([['two-pots.saved', JSON.stringify(saved)]]);
  return {
    get length() {
      return values.size;
    },
    key: (index) => [...values.keys()][index] ?? null,
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => void values.set(key, value),
    removeItem: (key) => void values.delete(key),
    clear: () => values.clear(),
  };
}
