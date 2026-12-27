import { guessBank, readMessage, type BankMessage } from './bankMessage';
import { guessCategory } from './category';
import { localDate } from './dates';
import { EntrySchema, findDuplicate, type Entry, type Ledger, type Message, type Pot } from './ledger';
import { openingDay } from './opening';

export type Ready = { message: Message; direction: 'in' | 'out'; bank: string; category: string; entry: (pot: Pot) => Entry };

export const messageCategory = (entries: readonly Entry[], read: BankMessage) =>
  read.direction === 'out' ? read.category || guessCategory(entries, read.party) : '';

/**
 * Which messages can be saved without looking at each one, and which can be thrown away.
 * Everything with something to check is in neither, and stays for the person.
 */
export function triage(ledger: Ledger, messages: readonly Message[], picked: Readonly<Record<string, string>> = {}): { ready: Ready[]; useless: Message[] } {
  const { settings, entries } = ledger;
  const ready: Ready[] = [];
  const useless: Message[] = [];
  // One saved entry explains one message, so a second equal payment on the same day isn't thrown away.
  let unmatched = [...entries];
  const seen = new Set<string>();
  for (const message of messages) {
    const read = readMessage(message.text);
    const { direction, amount } = read;
    if (read.skip) {
      useless.push(message);
      continue;
    }
    const received = localDate(new Date(message.receivedAt));
    const date = read.date ?? (message.from !== 'Pasted' || received < localDate() ? received : null);
    if (!direction || !amount || !date || date > localDate() || read.otherAmounts) continue;
    const bank = guessBank(`${message.from} ${message.text}`, settings);
    const saved = findDuplicate(unmatched, { kind: direction, amount, date, bank });
    if (saved) {
      unmatched = unmatched.filter((entry) => entry !== saved);
      useless.push(message);
      continue;
    }
    // Two equal ones may be one payment announced twice, and the opening day can go either way.
    const key = [direction, amount, date, bank].join(' ');
    const again = seen.has(key);
    seen.add(key);
    if (again || openingDay(entries, bank, date)?.same) continue;
    const category = picked[message.id]?.trim() ?? messageCategory(entries, read);
    const change = direction === 'out' ? -amount : amount;
    ready.push({
      message,
      direction,
      bank,
      category,
      entry: (pot) =>
        EntrySchema.parse({
          id: message.id,
          kind: direction,
          mine: pot === 'mine' ? change : 0,
          other: pot === 'other' ? change : 0,
          date,
          note: read.party,
          category,
          planId: null,
          loan: false,
          createdAt: Date.now(),
          bank,
        }),
    });
  }
  return { ready, useless };
}
