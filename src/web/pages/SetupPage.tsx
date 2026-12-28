import { type FormEvent, useState } from 'react';
import type { Currency } from '../../shared/types.ts';
import { api, useAction } from '../api.ts';
import { Dialog, Field, Notice, TableBox } from '../components/ui.tsx';
import { count, day } from '../display.ts';
import { useShared } from '../reference.tsx';

const EMPTY = { code: '', name: '', currency: '', rateToUsd: '' };

export function SetupPage() {
  const { reference, reloadReference, session } = useShared();
  const [form, setForm] = useState(EMPTY);
  const [resetting, setResetting] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const adding = useAction();
  const reset = useAction();
  const knownCurrency = reference.currencies.some((c) => c.code === form.currency.toUpperCase());

  const saved = (message: string) => {
    setDone(message);
    reloadReference();
  };
  const addCountry = (event: FormEvent) => {
    event.preventDefault();
    adding.run(async () => {
      await api('/api/countries', { method: 'POST', json: { ...form, rateToUsd: knownCurrency || !form.rateToUsd ? undefined : Number(form.rateToUsd) } });
      setForm(EMPTY);
      saved(`${form.name} added.`);
    });
  };
  return (
    <>
      <h1>Rates &amp; countries</h1>
      {done && <Notice kind="good">{done}</Notice>}
      <div className="pair even">
        <section className="card">
          <h2>Exchange rates</h2>
          <p className="muted">Used to compare and add up pay across countries. Nobody’s salary changes with them.</p>
          <TableBox label="Exchange rates">
            <table>
              <thead><tr><th>Currency</th><th>1 unit in USD</th><th>Updated</th></tr></thead>
              <tbody>{reference.currencies.map((currency) => <RateRow key={currency.code} currency={currency} onSaved={saved} />)}</tbody>
            </table>
          </TableBox>
        </section>
        <section className="card">
          <h2>Countries</h2>
          <TableBox label="Countries">
            <table>
              <thead><tr><th>Country</th><th>Code</th><th>Currency</th><th className="num">People now</th></tr></thead>
              <tbody>{reference.countries.map((c) => <tr key={c.code}><th scope="row">{c.name}</th><td>{c.code}</td><td>{c.currency}</td><td className="num">{count(c.headcount)}</td></tr>)}</tbody>
            </table>
          </TableBox>
          <h3>Add a country</h3>
          <form className="stack" onSubmit={addCountry}>
            <div className="grid">
              <Field label="Name"><input required maxLength={60} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
              <Field label="Two-letter code"><input required maxLength={2} value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} /></Field>
              <Field label="Currency code"><input required maxLength={3} value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value })} /></Field>
              {form.currency.length === 3 && !knownCurrency && (
                <Field label={`1 ${form.currency.toUpperCase()} in USD`}><input type="number" step="any" min="0.000001" required value={form.rateToUsd} onChange={(e) => setForm({ ...form, rateToUsd: e.target.value })} /></Field>
              )}
            </div>
            {adding.error && <Notice kind="error">{adding.error.message}</Notice>}
            <div className="row"><button type="submit" disabled={adding.busy}>Add country</button></div>
          </form>
        </section>
      </div>
      {session.demo && (
        <section className="card">
          <h2>Demo data</h2>
          <p>Puts back the original 10,000 made-up employees, rates and countries. Everything entered since is lost.</p>
          <button type="button" onClick={() => setResetting(true)}>Reset demo data</button>
        </section>
      )}
      {resetting && (
        <Dialog title="Reset demo data?" onClose={() => setResetting(false)}>
          <div className="stack">
            <p>Everything entered since the demo was loaded will be deleted, also by other visitors.</p>
            {reset.error && <Notice kind="error">{reset.error.message}</Notice>}
            <div className="row">
              <button type="button" className="primary" disabled={reset.busy} onClick={() => reset.run(async () => {
                await api('/api/demo/reset', { method: 'POST' });
                setResetting(false);
                saved('The demo data is back to its original state.');
              })}>{reset.busy ? 'Resetting…' : 'Delete and reset'}</button>
            </div>
          </div>
        </Dialog>
      )}
    </>
  );
}

function RateRow({ currency, onSaved }: { currency: Currency; onSaved: (message: string) => void }) {
  const [text, setText] = useState<string | null>(null);
  const { busy, error, run } = useAction();
  const save = (event: FormEvent) => {
    event.preventDefault();
    run(async () => {
      await api(`/api/currencies/${currency.code}`, { method: 'PUT', json: { rateToUsd: Number(text) } });
      setText(null);
      onSaved(`Rate for ${currency.code} saved.`);
    });
  };
  return (
    <tr>
      <th scope="row">{currency.code}</th>
      <td>
        {currency.code === 'USD' ? '1' : (
          <form className="rate" onSubmit={save}>
            <input type="number" step="any" min="0.000001" required aria-label={`1 ${currency.code} in USD`} value={text ?? currency.rateToUsd} onChange={(e) => setText(e.target.value)} />
            {text !== null && Number(text) !== currency.rateToUsd && <button type="submit" disabled={busy}>Save</button>}
          </form>
        )}
        {error && <small className="problem">{error.message}</small>}
      </td>
      <td className="muted">{day(currency.updatedAt)}</td>
    </tr>
  );
}
