import { addMonths, describeDays, formatMonth, localDate } from '../domain/dates';
import { POTS, potName, type HistoryFilter, type Ledger, type Pot } from '../domain/ledger';
import { rupees } from '../domain/money';
import { withEarlyOpenings } from '../domain/opening';
import { comparedToLastMonth, monthDays, potPeriod, summaryLines, summaryText } from '../domain/summary';
import { Icon } from './art';
import { Choice, DateRange, ShareButton } from './parts';
import { StatementCard } from './StatementCard';

type LookAt = (values: Partial<HistoryFilter>) => void;
/** `dates` is null while going month by month. */
export type SummaryDays = { month: string; dates: { from: string; to: string } | null };
type Props = { ledger: Ledger; days: SummaryDays; onDays: (days: SummaryDays) => void; onLook: LookAt };

export function Summary({ ledger, days, onDays, onLook }: Props) {
  const { month, dates } = days;
  const thisMonth = localDate().slice(0, 7);
  const first = ledger.entries.reduce((min, entry) => (entry.date.slice(0, 7) < min ? entry.date.slice(0, 7) : min), thisMonth);
  const go = (count: number) => onDays({ month: addMonths(month, count), dates: null });
  // Days picked the wrong way round still mean the days between them.
  const range = !dates ? monthDays(month) : dates.from && dates.to && dates.from > dates.to ? { from: dates.to, to: dates.from } : dates;
  const title = dates ? describeDays(range.from, range.to) : formatMonth(month);
  return (
    <div className="summary">
      <Choice
        label="When"
        options={[
          { value: 'month', label: 'By month' },
          { value: 'dates', label: 'Pick dates' },
        ]}
        value={dates ? 'dates' : 'month'}
        onChange={(next) => onDays({ month, dates: next === 'dates' ? { from: `${month}-01`, to: month === thisMonth ? localDate() : monthDays(month).to } : null })}
      />
      {dates ? (
        <>
          <DateRange value={dates} onChange={(next) => onDays({ month, dates: next })} />
          <h2 aria-live="polite">{title}</h2>
        </>
      ) : (
        <div className="months">
          <button type="button" aria-label="Earlier month" disabled={month <= first} onClick={() => go(-1)}>
            <Icon name="back" />
          </button>
          <h2 aria-live="polite">{title}</h2>
          <button type="button" className="next" aria-label="Later month" disabled={month >= thisMonth} onClick={() => go(1)}>
            <Icon name="back" />
          </button>
        </div>
      )}
      <div className="both">
        {POTS.map((pot) => (
          <PotSummary key={`${pot} ${title}`} ledger={ledger} pot={pot} month={dates ? null : month} range={range} title={title} onLook={onLook} />
        ))}
      </div>
      <StatementCard key={title} ledger={ledger} range={range} title={title} />
    </div>
  );
}

type PotProps = { ledger: Ledger; pot: Pot; month: string | null; range: { from: string; to: string }; title: string; onLook: LookAt };

function PotSummary({ ledger, pot, month, range, title, onLook }: PotProps) {
  const data = potPeriod(withEarlyOpenings(ledger.entries), pot, range);
  const name = potName(ledger.settings, pot);
  const compared = month && comparedToLastMonth(ledger.entries, pot, month);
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
              <button type="button" className="look" onClick={() => onLook({ pot, category: item.name, kind: 'out', ...range })}>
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
        <p className="empty">Nothing spent in this time.</p>
      )}
      <ShareButton label="Share summary" text={() => summaryText(name, title, data)} />
    </section>
  );
}
