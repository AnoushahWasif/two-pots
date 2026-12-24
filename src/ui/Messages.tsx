import { useState } from 'react';

import { readMessage, readMessages } from '../domain/bankMessage';
import { formatDate, localDate } from '../domain/dates';
import { balances, findDuplicate, POTS, potName, type Entry, type Ledger, type Message, type Pot } from '../domain/ledger';
import { parseAmount, rupees } from '../domain/money';
import { suggestEntries } from '../domain/suggest';
import { confirmOverdraw } from './EntryForm';
import { AmountField, amountText, Choice, DateField, Field, Problem } from './parts';

type Direction = 'in' | 'out';

export function MessageCard({ ledger, message, onSave, onIgnore }: { ledger: Ledger; message: Message; onSave: (entry: Entry) => void; onIgnore: () => void }) {
  const { settings, entries } = ledger;
  const today = localDate();
  const [read] = useState(() => readMessage(message.text, today));
  const [direction, setDirection] = useState<Direction | null>(read.direction);
  const [amount, setAmount] = useState(amountText(read.amount ?? 0));
  const [note, setNote] = useState(read.party);
  const received = localDate(new Date(message.receivedAt));
  const [date, setDate] = useState(read.date ?? (received <= today ? received : today));
  // Opened by itself only when the message left something to check.
  const [details, setDetails] = useState(!read.direction || !read.amount || read.otherAmounts || read.skip !== null);
  const [problem, setProblem] = useState('');

  const size = parseAmount(amount);
  const name = note.trim();
  const duplicate = direction && size ? findDuplicate(entries, { kind: direction, amount: size, date }) : null;
  const before = direction && name
    ? suggestEntries(entries, direction, name, Infinity).filter((item) => item.note.toLowerCase() === name.toLowerCase())
    : [];
  const usual = before.length === 1 ? before[0]!.pot : null;

  function save(pot: Pot) {
    if (!size) return setProblem('Type the amount in rupees.');
    if (!direction) return setProblem('Choose whether money came in or went out.');
    if (!date || date > today) return setProblem('Choose a date that is today or earlier.');
    const signed = direction === 'out' ? -size : size;
    const entry: Entry = {
      // The message's own id, so saving it on the phone and the laptop makes one entry, not two.
      id: message.id,
      kind: direction,
      mine: pot === 'mine' ? signed : 0,
      other: pot === 'other' ? signed : 0,
      date,
      note: name,
      category: before.find((item) => item.pot === pot)?.category || read.category,
      planId: null,
      loan: false,
      createdAt: Date.now(),
    };
    if (confirmOverdraw(ledger, [entry])) onSave(entry);
  }

  return (
    <article className="card stack message">
      {direction && size ? (
        <div>
          <p className="said">
            {rupees(size)} {direction === 'in' ? 'came in' : 'went out'}
          </p>
          <p>{[name && `${direction === 'in' ? 'From' : 'For'} ${name}`, formatDate(date)].filter(Boolean).join(', ')}</p>
        </div>
      ) : (
        <p className="said">Check this message</p>
      )}
      {read.skip && <p className="notice">{read.skip}. Ignore it unless money really moved.</p>}
      {duplicate && (
        <p className="notice">
          You already have {rupees(size!)} on {formatDate(date)}
          {duplicate.note && ` (${duplicate.note})`}. The bank may have sent two messages for one payment.
        </p>
      )}
      {read.otherAmounts && <p className="notice">There is more than one amount in this message. Check this is the right one.</p>}
      {details && (
        <>
          <blockquote>{message.text}</blockquote>
          <Choice<Direction>
            label="Money"
            options={[
              { value: 'out', label: 'Went out' },
              { value: 'in', label: 'Came in' },
            ]}
            value={direction}
            onChange={setDirection}
          />
          <AmountField label="Amount" value={amount} onChange={setAmount} />
          <Field label={direction === 'in' ? 'Where is it from?' : 'What was it for?'}>
            {(id) => <input id={id} maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />}
          </Field>
          <DateField value={date} onChange={setDate} />
        </>
      )}
      <Problem>{problem}</Problem>
      <div role="group" aria-label="Save to" className="stack">
        <p>{direction === 'in' ? 'Whose money is it?' : 'Which pot paid?'} Tap to save.</p>
        <div className="row">
          {POTS.map((pot) => (
            <button key={pot} type="button" className={`save ${pot}`} onClick={() => save(pot)}>
              <span>
                {potName(settings, pot)}
                {usual === pot && <small>Same as last time</small>}
              </span>
            </button>
          ))}
        </div>
      </div>
      {read.balance !== null && direction && size && (
        <BalanceNote bank={read.balance} pots={balances(entries).total + (direction === 'out' ? -size : size)} />
      )}
      <div className="line">
        {!details && (
          <button type="button" className="link" onClick={() => setDetails(true)}>
            Change something
          </button>
        )}
        <button type="button" className="link" onClick={onIgnore}>
          Ignore
        </button>
      </div>
    </article>
  );
}

function BalanceNote({ bank, pots }: { bank: number; pots: number }) {
  return (
    <p className="hint">
      {bank === pots
        ? `Once saved, your pots will match the bank: ${rupees(bank)}.`
        : `The bank said ${rupees(bank)} was left, but your pots will add up to ${rupees(pots)}. Another payment may be missing or still waiting here.`}
    </p>
  );
}

export function toMessages(text: string): Message[] {
  return readMessages(text).map((message) => ({ id: crypto.randomUUID(), receivedAt: Date.now(), from: 'Pasted', status: 'new', text: message.text }));
}

/** Copied bank messages, or none if copying was refused or something else was copied. */
export async function copiedMessages(): Promise<Message[]> {
  try {
    const text = await navigator.clipboard.readText();
    return readMessages(text).some((message) => message.skip === null && message.amount !== null) ? toMessages(text) : [];
  } catch {
    return [];
  }
}

export function PasteForm({ start, onRead }: { start: string; onRead: (messages: Message[]) => void }) {
  const [text, setText] = useState(start);
  const [problem, setProblem] = useState('');
  function read() {
    const found = toMessages(text);
    if (found.length === 0) return setProblem('Paste a message first.');
    onRead(found);
  }
  return (
    <div className="stack">
      <Field label="Bank messages" hint="For more than one, leave an empty line between them.">
        {(id) => <textarea id={id} rows={7} value={text} onChange={(e) => setText(e.target.value)} />}
      </Field>
      <Problem>{problem}</Problem>
      <button type="button" className="primary" onClick={read}>
        Read messages
      </button>
    </div>
  );
}
