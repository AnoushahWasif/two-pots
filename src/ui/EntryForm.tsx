import { useState, type FormEvent } from 'react';

import { guessCategory } from '../domain/category';
import { formatDate, localDate, validDate } from '../domain/dates';
import { bankName, EntrySchema, MAIN, overdrawnBy, potName, type Entry, type Ledger, type Pot } from '../domain/ledger';
import { parseAmount, rupees } from '../domain/money';
import { openingDay, settleOpenings } from '../domain/opening';
import { suggestEntries, type Suggestion } from '../domain/suggest';
import { AmountField, amountText, bankOptions, CategoryField, Choice, DateField, Field, potOptions, Problem } from './parts';

type Where = Pot | 'both';
const CHARGES = 'Bank charges';

/** Asks before a pot goes below zero. The bank allowed the payment, so it can still be recorded. */
export function confirmOverdraw(ledger: Ledger, next: Entry[]): boolean {
  const pots = overdrawnBy(ledger.entries, next);
  if (pots.length === 0) return true;
  const { settings } = ledger;
  const lines = pots.map(({ pot, bank, balance }) => {
    const place = settings.banks.length > 0 && pot === 'mine' ? ` in ${bankName(settings, bank)}` : '';
    return `${potName(settings, pot)}${place} would be at ${rupees(balance)}.`;
  });
  return window.confirm(`${lines.join('\n')}\n\nSave anyway? You can move money between the pots afterwards.`);
}

type BeforeOpeningProps = { ledger: Ledger; bank: string; date: string; included: boolean; onChange: (included: boolean) => void; isNew: boolean };

/** Says what happens to today's balance when a payment is older than the opening balance. */
export function BeforeOpening({ ledger, bank, date, included, onChange, isNew }: BeforeOpeningProps) {
  const opening = openingDay(ledger.entries, bank, date);
  if (!opening) return null;
  if (!opening.same) {
    return <p className="hint">Your opening balance of {formatDate(opening.day)} already includes this, so today&apos;s balance stays the same.</p>;
  }
  if (!isNew) return null;
  return (
    <label className="check">
      <input type="checkbox" checked={included} onChange={(e) => onChange(e.target.checked)} />
      <span>My opening balance from this day already included it</span>
    </label>
  );
}

export type EntryDraft = Partial<Entry> & { kind: 'in' | 'out' | 'opening' };

export function EntryForm({ ledger, draft, onSave, onDelete }: { ledger: Ledger; draft: EntryDraft; onSave: (rows: Entry[]) => void; onDelete?: () => void }) {
  const { settings, plans } = ledger;
  const { kind } = draft;
  const startMine = Math.abs(draft.mine ?? 0);
  const startOther = Math.abs(draft.other ?? 0);
  const [amount, setAmount] = useState(amountText(startMine + startOther));
  const [bank, setBank] = useState(draft.bank ?? MAIN);
  const [chosen, setWhere] = useState<Where | null>(
    startMine && startOther ? 'both' : startMine ? 'mine' : startOther ? 'other' : (plans.find((plan) => plan.id === draft.planId)?.pot ?? null),
  );
  // Only the main bank holds both pots.
  const where = bank === MAIN ? chosen : 'mine';
  const [otherPart, setOtherPart] = useState(startMine && startOther ? amountText(startOther) : '');
  const [date, setDate] = useState(draft.date ?? localDate());
  const [note, setNote] = useState(draft.note ?? '');
  const [category, setCategory] = useState(draft.category ?? '');
  // Follows what is typed until a category is picked by hand.
  const [guessing, setGuessing] = useState(kind === 'out' && !draft.id && !draft.category);
  const [included, setIncluded] = useState(false);
  const [planId, setPlanId] = useState(draft.planId ?? '');
  const [problem, setProblem] = useState('');

  // The second pot's plans can only be paid from the main bank.
  const askBank =
    settings.banks.length > 0 && kind !== 'opening' && !plans.some((plan) => plan.id === draft.planId && plan.pot === 'other');
  const usablePlans = plans.filter((plan) => plan.pot === where && (!plan.done || plan.id === draft.planId));

  const isNew = draft.id === undefined && kind !== 'opening';
  // Paying from a plan: only what was paid from it before, so a tap can't switch to another plan.
  const earlier = draft.planId ? ledger.entries.filter((entry) => entry.planId === draft.planId) : ledger.entries;
  const suggestions = isNew
    ? suggestEntries(earlier, kind, note).filter((item) => item.note !== note || item.pot !== where || item.bank !== bank)
    : [];

  // Until one has been saved and shows up in the suggestions by itself.
  const offerCharge = isNew && kind === 'out' && !draft.planId && !note.trim() && !suggestions.some((item) => item.category === CHARGES);

  function changeNote(text: string) {
    setNote(text);
    if (guessing) setCategory(guessCategory(ledger.entries, text));
  }

  function fill(item: Suggestion) {
    setNote(item.note);
    setWhere(item.pot);
    setBank(item.bank);
    setCategory(item.category);
    setGuessing(false);
    setPlanId(item.planId ?? '');
    // An amount already typed is this payment's real one.
    if (!amount.trim()) setAmount(amountText(item.amount));
    setProblem('');
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const total = parseAmount(amount);
    if (!total && kind !== 'opening') return setProblem('Type an amount above 0, like 2,500.');
    if (total === null) return setProblem('Type the amount as a number, like 2,500.');
    if (!where) return setProblem('Choose a pot.');
    if (!validDate(date) || date > localDate()) return setProblem('Choose a date that is today or earlier.');
    const other = where === 'both' ? parseAmount(otherPart) : where === 'other' ? total : 0;
    if (other === null || other > total) {
      return setProblem(`${settings.otherName} part should be between 0 and the full amount.`);
    }
    const sign = kind === 'out' ? -1 : 1;
    const entry = EntrySchema.parse({
      id: draft.id ?? crypto.randomUUID(),
      createdAt: draft.createdAt ?? Date.now(),
      kind,
      // `|| 0` turns -0 into 0
      mine: sign * (total - other) || 0,
      other: sign * other || 0,
      date,
      note: note.trim(),
      category: category.trim(),
      planId: kind === 'out' && usablePlans.some((plan) => plan.id === planId) ? planId : null,
      loan: false,
      bank,
    });
    const rows = [entry, ...settleOpenings(ledger.entries, entry.id, entry, included)];
    if (confirmOverdraw(ledger, rows)) onSave(rows);
  }

  const full = parseAmount(amount) ?? 0;
  const rest = full - (parseAmount(otherPart) ?? 0);

  return (
    <form onSubmit={submit} className="stack">
      <AmountField label="Amount" value={amount} onChange={setAmount} />
      <Field label={kind === 'out' ? 'What was it for?' : 'Where is it from?'}>
        {(id) => <input id={id} maxLength={200} autoComplete="off" value={note} onChange={(e) => changeNote(e.target.value)} />}
      </Field>
      {(suggestions.length > 0 || offerCharge) && (
        <div className="quick" role="group" aria-label="Fill in from before">
          {offerCharge && (
            <button
              type="button"
              className="charge"
              onClick={() => {
                setNote('Bank charge');
                setCategory(CHARGES);
                setGuessing(false);
              }}
            >
              <strong>Bank charge</strong>
              <span>SMS alerts, fees</span>
            </button>
          )}
          {suggestions.map((item) => (
            <button key={`${item.pot} ${item.bank} ${item.note}`} type="button" className={item.pot} onClick={() => fill(item)}>
              <strong>{item.note}</strong>
              <span>
                {item.bank === MAIN ? potName(settings, item.pot) : bankName(settings, item.bank)}, {rupees(item.amount)}
              </span>
            </button>
          ))}
        </div>
      )}
      {askBank && <Choice label="Which bank?" options={bankOptions(settings)} value={bank} onChange={setBank} />}
      {bank === MAIN && (
        <Choice<Where>
          label={kind === 'out' ? 'Which pot paid?' : 'Which pot is it for?'}
          options={kind === 'out' ? potOptions(settings) : [...potOptions(settings), { value: 'both', label: 'Split it' }]}
          value={where}
          onChange={setWhere}
        />
      )}
      {where === 'both' && (
        <AmountField
          label={`${settings.otherName} part`}
          value={otherPart}
          onChange={setOtherPart}
          hint={rest >= 0 ? `${settings.mineName} gets ${rupees(rest)}` : undefined}
        />
      )}
      {kind === 'out' && (
        <CategoryField
          label="Category"
          value={category}
          entries={ledger.entries}
          onChange={(name) => {
            setCategory(name);
            setGuessing(false);
          }}
        />
      )}
      {kind === 'out' && usablePlans.length > 0 && (
        <Field label="Part of a plan?">
          {(id) => (
            <select id={id} value={planId} onChange={(e) => setPlanId(e.target.value)}>
              <option value="">No</option>
              {usablePlans.map((plan) => (
                <option key={plan.id} value={plan.id}>
                  {plan.name}
                </option>
              ))}
            </select>
          )}
        </Field>
      )}
      <DateField value={date} onChange={setDate} />
      {kind === 'opening' ? (
        ledger.entries.some((entry) => entry.bank === bank && entry.date < date) && (
          <p className="hint">Older payments were added after this was typed, so this is what you had before them.</p>
        )
      ) : (
        <BeforeOpening ledger={ledger} bank={bank} date={date} included={included} onChange={setIncluded} isNew={!draft.id} />
      )}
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
