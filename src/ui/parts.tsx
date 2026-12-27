import { useId, useState, type ReactNode } from 'react';

import { allCategories } from '../domain/category';
import { localDate } from '../domain/dates';
import { allBanks, POTS, potName, type Entry, type Pot, type Settings } from '../domain/ledger';
import { plainAmount } from '../domain/money';

export function Field({ label, hint, children }: { label: string; hint?: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children(id)}
      {hint && <p className="hint">{hint}</p>}
    </div>
  );
}

export function AmountField({ label, value, onChange, hint }: { label: string; value: string; onChange: (value: string) => void; hint?: string }) {
  return (
    <Field label={label} hint={hint}>
      {(id) => (
        <div className="amount">
          <span aria-hidden="true">Rs</span>
          <input id={id} inputMode="decimal" autoComplete="off" placeholder="0" value={value} onChange={(e) => onChange(e.target.value)} />
        </div>
      )}
    </Field>
  );
}

export function DateField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <Field label="Date">
      {(id) => <input id={id} type="date" max={localDate()} value={value} onChange={(e) => onChange(e.target.value)} />}
    </Field>
  );
}

export function DateRange({ value: { from, to }, onChange }: { value: { from: string; to: string }; onChange: (value: { from: string; to: string }) => void }) {
  return (
    <div className="dates">
      <Field label="From">{(id) => <input id={id} type="date" max={localDate()} value={from} onChange={(e) => onChange({ from: e.target.value, to })} />}</Field>
      <Field label="To">{(id) => <input id={id} type="date" max={localDate()} value={to} onChange={(e) => onChange({ from, to: e.target.value })} />}</Field>
    </div>
  );
}

export function Choice<T extends string>({ label, options, value, onChange }: { label: string; options: { value: T; label: string }[]; value: T | null; onChange: (value: T) => void }) {
  const name = useId();
  return (
    <fieldset className="choice">
      <legend>{label}</legend>
      <div>
        {options.map((option) => (
          <label key={option.value} data-value={option.value}>
            <input type="radio" name={name} checked={value === option.value} onChange={() => onChange(option.value)} />
            <span>{option.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export const potOptions = (settings: Settings) => POTS.map((pot: Pot) => ({ value: pot, label: potName(settings, pot) }));

export const bankOptions = (settings: Settings) => allBanks(settings).map(({ id, name }) => ({ value: id, label: name }));

export function saveFile(file: Blob, name: string) {
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

const NEW = '\0new';

/** `ask` is for a payment that shouldn't be saved without one. */
export function CategoryField({ label, value, entries, ask, onChange }: { label: string; value: string; entries: readonly Entry[]; ask?: boolean; onChange: (value: string) => void }) {
  const names = [...new Set([...allCategories(entries), value].filter(Boolean))];
  const [typing, setTyping] = useState(false);
  if (typing) {
    return (
      <Field label="New category">
        {(id) => <input id={id} maxLength={40} autoComplete="off" value={value} onChange={(e) => onChange(e.target.value)} />}
      </Field>
    );
  }
  return (
    <Field label={label}>
      {(id) => (
        <select
          id={id}
          value={value}
          onChange={(e) => {
            setTyping(e.target.value === NEW);
            onChange(e.target.value === NEW ? '' : e.target.value);
          }}
        >
          <option value="">{ask ? 'Choose…' : 'None'}</option>
          {names.map((name) => (
            <option key={name}>{name}</option>
          ))}
          <option value={NEW}>New category…</option>
        </select>
      )}
    </Field>
  );
}

/** Text for an amount input. Empty for 0, so typing doesn't start after a zero. */
export const amountText = (paisa: number) => (paisa === 0 ? '' : plainAmount(paisa));

export function Problem({ children }: { children: ReactNode }) {
  return children ? (
    <p className="problem" role="alert">
      {children}
    </p>
  ) : null;
}

export function ShareButton({ label, text }: { label: string; text: () => string }) {
  const [shared, setShared] = useState('');
  async function share() {
    try {
      // Phones get the share sheet; most laptops only have copy.
      if (navigator.share && window.matchMedia('(pointer: coarse)').matches) return await navigator.share({ text: text() });
      await navigator.clipboard.writeText(text());
      setShared('Copied. Paste it into a message.');
    } catch (error) {
      if ((error as Error).name !== 'AbortError') setShared("Couldn't share it on this device.");
    }
  }
  return (
    <>
      <button type="button" onClick={() => void share()}>
        {label}
      </button>
      <p role="status" className="hint">
        {shared}
      </p>
    </>
  );
}
