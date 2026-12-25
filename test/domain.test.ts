import { afterEach, describe, expect, it, vi } from 'vitest';

import { readBackup, writeBackup } from '../src/domain/backup';
import { guessBank, readMessage, readMessages } from '../src/domain/bankMessage';
import { addMonths, formatMonth, localDate, realDate, validDate } from '../src/domain/dates';
import {
  balances,
  bankBalance,
  DEFAULT_SETTINGS,
  EntrySchema,
  filterEntries,
  findDuplicate,
  newBankId,
  overdrawnBy,
  owed,
  planSpent,
  setAside,
  type Entry,
  type Plan,
} from '../src/domain/ledger';
import { parseAmount, rupees } from '../src/domain/money';
import { suggestEntries } from '../src/domain/suggest';
import { monthText, potMonth } from '../src/domain/summary';
import { makeEntry, opening } from './make';

afterEach(() => vi.useRealTimers());

describe('amounts', () => {
  it.each([
    ['15000', 1500000],
    ['15,000.50', 1500050],
    ['1,50,000', 15000000],
    ['Rs. 20.5', 2050],
    ['PKR 7', 700],
    ['0', 0],
  ])('reads %s', (text, paisa) => expect(parseAmount(text)).toBe(paisa));

  it.each(['', '-5', '1.234', '12abc', '1e5', '1,0', ',5', '99999999999999'])('refuses %j', (text) => expect(parseAmount(text)).toBeNull());

  it('shows paisa only when there are some', () => {
    expect(rupees(1500000)).toBe('Rs 15,000');
    expect(rupees(-1500005)).toBe('−Rs 15,000.05');
  });

  it('adds many small amounts without drifting', () => {
    const entries = Array.from({ length: 1000 }, () => makeEntry({ kind: 'in', mine: parseAmount('0.10')! }));
    expect(balances(entries).total).toBe(10000);
  });
});

describe('dates', () => {
  it('uses the local day just after midnight in Pakistan', () => {
    expect(localDate(new Date('2026-12-24T20:30:00Z'))).toBe('2026-12-25');
  });
  it('refuses days that do not exist', () => {
    expect(realDate(2026, 2, 31)).toBeNull();
    expect(validDate('2026-02-30')).toBe(false);
    expect(validDate('2028-02-29')).toBe(true);
  });
});

describe('ledger', () => {
  const plan: Plan = { id: 'fee', pot: 'mine', name: 'Fee', budget: 1000, done: false, createdAt: 1 };

  it('keeps the total the same when money moves', () => {
    const entries = [opening(5000, 7000), makeEntry({ kind: 'move', mine: -2000, other: 2000 })];
    expect(balances(entries)).toEqual({ mine: 3000, other: 9000, total: 12000 });
  });

  it.each([
    ['a move that creates money', { kind: 'move', mine: -100, other: 200 }],
    ['an empty move', { kind: 'move' }],
    ['money out that adds', { kind: 'out', mine: 100 }],
    ['money out from both pots', { kind: 'out', mine: -1, other: -1 }],
    ['money out of nothing', { kind: 'out' }],
    ['negative money in', { kind: 'in', mine: -100 }],
    ['half a paisa', { kind: 'in', mine: 0.5 }],
    ['a borrowed payment', { kind: 'out', mine: -100, loan: true }],
    ['income on a plan', { kind: 'in', mine: 100, planId: 'fee' }],
    ['a bad date', { kind: 'in', mine: 100, date: '2026-13-01' }],
  ] as const)('refuses %s', (_name, values) => expect(EntrySchema.safeParse(makeEntry(values)).success).toBe(false));

  it('tracks a loan until it is paid back, ignoring ordinary moves', () => {
    const borrowed = makeEntry({ kind: 'move', mine: 500, other: -500, loan: true });
    const part = makeEntry({ kind: 'move', mine: -200, other: 200, loan: true });
    const gift = makeEntry({ kind: 'move', mine: -100, other: 100 });
    expect(owed([borrowed, gift])).toEqual({ from: 'mine', amount: 500 });
    expect(owed([borrowed, part])).toEqual({ from: 'mine', amount: 300 });
    expect(owed([borrowed, part, makeEntry({ kind: 'move', mine: -300, other: 300, loan: true })])).toBeNull();
  });

  it('sets aside what a plan has left, and nothing when it is overspent or done', () => {
    const spend = (mine: number) => [makeEntry({ mine, planId: 'fee' })];
    expect(planSpent(plan, spend(-400))).toBe(400);
    expect(setAside('mine', { plans: [plan], entries: spend(-400) })).toBe(600);
    expect(setAside('mine', { plans: [plan], entries: spend(-1500) })).toBe(0);
    expect(setAside('mine', { plans: [{ ...plan, done: true }], entries: [] })).toBe(0);
    expect(setAside('other', { plans: [plan], entries: [] })).toBe(0);
  });

  it('warns only about pots this change pushes below zero', () => {
    const spend = makeEntry({ mine: -900 });
    const entries = [opening(1000, -5), spend];
    expect(overdrawnBy(entries, [makeEntry({ mine: -101 })])).toEqual([{ pot: 'mine', bank: '', balance: -1 }]);
    expect(overdrawnBy(entries, [makeEntry({ mine: -100 })])).toEqual([]);
    expect(overdrawnBy(entries, [{ ...spend, mine: -1000 }])).toEqual([]);
  });

  it('finds a payment that is already saved', () => {
    const entries = [makeEntry({ mine: -500, date: '2026-12-20', bank: '' })];
    expect(findDuplicate(entries, { kind: 'out', amount: 500, date: '2026-12-20', bank: '' })).toBe(entries[0]);
    expect(findDuplicate(entries, { kind: 'in', amount: 500, date: '2026-12-20', bank: '' })).toBeNull();
    expect(findDuplicate(entries, { kind: 'out', amount: 500, date: '2026-12-21', bank: '' })).toBeNull();
  });

  it('filters history, newest first', () => {
    const old = makeEntry({ mine: -1, note: 'Tailor', date: '2026-12-01' });
    const recent = makeEntry({ other: -1, note: 'Tailor again', date: '2026-12-05' });
    expect(filterEntries([old, recent], { text: 'TAILOR', pot: null, category: null })).toEqual([recent, old]);
    expect(filterEntries([old, recent], { text: '', pot: 'mine', category: null })).toEqual([old]);
  });
});

describe('suggestions', () => {
  const taxi = (date: string, mine: number) => makeEntry({ mine, note: 'Taxi', category: 'Travel', date });
  it('puts the most used first, with the latest amount', () => {
    const entries = [taxi('2026-12-05', -700), taxi('2026-12-01', -500), makeEntry({ other: -900, note: 'Flowers', date: '2026-12-09' })];
    expect(suggestEntries(entries, 'out', '')).toMatchObject([
      { note: 'Taxi', pot: 'mine', category: 'Travel', amount: 700, times: 2 },
      { note: 'Flowers', pot: 'other', amount: 900, times: 1 },
    ]);
  });
  it('treats different capitals as one, and each pot separately', () => {
    const entries = [taxi('2026-12-01', -500), makeEntry({ mine: -1, note: 'taxi ' }), makeEntry({ other: -1, note: 'Taxi' })];
    expect(suggestEntries(entries, 'out', 'TAX').map((item) => [item.pot, item.times])).toEqual([['mine', 2], ['other', 1]]);
  });
  it('leaves out other kinds, split entries and entries without a name', () => {
    const entries = [makeEntry({ kind: 'in', mine: 5, note: 'Pay' }), makeEntry({ kind: 'in', mine: 5, other: 5, note: 'Split' }), makeEntry({ mine: -5 })];
    expect(suggestEntries(entries, 'out', '')).toEqual([]);
    expect(suggestEntries(entries, 'in', '').map((item) => item.note)).toEqual(['Pay']);
  });
});

describe('monthly summary', () => {
  const entries = [
    makeEntry({ kind: 'opening', mine: 10000, other: 50000, date: '2026-11-10' }),
    makeEntry({ other: -5000, category: 'Food', date: '2026-11-30' }),
    makeEntry({ kind: 'in', mine: 2000, other: 3000, date: '2026-12-01' }),
    makeEntry({ other: -1000, category: 'Food', date: '2026-12-02' }),
    makeEntry({ other: -4000, category: 'Functions', date: '2026-12-31' }),
    makeEntry({ other: -500, date: '2026-12-03' }),
    makeEntry({ kind: 'move', mine: 700, other: -700, date: '2026-12-04' }),
    makeEntry({ other: -9999, date: '2027-01-01' }),
  ];
  it('explains how the pot got from start to end', () => {
    expect(potMonth(entries, 'other', '2026-12')).toEqual({
      start: 45000, opening: 0, in: 3000, out: 5500, moved: -700, end: 41800,
      categories: [{ name: 'Functions', amount: 4000 }, { name: 'Food', amount: 1000 }, { name: 'No category', amount: 500 }],
    });
  });
  it('starts each month where the last one ended, and agrees with the balance', () => {
    for (const pot of ['mine', 'other'] as const) {
      expect(potMonth(entries, pot, '2026-12').start).toBe(potMonth(entries, pot, '2026-11').end);
      expect(potMonth(entries, pot, '2027-01').end).toBe(balances(entries)[pot]);
    }
  });
  it('shares one pot without the other one\'s amounts', () => {
    expect(monthText('Mine', '2026-12', potMonth(entries, 'mine', '2026-12'))).toBe(
      'Mine, December 2026\nStart of month: Rs 100\nCame in: Rs 20\nSpent: Rs 0\nMoved from the other pot: Rs 7\nLeft: Rs 127',
    );
  });
  it('steps across years', () => {
    expect(addMonths('2026-12', 1)).toBe('2027-01');
    expect(addMonths('2027-01', -1)).toBe('2026-12');
    expect(formatMonth('2027-01')).toBe('January 2027');
  });
});

describe('bank messages', () => {
  const today = '2026-12-25';
  // The bank's real wording for money in, with the details changed. The other messages here are made up.
  it('reads everything in a transfer from someone', () => {
    const text = 'Dear Customer, your BAHL A/C **0000 has been credited with Rs.67.00 via Fund Transfer from AHMED UL EXAMPLE, BAHL on 25/12/2026 02:59:22.';
    expect(readMessage(text, today)).toMatchObject({ direction: 'in', amount: 6700, date: '2026-12-25', party: 'Ahmed Ul Example', skip: null, otherAmounts: false });
  });
  it.each([
    ['PKR 500 debited from your account to SARA EXAMPLE on 24/12/2026', 'Sara Example'],
    ['Your card was used for PKR 500 at KFC GULBERG on 24-12-2026 at 14:20', 'KFC Gulberg'],
    ['PKR 500 sent to your A/C 1234 to Bilal Tailors via app', 'Bilal Tailors'],
    ['PKR 500 debited at 14:20', ''],
    ['PKR 500 withdrawn from ATM at LAHORE', 'Cash withdrawal'],
  ])('finds who was paid in: %s', (text, party) => expect(readMessage(text, today).party).toBe(party));
  it('reads a card payment and its balance', () => {
    const read = readMessage('Your debit card was used for PKR 2,450.00 at SHOP on 24-Dec-2026. Available balance PKR 10,000.50', today);
    expect(read).toMatchObject({ direction: 'out', amount: 245000, date: '2026-12-24', balance: 1000050, skip: null, otherAmounts: false });
  });
  it('reads money coming in with a day-first date', () => {
    expect(readMessage('Rs.5000 credited to your A/C 1234 on 03/12/26', today)).toMatchObject({ direction: 'in', amount: 500000, date: '2026-12-03' });
  });
  it('does not guess when a message says both', () => {
    expect(readMessage('PKR 500 debited from your account and credited to ALI', today).direction).toBeNull();
  });
  it('leaves a foreign amount, a future date or an impossible date empty', () => {
    expect(readMessage('Card used for USD 75.00 on 31-02-2026', today)).toMatchObject({ amount: null, date: null, direction: 'out' });
    expect(readMessage('PKR 5 debited 26-12-2026', today).date).toBeNull();
  });
  it('points out a second amount such as a fee', () => {
    expect(readMessage('PKR 500 debited. Fee PKR 10', today)).toMatchObject({ amount: 50000, otherAmounts: true });
  });
  it.each([
    'Your OTP for PKR 500 purchase is 123456',
    'Transaction of PKR 500 declined',
    'Eid Mubarak from your bank',
  ])('flags %s', (text) => expect(readMessage(text, today).skip).not.toBeNull());
  it('keeps a real payment that also warns about OTPs', () => {
    expect(readMessage('PKR 500 debited. Never share your OTP.', today).skip).toBeNull();
  });
  it('splits messages on empty lines', () => {
    expect(readMessages('PKR 1 debited\r\n\r\nPKR 2 credited\nline two\n\n\n', today).map((m) => m.amount)).toEqual([100, 200]);
  });
  it('reads a transfer out and a card payment', () => {
    expect(readMessage('Your Bank AL Habib A/C 0000 has been debited with Rs. 4,000 on 10/12/2026 for IBFT to Sara Example. Balance Rs. 21,300', today)).toMatchObject({ direction: 'out', amount: 400000, date: '2026-12-10', party: 'Sara Example', balance: 2130000, category: '' });
    expect(readMessage('PKR 1,250 spent on your Debit Card 0000 at CITY BAKERY on 11/12/26', today)).toMatchObject({ direction: 'out', amount: 125000, date: '2026-12-11', party: 'City Bakery' });
  });
  it("names the bank's own charge, but not a fee paid to someone", () => {
    expect(readMessage('Your A/C 0000 has been debited with Rs. 175 on 01/12/2026 for SMS Alert Charges. Balance Rs. 21,300', today)).toMatchObject({ party: 'SMS Alert Charges', category: 'Bank charges', amount: 17500 });
    expect(readMessage('Rs. 9,000 debited for school fee to CITY SCHOOL on 01/12/2026', today)).toMatchObject({ party: 'City School', category: '' });
    expect(readMessage('Rs. 500 credited to your account as refund of card fee', today)).toMatchObject({ direction: 'in', category: '' });
  });
});

describe('other banks', () => {
  const settings = { ...DEFAULT_SETTINGS, banks: [{ id: 'meezan', name: 'Meezan' }, { id: 'jazzcash', name: 'JazzCash' }] };
  const start = [opening(1000, 5000), makeEntry({ kind: 'opening', mine: 300, bank: 'meezan' })];
  const transfer = (values: Partial<Entry> = {}) => makeEntry({ kind: 'transfer', bank: '', toBank: 'meezan', transfer: 400, ...values });

  it('moves money between banks without changing the pots or the month', () => {
    const entries = [...start, transfer()];
    expect(balances(entries)).toEqual(balances(start));
    expect([bankBalance(entries, ''), bankBalance(entries, 'meezan')]).toEqual([5600, 700]);
    expect(bankBalance(entries, '') + bankBalance(entries, 'meezan')).toBe(balances(entries).total);
  });

  it("warns when a transfer would use the second pot's money", () => {
    expect(overdrawnBy(start, [transfer({ transfer: 1000 })])).toEqual([]);
    expect(overdrawnBy(start, [transfer({ transfer: 1001 })])).toEqual([{ pot: 'mine', bank: '', balance: -1 }]);
    expect(overdrawnBy(start, [makeEntry({ mine: -301, bank: 'meezan' })])).toEqual([{ pot: 'mine', bank: 'meezan', balance: -1 }]);
  });

  it.each([
    ['the second pot in another bank', { other: -5, bank: 'meezan' }],
    ['a pot move in another bank', { kind: 'move', mine: 5, other: -5, bank: 'meezan' }],
    ['a transfer to the same bank', { kind: 'transfer', transfer: 5 }],
    ['a transfer of nothing', { kind: 'transfer', toBank: 'meezan' }],
    ['a transfer that changes a pot', { kind: 'transfer', toBank: 'meezan', transfer: 5, mine: 5 }],
    ['a negative transfer', { kind: 'transfer', toBank: 'meezan', transfer: -5 }],
    ['spending that also goes to a bank', { mine: -5, toBank: 'meezan' }],
  ] as [string, Partial<Entry>][])('refuses %s', (_name, values) => expect(EntrySchema.safeParse(makeEntry(values)).success).toBe(false));

  it('knows either message about a saved transfer, and keeps banks apart', () => {
    const entries = [transfer(), makeEntry({ mine: -50, bank: 'meezan' })];
    const find = (kind: 'in' | 'out', amount: number, bank: string) => findDuplicate(entries, { kind, amount, date: '2026-12-20', bank });
    expect([find('out', 400, ''), find('in', 400, 'meezan'), find('out', 50, 'meezan')]).toEqual([entries[0], entries[0], entries[1]]);
    expect([find('in', 400, ''), find('out', 400, 'meezan'), find('out', 50, '')]).toEqual([null, null, null]);
  });

  it.each([
    ['PKR 500 sent from your Meezan Bank account to Sara Example at Bank AL Habib', 'meezan'],
    ['Dear customer, BAHL a/c 0000 sent PKR 500 to MEEZAN', ''],
    ['JazzCash: you received Rs 500', 'jazzcash'],
    ['Your card was used for PKR 500', ''],
    ['PKR 500 paid at MeezanMart', ''],
  ])('guesses the bank of "%s"', (text, bank) => expect(guessBank(text, settings)).toBe(bank));

  it('gives every bank its own id, whatever it is called', () => {
    expect(newBankId('Meezan Bank', [])).toBe('meezan-bank');
    expect(newBankId('Meezan!', settings.banks)).toBe('meezan-2');
    expect(newBankId('میزان', [])).toBe('bank');
  });

  it('suggests what was paid from each bank separately', () => {
    const found = suggestEntries([makeEntry({ mine: -5, note: 'Tea' }), makeEntry({ mine: -9, note: 'Tea', bank: 'meezan' })], 'out', '');
    expect(found.map((item) => [item.bank, item.amount]).sort()).toEqual([['', 5], ['meezan', 9]]);
  });

  it('restores a backup made before there were banks, and one with them', () => {
    const old = JSON.parse(writeBackup({ settings: DEFAULT_SETTINGS, plans: [], entries: [start[0]!] }));
    const added = ['bank', 'toBank', 'transfer'];
    old.entries = old.entries.map((entry: Entry) => Object.fromEntries(Object.entries(entry).filter(([field]) => !added.includes(field))));
    old.settings = { mineName: 'Mine', otherName: "Amma's" };
    expect(readBackup(JSON.stringify(old))).toEqual({ settings: DEFAULT_SETTINGS, plans: [], entries: [start[0]] });
    const now = { settings, plans: [], entries: [...start, transfer()] };
    expect(readBackup(writeBackup(now))).toEqual(now);
  });
});

describe('backup', () => {
  const plan: Plan = { id: 'fee', pot: 'mine', name: 'Fee', budget: 1000, done: false, createdAt: 1 };
  const ledger = { settings: DEFAULT_SETTINGS, plans: [plan], entries: [opening(1000, 0), makeEntry({ mine: -5, planId: 'fee' })] };
  const altered = (change: (data: ReturnType<typeof JSON.parse>) => void) => {
    const data = JSON.parse(writeBackup(ledger));
    change(data);
    return JSON.stringify(data);
  };
  it('gives back what it saved', () => expect(readBackup(writeBackup(ledger))).toEqual(ledger));
  it.each([
    ['not JSON', 'hello'],
    ['another file', '{}'],
    ['a changed amount', altered((data) => (data.entries[1].mine = 5))],
    ['a repeated entry', altered((data) => data.entries.push(data.entries[0]))],
    ['a missing plan', altered((data) => (data.plans = []))],
    ['a bank that is not in it', altered((data) => (data.entries[1].bank = 'meezan'))],
    ['a plan on the wrong pot', altered((data) => (data.plans[0].pot = 'other'))],
  ])('refuses %s', (_name, text) => expect(() => readBackup(text)).toThrow());
});
