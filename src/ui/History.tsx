import { allCategories } from '../domain/category';
import { formatDate, localDate, periodDays, type Period } from '../domain/dates';
import { filterEntries, inAndOut, listText, NO_CATEGORY, NO_FILTER, POTS, potName, type Entry, type HistoryFilter, type Ledger, type Pot } from '../domain/ledger';
import { rupees } from '../domain/money';
import { withEarlyOpenings } from '../domain/opening';
import { EntryList } from './EntryList';
import { bankOptions, Choice, Field, potOptions, ShareButton } from './parts';

const PERIODS: { value: Period; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'week', label: '7 days' },
  { value: 'month', label: 'This month' },
  { value: 'lastMonth', label: 'Last month' },
  { value: 'dates', label: 'Pick dates' },
];
const ALL = '\0all';

type Looking = { filter: HistoryFilter; period: Period };
export const START: Looking = { filter: NO_FILTER, period: 'all' };
type Props = { ledger: Ledger; openEntry: (entry: Entry) => void; looking: Looking; onLook: (looking: Looking) => void };

function describeDays(from: string, to: string): string {
  if (!from && !to) return 'All payments';
  if (!from) return `Until ${formatDate(to)}`;
  if (!to) return `Since ${formatDate(from)}`;
  if (from === to) return formatDate(from);
  return from < to ? `${formatDate(from)} to ${formatDate(to)}` : `${formatDate(to)} to ${formatDate(from)}`;
}

export function History({ ledger, openEntry, looking, onLook }: Props) {
  const { filter, period } = looking;
  const { settings, entries } = ledger;
  const found = filterEntries(withEarlyOpenings(entries), filter);
  const total = inAndOut(found, filter.pot);
  const change = (values: Partial<HistoryFilter>) => onLook({ period, filter: { ...filter, ...values } });

  function pickPeriod(next: Period) {
    // Starts from what was on screen, so one day can be changed at a time.
    const days = next === 'dates' ? { from: filter.from || periodDays('month').from, to: filter.to || localDate() } : periodDays(next);
    onLook({ period: next, filter: { ...filter, ...days } });
  }

  const days = describeDays(filter.from, filter.to);
  const potLabel = filter.pot ? potName(settings, filter.pot) : POTS.map((pot) => potName(settings, pot)).join(' + ');

  return (
    <div className="stack">
      <Choice label="When" options={PERIODS} value={period} onChange={pickPeriod} />
      {period === 'dates' && (
        <div className="dates">
          <Field label="From">{(id) => <input id={id} type="date" max={localDate()} value={filter.from} onChange={(e) => change({ from: e.target.value })} />}</Field>
          <Field label="To">{(id) => <input id={id} type="date" max={localDate()} value={filter.to} onChange={(e) => change({ to: e.target.value })} />}</Field>
        </div>
      )}
      <Choice<Pot | 'all'> label="Pot" options={[{ value: 'all', label: 'Both' }, ...potOptions(settings)]} value={filter.pot ?? 'all'} onChange={(pot) => change({ pot: pot === 'all' ? null : pot })} />
      <section className="card totals" aria-label="Totals">
        <p className="hint">{days}</p>
        <dl>
          <div>
            <dt>Came in</dt>
            <dd className="in">{rupees(total.in)}</dd>
          </div>
          <div>
            <dt>Went out</dt>
            <dd>{rupees(total.out)}</dd>
          </div>
          <div>
            <dt>{total.in >= total.out ? 'More in than out' : 'More out than in'}</dt>
            <dd>{rupees(Math.abs(total.in - total.out))}</dd>
          </div>
        </dl>
      </section>
      <Field label="Search">{(id) => <input id={id} type="search" value={filter.text} onChange={(e) => change({ text: e.target.value })} />}</Field>
      <details open={filter.category ? true : undefined}>
        <summary>More filters{filter.kind || filter.category || filter.bank !== null ? ' (on)' : ''}</summary>
        <div className="stack">
          <Choice<'in' | 'out' | 'all'>
            label="Type"
            options={[
              { value: 'all', label: 'Everything' },
              { value: 'in', label: 'Came in' },
              { value: 'out', label: 'Went out' },
            ]}
            value={filter.kind ?? 'all'}
            onChange={(kind) => change({ kind: kind === 'all' ? null : kind })}
          />
          {settings.banks.length > 0 && (
            <Choice label="Bank" options={[{ value: ALL, label: 'All' }, ...bankOptions(settings)]} value={filter.bank ?? ALL} onChange={(bank) => change({ bank: bank === ALL ? null : bank })} />
          )}
          <Field label="Category">
            {(id) => (
              <select id={id} value={filter.category ?? ''} onChange={(e) => change({ category: e.target.value || null })}>
                <option value="">All</option>
                {[...allCategories(entries), NO_CATEGORY].map((name) => (
                  <option key={name}>{name}</option>
                ))}
              </select>
            )}
          </Field>
        </div>
      </details>
      <p>
        {found.length} {found.length === 1 ? 'entry' : 'entries'}
      </p>
      <EntryList entries={found} settings={settings} openEntry={openEntry} />
      {found.length > 0 && <ShareButton label="Share this list" text={() => listText(`${potLabel}, ${days}`, found, filter.pot)} />}
    </div>
  );
}
