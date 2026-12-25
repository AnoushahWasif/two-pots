import { useState, type FormEvent } from 'react';

import { newestFirst, planSpent, planText, potName, type Entry, type Ledger, type Plan, type Pot } from '../domain/ledger';
import { parseAmount, rupees } from '../domain/money';
import type { EntryDraft } from './EntryForm';
import { EntryList } from './EntryList';
import { AmountField, amountText, Choice, Field, potOptions, Problem, ShareButton } from './parts';

export function PlanRow({ plan, ledger, onOpen }: { plan: Plan; ledger: Ledger; onOpen: () => void }) {
  const spent = planSpent(plan, ledger.entries);
  const left = plan.budget - spent;
  return (
    <button type="button" className="card plan" onClick={onOpen}>
      <span className="line">
        <strong>{plan.name}</strong>
        <span>{plan.done ? 'Done' : left >= 0 ? `${rupees(left)} left` : `${rupees(-left)} over`}</span>
      </span>
      <PlanBar plan={plan} spent={spent} />
      <span className="hint">
        {potName(ledger.settings, plan.pot)}: {rupees(spent)} spent of {rupees(plan.budget)}
      </span>
    </button>
  );
}

function PlanBar({ plan, spent }: { plan: Plan; spent: number }) {
  return (
    <span className={`bar ${plan.pot}`} aria-hidden="true">
      <span style={{ width: `${Math.min(100, Math.max(0, (spent / plan.budget) * 100))}%` }} />
    </span>
  );
}

type PlanPageProps = { plan: Plan; ledger: Ledger; openEntry: (entry: Entry) => void; onPay: (draft: EntryDraft) => void; onEdit: () => void };

export function PlanPage({ plan, ledger, openEntry, onPay, onEdit }: PlanPageProps) {
  const payments = newestFirst(ledger.entries.filter((entry) => entry.planId === plan.id));
  const spent = planSpent(plan, ledger.entries);
  const left = plan.budget - spent;
  return (
    <div className="stack">
      <section className={`card stack month ${plan.pot}`} aria-label={plan.name}>
        <h3>{left >= 0 ? `${rupees(left)} left` : `${rupees(-left)} over`}</h3>
        <PlanBar plan={plan} spent={spent} />
        <dl>
          <div>
            <dt>Budget</dt>
            <dd>{rupees(plan.budget)}</dd>
          </div>
          <div>
            <dt>Paid from {potName(ledger.settings, plan.pot)}</dt>
            <dd>{rupees(spent)}</dd>
          </div>
        </dl>
        {plan.done ? (
          <p className="hint">This plan is done. Edit it to use it again.</p>
        ) : (
          <button type="button" className="primary" onClick={() => onPay({ kind: 'out', planId: plan.id, category: payments[0]?.category ?? '' })}>
            Pay from this plan
          </button>
        )}
        <ShareButton label="Send this list" text={() => planText(plan, ledger.entries)} />
      </section>
      <h2>Payments</h2>
      <EntryList entries={payments} settings={ledger.settings} openEntry={openEntry} />
      <button type="button" onClick={onEdit}>
        Edit plan
      </button>
    </div>
  );
}

export function PlanForm({ ledger, plan, onSave, onDelete }: { ledger: Ledger; plan?: Plan; onSave: (plan: Plan) => void; onDelete?: () => void }) {
  const [name, setName] = useState(plan?.name ?? '');
  const [budget, setBudget] = useState(amountText(plan?.budget ?? 0));
  const [pot, setPot] = useState<Pot | null>(plan?.pot ?? null);
  const [done, setDone] = useState(plan?.done ?? false);
  const [problem, setProblem] = useState('');
  // Spending already recorded came from this pot, so the plan can't switch to the other one.
  const used = plan ? ledger.entries.some((entry) => entry.planId === plan.id) : false;

  function submit(event: FormEvent) {
    event.preventDefault();
    const size = parseAmount(budget);
    if (!name.trim()) return setProblem('Give the plan a name.');
    if (!size) return setProblem('Type an amount above 0.');
    if (!pot) return setProblem('Choose a pot.');
    onSave({ id: plan?.id ?? crypto.randomUUID(), createdAt: plan?.createdAt ?? Date.now(), name: name.trim(), budget: size, pot, done });
  }

  return (
    <form onSubmit={submit} className="stack">
      <Field label="Name">
        {(id) => <input id={id} maxLength={60} placeholder="Application fee" value={name} onChange={(e) => setName(e.target.value)} />}
      </Field>
      <AmountField label="Set aside" value={budget} onChange={setBudget} />
      {used ? (
        <p className="hint">Pot: {potName(ledger.settings, plan!.pot)}. It can&apos;t change once money is spent on the plan.</p>
      ) : (
        <Choice<Pot> label="From which pot?" options={potOptions(ledger.settings)} value={pot} onChange={setPot} />
      )}
      {plan && (
        <label className="check">
          <input type="checkbox" checked={done} onChange={(e) => setDone(e.target.checked)} />
          <span>Done: free up anything left</span>
        </label>
      )}
      <Problem>{problem}</Problem>
      <button className="primary">Save</button>
      {onDelete && (
        <button type="button" className="danger" onClick={onDelete}>
          Delete plan
        </button>
      )}
    </form>
  );
}
