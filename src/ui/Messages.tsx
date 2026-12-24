import { useState } from 'react';

import { readMessage, readMessages } from '../domain/bankMessage';
import { formatDate, localDate } from '../domain/dates';
import { balances, findDuplicate, type Entry, type Ledger, type Message, type Pot } from '../domain/ledger';
import { parseAmount, rupees } from '../domain/money';
import { confirmOverdraw } from './EntryForm';
import { AmountField, amountText, Choice, DateField, Field, potOptions, Problem } from './parts';

type Direction = 'in' | 'out';

export function MessageCard({ ledger, message, onSave, onIgnore }: { ledger: Ledger; message: Message; onSave: (entry: Entry) => void; onIgnore: () => void }) {
  const today = localDate();
  const [read] = useState(() => readMessage(message.text, today));
  const [direction, setDirection] = useState<Direction | null>(read.direction);
  const [amount, setAmount] = useState(amountText(read.amount ?? 0));
  const [pot, setPot] = useState<Pot | null>(null);
  const [note, setNote] = useState('');
  const received = localDate(new Date(message.receivedAt));
  const [date, setDate] = useState(read.date ?? (received <= today ? received : today));
  const [problem, setProblem] = useState('');

  const size = parseAmount(amount);
  const duplicate = direction && size ? findDuplicate(ledger.entries, { kind: direction, amount: size, date }) : null;

  function save() {
    if (!size) return setProblem('Type the amount in rupees.');
    if (!direction) return setProblem('Choose whether money came in or went out.');
    if (!pot) return setProblem('Choose a pot.');
    if (!date || date > today) return setProblem('Choose a date that is today or earlier.');
    const signed = direction === 'out' ? -size : size;
    const entry: Entry = {
      // The message's own id, so saving it on the phone and the laptop makes one entry, not two.
      id: message.id,
      kind: direction,
      mine: pot === 'mine' ? signed : 0,
      other: pot === 'other' ? signed : 0,
      date,
      note: note.trim(),
      category: '',
      planId: null,
      loan: false,
      createdAt: Date.now(),
    };
    if (confirmOverdraw(ledger, [entry])) onSave(entry);
  }

  return (
    <article className="card stack">
      <blockquote>{message.text}</blockquote>
      {read.skip && <p className="notice">{read.skip}. Ignore it unless money really moved.</p>}
      {duplicate && (
        <p className="notice">
          You already have {rupees(size!)} on {formatDate(date)}
          {duplicate.note && ` (${duplicate.note})`}. The bank may have sent two messages for one payment.
        </p>
      )}
      {read.otherAmounts && <p className="notice">There is more than one amount in this message. Check this is the right one.</p>}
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
      <Choice<Pot> label="Which pot?" options={potOptions(ledger.settings)} value={pot} onChange={setPot} />
      <Field label="What was it for?">{(id) => <input id={id} maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />}</Field>
      <DateField value={date} onChange={setDate} />
      <Problem>{problem}</Problem>
      <div className="row">
        <button type="button" onClick={onIgnore}>
          Ignore
        </button>
        <button type="button" className="primary" onClick={save}>
          Save
        </button>
      </div>
      {read.balance !== null && direction && size && (
        <BalanceNote bank={read.balance} pots={balances(ledger.entries).total + (direction === 'out' ? -size : size)} />
      )}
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

export function PasteForm({ start, onRead }: { start: string; onRead: (messages: Message[]) => void }) {
  const [text, setText] = useState(start);
  const [problem, setProblem] = useState('');
  function read() {
    const found = readMessages(text);
    if (found.length === 0) return setProblem('Paste a message first.');
    onRead(found.map((message) => ({ id: crypto.randomUUID(), receivedAt: Date.now(), from: 'Pasted', status: 'new', text: message.text })));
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
