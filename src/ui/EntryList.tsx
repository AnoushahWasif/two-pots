import { formatDate } from '../domain/dates';
import { bankName, MAIN, otherPot, POTS, potName, type Entry, type Pot, type Settings } from '../domain/ledger';
import { rupees } from '../domain/money';
import { EntryIcon } from './art';

const KIND_LABEL: Record<Entry['kind'], string> = { opening: 'Opening balance', in: 'Money in', out: 'Money out', move: 'Moved', transfer: 'Moved between banks' };

export function EntryList({ entries, settings, openEntry }: { entries: Entry[]; settings: Settings; openEntry: (entry: Entry) => void }) {
  if (entries.length === 0) return <p className="empty">Nothing here.</p>;
  return (
    <ul className="entries">
      {entries.map((entry) => {
        const from: Pot = entry.mine < 0 ? 'mine' : 'other';
        const where =
          entry.kind === 'transfer'
            ? `${bankName(settings, entry.bank)} → ${bankName(settings, entry.toBank)}`
            : entry.kind === 'move'
            ? `${potName(settings, from)} → ${potName(settings, otherPot(from))}${entry.loan ? ', borrowed or paid back' : ''}`
            : POTS.filter((pot) => entry[pot] !== 0).map((pot) => potName(settings, pot)).join(' + ') + (entry.bank === MAIN ? '' : ` in ${bankName(settings, entry.bank)}`);
        const amount = entry.kind === 'transfer' ? entry.transfer : entry.kind === 'move' ? Math.abs(entry.mine) : entry.mine + entry.other;
        return (
          <li key={entry.id}>
            <button type="button" onClick={() => openEntry(entry)}>
              <EntryIcon entry={entry} />
              <span className="what">
                <strong>{entry.note || entry.category || KIND_LABEL[entry.kind]}</strong>
                <span className="hint">{[formatDate(entry.date), where, entry.note && entry.category].filter(Boolean).join(' · ')}</span>
              </span>
              <span className={`money ${entry.kind}`}>
                {entry.kind === 'in' && '+'}
                {rupees(amount)}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
