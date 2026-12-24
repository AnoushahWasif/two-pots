import { useState } from 'react';

import { addMonths, formatMonth, localDate } from '../domain/dates';
import { POTS, potName, type Ledger, type Pot } from '../domain/ledger';
import { rupees } from '../domain/money';
import { monthText, potMonth, summaryLines } from '../domain/summary';
import { Icon } from './art';

export function Summary({ ledger }: { ledger: Ledger }) {
  const thisMonth = localDate().slice(0, 7);
  const first = ledger.entries.reduce((min, entry) => (entry.date.slice(0, 7) < min ? entry.date.slice(0, 7) : min), thisMonth);
  const [month, setMonth] = useState(thisMonth);
  return (
    <div className="summary">
      <div className="months">
        <button type="button" aria-label="Earlier month" disabled={month <= first} onClick={() => setMonth(addMonths(month, -1))}>
          <Icon name="back" />
        </button>
        <h2 aria-live="polite">{formatMonth(month)}</h2>
        <button type="button" className="next" aria-label="Later month" disabled={month >= thisMonth} onClick={() => setMonth(addMonths(month, 1))}>
          <Icon name="back" />
        </button>
      </div>
      <div className="both">
        {POTS.map((pot) => (
          <PotSummary key={`${pot} ${month}`} ledger={ledger} pot={pot} month={month} />
        ))}
      </div>
    </div>
  );
}

function PotSummary({ ledger, pot, month }: { ledger: Ledger; pot: Pot; month: string }) {
  const [shared, setShared] = useState('');
  const data = potMonth(ledger.entries, pot, month);
  const name = potName(ledger.settings, pot);
  const most = data.categories[0]?.amount ?? 0;

  async function share() {
    const text = monthText(name, month, data);
    try {
      // Phones get the share sheet; most laptops only have copy.
      if (navigator.share && window.matchMedia('(pointer: coarse)').matches) return await navigator.share({ text });
      await navigator.clipboard.writeText(text);
      setShared('Copied. Paste it into a message.');
    } catch (error) {
      if ((error as Error).name !== 'AbortError') setShared("Couldn't share it on this device.");
    }
  }

  return (
    <section className={`card stack month ${pot}`} aria-label={name}>
      <h3>{name}</h3>
      <dl>
        {summaryLines(data).map(([label, amount]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{rupees(amount)}</dd>
          </div>
        ))}
      </dl>
      {data.categories.length > 0 ? (
        <ul>
          {data.categories.map((item) => (
            <li key={item.name}>
              <span className="line">
                <span>{item.name}</span>
                <strong>{rupees(item.amount)}</strong>
              </span>
              <span className={`bar ${pot}`} aria-hidden="true">
                <span style={{ width: `${(item.amount / most) * 100}%` }} />
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="empty">Nothing spent this month.</p>
      )}
      <button type="button" onClick={() => void share()}>
        Share summary
      </button>
      <p role="status" className="hint">
        {shared}
      </p>
    </section>
  );
}
