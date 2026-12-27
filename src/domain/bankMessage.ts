import type { Settings } from './ledger';
import { localDate, monthNumber, realDate } from './dates';
import { parseAmount } from './money';

export type BankMessage = {
  text: string;
  direction: 'in' | 'out' | null;
  amount: number | null;
  date: string | null;
  balance: number | null;
  /** Who sent the money, or who was paid. */
  party: string;
  category: string;
  /** Set when this doesn't look like money that moved. */
  skip: string | null;
  /** More than one amount that isn't the balance, such as a fee. */
  otherAmounts: boolean;
};

const AMOUNT = /(?:PKR|Rs|Rupees)\s*[.:]?\s*([\d,]*\d(?:\.\d{1,2})?)|([\d,]*\d(?:\.\d{1,2})?)\s*(?:PKR|Rs)\b/gi;
const OUT = /\b(debited|debit|withdrawn|withdrawal|sent|paid|purchase|spent|charged|deducted|swiped|used|transferred to)\b/i;
const IN = /\b(credited|credit(?!\s*card)|received|deposited)\b/i;
const FAILED = /\b(declined|unsuccessful|failed|insufficient|could not be processed)\b/i;
const CODE = /\b(OTP|one[- ]time|verification code)\b/i;
const MOVED = /\b(debited|credited|withdrawn|received|deposited)\b/i;

const CASH = /\b(ATM|cash withdrawal)\b/i;
const CHARGE = /\b(?:for|as|of)\s+((?:[A-Za-z-]+\s+){0,4}(?:charges?|fee))\b/i;
// Follows "from", "to" or "at" but is the owner's own account, a time or a number.
const NOT_A_NAME = /^(your|my|the|a\/c|ac|acc|account|card|\W|\d)/i;

/** The name after "from" for money in, or after "to" or "at" for money out. */
function findParty(text: string, direction: 'in' | 'out' | null): string {
  if (!direction) return '';
  const words = direction === 'in' ? 'from' : 'to|at';
  const pattern = new RegExp(`\\b(?:${words})\\s+(?=(.+?)(?:,|;|\\.(?:\\s|$)|\\s+(?:on|via|at|from|dated|using|through)\\s|$))`, 'gi');
  for (const match of text.replace(/\s+/g, ' ').matchAll(pattern)) {
    const name = match[1]!.trim();
    if (!NOT_A_NAME.test(name) && name.length <= 60) return tidyName(name);
  }
  return '';
}

/** Banks write names in capitals. Short ones without vowels, like KFC, are left alone. */
function tidyName(name: string): string {
  if (name !== name.toUpperCase()) return name;
  return name.replace(/[A-Z]+/g, (word) => (/[AEIOUY]/.test(word) ? word[0] + word.slice(1).toLowerCase() : word));
}

function findDate(text: string, today: string): string | null {
  const patterns: [RegExp, (m: RegExpExecArray) => [number, number | null, number]][] = [
    [/\b(\d{4})-(\d{2})-(\d{2})\b/, (m) => [Number(m[1]), Number(m[2]), Number(m[3])]],
    [/\b(\d{1,2})[-/ ]([A-Za-z]{3,9})[-/, ]+(\d{4}|\d{2})\b/, (m) => [Number(m[3]), monthNumber(m[2]!), Number(m[1])]],
    [/\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})\b/, (m) => [Number(m[3]), Number(m[2]), Number(m[1])]],
  ];
  for (const [pattern, read] of patterns) {
    const match = pattern.exec(text);
    if (!match) continue;
    const [year, month, day] = read(match);
    const date = month && realDate(year < 100 ? 2000 + year : year, month, day);
    if (date && date <= today) return date;
  }
  return null;
}

/** Reads one bank SMS. Anything it isn't sure of is null, so the person fills it in rather than trusting a guess. */
export function readMessage(text: string, today = localDate()): BankMessage {
  const amounts: number[] = [];
  let balance: number | null = null;
  for (const match of text.matchAll(AMOUNT)) {
    const value = parseAmount((match[1] ?? match[2])!);
    if (!value) continue;
    // Only the words since the last sentence or amount: "...balance" must belong to this number.
    const before = text.slice(0, match.index).split(/\d[\d,.]*|[.;\n]\s/).at(-1) ?? '';
    if (/\bbal(?:ance)?\b/i.test(before)) balance = value;
    else amounts.push(value);
  }
  const out = OUT.test(text);
  const into = IN.test(text);

  let skip: string | null = null;
  if (FAILED.test(text)) skip = "Looks like this payment didn't go through";
  else if (CODE.test(text) && !MOVED.test(text)) skip = 'Looks like a security code, not a payment';
  else if (amounts.length === 0 && !out && !into) skip = 'No payment found in this text';

  const direction = out === into ? null : out ? 'out' : 'in';
  const cash = direction === 'out' && CASH.test(text);
  const party = cash ? 'Cash withdrawal' : findParty(text, direction);
  // Only when nobody was paid: a school fee sent to someone isn't the bank's charge.
  const charge = direction === 'out' && !party && amounts.length === 1 ? CHARGE.exec(text) : null;
  return {
    text,
    direction,
    party: charge ? tidyName(charge[1]!) : party,
    category: cash ? 'Cash' : charge ? 'Bank charges' : '',
    amount: amounts[0] ?? null,
    date: findDate(text, today),
    balance,
    skip,
    otherAmounts: amounts.length > 1,
  };
}

const FOREIGN = /\b(?:USD|EUR|GBP|AED|SAR)\s*\d/i;
const GREETING = /^dear\s+(?:valued\s+)?(?:customer|client|member|user|sir)\b/i;
const DAY = String.raw`\d{1,2}[-/. ](?:\d{1,2}|[A-Za-z]{3,9})[-/., ]+\d{2,4}|\d{4}-\d{2}-\d{2}`;
const TIME = String.raw`\d{1,2}:\d{2}(?::\d{2})?(?:\s*[ap]\.?m\.?)?`;
// "[20/12/2026, 3:00 pm] Amma: " and "20/12/2026, 3:00 pm - Amma: ", as WhatsApp copies them.
const CHAT = new RegExp(`^\\[?(${DAY}|\\d{1,2}/\\d{1,2}),?\\s+${TIME}\\]?\\s*(?:-\\s*)?[^:]{1,40}:\\s*`, 'i');
// A line with only a day, and maybe a weekday and time, as message apps show it.
const STAMP = new RegExp(`^(?:[A-Za-z]{3,9},?\\s+)?(${DAY})(?:,?\\s+(?:at\\s+)?${TIME})?$`, 'i');
// Lines that belong to the message above even after an empty line.
const REST = /^(?:avail\w*|bal(?:ance)?|fee|ref\w*|t(?:rx|id|xn)|date|time)\b/i;

const hasAmount = (text: string) => text.search(AMOUNT) >= 0 || FOREIGN.test(text);
const isPayment = (text: string) => hasAmount(text) && (OUT.test(text) || IN.test(text) || FAILED.test(text) || CODE.test(text));

export type PastedMessage = { text: string; /** From the line above it or the chat, not from the message itself. */ day: string | null };

/**
 * Splits copied text into messages. Phones copy several messages with or without empty lines between them,
 * and chats put a day and a name in front of each one.
 */
export function splitMessages(text: string, today = localDate()): PastedMessage[] {
  const found: PastedMessage[] = [];
  let lines: string[] = [];
  let day: string | null = null;
  const flush = (nextDay: string | null) => {
    if (lines.length > 0) found.push({ text: lines.join('\n'), day });
    lines = [];
    day = nextDay;
  };
  // "20/12" in a chat has no year: the latest one that isn't in the future.
  const readDay = (value: string) => {
    if (!/^\d{1,2}\/\d{1,2}$/.test(value)) return findDate(value, today);
    const year = Number(today.slice(0, 4));
    return findDate(`${value}/${year}`, today) ?? findDate(`${value}/${year - 1}`, today);
  };
  let gap = false;
  const clean = text.replace(/[\u200e\u200f\u202a-\u202e]/g, '').replace(/[\u00a0\u202f]/g, ' ');
  for (const raw of clean.replace(/[ \t]+(?=dear\s+(?:valued\s+)?(?:customer|client|member)\b)/gi, '\n').split(/\r?\n/)) {
    let line = raw.trim();
    if (!line) {
      gap = true;
      continue;
    }
    const current = lines.join('\n');
    const paid = isPayment(current);
    const chat = CHAT.exec(line);
    const stamp = STAMP.exec(line);
    if (chat) {
      flush(readDay(chat[1]!));
      line = line.slice(chat[0].length);
    } else if (stamp) {
      // Under a message that has no day yet, it's that message's day.
      if (paid && day === null && !findDate(current, today)) day = readDay(stamp[1]!);
      else if (paid) flush(readDay(stamp[1]!));
      else day = readDay(stamp[1]!);
      gap = false;
      continue;
    } else if (paid ? GREETING.test(line) || isPayment(line) || (gap && !REST.test(line)) : gap && lines.length > 0) {
      // A day above a message still belongs to it.
      flush(paid ? null : day);
    }
    gap = false;
    if (line) lines.push(line);
  }
  flush(null);
  const payments = found.filter((message) => isPayment(message.text));
  return payments.length > 0 ? payments : found;
}

export function readMessages(text: string, today = localDate()): BankMessage[] {
  return splitMessages(text, today).map((message) => readMessage(message.text, today));
}

/**
 * The bank named first in a message. A transfer names the other person's bank too, but later.
 * Only a guess, so it's always shown. A message that names none is the main bank's.
 */
export function guessBank(text: string, settings: Settings): string {
  const words = [
    { id: '', names: [settings.bankName, 'BAHL', 'AL Habib'] },
    ...settings.banks.map(({ id, name }) => ({ id, names: [name] })),
  ];
  const plain = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const message = ` ${plain(text)} `;
  const found = words.flatMap(({ id, names }) =>
    names.map((name) => ({ id, at: plain(name) ? message.indexOf(` ${plain(name)} `) : -1 })).filter(({ at }) => at >= 0),
  );
  return found.sort((a, b) => a.at - b.at)[0]?.id ?? '';
}
