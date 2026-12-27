import { afterEach, describe, expect, it, vi } from 'vitest';

import { readBackup, writeBackup } from '../src/domain/backup';
import { guessBank, readMessage, readMessages, splitMessages } from '../src/domain/bankMessage';
import { addDays, addMonths, formatMonth, localDate, periodDays, realDate, validDate } from '../src/domain/dates';
import {
  balances,
  bankBalance,
  DEFAULT_SETTINGS,
  EntrySchema,
  filterEntries,
  findDuplicate,
  inAndOut,
  listText,
  newBankId,
  NO_CATEGORY,
  NO_FILTER,
  overdrawnBy,
  owed,
  planSpent,
  setAside,
  type Entry,
  type Plan,
} from '../src/domain/ledger';
import { settleOpenings, withEarlyOpenings } from '../src/domain/opening';
import { guessCategory } from '../src/domain/category';
import { makeStatement } from '../src/domain/statement';
import { triage } from '../src/domain/triage';
import { parseAmount, rupees } from '../src/domain/money';
import { suggestEntries } from '../src/domain/suggest';
import { dueAgain } from '../src/domain/due';
import { comparedToLastMonth, potMonth, potPeriod, summaryText } from '../src/domain/summary';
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
    expect(filterEntries([old, recent], { ...NO_FILTER, text: 'TAILOR' })).toEqual([recent, old]);
    expect(filterEntries([old, recent], { ...NO_FILTER, pot: 'mine' })).toEqual([old]);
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
  it('adds up for any two days, both included, or with one left open', () => {
    const days = [
      makeEntry({ mine: 1000, kind: 'in', date: '2026-11-30' }),
      makeEntry({ mine: 200, kind: 'in', date: '2026-12-01' }),
      makeEntry({ mine: -50, category: 'Food', date: '2027-01-10' }),
      makeEntry({ mine: -7, date: '2027-01-11' }),
    ];
    const sum = (from: string, to: string) => potPeriod(days, 'mine', { from, to });
    expect(sum('2026-12-01', '2027-01-10')).toMatchObject({ start: 1000, in: 200, out: 50, end: 1150, categories: [{ name: 'Food', amount: 50 }] });
    expect(sum('', '2026-12-01')).toMatchObject({ start: 0, in: 1200, end: 1200 });
    expect(sum('2027-01-10', '')).toMatchObject({ start: 1200, out: 57, end: 1143 });
  });
  it('shares one pot without the other one\'s amounts', () => {
    expect(summaryText('Mine', 'December 2026', potMonth(entries, 'mine', '2026-12'))).toBe(
      'Mine, December 2026\nAt the start: Rs 100\nCame in: Rs 20\nSpent: Rs 0\nMoved from the other pot: Rs 7\nLeft: Rs 127',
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

describe('many copied messages', () => {
  const today = '2026-12-27';
  const a = 'Dear Customer, your BAHL A/C **0000 has been credited with Rs.67.00 via Fund Transfer from SARA EXAMPLE, BAHL on 20/12/2026 02:59:22.';
  const b = 'Dear Customer, your BAHL A/C **0000 has been debited with Rs.500.00 on 21/12/2026 for SMS Alert Charges.';
  const plain = 'PKR 500 debited from your account';
  it.each([
    ['one per line', `${a}\n${b}`],
    ['an empty line between', `${a}\n\n${b}`],
    ['one after another on a line', `${a} ${b}`],
    ['a WhatsApp chat', `[20/12, 3:00 pm] Amma: ${a}\n[21/12, 4:00\u202fpm] Amma: ${b}`],
    ['an older WhatsApp chat', `20/12/2026, 15:00 - Amma: ${a}\n21/12/2026, 16:00 - Amma: ${b}`],
    ['a name and time above each', `BAHL\n20 Dec 2026 3:00 pm\n${a}\nBAHL\n21 Dec 2026 4:00 pm\n${b}`],
    ['a chatty message between', `${a}\n\nEid Mubarak from your bank\n\n${b}`],
  ])('splits %s', (_name, text) => {
    expect(readMessages(text, today).map((m) => [m.direction, m.amount, m.date, m.party])).toEqual([
      ['in', 6700, '2026-12-20', 'Sara Example'],
      ['out', 50000, '2026-12-21', 'SMS Alert Charges'],
    ]);
  });
  it('takes the day from above, below or the chat when the message has none', () => {
    const days = (text: string) => splitMessages(text, today).map((m) => m.day);
    expect(days(`20 Dec 2026\n${plain}\n22 Dec 2026, 4:15 pm\n${plain}`)).toEqual(['2026-12-20', '2026-12-22']);
    expect(days(`${plain}\n20/12/2026 15:00\n${plain}\n22/12/2026 15:00`)).toEqual(['2026-12-20', '2026-12-22']);
    expect(days(`[28/12, 3:00 pm] Amma: ${plain}\n[20/12, 3:00 pm] Amma: ${plain}`)).toEqual(['2025-12-28', '2026-12-20']);
    expect(days(plain)).toEqual([null]);
  });
  it('keeps one message with several lines together', () => {
    const text = 'Transaction alert\nPKR 500 debited from A/C 0000\nTo: SARA EXAMPLE\n20/12/2026 02:59\n\nBalance PKR 9,500';
    const [message, ...rest] = splitMessages(text, today);
    expect(rest).toEqual([]);
    expect(message!.day).toBe('2026-12-20');
    expect(readMessage(message!.text, today)).toMatchObject({ amount: 50000, balance: 950000, otherAmounts: false });
  });
  it('does not mix a declined payment or a foreign one into its neighbour', () => {
    expect(readMessages(`${plain}\nTransaction of PKR 90 declined\nCard used for USD 75.00\n${plain}`, today).map((m) => [m.amount, m.skip !== null])).toEqual([
      [50000, false],
      [9000, true],
      [null, false],
      [50000, false],
    ]);
  });
  it('is quick with a very long paste', () => {
    const start = performance.now();
    expect(splitMessages(Array(2000).fill(a).join('\n'), today)).toHaveLength(2000);
    splitMessages('1/1/1 '.repeat(20000), today);
    expect(performance.now() - start).toBeLessThan(3000);
  });
});

describe('payments from before the opening balance', () => {
  const start = makeEntry({ kind: 'opening', mine: 1000, other: 5000, date: '2026-12-25' });
  const save = (entries: Entry[], next: Entry, sameDay = false) => {
    const rows = [next, ...settleOpenings(entries, next.id, next, sameDay)];
    return [...entries.filter((one) => !rows.some((row) => row.id === one.id)), ...rows];
  };
  const old = makeEntry({ mine: -300, date: '2026-11-10' });

  it("keeps today's balance when old payments are added, changed and deleted", () => {
    let entries = save([start], old);
    entries = save(entries, makeEntry({ kind: 'in', mine: 0, other: 700, date: '2026-12-01' }));
    entries = save(entries, makeEntry({ kind: 'move', mine: 50, other: -50, date: '2026-12-02' }));
    expect(balances(entries)).toEqual(balances([start]));
    entries = save(entries, { ...old, mine: -400 });
    expect(balances(entries)).toEqual(balances([start]));
    const after = settleOpenings(entries, old.id, null);
    expect(balances([...entries.filter((one) => one.id !== old.id && one.id !== after[0]!.id), ...after])).toEqual(balances([start]));
  });
  it('counts a payment again when its day is moved past the opening', () => {
    const entries = save(save([start], old), { ...old, date: '2026-12-26' });
    expect(balances(entries).mine).toBe(700);
    expect(entries.find((one) => one.id === start.id)).toEqual(start);
  });
  it('leaves the opening day to the person', () => {
    const same = makeEntry({ mine: -300, date: '2026-12-25' });
    expect(balances(save([start], same)).mine).toBe(700);
    expect(balances(save([start], same, true)).mine).toBe(1000);
  });
  it('corrects each bank after an old transfer', () => {
    const meezan = makeEntry({ kind: 'opening', mine: 200, date: '2026-12-25', bank: 'meezan' });
    const entries = save([start, meezan], makeEntry({ kind: 'transfer', toBank: 'meezan', transfer: 400, date: '2026-12-01' }));
    expect([bankBalance(entries, ''), bankBalance(entries, 'meezan')]).toEqual([6000, 200]);
    // Less than nothing before the transfer arrived is allowed: an even older deposit may not be entered yet.
    expect(entries.every((entry) => EntrySchema.safeParse(entry).success)).toBe(true);
    expect(entries.find((one) => one.id === meezan.id)!.mine).toBe(-200);
  });
  it('shows months that add up, starting from the first old payment', () => {
    const shown = withEarlyOpenings(save([start], old));
    expect(potMonth(shown, 'mine', '2026-11')).toMatchObject({ opening: 1300, out: 300, end: 1000 });
    expect(potMonth(shown, 'mine', '2026-12')).toMatchObject({ start: 1000, end: 1000 });
  });
});

describe('sorting pasted messages', () => {
  const ledger = { settings: { ...DEFAULT_SETTINGS, banks: [{ id: 'meezan', name: 'Meezan' }] }, plans: [], entries: [opening(1000000, 0), makeEntry({ mine: -50000, note: 'Shoes' })] };
  const message = (text: string, id: string) => ({ id, receivedAt: Date.now(), from: 'Pasted', status: 'new' as const, text });
  const sort = (...texts: string[]) => {
    vi.useFakeTimers({ now: new Date('2026-12-27T12:00:00+05:00') });
    return triage(ledger, texts.map((text, i) => message(text, `m${i}`)));
  };
  it('throws away one message for each saved payment, not every equal one', () => {
    const paid = 'PKR 500 debited on 20/12/2026';
    const { ready, useless } = sort(paid, paid, paid);
    expect([useless.map((m) => m.id), ready]).toEqual([['m0'], []]);
  });
  it('is ready only when nothing has to be checked', () => {
    const { ready, useless } = sort(
      'PKR 90 spent at KFC GULBERG on 21/12/2026',
      'Meezan: PKR 80 credited from SARA EXAMPLE on 21/12/2026',
      'PKR 70 debited',
      'PKR 60 debited on 21/12/2026. Fee PKR 5',
      'PKR 50 debited and credited on 21/12/2026',
      'Transaction of PKR 40 declined',
    );
    expect(ready.map((item) => [item.message.id, item.category, item.bank])).toEqual([['m0', 'Food', ''], ['m1', '', 'meezan']]);
    expect(useless.map((m) => m.id)).toEqual(['m5']);
    expect(ready[0]!.entry('other')).toMatchObject({ kind: 'out', mine: 0, other: -9000, note: 'KFC Gulberg', date: '2026-12-21' });
  });
  it('leaves payments from the opening day to the person', () => {
    ledger.entries[0]!.date = '2026-12-21';
    expect(sort('PKR 90 debited on 21/12/2026').ready).toEqual([]);
    ledger.entries[0]!.date = '2026-12-20';
  });
});

describe('categories', () => {
  it.each([
    ['KFC Gulberg', 'Food'],
    ['CAREEM RIDES', 'Travel'],
    ['Shell Station', 'Travel'],
    ['Michelle', ''],
    ['Sara Example', ''],
  ])('guesses %s', (name, category) => expect(guessCategory([], name)).toBe(category));
  it('prefers what was chosen last time', () => {
    const entries = [makeEntry({ mine: -1, note: 'KFC Gulberg', category: 'Functions', date: '2026-12-02' }), makeEntry({ mine: -1, note: 'KFC Gulberg', category: 'Food', date: '2026-12-01' })];
    expect(guessCategory(entries, 'kfc gulberg')).toBe('Functions');
  });
});

describe('money between two dates', () => {
  const entries = [
    opening(100000, 100000),
    makeEntry({ mine: -500, note: 'Tea', date: '2026-12-01' }),
    makeEntry({ kind: 'in', mine: 300, other: 700, note: 'Gift', date: '2026-12-10' }),
    makeEntry({ other: -200, category: 'Food', date: '2026-12-31' }),
    makeEntry({ kind: 'move', mine: 50, other: -50, date: '2026-12-10' }),
    makeEntry({ kind: 'transfer', toBank: 'meezan', transfer: 40, date: '2026-12-10' }),
    makeEntry({ mine: -9, bank: 'meezan', date: '2027-01-01' }),
  ];
  const pick = (values: Partial<typeof NO_FILTER>) => filterEntries(entries, { ...NO_FILTER, ...values });

  it('includes both days, in either order, and works with one of them', () => {
    const days = { from: '2026-12-01', to: '2026-12-31' };
    expect(inAndOut(pick(days), null)).toEqual({ in: 1000, out: 700 });
    expect(pick({ from: days.to, to: days.from })).toEqual(pick(days));
    expect(pick({ from: '2026-12-31' })).toHaveLength(2);
    expect(pick({ to: '2026-12-01' })).toHaveLength(1);
  });
  it('counts one pot, type or bank', () => {
    expect(inAndOut(pick({ pot: 'other' }), 'other')).toEqual({ in: 700, out: 200 });
    expect(pick({ kind: 'in' })).toHaveLength(1);
    expect(pick({ bank: 'meezan' }).map((entry) => entry.kind)).toEqual(['out', 'transfer']);
    expect(pick({ bank: '' })).toHaveLength(6);
  });
  it("shares one pot without the other one's amounts", () => {
    expect(listText("Amma's", pick({ pot: 'other' }), 'other')).toBe("Amma's\nCame in: Rs 7\nWent out: Rs 2\n\n31 Dec 2026: Food, −Rs 2\n10 Dec 2026: Gift, +Rs 7");
  });
  it('knows the days of each period, across months and leap years', () => {
    expect(periodDays('week', '2027-01-03')).toEqual({ from: '2026-12-28', to: '2027-01-03' });
    expect(periodDays('month', '2027-01-03')).toEqual({ from: '2027-01-01', to: '2027-01-03' });
    expect(periodDays('lastMonth', '2028-03-31')).toEqual({ from: '2028-02-01', to: '2028-02-29' });
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  });
});

describe('from one month to the next', () => {
  const pay = (date: string, values: Partial<Entry> = {}) => makeEntry({ mine: -300, note: 'Internet', category: 'Bills', date, ...values });

  it('compares a month that is not over with the same days', () => {
    const entries = [pay('2026-11-05'), pay('2026-11-28', { mine: -1000 }), pay('2026-12-05', { mine: -250 }), pay('2026-11-06', { other: -9, mine: 0 })];
    expect(comparedToLastMonth(entries, 'mine', '2026-12', '2026-12-10')).toEqual({ more: -50, previous: '2026-11', sameDays: true });
    expect(comparedToLastMonth(entries, 'mine', '2026-12', '2027-01-02')).toEqual({ more: -1050, previous: '2026-11', sameDays: false });
    expect(comparedToLastMonth(entries, 'mine', '2026-11', '2026-12-10')).toBeNull();
  });
  it('offers a monthly payment from a few days before its day until it is paid', () => {
    const entries = [pay('2026-10-14'), pay('2026-11-15', { mine: -350 })];
    expect(dueAgain(entries, '2026-12-09')).toEqual([]);
    expect(dueAgain(entries, '2026-12-10')).toEqual([{ note: 'Internet', pot: 'mine', bank: '', category: 'Bills', amount: 350, day: 15 }]);
    expect(dueAgain([...entries, pay('2026-12-01')], '2026-12-20')).toEqual([]);
    expect(dueAgain(entries, '2027-01-31')).toEqual([]);
  });
  it('leaves out weekly shopping, plans, and the same name from another pot', () => {
    const twice = [pay('2026-10-14'), pay('2026-11-14'), pay('2026-11-21')];
    const plan = [pay('2026-10-14', { planId: 'p' }), pay('2026-11-14', { planId: 'p' })];
    const mixed = [pay('2026-10-14'), pay('2026-11-14', { mine: 0, other: -300 })];
    for (const entries of [twice, plan, mixed]) expect(dueAgain(entries, '2026-12-28')).toEqual([]);
  });
  it('finds spending without a category', () => {
    const entries = [pay('2026-12-01', { category: '' }), pay('2026-12-01'), opening(5, 5)];
    expect(filterEntries(entries, { ...NO_FILTER, category: NO_CATEGORY })).toEqual([entries[0]]);
  });
});

describe('statement', () => {
  const settings = { ...DEFAULT_SETTINGS, banks: [{ id: 'meezan', name: 'Meezan' }] };
  const plans: Plan[] = [{ id: 'p', pot: 'other', name: 'Mehndi', budget: 100, done: false, createdAt: 1 }];
  const entries = [
    makeEntry({ kind: 'opening', mine: 100000, other: 500000, date: '2026-11-01' }),
    makeEntry({ kind: 'opening', mine: 30000, bank: 'meezan', date: '2026-12-05' }),
    makeEntry({ kind: 'in', mine: 20000, other: 10000, note: 'Gift', date: '2026-12-01' }),
    makeEntry({ other: -70000, note: 'Decor', category: 'Functions', planId: 'p', date: '2026-12-10' }),
    makeEntry({ mine: -5000, category: 'Food', bank: 'meezan', date: '2026-12-11' }),
    makeEntry({ kind: 'move', mine: 4000, other: -4000, loan: true, date: '2026-12-12' }),
    makeEntry({ kind: 'transfer', toBank: 'meezan', transfer: 1000, date: '2026-12-13' }),
    makeEntry({ mine: -900, date: '2026-12-31' }),
  ];
  const ledger = { settings, plans, entries };
  const december = { from: '2026-12-01', to: '2026-12-31' };

  it('ends with what is left, for each pot and for both', () => {
    for (const [pot, left] of [['mine', 148100], ['other', 436000], [null, 584100]] as const) {
      const made = makeStatement(ledger, pot, december, '2027-01-05');
      expect(made.rows.at(-1)!.balance).toBe(left);
      expect(made.start + made.rows.reduce((sum, row) => sum + row.in - row.out, 0)).toBe(left);
      expect(made.pots.reduce((sum, one) => sum + one.lines.at(-1)![1], 0)).toBe(left);
    }
  });
  it("says nothing about Mine or the other banks in Amma's", () => {
    const text = JSON.stringify(makeStatement(ledger, 'other', december, '2027-01-05'));
    expect(text).not.toMatch(/Mine|Meezan|BAHL|Food|148100|20000/);
    expect(text).toContain('Plan: Mehndi');
  });
  it('explains what is left out, and splits the total by bank', () => {
    const made = makeStatement(ledger, null, december, '2027-01-05');
    expect(made.notes).toHaveLength(2);
    expect(made.facts.at(-1)).toEqual(['In each bank', "BAHL Rs 5,581, Meezan Rs 260"]);
    expect(made.rows[0]).toMatchObject({ what: 'Gift', detail: "Mine + Amma's · BAHL", in: 30000 });
  });
  it('stops today, and covers everything when no days are picked', () => {
    expect(makeStatement(ledger, 'mine', december, '2026-12-11')).toMatchObject({ period: '1 Dec 2026 to 11 Dec 2026', file: 'two-pots-mine-2026-12-01-to-2026-12-11.pdf' });
    expect(makeStatement(ledger, 'mine', { from: '', to: '' }, '2027-01-05')).toMatchObject({ period: '1 Nov 2026 to 5 Jan 2027', start: 0 });
  });
  it('joins small categories, and works with nothing in it', () => {
    const many = Array.from({ length: 12 }, (_, i) => makeEntry({ mine: -100 * (i + 1), category: `C${i}` }));
    const { categories } = makeStatement({ settings, plans, entries: many }, 'mine', december, '2027-01-05');
    expect(categories).toHaveLength(8);
    expect(categories.at(-1)).toEqual({ name: '5 smaller ones', amount: 1500 });
    expect(makeStatement({ settings: DEFAULT_SETTINGS, plans: [], entries: [] }, null, december, '2027-01-05')).toMatchObject({ rows: [], categories: [], facts: [['Payments out', '0']] });
  });
});
