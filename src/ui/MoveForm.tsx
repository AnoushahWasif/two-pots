import { useState, type FormEvent } from 'react';

import { localDate, validDate } from '../domain/dates';
import { EntrySchema, otherPot, owed, potName, type Entry, type Ledger, type Pot } from '../domain/ledger';
import { parseAmount, rupees } from '../domain/money';
import { confirmOverdraw } from './EntryForm';
import { AmountField, amountText, Choice, DateField, Field, Problem } from './parts';

export function MoveForm({ ledger, draft, onSave, onDelete }: { ledger: Ledger; draft: Partial<Entry>; onSave: (entry: Entry) => void; onDelete?: () => void }) {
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
    if (confirmOverdraw(ledger, [entry])) onSave(entry);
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
