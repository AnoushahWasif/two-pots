import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { demoStorage } from '../src/data/demo';
import { Store } from '../src/data/store';
import { localDate } from '../src/domain/dates';
import { App } from '../src/ui/App';
import { fakeSheet } from './fakeSheet';
import { makeEntry, opening } from './make';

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
    expect(screen.getByText(/your pots will match the bank: Rs 7,550/)).toBeInTheDocument();
    await user.click(button('Mine'));
    expect(await screen.findByText('In the bank')).toBeInTheDocument();
    expect(entries()[1]).toMatchObject({ kind: 'out', mine: -245000, date: localDate(), note: 'Shop' });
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

  it('opens the empty form when something else was copied, without showing it', async () => {
    seed(opening(1000000, 0));
    start();
    await navigator.clipboard.writeText('my-password');
    await user.click(button('Paste message'));
    expect(await screen.findByLabelText('Bank messages')).toHaveValue('');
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
});
