import { type FormEvent, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { formatPercent, formatCents } from '../../shared/format.ts';
import { type EmployeeRow, REASONS, type ReviewPreview } from '../../shared/types.ts';
import { api, useAction, useApi } from '../api.ts';
import { PEOPLE_FILTERS, PeopleFilters, useUrlFilters } from '../components/Filters.tsx';
import { Dialog, Field, Notice, Pager, TableBox } from '../components/ui.tsx';
import { count, day, people, query, wholeMoney } from '../display.ts';
import { useCountryName, useShared } from '../reference.tsx';

const PAGE_SIZE = 50;
const FILTER_KEYS = [...PEOPLE_FILTERS, 'q', 'status', 'pay'] as const;
const COLUMNS = [
  ['name', 'Name'], ['employeeNo', 'ID'], ['country', 'Country'], ['department', 'Department'],
  ['jobTitle', 'Job title'], ['level', 'Level'], ['hireDate', 'Hired'], ['salary', 'Annual salary'],
] as const;

export function EmployeesPage() {
  const { params, get, set } = useUrlFilters();
  const countryName = useCountryName();
  const [reviewing, setReviewing] = useState(false);
  const [done, setDone] = useState<string | null>(null);

  // Without a choice in the address the list shows who works here now; "all" asks for everybody.
  const status = get('status') || 'active';
  const filters = { ...Object.fromEntries(FILTER_KEYS.map((key) => [key, get(key)])), status: status === 'all' ? '' : status };
  const sort = get('sort') || 'name';
  const dir = get('dir') || 'asc';
  const page = Math.max(1, Number(get('page')) || 1);
  const { data, error, loading, reload } = useApi<{ rows: EmployeeRow[]; total: number }>(
    `/api/employees${query({ ...filters, sort, dir, page, pageSize: PAGE_SIZE })}`,
  );
  const exportUrl = (format: string) => `/api/employees/export${query({ ...filters, sort, dir, format })}`;
  const isFiltered = FILTER_KEYS.some((key) => params.has(key));

  return (
    <>
      <div className="page-head">
        <h1>Employees</h1>
        <div className="row">
          <Link className="button primary" to="/employees/new">Add employee</Link>
          <button type="button" disabled={!data?.total || status !== 'active'} title={status === 'active' ? undefined : 'Only people who work here now can get a raise'} onClick={() => setReviewing(true)}>
            Give a raise to {data ? `these ${count(data.total)}` : 'these'}
          </button>
          <a className="button" href={exportUrl('xlsx')} download>Export to Excel</a>
          <a className="button" href={exportUrl('csv')} download>Export CSV</a>
        </div>
      </div>
      <div className="filters">
        <SearchBox value={get('q')} onSearch={(q) => set({ q }, { replace: true })} />
        <PeopleFilters get={get} set={set} />
        <Field label="Status">
          <select value={status} onChange={(e) => set({ status: e.target.value })}>
            <option value="active">Works here now</option>
            <option value="upcoming">Starts later</option>
            <option value="left">Has left</option>
            <option value="all">Everybody</option>
          </select>
        </Field>
        <Field label="Pay">
          <select value={get('pay')} onChange={(e) => set({ pay: e.target.value })}>
            <option value="">Any</option>
            <option value="below">Below 80% of peers</option>
            <option value="above">Above 125% of peers</option>
            <option value="unchanged">No change in 18 months</option>
          </select>
        </Field>
        {isFiltered && <button type="button" onClick={() => set(Object.fromEntries(FILTER_KEYS.map((key) => [key, null])))}>Clear filters</button>}
      </div>
      {done && <Notice kind="good">{done}</Notice>}
      {error && <Notice kind="error">{error}</Notice>}
      {!data && !error && <p className="loading">Loading…</p>}
      {data && (
        <>
          <p className="muted" role="status">{people(data.total)}</p>
          {data.total === 0 ? <p className="card empty">Nobody matches. Clear a filter or change the search.</p> : (
            <div className={loading ? 'refreshing' : undefined}>
              <TableBox label="Employees">
                <table className="lines">
                  <thead>
                    <tr>
                      {COLUMNS.map(([key, name]) => (
                        <th key={key} className={key === 'salary' ? 'num' : undefined} aria-sort={sort === key ? (dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
                          <button type="button" className="link" onClick={() => set({ sort: key, dir: sort === key ? (dir === 'asc' ? 'desc' : 'asc') : key === 'salary' ? 'desc' : 'asc' }, { replace: true })}>
                            {name}{sort === key ? (dir === 'asc' ? ' ↑' : ' ↓') : ''}
                          </button>
                        </th>
                      ))}
                      <th className="num">In USD</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.rows.map((row) => (
                      <tr key={row.id}>
                        <th scope="row">
                          <Link to={`/employees/${row.id}`}>{row.firstName} {row.lastName}</Link>
                          {row.status !== 'active' && <span className="tag">{row.status === 'left' ? 'left' : 'starts later'}</span>}
                        </th>
                        <td>{row.employeeNo}</td>
                        <td>{countryName(row.country)}</td>
                        <td>{row.department}</td>
                        <td>{row.jobTitle}</td>
                        <td>{row.level}</td>
                        <td>{day(row.hireDate)}</td>
                        <td className="num">{row.salaryCents === null ? '–' : formatCents(row.salaryCents, row.currency!)}</td>
                        <td className="num muted">{row.salaryUsdCents === null ? '–' : count(Math.round(row.salaryUsdCents / 100))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableBox>
              <Pager page={page} pageSize={PAGE_SIZE} total={data.total} onPage={(next) => set({ page: String(next) })} />
            </div>
          )}
        </>
      )}
      {reviewing && (
        <ReviewDialog
          filters={{ ...filters, status: 'active' }}
          onClose={() => setReviewing(false)}
          onDone={(message) => {
            setReviewing(false);
            setDone(message);
            reload();
          }}
        />
      )}
    </>
  );
}

function SearchBox({ value, onSearch }: { value: string; onSearch: (text: string) => void }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  useEffect(() => {
    if (text.trim() === value) return;
    const timer = setTimeout(() => onSearch(text.trim()), 250);
    return () => clearTimeout(timer);
    // Only typing starts the timer; the handler is new on every render.
  }, [text]);
  return (
    <Field label="Search">
      <input type="search" placeholder="Name, ID or email" value={text} onChange={(e) => setText(e.target.value)} />
    </Field>
  );
}

function ReviewDialog({ filters, onClose, onDone }: { filters: Record<string, string>; onClose: () => void; onDone: (message: string) => void }) {
  const { today } = useShared().reference;
  const [form, setForm] = useState({ percent: '3', effectiveFrom: today, reason: 'Annual review' });
  const [preview, setPreview] = useState<ReviewPreview | null>(null);
  const { busy, error, run } = useAction();
  const review = () => ({
    ...form,
    percent: Number(form.percent),
    filters: Object.fromEntries(Object.entries(filters).filter(([, value]) => value)),
  });
  const edit = (change: Partial<typeof form>) => {
    setForm({ ...form, ...change });
    setPreview(null);
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    run(async () => setPreview(await api<ReviewPreview>('/api/review/preview', { method: 'POST', json: review() })));
  };
  const apply = () =>
    run(async () => {
      const result = await api<{ people: number }>('/api/review/apply', { method: 'POST', json: { ...review(), planHash: preview!.planHash } });
      onDone(`${people(result.people)} will be paid ${form.percent}% more from ${day(form.effectiveFrom)}.`);
    });
  return (
    <Dialog title="Give a raise to everyone in this list" onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        <div className="row">
          <Field label="Raise in percent">
            <input type="number" min="0.1" max="30" step="0.01" required value={form.percent} onChange={(e) => edit({ percent: e.target.value })} />
          </Field>
          <Field label="Starts on">
            <input type="date" required value={form.effectiveFrom} onChange={(e) => edit({ effectiveFrom: e.target.value })} />
          </Field>
          <Field label="Reason">
            <select value={form.reason} onChange={(e) => edit({ reason: e.target.value })}>
              {REASONS.filter((r) => r !== 'Import' && r !== 'Starting salary').map((reason) => <option key={reason}>{reason}</option>)}
            </select>
          </Field>
        </div>
        {error && <Notice kind="error">{error.message}</Notice>}
        {!preview && <button type="submit" className="primary" disabled={busy}>{busy ? 'Working it out…' : 'Preview'}</button>}
      </form>
      {preview && (
        <div className="stack">
          <p>
            <strong>{people(preview.people)}</strong> get {form.percent}% more, rounded to whole units. Their annual payroll goes from {wholeMoney(preview.beforeUsdCents, 'USD')} to{' '}
            {wholeMoney(preview.afterUsdCents, 'USD')} ({formatPercent(preview.beforeUsdCents ? ((preview.afterUsdCents - preview.beforeUsdCents) / preview.beforeUsdCents) * 100 : 0, { sign: true, digits: 2 })}).
          </p>
          {preview.skipped > 0 && <Notice kind="warning">{people(preview.skipped)} skipped: their pay already changes on or after this day, or they are not employed then.</Notice>}
          {preview.sample.length > 0 && (
            <TableBox label="Examples">
              <table>
                <thead><tr><th>For example</th><th className="num">Before</th><th className="num">After</th></tr></thead>
                <tbody>
                  {preview.sample.map((row) => (
                    <tr key={row.employeeNo}><th scope="row">{row.name}</th><td className="num">{formatCents(row.beforeCents, row.currency)}</td><td className="num">{formatCents(row.afterCents, row.currency)}</td></tr>
                  ))}
                </tbody>
              </table>
            </TableBox>
          )}
          <button type="button" className="primary" disabled={busy || preview.people === 0} onClick={apply}>
            {busy ? 'Saving…' : `Raise the pay of ${people(preview.people)}`}
          </button>
        </div>
      )}
    </Dialog>
  );
}
