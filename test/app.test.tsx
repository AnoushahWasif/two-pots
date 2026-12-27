import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { demoStorage } from '../src/data/demo';
import { bankRow } from '../src/data/changes';
import { Store } from '../src/data/store';
import { addMonths, localDate } from '../src/domain/dates';
import type { Statement } from '../src/domain/statement';
import { App } from '../src/ui/App';
import { fakeSheet } from './fakeSheet';
import { makeEntry, opening } from './make';

const makePdf = vi.hoisted(() => vi.fn<(made: Statement) => Promise<File>>());
vi.mock('../src/pdf/make', () => ({ makePdf }));

let sheet: ReturnType<typeof fakeSheet>;
let store: Store;
const user = userEvent.setup();

beforeEach(async () => {
  window.scrollTo = vi.fn() as typeof window.scrollTo;
  sheet = fakeSheet();
  const storage = demoStorage();
  storage.clear();
  store = new Store(storage, sheet.fetch);
  await store.connect({ url: 'https://script.google.com/macros/s/abc/exec', key: sheet.appKey() });
});
afterEach(cleanup);

const button = (name: string | RegExp) => screen.getByRole('button', { name });
const seed = (...rows: ReturnType<typeof makeEntry>[]) => store.commit(rows.map((row) => ({ op: 'put', table: 'entries', row })));
const start = (shared = '') => render(<App store={store} shared={shared} />);
const entries = () => store.getSnapshot().data.entries;

describe('app', () => {
  it('sets up both pots from one bank balance', async () => {
    start();
    await user.type(screen.getByLabelText('Amount'), '100,000');
    await user.click(screen.getByLabelText('Split it'));
    await user.type(screen.getByLabelText("Amma's part"), '70,000');
    expect(screen.getByText('Mine gets Rs 30,000')).toBeInTheDocument();
    await user.click(button('Save'));
    expect(await screen.findByText('In the bank')).toBeInTheDocument();
    expect(entries()[0]).toMatchObject({ kind: 'opening', mine: 3000000, other: 7000000 });
  });

  it('records spending from the chosen pot', async () => {
    seed(opening(100000, 100000));
    start();
    await user.click(button('Money out'));
    await user.type(screen.getByLabelText('Amount'), '250.50');
    await user.click(button('Save'));
    expect(screen.getByRole('alert')).toHaveTextContent('Choose a pot');
    await user.click(screen.getByLabelText("Amma's"));
    await user.type(screen.getByLabelText('What was it for?'), 'Flowers');
    await user.click(button('Save'));
    expect(await screen.findByText('Flowers')).toBeInTheDocument();
    expect(entries()[1]).toMatchObject({ kind: 'out', mine: 0, other: -25050 });
  });

  it('repeats an earlier entry with one tap, keeping an amount already typed', async () => {
    seed(opening(1000000, 0), makeEntry({ mine: -50000, note: 'Taxi', category: 'Travel' }));
    start();
    await user.click(button('Money out'));
    await user.click(button(/Taxi.*Rs 500/));
    expect(screen.getByLabelText('Amount')).toHaveValue('500');
    await user.click(button('Save'));
    await screen.findByText('In the bank');
    expect(entries()[2]).toMatchObject({ mine: -50000, note: 'Taxi', category: 'Travel', date: localDate() });

    await user.click(button('Money out'));
    await user.type(screen.getByLabelText('Amount'), '620');
    await user.click(button(/Taxi/));
    expect(screen.getByLabelText('Amount')).toHaveValue('620');
  });

  it('asks before a pot goes below zero, and saves nothing on Cancel', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    seed(opening(10000, 0));
    start();
    await user.click(button('Money out'));
    await user.type(screen.getByLabelText('Amount'), '100.01');
    await user.click(screen.getByLabelText('Mine'));
    await user.click(button('Save'));
    expect(confirm.mock.calls[0]![0]).toContain('Mine would be at −Rs 0.01');
    expect(entries()).toHaveLength(1);
  });

  it('pays back what one pot borrowed', async () => {
    seed(opening(1000, 50000), makeEntry({ kind: 'move', mine: 20000, other: -20000, loan: true }));
    start();
    expect(screen.getByText("Mine owes Amma's Rs 200")).toBeInTheDocument();
    await user.click(button('Pay back'));
    await user.click(button('Save'));
    expect(await screen.findByText('Paid back')).toBeInTheDocument();
    expect(screen.queryByText(/owes/)).not.toBeInTheDocument();
  });

  it('turns a captured bank message into one entry once a pot is chosen', async () => {
    seed(opening(1000000, 0));
    await vi.waitFor(() => expect(store.getSnapshot().waiting).toBe(0));
    sheet.post('Your debit card was used for PKR 2,450.00 at SHOP. Balance PKR 7,550.00', { key: sheet.smsKey(), from: 'BAHL' });
    await store.sync();
    start();
    await user.click(button('1 bank message needs a pot'));
    expect(screen.getByText(/this app will match the bank: Rs 7,550/)).toBeInTheDocument();
    await user.click(button('Mine'));
    expect(screen.getByRole('alert')).toHaveTextContent('Choose what it was for');
    await user.selectOptions(screen.getByLabelText('What was it for?'), 'Shopping');
    await user.click(button('Mine'));
    expect(await screen.findByText('In the bank')).toBeInTheDocument();
    expect(entries()[1]).toMatchObject({ kind: 'out', category: 'Shopping', mine: -245000, date: localDate(), note: 'Shop' });
    await vi.waitFor(() => expect(sheet.sync().data.messages).toEqual([]));
  });

  it('goes from a copied message to a saved entry in two taps, and remembers the pot', async () => {
    seed(opening(1000000, 0));
    start();
    const copied = 'your BAHL A/C **0000 has been credited with Rs.67.00 via Fund Transfer from AHMED EXAMPLE, BAHL on 25/12/2025 02:59:22.';
    await navigator.clipboard.writeText(copied);
    await user.click(button('Paste message'));
    expect(await screen.findByText('Rs 67 came in')).toBeInTheDocument();
    expect(screen.getByText('From Ahmed Example, 25 Dec 2025')).toBeInTheDocument();
    await user.click(button("Amma's"));
    await screen.findByText('In the bank');
    expect(entries()[1]).toMatchObject({ kind: 'in', other: 6700, note: 'Ahmed Example', date: '2025-12-25' });

    await navigator.clipboard.writeText(copied.replace('67.00', '90.00'));
    await user.click(button('Paste message'));
    expect(await screen.findByRole('button', { name: /Amma's.*Same as last time/ })).toBeInTheDocument();
  });

  it('saves many old messages together without changing the balance', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    seed({ ...opening(1000000, 0), date: '2026-12-25' });
    start();
    const text = [
      'PKR 500.00 credited from SARA EXAMPLE on 01/11/2026',
      'PKR 90.00 spent at KFC on 02/11/2026',
      'PKR 70.00 debited to ALI EXAMPLE on 03/11/2026',
      'Transaction of PKR 40 declined',
    ].join('\n');
    await navigator.clipboard.writeText(text);
    await user.click(button('Paste message'));
    const all = within(await screen.findByRole('region', { name: 'All messages' }));
    expect(all.getByRole('button', { name: 'Save 2 as Mine' })).toBeInTheDocument();
    await user.selectOptions(all.getByLabelText(/1 went out without a category/), 'New category…');
    await user.type(all.getByLabelText('New category'), 'Tailor');
    await user.click(all.getByRole('button', { name: 'Use Tailor for 1' }));
    await user.click(all.getByRole('button', { name: /Ignore 1/ }));
    await user.click(all.getByRole('button', { name: 'Save 3 as Mine' }));
    expect(confirm.mock.calls[0]![0]).toContain('Rs 500 came in, Rs 160 went out');
    expect(await screen.findByText('In the bank')).toBeInTheDocument();
    expect(entries().slice(1).map((entry) => [entry.mine, entry.category])).toEqual([[50000, ''], [-9000, 'Food'], [-7000, 'Tailor']]);
    expect(entries().reduce((sum, entry) => sum + entry.mine, 0)).toBe(1000000);

    await user.click(button(/Ali Example/));
    await user.click(button('Delete'));
    await vi.waitFor(() => expect(entries()).toHaveLength(3));
    expect(entries().reduce((sum, entry) => sum + entry.mine, 0)).toBe(1000000);
  });

  it('keeps a changed message out of saving all, but not one that only got a category', async () => {
    seed({ ...opening(1000000, 0), date: '2026-10-01' });
    start('PKR 70 debited to ALI on 03/11/2026\nPKR 80 debited to SARA on 04/11/2026');
    await user.click(button('Read messages'));
    for (const select of screen.getAllByLabelText('What was it for?')) await user.selectOptions(select, 'Bills');
    expect(button('Save 2 as Mine')).toBeInTheDocument();
    await user.click(screen.getAllByRole('button', { name: 'Change something' })[0]!);
    await user.type(screen.getByLabelText('Amount'), '5');
    expect(button('Save 1 as Mine')).toBeInTheDocument();
  });

  it('opens the empty form when something else was copied, without showing it', async () => {
    seed(opening(1000000, 0));
    start();
    await navigator.clipboard.writeText('my-password');
    await user.click(button('Paste message'));
    expect(await screen.findByLabelText('Bank messages')).toHaveValue('');
    expect(screen.getByText(/doesn't look like a bank message/)).toBeInTheDocument();
  });

  it('asks for what an unclear message leaves out', async () => {
    seed(opening(1000000, 0));
    start('Card used for USD 75.00');
    await user.click(button('Read messages'));
    await user.click(button('Mine'));
    expect(screen.getByRole('alert')).toHaveTextContent('Type the amount');
    expect(entries()).toHaveLength(1);
  });

  it('warns when the bank sent two messages for one payment', async () => {
    seed(opening(1000000, 0), makeEntry({ mine: -50000, date: localDate(), note: 'Shoes' }));
    start('PKR 500 debited');
    await user.click(button('Read messages'));
    expect(screen.getByText(/You already have Rs 500 .*Shoes/)).toBeInTheDocument();
    await user.click(button('Ignore'));
    expect(entries()).toHaveLength(2);
  });

  it('shows how far off the bank balance is and offers the missing amount', async () => {
    seed(opening(100000, 0));
    start();
    await user.click(button('Match with bank'));
    await user.type(screen.getByLabelText('Balance your bank shows'), '1000');
    expect(screen.getByText('They match.')).toBeInTheDocument();
    await user.clear(screen.getByLabelText('Balance your bank shows'));
    await user.type(screen.getByLabelText('Balance your bank shows'), '985');
    await user.click(button('Add Rs 15'));
    expect(screen.getByLabelText('Amount')).toHaveValue('15');
    expect(screen.getByLabelText('Category')).toHaveValue('Bank charges');
  });

  it('edits and deletes an entry from history', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    seed(opening(100000, 0), makeEntry({ mine: -5000, note: 'Taxi' }));
    start();
    await user.click(within(screen.getByRole('navigation')).getByText('History'));
    await user.click(button(/Taxi/));
    await user.click(button('Delete'));
    expect(await screen.findByText('1 entry')).toBeInTheDocument();
    expect(entries()).toHaveLength(1);
  });

  it('shows what came in and went out between two dates, and remembers them', async () => {
    seed(
      { ...opening(100000, 0), date: '2026-10-01' },
      makeEntry({ kind: 'in', mine: 50000, note: 'Salary', date: '2026-11-05' }),
      makeEntry({ mine: -20000, note: 'Shoes', category: 'Shopping', date: '2026-11-20' }),
      makeEntry({ mine: -1000, note: 'Tea', date: '2026-12-01' }),
    );
    start();
    await user.click(within(screen.getByRole('navigation')).getByText('History'));
    const totals = () => within(screen.getByRole('region', { name: 'Totals' })).getAllByRole('definition').map((one) => one.textContent);
    expect(totals()).toEqual(['Rs 500', 'Rs 210', 'Rs 290']);
    await user.click(screen.getByLabelText('Pick dates'));
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-11-01' } });
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-11-30' } });
    expect(screen.getByText('1 Nov 2026 to 30 Nov 2026')).toBeInTheDocument();
    expect(totals()).toEqual(['Rs 500', 'Rs 200', 'Rs 300']);
    expect(screen.queryByText('Tea')).not.toBeInTheDocument();
    await user.click(button(/Shoes/));
    await user.click(button('Back'));
    await vi.waitFor(() => expect(totals()).toEqual(['Rs 500', 'Rs 200', 'Rs 300']));
    await user.click(screen.getByLabelText('Went out'));
    expect(totals()).toEqual(['Rs 0', 'Rs 200', 'Rs 200']);
  });

  it('offers a payment that comes back every month, and opens a category from the summary', async () => {
    const month = localDate().slice(0, 7);
    const paid = (ago: number) => makeEntry({ mine: -300000, note: 'Internet', category: 'Bills', date: `${addMonths(month, -ago)}-01` });
    seed({ ...opening(5000000, 0), date: '2026-01-01' }, paid(2), paid(1));
    start();
    await user.click(button('Add Internet'));
    expect(screen.getByLabelText('Amount')).toHaveValue('3,000');
    expect(screen.getByLabelText('Category')).toHaveValue('Bills');
    await user.click(button('Save'));
    await screen.findByText('In the bank');
    expect(screen.queryByText('Due again?')).not.toBeInTheDocument();
    await user.click(within(screen.getByRole('navigation')).getByText('Summary'));
    expect(screen.getByText(/Spent the same as by this day in/)).toBeInTheDocument();
    await user.click(button(/Bills.*Rs 3,000/));
    expect(screen.getByText('1 entry')).toBeInTheDocument();
  });

  it('shows a summary between two dates, and keeps them after opening a category', async () => {
    seed(
      { ...opening(100000, 0), date: '2026-10-01' },
      makeEntry({ kind: 'in', mine: 50000, date: '2026-11-15' }),
      makeEntry({ mine: -20000, category: 'Shopping', date: '2026-12-02' }),
      makeEntry({ mine: -900, category: 'Food', date: '2026-12-20' }),
    );
    start();
    const tab = (name: string) => user.click(within(screen.getByRole('navigation')).getByText(name));
    await tab('Summary');
    await user.click(screen.getByLabelText('Pick dates'));
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-11-10' } });
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-12-05' } });
    expect(screen.getByRole('heading', { name: '10 Nov 2026 to 5 Dec 2026' })).toBeInTheDocument();
    const mine = within(screen.getByRole('region', { name: 'Mine' }));
    expect(mine.getAllByRole('definition').map((one) => one.textContent)).toEqual(['Rs 1,000', 'Rs 500', 'Rs 200', 'Rs 1,300']);
    expect(screen.queryByText(/than|same as/)).not.toBeInTheDocument();
    await user.click(button(/Shopping/));
    expect(screen.getByText('10 Nov 2026 to 5 Dec 2026')).toBeInTheDocument();
    expect(screen.getByText('1 entry')).toBeInTheDocument();
    await tab('Summary');
    expect(screen.getByRole('heading', { name: '10 Nov 2026 to 5 Dec 2026' })).toBeInTheDocument();
    await user.click(screen.getByLabelText('By month'));
    expect(button('Later month')).toBeDisabled();
  });

  it('downloads a statement for the days on screen, and says so when it fails', async () => {
    seed({ ...opening(100000, 0), date: '2026-10-01' }, makeEntry({ mine: -100, note: 'Tea', date: '2026-11-03' }));
    const saved = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    URL.createObjectURL = vi.fn(() => 'blob:x');
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    makePdf.mockRejectedValueOnce(new Error('offline'));
    makePdf.mockImplementation((made) => Promise.resolve(new File(['x'], made.file)));
    start();
    await user.click(within(screen.getByRole('navigation')).getByText('Summary'));
    await user.click(screen.getByLabelText('Pick dates'));
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-11-01' } });
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-11-30' } });
    const card = within(screen.getByRole('region', { name: 'Statement' }));
    await user.click(card.getByLabelText('Mine'));
    await user.click(card.getByRole('button', { name: 'Download PDF' }));
    expect(await card.findByRole('alert')).toHaveTextContent('needs internet');
    expect(saved).not.toHaveBeenCalled();
    await user.click(card.getByRole('button', { name: 'Download PDF' }));
    expect(await card.findByText(/two-pots-mine-2026-11-01-to-2026-11-30\.pdf/)).toBeInTheDocument();
    expect(saved).toHaveBeenCalledOnce();
    expect(makePdf.mock.lastCall![0].rows).toHaveLength(1);
  });

  it('sets money aside for a plan', async () => {
    seed(opening(100000, 0));
    start();
    await user.click(within(screen.getByRole('navigation')).getByText('Plans'));
    await user.click(button('New plan'));
    await user.type(screen.getByLabelText('Name'), 'Fee');
    await user.type(screen.getByLabelText('Set aside'), '400');
    await user.click(screen.getByLabelText('Mine'));
    await user.click(button('Save'));
    await user.click(within(screen.getByRole('navigation')).getByText('Home'));
    expect(screen.getByText(/Rs 600 free/)).toBeInTheDocument();
  });

  it('fills in a bank charge with one tap, until one has been saved', async () => {
    seed(opening(500000, 0));
    start();
    await user.click(button('Money out'));
    await user.click(button(/Bank charge/));
    expect(screen.getByLabelText('Category')).toHaveValue('Bank charges');
    await user.type(screen.getByLabelText('Amount'), '20');
    await user.click(screen.getByLabelText('Mine'));
    await user.click(button('Save'));
    await user.click(await screen.findByRole('button', { name: 'Money out' }));
    const group = within(screen.getByRole('group', { name: 'Fill in from before' }));
    expect(group.getAllByRole('button')).toHaveLength(1);
    expect(group.getByRole('button')).toHaveTextContent('Bank chargeMine, Rs 20');
  });

  const plan = { id: 'mehndi', pot: 'other' as const, name: 'Mehndi', budget: 10000000, done: false, createdAt: 1 };
  const openPlan = async (name: RegExp) => {
    await user.click(within(screen.getByRole('navigation')).getByText('Plans'));
    await user.click(button(name));
  };

  it('pays from a plan without asking which pot, and lists the payment', async () => {
    seed(opening(500000, 20000000), makeEntry({ mine: -700, note: 'Taxi' }));
    store.commit([{ op: 'put', table: 'plans', row: plan }]);
    start();
    await openPlan(/Mehndi/);
    expect(screen.getByRole('heading', { name: 'Mehndi' })).toBeInTheDocument();
    await user.click(button('Pay from this plan'));
    expect(screen.getByLabelText("Amma's")).toBeChecked();
    expect(screen.queryByText('Taxi')).not.toBeInTheDocument();
    await user.type(screen.getByLabelText('Amount'), '45,000');
    await user.type(screen.getByLabelText('What was it for?'), 'Decor');
    await user.click(button('Save'));
    expect(await screen.findByText('Rs 55,000 left')).toBeInTheDocument();
    expect(button(/Decor/)).toBeInTheDocument();
    expect(entries().at(-1)).toMatchObject({ kind: 'out', mine: 0, other: -4500000, planId: 'mehndi' });
  });

  it("sends a plan's payments without anything else from the pot", async () => {
    seed(
      opening(500000, 20000000),
      makeEntry({ other: -11000000, note: 'Hall', planId: 'mehndi' }),
      makeEntry({ other: -3300, note: 'Medicine' }),
    );
    store.commit([{ op: 'put', table: 'plans', row: { ...plan, done: true } }]);
    start();
    await openPlan(/Mehndi/);
    expect(screen.queryByRole('button', { name: 'Pay from this plan' })).not.toBeInTheDocument();
    window.matchMedia = vi.fn().mockReturnValue({ matches: false });
    await user.click(button('Send this list'));
    expect(await screen.findByText(/Copied/)).toBeInTheDocument();
    const text = await navigator.clipboard.readText();
    expect(text).toMatch(/Mehndi\nBudget: Rs 100,000\nPaid: Rs 110,000\nOver by: Rs 10,000\n\nPayments:\n- .*Hall: Rs 110,000$/);
  });

  it('goes back to the plans after deleting one from its page', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    seed(opening(500000, 20000000));
    store.commit([{ op: 'put', table: 'plans', row: plan }]);
    start();
    await openPlan(/Mehndi/);
    await user.click(button('Edit plan'));
    await user.click(button('Delete plan'));
    expect(await screen.findByText('New plan')).toBeInTheDocument();
    expect(store.getSnapshot().data.plans).toHaveLength(0);
  });

  it('shows a month for each pot and copies one of them', async () => {
    seed(opening(100000, 200000), makeEntry({ other: -7500, category: 'Functions', date: localDate() }));
    start();
    await user.click(within(screen.getByRole('navigation')).getByText('Summary'));
    const amma = within(screen.getByRole('region', { name: "Amma's" }));
    expect(amma.getByText('Functions')).toBeInTheDocument();
    window.matchMedia = vi.fn().mockReturnValue({ matches: false });
    await user.click(amma.getByRole('button', { name: /Share/ }));
    expect(await amma.findByText(/Copied/)).toBeInTheDocument();
    const text = await navigator.clipboard.readText();
    expect(text).toContain('- Functions: Rs 75');
    expect(text).not.toContain('Rs 1,000');
    expect(button('Later month')).toBeDisabled();
  });

  it('asks before using a connect link', async () => {
    const { pathname } = window.location;
    window.history.replaceState(null, '', `${pathname}#connect=${encodeURIComponent('https://script.google.com/macros/s/other/exec')}&key=${'b'.repeat(64)}`);
    start();
    expect(screen.getByText(/already uses a sheet/)).toBeInTheDocument();
    await user.click(button('Cancel'));
    expect(store.getSnapshot().connection?.url).toContain('/abc/');
    window.history.replaceState(null, '', pathname);
  });

  describe('other banks', () => {
    const meezan = { id: 'meezan', name: 'Meezan' };
    const withMeezan = (...rows: ReturnType<typeof makeEntry>[]) => {
      store.commit([{ op: 'put', table: 'settings', row: bankRow(meezan) }]);
      seed(opening(100000, 500000), makeEntry({ kind: 'opening', mine: 30000, bank: 'meezan' }), ...rows);
    };
    const banks = () => within(screen.getByRole('list', { name: 'Banks' })).getAllByRole('listitem').map((item) => item.textContent);
    const settings = () => user.click(button('Settings'));
    const synced = () => vi.waitFor(() => expect(store.getSnapshot().waiting).toBe(0));

    it('adds a bank with what is in it, refuses the same name, and removes it again', async () => {
      vi.spyOn(window, 'confirm').mockReturnValue(true);
      seed(opening(100000, 500000));
      start();
      expect(screen.queryByRole('list', { name: 'Banks' })).not.toBeInTheDocument();
      await settings();
      await user.type(screen.getByLabelText('Bank name'), ' bahl ');
      await user.type(screen.getByLabelText('In it now'), '300');
      await user.click(button('Add bank'));
      expect(screen.getByRole('alert')).toHaveTextContent('already have a bank');
      await user.clear(screen.getByLabelText('Bank name'));
      await user.type(screen.getByLabelText('Bank name'), 'Meezan');
      await user.click(button('Add bank'));
      await user.click(button('Home'));
      expect(screen.getByText('In all your banks')).toBeInTheDocument();
      expect(banks()).toEqual(['BAHL Rs 6,000', 'Meezan Rs 300']);
      await synced();
      expect(sheet.sync().data.entries[1]).toMatchObject({ kind: 'opening', mine: 30000, other: 0, bank: 'meezan' });
      await settings();
      await user.click(button('Remove Meezan'));
      await synced();
      expect(sheet.sync().data.entries).toHaveLength(1);
      expect(store.getSnapshot().data).toMatchObject({ problems: [], settings: { banks: [] } });
    });

    it('asks for the new script before a bank can be added', async () => {
      const old: typeof fetch = async (...args) => {
        const reply = await (await sheet.fetch(...args)).json();
        delete reply.data.version;
        return new Response(JSON.stringify(reply));
      };
      const storage = demoStorage();
      storage.clear();
      store = new Store(storage, old);
      await store.connect({ url: 'https://script.google.com/macros/s/abc/exec', key: sheet.appKey() });
      seed(opening(100000, 0));
      start();
      await settings();
      expect(screen.queryByLabelText('Bank name')).not.toBeInTheDocument();
      await user.click(button('Copy the new script'));
      expect(await screen.findByText('Copied')).toBeInTheDocument();
      expect(await navigator.clipboard.readText()).toContain('const VERSION = 2');
    });

    it("spends from another bank as Mine, even after Amma's was chosen", async () => {
      withMeezan();
      start();
      await user.click(button('Money out'));
      await user.type(screen.getByLabelText('Amount'), '100');
      await user.click(screen.getByLabelText("Amma's"));
      await user.click(screen.getByLabelText('Meezan'));
      expect(screen.queryByLabelText("Amma's")).not.toBeInTheDocument();
      await user.click(button('Save'));
      expect(await screen.findByRole('list', { name: 'Banks' })).toBeInTheDocument();
      expect(entries()[2]).toMatchObject({ mine: -10000, other: 0, bank: 'meezan' });
      expect(banks()).toEqual(['BAHL Rs 6,000', 'Meezan Rs 200']);
    });

    it("moves money between banks, and asks before using Amma's", async () => {
      const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false);
      withMeezan();
      start();
      await user.click(button('Move'));
      await user.click(screen.getByLabelText('Banks'));
      await user.type(screen.getByLabelText('Amount'), '1500');
      await user.click(button('Save'));
      expect(confirm.mock.calls[0]![0]).toContain('Mine in BAHL would be at −Rs 500');
      expect(entries()).toHaveLength(2);
      await user.clear(screen.getByLabelText('Amount'));
      await user.type(screen.getByLabelText('Amount'), '400');
      await user.click(button('Save'));
      expect(await screen.findByText(/BAHL → Meezan/)).toBeInTheDocument();
      expect(banks()).toEqual(['BAHL Rs 5,600', 'Meezan Rs 700']);
      await user.click(button(/BAHL → Meezan/));
      expect(screen.getByLabelText('Amount')).toHaveValue('400');
      expect(screen.queryByLabelText('Pots')).not.toBeInTheDocument();
    });

    it("saves another bank's message there, and spots the second message about a transfer", async () => {
      withMeezan();
      start('PKR 100.00 paid from your Meezan account to Sara Example. Balance PKR 200.00');
      await user.click(button('Read messages'));
      expect(screen.getByLabelText('Meezan')).toBeChecked();
      expect(screen.getByText(/this app will match the bank: Rs 200/)).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /^Amma's/ })).not.toBeInTheDocument();
      await user.selectOptions(screen.getByLabelText('What was it for?'), 'Other');
      await user.click(button(/^Mine/));
      await vi.waitFor(() => expect(entries()[2]).toMatchObject({ mine: -10000, bank: 'meezan' }));
      cleanup();

      start('BAHL: PKR 400.00 debited from your account');
      await user.click(button('Read messages'));
      await user.click(button('I moved this between my banks'));
      await user.click(button('Save as moved between banks'));
      expect(screen.getByRole('alert')).toHaveTextContent('Choose the other bank');
      await user.click(within(screen.getByRole('group', { name: 'Went to which bank?' })).getByLabelText('Meezan'));
      await user.click(button('Save as moved between banks'));
      await vi.waitFor(() => expect(entries()[3]).toMatchObject({ kind: 'transfer', bank: '', toBank: 'meezan', transfer: 40000 }));
      cleanup();

      start('Meezan: PKR 400.00 credited to your account');
      await user.click(button('Read messages'));
      expect(screen.getByText(/already saved this as BAHL → Meezan/)).toBeInTheDocument();
    });

    it('matches one bank at a time, and renames without losing entries', async () => {
      withMeezan();
      start();
      await user.click(button('Match with bank'));
      await user.click(screen.getByLabelText('Meezan'));
      await user.type(screen.getByLabelText('Balance your bank shows'), '285');
      await user.click(button('Add Rs 15'));
      expect(screen.getByLabelText('Meezan')).toBeChecked();
      await user.click(button('Save'));
      await screen.findByText('This app has Rs 6,000 there.');
      await user.click(screen.getByLabelText('Meezan'));
      expect(screen.getByText('This app has Rs 285 there.')).toBeInTheDocument();
      await settings();
      await user.clear(screen.getByLabelText('Other bank 1'));
      await user.type(screen.getByLabelText('Other bank 1'), 'My Meezan');
      await user.click(button('Save names'));
      await user.click(button('Home'));
      expect(banks()).toEqual(['BAHL Rs 6,000', 'My Meezan Rs 285']);
    });

    it("keeps a plan of Amma's in the main bank", async () => {
      withMeezan();
      store.commit([{ op: 'put', table: 'plans', row: { id: 'p', pot: 'other', name: 'Eid', budget: 1000, done: false, createdAt: 1 } }]);
      start();
      await user.click(within(screen.getByRole('navigation')).getByText('Plans'));
      await user.click(button(/Eid/));
      await user.click(button('Pay from this plan'));
      expect(screen.queryByText('Which bank?')).not.toBeInTheDocument();
    });
  });
});
