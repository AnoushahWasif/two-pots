import { useState } from 'react';

import type { Ledger, Pot } from '../domain/ledger';
import { makeStatement } from '../domain/statement';
import { Choice, potOptions, Problem, saveFile } from './parts';

export function StatementCard({ ledger, range, title }: { ledger: Ledger; range: { from: string; to: string }; title: string }) {
  const [pot, setPot] = useState<Pot | 'all'>('all');
  const [busy, setBusy] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [problem, setProblem] = useState('');

  async function download() {
    setBusy(true);
    setProblem('');
    try {
      // Loaded only when it's wanted: it's bigger than the rest of the app.
      const { makePdf } = await import('../pdf/make');
      const made = await makePdf(makeStatement(ledger, pot === 'all' ? null : pot, range));
      saveFile(made, made.name);
      setFile(made);
    } catch (error) {
      console.error(error);
      setProblem("Couldn't make the PDF. The first time needs internet, so check your connection and try again.");
    }
    setBusy(false);
  }

  async function share(made: File) {
    try {
      await navigator.share({ files: [made] });
    } catch (error) {
      if ((error as Error).name !== 'AbortError') setProblem("Couldn't share it from here. It's in your downloads.");
    }
  }

  return (
    <section className="card stack" aria-label="Statement">
      <h2>Statement</h2>
      <p>A PDF for {title}, with the totals, where the money went and every payment.</p>
      <Choice<Pot | 'all'>
        label="For"
        options={[{ value: 'all', label: 'Both' }, ...potOptions(ledger.settings)]}
        value={pot}
        onChange={(next) => {
          setPot(next);
          setFile(null);
        }}
      />
      <Problem>{problem}</Problem>
      <button type="button" className="primary" disabled={busy} onClick={() => void download()}>
        {busy ? 'Making it…' : 'Download PDF'}
      </button>
      <div role="status" className="stack">
        {file && <p className="hint">Saved to your downloads as {file.name}</p>}
      </div>
      {file && 'canShare' in navigator && navigator.canShare({ files: [file] }) && (
        <button type="button" onClick={() => void share(file)}>
          Share PDF
        </button>
      )}
    </section>
  );
}
