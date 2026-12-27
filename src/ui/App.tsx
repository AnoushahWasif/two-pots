import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';

import type { Change } from '../data/changes';
import { readConnectLink } from '../data/connection';
import type { Store, SyncStatus } from '../data/store';
import {
  allBanks,
  balances,
  bankBalance,
  CATEGORIES,
  filterEntries,
  MAIN,
  newestFirst,
  otherPot,
  owed,
  POTS,
  potName,
  setAside,
  type Entry,
  type HistoryFilter,
  type Ledger,
  type Message,
  type Plan,
  type Pot,
} from '../domain/ledger';
import { settleOpenings, withEarlyOpenings } from '../domain/opening';
import { parseAmount, rupees } from '../domain/money';
import { EntryForm, type EntryDraft } from './EntryForm';
import { EntryList } from './EntryList';
import { Icon, PotArt } from './art';
import { copiedMessages, MessageList, PasteForm } from './Messages';
import { MoveForm } from './MoveForm';
import { AmountField, bankOptions, Choice, Field, potOptions, Problem } from './parts';
import { PlanForm, PlanPage, PlanRow } from './Plans';
import { ConnectForm, SettingsView } from './Settings';
import { Summary } from './Summary';

type View =
  | { name: 'home' | 'history' | 'summary' | 'plans' | 'settings' | 'messages' | 'match' }
  | { name: 'paste'; text: string; why?: string }
  | { name: 'entry'; draft: EntryDraft }
  | { name: 'move'; draft: Partial<Entry> }
  | { name: 'plan'; id: string }
  | { name: 'editPlan'; plan?: Plan };

const TABS = [
  { name: 'home', label: 'Home' },
  { name: 'history', label: 'History' },
  { name: 'summary', label: 'Summary' },
  { name: 'plans', label: 'Plans' },
  { name: 'settings', label: 'Settings' },
] as const;

const TITLES: Record<View['name'], string> = {
  home: 'Two Pots',
  history: 'History',
  summary: 'Summary',
  plans: 'Plans',
  settings: 'Settings',
  messages: 'Bank messages',
  match: 'Match with bank',
  paste: 'Paste messages',
  entry: 'Entry',
  move: 'Move money',
  plan: 'Plan',
  editPlan: 'Plan',
};

function title(view: View, plans: Plan[]): string {
  if (view.name === 'plan') return plans.find((plan) => plan.id === view.id)?.name ?? TITLES.plan;
  if (view.name !== 'entry') return TITLES[view.name];
  return { in: 'Money in', out: 'Money out', opening: 'Opening balance' }[view.draft.kind];
}

/** Views live in the browser history, so the phone's back button goes back a screen instead of closing the app. */
function useView(start: View): [View, (view: View) => void, () => void] {
  const [view, setView] = useState(start);
  useEffect(() => {
    window.history.replaceState(start, '', window.location.pathname + window.location.search);
    // A # changed by the Android app also fires popstate, with no view in it. Stay where we are.
    const onPop = (event: PopStateEvent) => window.location.hash || setView((event.state as View | null) ?? { name: 'home' });
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only the first view matters
  }, []);
  const open = (next: View) => {
    window.history.pushState(next, '');
    setView(next);
    window.scrollTo(0, 0);
  };
  return [view, open, () => window.history.back()];
}

const STATUS: Record<SyncStatus, string> = {
  idle: 'Saved to your sheet',
  syncing: 'Syncing…',
  offline: 'No connection',
  blocked: "Can't reach your sheet. If your internet works, check the script's access is set to Anyone.",
  'wrong-key': 'The sheet refused this device. Its key may have changed.',
  failed: "The sheet didn't answer properly. Check the script is deployed for Anyone.",
};

const putEntries = (rows: Entry[]) => rows.map((row): Change => ({ op: 'put', table: 'entries', row }));

export function App({ store, shared }: { store: Store; shared: string }) {
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const { data, connection, demo } = snapshot;
  const [link, setLink] = useState(() => readConnectLink(window.location.hash));
  const [view, open, back] = useView(shared ? { name: 'paste', text: shared } : { name: 'home' });
  const [pasted, setPasted] = useState<Message[]>([]);
  const [problem, setProblem] = useState('');

  function commit(changes: Change[]): boolean {
    try {
      store.commit(changes);
      setProblem('');
      return true;
    } catch (error) {
      console.error(error);
      setProblem("This device couldn't save the change. Free up some storage and try again.");
      return false;
    }
  }

  if (link && link.key !== connection?.key) {
    return (
      <Page title="Connect this device">
        <div className="card stack">
          <p>{connection ? 'This device already uses a sheet. Switch it to the one in this link?' : 'Show your pots on this device?'}</p>
          <p className="hint">Only continue if you made this link yourself.</p>
          <button type="button" className="primary" onClick={() => { void store.connect(link); setLink(null); }}>
            Connect
          </button>
          <button type="button" onClick={() => setLink(null)}>
            Cancel
          </button>
        </div>
      </Page>
    );
  }

  if (!connection && !demo) {
    return (
      <Page title="Two Pots">
        <p className="lead">One bank account, split into two pots.</p>
        <div className="card stack">
          <h2>Connect your Google Sheet</h2>
          <ConnectForm onConnect={(next) => void store.connect(next)} />
        </div>
        <p className="hint">
          Just looking? <a href="?demo">Try it with made-up numbers</a>.
        </p>
      </Page>
    );
  }

  const status = (
    <SyncLine status={snapshot.status} waiting={snapshot.waiting} demo={demo} onSync={() => void store.sync()} />
  );

  if (!snapshot.loaded) {
    return (
      <Page title="Two Pots">
        {status}
        <p>Getting your data from the sheet.</p>
        <button type="button" className="danger" onClick={() => store.disconnect()}>
          Use a different sheet
        </button>
      </Page>
    );
  }

  if (!data.entries.some((entry) => entry.kind === 'opening') && data.problems.length === 0) {
    return (
      <Page title="Set up your pots">
        {status}
        <Problem>{problem}</Problem>
        <div className="card">
          <p>Type the balance from your bank statement, then say how much of it belongs to each pot.</p>
          <EntryForm ledger={data} draft={{ kind: 'opening', note: 'Opening balance' }} onSave={(rows) => commit(putEntries(rows))} />
        </div>
      </Page>
    );
  }

  const saveEntry = (rows: Entry[]) => {
    if (commit(putEntries(rows))) back();
  };
  const remove = (table: 'entries' | 'plans', id: string, question: string) => {
    // A deleted plan's own page is one step back, so go past it.
    if (window.confirm(question) && commit([{ op: 'delete', table, id }, ...putEntries(table === 'entries' ? settleOpenings(data.entries, id, null) : [])])) window.history.go(table === 'plans' ? -2 : -1);
  };
  const openEntry = (shown: Entry) => {
    // An opening balance can be listed on an earlier day than the one it's saved with.
    const entry = data.entries.find((one) => one.id === shown.id) ?? shown;
    return entry.kind === 'move' || entry.kind === 'transfer' ? open({ name: 'move', draft: entry }) : open({ name: 'entry', draft: { ...entry, kind: entry.kind } });
  };

  const messages = [...pasted, ...data.messages];
  function finishMessages(done: Message[], rows: Entry[]) {
    const captured = done.filter((message) => !pasted.includes(message));
    const changes: Change[] = [
      ...putEntries(rows),
      ...captured.map((message): Change => ({ op: 'status', table: 'messages', id: message.id, status: rows.length > 0 ? 'saved' : 'ignored' })),
    ];
    if (changes.length > 0 && !commit(changes)) return;
    setPasted(pasted.filter((message) => !done.includes(message)));
    if (messages.length === done.length) open({ name: 'home' });
  }

  function showMessages(found: Message[]) {
    setPasted([...found, ...pasted]);
    open({ name: 'messages' });
  }

  async function pasteMessages() {
    const found = await copiedMessages();
    if (typeof found === 'string') open({ name: 'paste', text: '', why: found });
    else showMessages(found);
  }

  function content(): ReactNode {
    switch (view.name) {
      case 'home':
        return <Home ledger={data} messages={messages.length} open={open} openEntry={openEntry} onPaste={() => void pasteMessages()} />;
      case 'history':
        return <History ledger={data} openEntry={openEntry} />;
      case 'summary':
        return <Summary ledger={data} />;
      case 'plans':
        return (
          <div className="stack">
            <button type="button" className="primary" onClick={() => open({ name: 'editPlan' })}>
              New plan
            </button>
            {data.plans.length === 0 && <p className="empty">Set money aside for something, like an application fee. It stays in the pot but no longer counts as free to spend.</p>}
            {[...data.plans]
              .sort((a, b) => Number(a.done) - Number(b.done) || b.createdAt - a.createdAt)
              .map((plan) => (
                <PlanRow key={plan.id} plan={plan} ledger={data} onOpen={() => open({ name: 'plan', id: plan.id })} />
              ))}
          </div>
        );
      case 'settings':
        return <SettingsView ledger={data} snapshot={snapshot} store={store} commit={commit} />;
      case 'messages':
        return (
          <div className="stack">
            <button type="button" onClick={() => void pasteMessages()}>
              Paste messages
            </button>
            {messages.length === 0 && <p className="empty">No messages waiting.</p>}
            <MessageList ledger={data} messages={messages} onDone={finishMessages} />
          </div>
        );
      case 'paste':
        return (
          <PasteForm
            start={view.text}
            why={view.why}
            onRead={showMessages}
          />
        );
      case 'match':
        return <Match ledger={data} open={open} />;
      case 'entry': {
        const { draft } = view;
        const saved = data.entries.some((entry) => entry.id === draft.id);
        return (
          <EntryForm
            ledger={data}
            draft={draft}
            onSave={saveEntry}
            onDelete={saved && draft.kind !== 'opening' ? () => remove('entries', draft.id!, 'Delete this entry?') : undefined}
          />
        );
      }
      case 'move': {
        const { draft } = view;
        const saved = data.entries.some((entry) => entry.id === draft.id);
        return <MoveForm ledger={data} draft={draft} onSave={saveEntry} onDelete={saved ? () => remove('entries', draft.id!, 'Delete this move?') : undefined} />;
      }
      case 'plan': {
        const plan = data.plans.find((one) => one.id === view.id);
        if (!plan) return <p className="empty">This plan was deleted.</p>;
        return (
          <PlanPage
            plan={plan}
            ledger={data}
            openEntry={openEntry}
            onPay={(draft) => open({ name: 'entry', draft })}
            onEdit={() => open({ name: 'editPlan', plan })}
          />
        );
      }
      case 'editPlan': {
        const { plan } = view;
        const used = plan && data.entries.some((entry) => entry.planId === plan.id);
        return (
          <>
            <PlanForm
              ledger={data}
              plan={plan}
              onSave={(row) => {
                if (commit([{ op: 'put', table: 'plans', row }])) back();
              }}
              onDelete={plan && !used ? () => remove('plans', plan.id, 'Delete this plan?') : undefined}
            />
            {used && <p className="hint">Money was spent on this plan, so it can be marked done but not deleted.</p>}
          </>
        );
      }
    }
  }

  const isTab = TABS.some((tab) => tab.name === view.name);
  return (
    <Page
      title={title(view, data.plans)}
      onBack={isTab ? undefined : back}
      nav={
        <nav aria-label="Main">
          {TABS.map((tab) => (
            <button key={tab.name} type="button" aria-current={view.name === tab.name ? 'page' : undefined} onClick={() => open({ name: tab.name })}>
              <Icon name={tab.name} />
              {tab.label}
            </button>
          ))}
        </nav>
      }
    >
      {status}
      <Problem>{problem}</Problem>
      {data.problems.length > 0 && (
        <div className="problem" role="alert">
          <p>These rows in the sheet can&apos;t be read, so they aren&apos;t counted. Fix them in the sheet:</p>
          <ul>
            {data.problems.map((text, index) => (
              <li key={index}>{text}</li>
            ))}
          </ul>
        </div>
      )}
      {content()}
    </Page>
  );
}

function Page({ title: heading, onBack, nav, children }: { title: string; onBack?: () => void; nav?: ReactNode; children: ReactNode }) {
  return (
    <div className="page">
      <header>
        {onBack && (
          <button type="button" className="back" onClick={onBack} aria-label="Back">
            <Icon name="back" />
          </button>
        )}
        <h1>{heading}</h1>
      </header>
      {nav}
      <main>{children}</main>
    </div>
  );
}

function SyncLine({ status, waiting, demo, onSync }: { status: SyncStatus; waiting: number; demo: boolean; onSync: () => void }) {
  if (demo) return <p className="sync">Demo with made-up numbers. Nothing is saved.</p>;
  const unsent = waiting > 0 && status !== 'syncing' ? ` ${waiting} ${waiting === 1 ? 'change is' : 'changes are'} saved on this device and will be sent later.` : '';
  const text = status === 'idle' && waiting > 0 ? 'Not sent yet.' : STATUS[status];
  return (
    <p className="sync" role="status" data-status={status}>
      {text}
      {unsent}{' '}
      <button type="button" className="link" onClick={onSync} disabled={status === 'syncing'}>
        Sync now
      </button>
    </p>
  );
}

/** Small "Rs" beside a large number. Read out as one amount. */
function Rupees({ paisa }: { paisa: number }) {
  const [sign, number] = rupees(paisa).split('Rs ');
  return (
    <>
      {sign}
      <small>Rs</small> {number}
    </>
  );
}

function Home({ ledger, messages, open, openEntry, onPaste }: { ledger: Ledger; messages: number; open: (view: View) => void; openEntry: (entry: Entry) => void; onPaste: () => void }) {
  const { settings, entries } = ledger;
  const totals = balances(entries);
  const debt = owed(entries);
  const positive = Math.max(0, totals.mine) + Math.max(0, totals.other);
  return (
    <div className="home">
      <section aria-label="Pots" className="hero">
        <div className="total">
          <span>{settings.banks.length > 0 ? 'In all your banks' : 'In the bank'}</span>
          <strong>
            <Rupees paisa={totals.total} />
          </strong>
          {settings.banks.length > 0 && (
            <ul className="banks" aria-label="Banks">
              {allBanks(settings).map((bank) => (
                <li key={bank.id}>
                  {bank.name} <b>{rupees(bankBalance(entries, bank.id))}</b>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="pots">
          {POTS.map((pot) => {
            const aside = setAside(pot, ledger);
            return (
              <div key={pot} className={`pot ${pot}`}>
                <PotArt pot={pot} share={positive > 0 ? totals[pot] / positive : 0} />
                <div>
                  <h2>{potName(settings, pot)}</h2>
                  <strong>
                    <Rupees paisa={totals[pot]} />
                  </strong>
                  {aside > 0 && (
                    <p>
                      {rupees(totals[pot] - aside)} free
                      <br />
                      {rupees(aside)} set aside
                    </p>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>
      <section aria-label="Actions" className="stack">
        <div className="actions">
          <button type="button" className="primary" onClick={() => open({ name: 'entry', draft: { kind: 'out' } })}>
            <Icon name="out" />
            Money out
          </button>
          <button type="button" className="primary" onClick={() => open({ name: 'entry', draft: { kind: 'in' } })}>
            <Icon name="in" />
            Money in
          </button>
          <button type="button" onClick={() => open({ name: 'move', draft: {} })}>
            <Icon name="move" />
            Move
          </button>
          <button type="button" onClick={onPaste}>
            <Icon name="paste" />
            Paste message
          </button>
          <button type="button" onClick={() => open({ name: 'match' })}>
            <Icon name="match" />
            Match with bank
          </button>
        </div>
        {debt && (
          <div className="card line">
            <span>
              {potName(settings, debt.from)} owes {potName(settings, otherPot(debt.from))} {rupees(debt.amount)}
            </span>
            <button
              type="button"
              onClick={() => {
                const mine = debt.from === 'mine' ? -debt.amount : debt.amount;
                open({ name: 'move', draft: { mine, other: -mine, loan: true, note: 'Paid back' } });
              }}
            >
              Pay back
            </button>
          </div>
        )}
        {messages > 0 && (
          <button type="button" className="inbox" onClick={() => open({ name: 'messages' })}>
            {messages} bank {messages === 1 ? 'message needs' : 'messages need'} a pot
          </button>
        )}
      </section>
      <section className="recent">
        <h2>Recent</h2>
        <EntryList entries={newestFirst(withEarlyOpenings(entries)).slice(0, 8)} settings={settings} openEntry={openEntry} />
      </section>
    </div>
  );
}

function History({ ledger, openEntry }: { ledger: Ledger; openEntry: (entry: Entry) => void }) {
  const [filter, setFilter] = useState<HistoryFilter>({ text: '', pot: null, category: null });
  const found = filterEntries(withEarlyOpenings(ledger.entries), filter);
  const pots: readonly Pot[] = filter.pot ? [filter.pot] : POTS;
  const spent = found.filter((entry) => entry.kind === 'out').reduce((sum, entry) => sum - pots.reduce<number>((all, pot) => all + entry[pot], 0), 0);
  const categories = [...new Set([...CATEGORIES, ...ledger.entries.map((entry) => entry.category)].filter(Boolean))];
  return (
    <div className="stack">
      <Field label="Search">{(id) => <input id={id} type="search" value={filter.text} onChange={(e) => setFilter({ ...filter, text: e.target.value })} />}</Field>
      <Choice<Pot | 'all'>
        label="Pot"
        options={[{ value: 'all', label: 'Both' }, ...potOptions(ledger.settings)]}
        value={filter.pot ?? 'all'}
        onChange={(pot) => setFilter({ ...filter, pot: pot === 'all' ? null : pot })}
      />
      <Field label="Category">
        {(id) => (
          <select id={id} value={filter.category ?? ''} onChange={(e) => setFilter({ ...filter, category: e.target.value || null })}>
            <option value="">All</option>
            {categories.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        )}
      </Field>
      <p className="line">
        <span>{found.length} {found.length === 1 ? 'entry' : 'entries'}</span>
        <strong>{rupees(spent)} spent</strong>
      </p>
      <EntryList entries={found} settings={ledger.settings} openEntry={openEntry} />
    </div>
  );
}

function Match({ ledger, open }: { ledger: Ledger; open: (view: View) => void }) {
  const [text, setText] = useState('');
  const [bank, setBank] = useState(MAIN);
  const total = bankBalance(ledger.entries, bank);
  const shown = parseAmount(text);
  const gap = shown === null ? null : shown - total;
  return (
    <div className="stack">
      {ledger.settings.banks.length > 0 && <Choice label="Which bank?" options={bankOptions(ledger.settings)} value={bank} onChange={setBank} />}
      <AmountField label="Balance your bank shows" value={text} onChange={setText} />
      <p>{ledger.settings.banks.length > 0 ? `This app has ${rupees(total)} there.` : `Your pots add up to ${rupees(total)}.`}</p>
      <div role="status">
        {gap === 0 && <p className="notice">They match.</p>}
        {gap !== null && gap !== 0 && (
          <div className="card stack">
            <p>
              The bank has {rupees(Math.abs(gap))} {gap < 0 ? 'less. Something that went out is missing here, often a bank charge.' : 'more. Something that came in is missing here.'}
            </p>
            <button
              type="button"
              className="primary"
              onClick={() => open({ name: 'entry', draft: gap < 0 ? { kind: 'out', mine: gap, category: 'Bank charges', bank } : { kind: 'in', mine: gap, bank } })}
            >
              Add {rupees(Math.abs(gap))}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
