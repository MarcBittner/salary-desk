import { type FormEvent, useState } from 'react';
import { Link } from 'react-router';
import { type ImportIssue, type ImportPreview, GENDERS, LEVELS } from '../../shared/types.ts';
import { api, useAction } from '../api.ts';
import { Field, Notice, TableBox } from '../components/ui.tsx';
import { count, day, people, query, wholeMoney } from '../display.ts';
import { useShared } from '../reference.tsx';

export function ImportPage() {
  const { reference, reloadReference } = useShared();
  const [file, setFile] = useState<File | null>(null);
  const [effectiveFrom, setEffectiveFrom] = useState(reference.today);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [inputKey, setInputKey] = useState(0);
  const { busy, error, run, clear } = useAction();

  const startOver = () => {
    setPreview(null);
    setDone(null);
    clear();
  };
  const check = (event: FormEvent) => {
    event.preventDefault();
    setDone(null);
    run(async () => setPreview(await api<ImportPreview>(`/api/import/preview${query({ filename: file!.name, effectiveFrom })}`, { method: 'POST', file: file! })));
  };
  const apply = () =>
    run(async () => {
      const result = await api<{ created: number; updated: number }>(
        `/api/import/apply${query({ filename: file!.name, effectiveFrom, planHash: preview!.planHash })}`, { method: 'POST', file: file! },
      );
      setPreview(null);
      setFile(null);
      setInputKey((key) => key + 1);
      setDone(`Imported: ${count(result.created)} added, ${count(result.updated)} changed.`);
      reloadReference();
    });
  const changes = preview ? preview.created + preview.updated : 0;

  return (
    <>
      <h1>Import from Excel</h1>
      <div className="pair even">
        <form className="card stack" onSubmit={check}>
          <Field label="Excel workbook (.xlsx, first sheet) or CSV, up to 8 MB">
            <input key={inputKey} type="file" accept=".xlsx,.csv" required onChange={(e) => { setFile(e.target.files?.[0] ?? null); startOver(); }} />
          </Field>
          <Field label="New salaries start on"><input type="date" required value={effectiveFrom} onChange={(e) => { setEffectiveFrom(e.target.value); startOver(); }} /></Field>
          <div className="row"><button type="submit" className="primary" disabled={busy || !file}>{busy && !preview ? 'Checking…' : 'Check the file'}</button></div>
          <p className="muted">Checking changes nothing. You see what the import would do and then decide.</p>
        </form>
        <section className="card">
          <h2>How to prepare the file</h2>
          <ol>
            <li><a href="/api/employees/export?format=xlsx&status=active" download>Download the current employees</a>.</li>
            <li>Change salaries or details in Excel, or add rows for new people.</li>
            <li>Import it here. People not in the file and empty cells stay as they are.</li>
          </ol>
          <details>
            <summary>What the columns accept</summary>
            <p>People are recognised by <strong>Employee ID</strong>. Salaries are annual, written 55000, 55000.50 or 55,000.50. Hire dates are Excel dates or YYYY-MM-DD.
              Country is a two-letter code such as {reference.countries[0]?.code}; level is {LEVELS[0]} to {LEVELS.at(-1)}; gender is {GENDERS.join(', ')}.
              Without a currency, new people get the one of their country.</p>
          </details>
        </section>
      </div>
      {done && <Notice kind="good">{done} <Link to="/employees">See employees</Link> or <Link to="/log">the change log</Link>.</Notice>}
      {error && <Notice kind="error">{error.message}</Notice>}
      {preview && (
        <section className="card stack">
          <h2>What this file would do</h2>
          <p>
            Of {count(preview.rows)} rows, <strong>{count(preview.created)} are new</strong>, <strong>{count(preview.updated)} change</strong> ({count(preview.salaryChanges)} of them their salary) and {count(preview.unchanged)} stay as they are.
            {preview.payrollDeltaUsdCents !== 0 && <> Annual payroll {preview.payrollDeltaUsdCents > 0 ? 'rises' : 'falls'} by about <strong>{wholeMoney(Math.abs(preview.payrollDeltaUsdCents), 'USD')}</strong> from {day(preview.effectiveFrom)}.</>}
          </p>
          {preview.errorCount > 0 && (
            <>
              <Notice kind="error">{count(preview.errorCount)} {preview.errorCount === 1 ? 'problem' : 'problems'} to fix in the file. Nothing can be imported until then.</Notice>
              <Issues title="Problems" issues={preview.errors} total={preview.errorCount} />
            </>
          )}
          {preview.warningCount > 0 && (
            <>
              <Notice kind="warning">{count(preview.warningCount)} {preview.warningCount === 1 ? 'thing' : 'things'} to look at. These do not stop the import.</Notice>
              <Issues title="Please look at" issues={preview.warnings} total={preview.warningCount} />
            </>
          )}
          {preview.sample.length > 0 && (
            <TableBox label="Changes">
              <table>
                <thead><tr><th className="num">Row</th><th>Person</th><th>Change</th></tr></thead>
                <tbody>
                  {preview.sample.map((change) => (
                    <tr key={change.row}><td className="num">{change.row}</td><th scope="row">{change.name} <span className="tag">{change.kind}</span></th><td>{change.changes.map((text) => <div key={text}>{text}</div>)}</td></tr>
                  ))}
                </tbody>
              </table>
            </TableBox>
          )}
          {changes > preview.sample.length && <p className="muted">The first {preview.sample.length} of {count(changes)} changes are shown.</p>}
          {preview.errorCount === 0 && (changes > 0
            ? <div className="row"><button type="button" className="primary" disabled={busy} onClick={apply}>{busy ? 'Importing…' : `Import changes for ${people(changes)}`}</button></div>
            : <p>There is nothing to import: everything in the file is already stored.</p>)}
        </section>
      )}
    </>
  );
}

function Issues({ title, issues, total }: { title: string; issues: ImportIssue[]; total: number }) {
  return (
    <>
      <TableBox label={title}>
        <table>
          <thead><tr><th className="num">Row</th><th>Employee ID</th><th>{title}</th></tr></thead>
          <tbody>{issues.map((issue, i) => <tr key={i}><td className="num">{issue.row}</td><td>{issue.employeeNo}</td><td>{issue.message}</td></tr>)}</tbody>
        </table>
      </TableBox>
      {total > issues.length && <p className="muted">The first {issues.length} of {count(total)} are shown.</p>}
    </>
  );
}
