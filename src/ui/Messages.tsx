import { useState } from 'react';

import { guessBank, readMessage, readMessages } from '../domain/bankMessage';
import { formatDate, localDate } from '../domain/dates';
import { bankBalance, bankName, findDuplicate, MAIN, POTS, potName, transferEntry, type Entry, type Ledger, type Message, type Pot } from '../domain/ledger';
import { parseAmount, rupees } from '../domain/money';
import { suggestEntries } from '../domain/suggest';
import { confirmOverdraw } from './EntryForm';
import { AmountField, amountText, bankOptions, Choice, DateField, Field, Problem } from './parts';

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
  const [bank, setBank] = useState(() => guessBank(`${message.from} ${message.text}`, settings));
  // My own money changing banks: undefined until asked for, null until the other bank is chosen.
  const [otherBank, setOtherBank] = useState<string | null | undefined>();
  const manyBanks = settings.banks.length > 0;

  const size = parseAmount(amount);
  const name = note.trim();
  const duplicate = direction && size ? findDuplicate(entries, { kind: direction, amount: size, date, bank }) : null;
  const before = direction && name
    ? suggestEntries(entries, direction, name, Infinity).filter((item) => item.bank === bank && item.note.toLowerCase() === name.toLowerCase())
    : [];
  const usual = before.length === 1 ? before[0]!.pot : null;

  function save(pot: Pot | 'transfer') {
    if (!size) return setProblem('Type the amount in rupees.');
    if (!direction) return setProblem('Choose whether money came in or went out.');
    if (!date || date > today) return setProblem('Choose a date that is today or earlier.');
    if (pot === 'transfer') {
      if (typeof otherBank !== 'string') return setProblem('Choose the other bank.');
      const [from, to] = direction === 'out' ? [bank, otherBank] : [otherBank, bank];
      const move = transferEntry({ id: message.id, from, to, amount: size, date, note: '' });
      if (confirmOverdraw(ledger, [move])) onSave(move);
      return;
    }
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
      bank,
      toBank: MAIN,
      transfer: 0,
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
          {duplicate.kind === 'transfer'
            ? `You already saved this as ${bankName(settings, duplicate.bank)} → ${bankName(settings, duplicate.toBank)}. Ignore this message.`
            : `You already have ${rupees(size!)} on ${formatDate(date)}${duplicate.note && ` (${duplicate.note})`}. The bank may have sent two messages for one payment.`}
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
      {manyBanks && (
        <Choice
          label="Which bank sent this?"
          options={bankOptions(settings)}
          value={bank}
          onChange={(next) => {
            setBank(next);
            if (otherBank) setOtherBank(null);
          }}
        />
      )}
      {otherBank !== undefined && (
        <Choice
          label={direction === 'in' ? 'Came from which bank?' : 'Went to which bank?'}
          options={bankOptions(settings).filter((option) => option.value !== bank)}
          value={otherBank}
          onChange={setOtherBank}
        />
      )}
      <Problem>{problem}</Problem>
      {otherBank !== undefined ? (
        <button type="button" className="save mine" onClick={() => save('transfer')}>
          Save as moved between banks
        </button>
      ) : (
        <div role="group" aria-label="Save to" className="stack">
        <p>{bank !== MAIN ? 'Tap to save.' : `${direction === 'in' ? 'Whose money is it?' : 'Which pot paid?'} Tap to save.`}</p>
        <div className="row">
          {POTS.filter((pot) => bank === MAIN || pot === 'mine').map((pot) => (
            <button key={pot} type="button" className={`save ${pot}`} onClick={() => save(pot)}>
              <span>
                {potName(settings, pot)}
                {usual === pot && <small>Same as last time</small>}
              </span>
            </button>
          ))}
        </div>
        </div>
      )}
      {read.balance !== null && direction && size && (
        <BalanceNote bank={read.balance} pots={bankBalance(entries, bank) + (direction === 'out' ? -size : size)} />
      )}
      <div className="line">
        {!details && (
          <button type="button" className="link" onClick={() => setDetails(true)}>
            Change something
          </button>
        )}
        {manyBanks && (
          <button type="button" className="link" onClick={() => setOtherBank(otherBank === undefined ? null : undefined)}>
            {otherBank === undefined ? 'I moved this between my banks' : 'It was a payment'}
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
        ? `Once saved, this app will match the bank: ${rupees(bank)}.`
        : `The bank said ${rupees(bank)} was left, but this app will have ${rupees(pots)} there. Another payment may be missing or still waiting here.`}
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
