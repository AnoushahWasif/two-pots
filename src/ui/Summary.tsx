import { useState } from 'react';

import { addDays, addMonths, formatMonth, localDate } from '../domain/dates';
import { POTS, potName, type HistoryFilter, type Ledger, type Pot } from '../domain/ledger';
import { rupees } from '../domain/money';
import { withEarlyOpenings } from '../domain/opening';
import { comparedToLastMonth, monthText, potMonth, summaryLines } from '../domain/summary';
import { Icon } from './art';
import { ShareButton } from './parts';

type LookAt = (values: Partial<HistoryFilter>) => void;

export function Summary({ ledger, onLook }: { ledger: Ledger; onLook: LookAt }) {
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
          <PotSummary key={`${pot} ${month}`} ledger={ledger} pot={pot} month={month} onLook={onLook} />
        ))}
      </div>
    </div>
  );
}

function PotSummary({ ledger, pot, month, onLook }: { ledger: Ledger; pot: Pot; month: string; onLook: LookAt }) {
  const data = potMonth(withEarlyOpenings(ledger.entries), pot, month);
  const name = potName(ledger.settings, pot);
  const compared = comparedToLastMonth(ledger.entries, pot, month);
  const lastDay = addDays(`${addMonths(month, 1)}-01`, -1);
  const most = data.categories[0]?.amount ?? 0;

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
      {compared && (
        <p>
          {compared.more === 0 ? 'Spent the same as' : `Spent ${rupees(Math.abs(compared.more))} ${compared.more > 0 ? 'more' : 'less'} than`}{' '}
          {compared.sameDays ? 'by this day in' : 'in'} {formatMonth(compared.previous)}.
        </p>
      )}
      {data.categories.length > 0 ? (
        <ul>
          {data.categories.map((item) => (
            <li key={item.name}>
              <button type="button" className="look" onClick={() => onLook({ pot, category: item.name, kind: 'out', from: `${month}-01`, to: lastDay })}>
                <span className="line">
                  <span>{item.name}</span>
                  <strong>{rupees(item.amount)}</strong>
                </span>
                <span className={`bar ${pot}`} aria-hidden="true">
                  <span style={{ width: `${(item.amount / most) * 100}%` }} />
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="empty">Nothing spent this month.</p>
      )}
      <ShareButton label="Share summary" text={() => monthText(name, month, data)} />
    </section>
  );
}
