import { useState, type FormEvent } from 'react';

import { localDate, validDate } from '../domain/dates';
import { EntrySchema, MAIN, otherPot, owed, potName, transferEntry, type Entry, type Ledger, type Pot } from '../domain/ledger';
import { parseAmount, rupees } from '../domain/money';
import { settleOpenings } from '../domain/opening';
import { confirmOverdraw } from './EntryForm';
import { AmountField, amountText, bankOptions, Choice, DateField, Field, Problem } from './parts';

type Props = { ledger: Ledger; draft: Partial<Entry>; onSave: (rows: Entry[]) => void; onDelete?: () => void };

export function MoveForm(props: Props) {
  const { ledger, draft } = props;
  const [between, setBetween] = useState<'pots' | 'banks'>(draft.kind === 'transfer' ? 'banks' : 'pots');
  // A saved move keeps its type, and paying back is always between the pots.
  const choose = ledger.settings.banks.length > 0 && draft.id === undefined && !draft.loan;
  return (
    <div className="stack">
      {choose && (
        <Choice
          label="Move between"
          options={[
            { value: 'pots', label: 'Pots' },
            { value: 'banks', label: 'Banks' },
          ]}
          value={between}
          onChange={setBetween}
        />
      )}
      {between === 'pots' ? <PotMove {...props} /> : <BankMove {...props} />}
    </div>
  );
}

function BankMove({ ledger, draft, onSave, onDelete }: Props) {
  const banks = bankOptions(ledger.settings);
  const [from, setFrom] = useState(draft.bank ?? MAIN);
  const [to, setTo] = useState<string | null>(draft.toBank ?? (banks.length === 2 ? banks[1]!.value : null));
  const [amount, setAmount] = useState(amountText(draft.transfer ?? 0));
  const [note, setNote] = useState(draft.note ?? '');
  const [date, setDate] = useState(draft.date ?? localDate());
  const [problem, setProblem] = useState('');

  function changeFrom(next: string) {
    setFrom(next);
    if (next === to) setTo(banks.length === 2 ? from : null);
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const size = parseAmount(amount);
    if (!size) return setProblem('Type an amount above 0, like 2,500.');
    if (to === null) return setProblem('Choose the bank it went to.');
    if (!validDate(date) || date > localDate()) return setProblem('Choose a date that is today or earlier.');
    const entry = transferEntry({ id: draft.id, createdAt: draft.createdAt, from, to, amount: size, date, note });
    const rows = [entry, ...settleOpenings(ledger.entries, entry.id, entry)];
    if (confirmOverdraw(ledger, rows)) onSave(rows);
  }

  return (
    <form onSubmit={submit} className="stack">
      <p className="hint">The money stays in {potName(ledger.settings, 'mine')} and only changes banks. It doesn&apos;t count as spending.</p>
      <AmountField label="Amount" value={amount} onChange={setAmount} />
      <Choice label="From" options={banks} value={from} onChange={changeFrom} />
      <Choice label="To" options={banks.filter((bank) => bank.value !== from)} value={to} onChange={setTo} />
      <Field label="Note">{(id) => <input id={id} maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />}</Field>
      <DateField value={date} onChange={setDate} />
      <Problem>{problem}</Problem>
      <button className="primary">Save</button>
      {onDelete && (
        <button type="button" className="danger" onClick={onDelete}>
          Delete
        </button>
      )}
    </form>
  );
}

function PotMove({ ledger, draft, onSave, onDelete }: Props) {
  const { settings } = ledger;
  const [from, setFrom] = useState<Pot>((draft.mine ?? 0) > 0 ? 'other' : 'mine');
  const [amount, setAmount] = useState(amountText(Math.abs(draft.mine ?? 0)));
  const [loan, setLoan] = useState(draft.loan ?? false);
  const [note, setNote] = useState(draft.note ?? '');
  const [date, setDate] = useState(draft.date ?? localDate());
  const [problem, setProblem] = useState('');

  const debt = owed(ledger.entries.filter((entry) => entry.id !== draft.id));
  const payingBack = debt?.from === from;

  function submit(event: FormEvent) {
    event.preventDefault();
    const size = parseAmount(amount);
    if (!size) return setProblem('Type an amount above 0, like 2,500.');
    if (!validDate(date) || date > localDate()) return setProblem('Choose a date that is today or earlier.');
    const mine = from === 'mine' ? -size : size;
    const entry = EntrySchema.parse({
      id: draft.id ?? crypto.randomUUID(),
      createdAt: draft.createdAt ?? Date.now(),
      kind: 'move',
      mine,
      other: -mine,
      date,
      note: note.trim(),
      category: '',
      planId: null,
      loan,
    });
    const rows = [entry, ...settleOpenings(ledger.entries, entry.id, entry)];
    if (confirmOverdraw(ledger, rows)) onSave(rows);
  }

  const direction = (pot: Pot) => `${potName(settings, pot)} → ${potName(settings, otherPot(pot))}`;
  return (
    <form onSubmit={submit} className="stack">
      <AmountField label="Amount" value={amount} onChange={setAmount} />
      <Choice<Pot>
        label="Direction"
        options={[
          { value: 'mine', label: direction('mine') },
          { value: 'other', label: direction('other') },
        ]}
        value={from}
        onChange={setFrom}
      />
      <label className="check">
        <input type="checkbox" checked={loan} onChange={(e) => setLoan(e.target.checked)} />
        <span>
          {payingBack
            ? `Pays back what ${potName(settings, from)} owes (${rupees(debt.amount)})`
            : 'Borrowed: keep track until it is paid back'}
        </span>
      </label>
      <Field label="Note">{(id) => <input id={id} maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />}</Field>
      <DateField value={date} onChange={setDate} />
      <Problem>{problem}</Problem>
      <button className="primary">Save</button>
      {onDelete && (
        <button type="button" className="danger" onClick={onDelete}>
          Delete
        </button>
      )}
    </form>
  );
}
