import { useState } from 'react';

import { guessBank, readMessage, splitMessages, type BankMessage } from '../domain/bankMessage';
import { formatDate, localDate } from '../domain/dates';
import { balances, bankBalance, bankName, findDuplicate, MAIN, POTS, potName, transferEntry, type Entry, type Ledger, type Message, type Pot } from '../domain/ledger';
import { messageCategory, triage } from '../domain/triage';
import { openingDay, settleOpenings } from '../domain/opening';
import { parseAmount, rupees } from '../domain/money';
import { suggestEntries } from '../domain/suggest';
import { BeforeOpening, confirmOverdraw } from './EntryForm';
import { AmountField, amountText, bankOptions, CategoryField, Choice, DateField, Field, Problem } from './parts';

type Direction = 'in' | 'out';

/** The day in the message, then the day it arrived. */
function messageDay(message: Message, read: BankMessage): string {
  const received = localDate(new Date(message.receivedAt));
  return read.date ?? (received <= localDate() ? received : localDate());
}

type ListProps = { ledger: Ledger; messages: Message[]; onDone: (messages: Message[], rows: Entry[]) => void };

export function MessageList({ ledger, messages, onDone }: ListProps) {
  // Picked on the cards, so saving many at once uses them too.
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [forAll, setForAll] = useState('');
  const [touched, setTouched] = useState<ReadonlySet<string>>(new Set());
  const { settings } = ledger;
  const sorted = triage(ledger, messages.filter((message) => !touched.has(message.id)), picked);
  const noCategory = sorted.ready.filter((item) => item.direction === 'out' && !item.category).length;

  function saveAll(pot: Pot) {
    const saving = sorted.ready.filter((item) => pot === 'mine' || item.bank === MAIN).filter((item) => item.direction === 'in' || item.category);
    const rows = new Map<string, Entry>();
    for (const item of saving) {
      const entry = item.entry(pot);
      const now = [...ledger.entries.filter((one) => !rows.has(one.id)), ...rows.values()];
      [entry, ...settleOpenings(now, entry.id, entry)].forEach((row) => rows.set(row.id, row));
    }
    const added = saving.map((item) => item.entry(pot));
    const came = balances(added.filter((entry) => entry.kind === 'in')).total;
    const went = -balances(added.filter((entry) => entry.kind === 'out')).total;
    const question = `Save ${saving.length} messages as ${potName(settings, pot)}?\n${rupees(came)} came in, ${rupees(went)} went out.`;
    if (saving.length > 0 && window.confirm(question) && confirmOverdraw(ledger, [...rows.values()])) onDone(saving.map((item) => item.message), [...rows.values()]);
  }

  const count = (pot: Pot) => sorted.ready.filter((item) => (pot === 'mine' || item.bank === MAIN) && (item.direction === 'in' || item.category)).length;
  return (
    <>
      {messages.length > 1 && (
        <section className="card stack" aria-label="All messages">
          <h2>{messages.length} messages</h2>
          <p>Do the ones that are different below, then save the rest together.</p>
          {noCategory > 0 && (
            <>
              <CategoryField label={`${noCategory} went out without a category. Use one for all of them?`} value={forAll} ask entries={ledger.entries} onChange={setForAll} />
              {forAll.trim() && (
                <button
                  type="button"
                  onClick={() => {
                    const all = sorted.ready.filter((item) => item.direction === 'out' && !item.category);
                    setPicked({ ...picked, ...Object.fromEntries(all.map((item) => [item.message.id, forAll])) });
                    setForAll('');
                  }}
                >
                  Use {forAll.trim()} for {noCategory}
                </button>
              )}
            </>
          )}
          {POTS.filter((pot) => count(pot) > 0).map((pot) => (
            <button key={pot} type="button" className={`save ${pot}`} onClick={() => saveAll(pot)}>
              Save {count(pot)} as {potName(settings, pot)}
            </button>
          ))}
          {sorted.useless.length > 0 && (
            <button type="button" onClick={() => onDone(sorted.useless, [])}>
              Ignore {sorted.useless.length} already saved or not payments
            </button>
          )}
        </section>
      )}
      {messages.map((message) => (
        <MessageCard
          key={message.id}
          ledger={ledger}
          message={message}
          category={picked[message.id] ?? messageCategory(ledger.entries, readMessage(message.text))}
          onCategory={(name) => setPicked((old) => ({ ...old, [message.id]: name }))}
          onTouch={() => setTouched((old) => new Set(old).add(message.id))}
          onSave={(rows) => onDone([message], rows)}
          onIgnore={() => onDone([message], [])}
        />
      ))}
    </>
  );
}

function MessageCard({ ledger, message, onSave, onIgnore, category, onCategory, onTouch }: { ledger: Ledger; message: Message; onSave: (rows: Entry[]) => void; onIgnore: () => void; category: string; onCategory: (name: string) => void; onTouch: () => void }) {
  const { settings, entries } = ledger;
  const today = localDate();
  const [read] = useState(() => readMessage(message.text, today));
  const [direction, setDirection] = useState<Direction | null>(read.direction);
  const [amount, setAmount] = useState(amountText(read.amount ?? 0));
  const [note, setNote] = useState(read.party);
  const [date, setDate] = useState(messageDay(message, read));
  const [included, setIncluded] = useState(false);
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

  function saveRows(entry: Entry) {
    const rows = [entry, ...settleOpenings(entries, entry.id, entry, included)];
    if (confirmOverdraw(ledger, rows)) onSave(rows);
  }

  function save(pot: Pot | 'transfer') {
    if (!size) return setProblem('Type the amount in rupees.');
    if (!direction) return setProblem('Choose whether money came in or went out.');
    if (!date || date > today) return setProblem('Choose a date that is today or earlier.');
    if (pot === 'transfer') {
      if (typeof otherBank !== 'string') return setProblem('Choose the other bank.');
      const [from, to] = direction === 'out' ? [bank, otherBank] : [otherBank, bank];
      return saveRows(transferEntry({ id: message.id, from, to, amount: size, date, note: '' }));
    }
    if (direction === 'out' && !category.trim()) return setProblem('Choose what it was for.');
    const signed = direction === 'out' ? -size : size;
    const entry: Entry = {
      // The message's own id, so saving it on the phone and the laptop makes one entry, not two.
      id: message.id,
      kind: direction,
      mine: pot === 'mine' ? signed : 0,
      other: pot === 'other' ? signed : 0,
      date,
      note: name,
      category: direction === 'out' ? category.trim() : '',
      planId: null,
      loan: false,
      createdAt: Date.now(),
      bank,
      toBank: MAIN,
      transfer: 0,
    };
    saveRows(entry);
  }

  return (
    <article className="card stack message" onChange={(event) => {
        // The category is kept with the list, so picking it doesn't take the card out of "save all".
        if (!(event.target as Element).closest('[data-category]')) onTouch();
      }}>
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
          <Field label={direction === 'in' ? 'Who sent it?' : 'Who was paid?'}>
            {(id) => <input id={id} maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />}
          </Field>
          <DateField value={date} onChange={setDate} />
        </>
      )}
      {!read.date && message.from === 'Pasted' && !details && <p className="hint">There&apos;s no date in this message. Check that {formatDate(date)} is right.</p>}
      <BeforeOpening ledger={ledger} bank={bank} date={date} included={included} onChange={setIncluded} isNew />
      {direction === 'out' && otherBank === undefined && (
        <div data-category>
          <CategoryField ask label="What was it for?" value={category} entries={entries} onChange={onCategory} />
        </div>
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
      {read.balance !== null && direction && size && !entries.some((entry) => entry.bank === bank && entry.date > date) && !openingDay(entries, bank, date) && (
        <BalanceNote bank={read.balance} pots={bankBalance(entries, bank) + (direction === 'out' ? -size : size)} />
      )}
      <div className="line">
        {!details && (
          <button type="button" className="link" onClick={() => setDetails(true)}>
            Change something
          </button>
        )}
        {manyBanks && (
          <button type="button" className="link" onClick={() => {
              onTouch();
              setOtherBank(otherBank === undefined ? null : undefined);
            }}>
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
  return splitMessages(text).map((message) => ({
    id: crypto.randomUUID(),
    // Noon, so the day is the same in any time zone nearby.
    receivedAt: message.day ? new Date(`${message.day}T12:00`).getTime() : Date.now(),
    from: 'Pasted',
    status: 'new',
    text: message.text.slice(0, 1000),
  }));
}

const isPaymentText = (text: string) => {
  const read = readMessage(text);
  return read.skip === null && read.amount !== null;
};

/** Copied bank messages, or why there are none. */
export async function copiedMessages(): Promise<Message[] | string> {
  try {
    const text = await navigator.clipboard.readText();
    const found = toMessages(text);
    if (found.some((message) => isPaymentText(message.text))) return found;
    return text.trim() ? "What you copied doesn't look like a bank message. You can still paste it here." : 'Nothing is copied yet. Copy the messages first, or paste them here.';
  } catch {
    return "Chrome didn't let the app read what you copied. Hold your finger on the box below and choose Paste.";
  }
}

export function PasteForm({ start, why, onRead }: { start: string; why?: string; onRead: (messages: Message[]) => void }) {
  const [text, setText] = useState(start);
  const [problem, setProblem] = useState('');
  function read() {
    const found = toMessages(text);
    if (found.length === 0) return setProblem('Paste a message first.');
    onRead(found);
  }
  return (
    <div className="stack">
      {why && <p className="notice">{why}</p>}
      <Field label="Bank messages" hint="Paste as many as you like, old ones too. They're split up for you.">
        {(id) => <textarea id={id} rows={7} value={text} onChange={(e) => setText(e.target.value)} />}
      </Field>
      <Problem>{problem}</Problem>
      <button type="button" className="primary" onClick={read}>
        Read messages
      </button>
    </div>
  );
}
