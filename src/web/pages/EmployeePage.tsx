import { type FormEvent, useState } from 'react';
import { Link, useParams } from 'react-router';
import { formatCents, formatPercent } from '../../shared/format.ts';
import { convertCents, parseAmountToCents, percentChange } from '../../shared/money.ts';
import { type AuditEntry, type EmployeeDetail, LARGE_CHANGE_PERCENT, LEVEL_NAMES, type PeerComparison, REASONS, type SalaryRecord } from '../../shared/types.ts';
import { api, useAction, useApi } from '../api.ts';
import { RangeBar } from '../components/charts.tsx';
import { EMPTY_PROFILE, type ProfileForm, ProfileFields } from '../components/ProfileFields.tsx';
import { Dialog, Field, Notice, TableBox } from '../components/ui.tsx';
import { day, people, wholeMoney } from '../display.ts';
import { useCountryName, useShared } from '../reference.tsx';

type Panel = 'salary' | 'profile' | 'leaving' | null;

export function EmployeePage() {
  const id = useParams().id!;
  // A new person means a new page state: open dialogs and messages belong to the one before.
  return <Employee key={id} id={id} />;
}

function Employee({ id }: { id: string }) {
  const { data, error, reload } = useApi<EmployeeDetail>(`/api/employees/${encodeURIComponent(id)}`);
  const log = useApi<{ entries: AuditEntry[] }>(`/api/audit?employeeId=${encodeURIComponent(id)}`);
  const { reloadReference } = useShared();
  const countryName = useCountryName();
  const [panel, setPanel] = useState<Panel>(null);
  const [withdrawing, setWithdrawing] = useState<SalaryRecord | null>(null);
  const [done, setDone] = useState<string | null>(null);

  if (error) return <><Notice kind="error">{error}</Notice><p><Link to="/employees">← Employees</Link></p></>;
  if (!data) return <p className="loading">Loading…</p>;
  const { employee, history, peers } = data;
  const saved = (message: string) => {
    setPanel(null);
    setWithdrawing(null);
    setDone(message);
    reload();
    log.reload();
    reloadReference();
  };
  const close = () => {
    setPanel(null);
    // After a conflict the dialog asks for a reload; closing it already brings the newest state.
    reload();
  };
  const next = history.findLast((record) => record.state === 'scheduled');

  return (
    <>
      <p><Link to="/employees">← Employees</Link></p>
      <div className="page-head">
        <div>
          <h1>{employee.firstName} {employee.lastName}</h1>
          <p className="muted">
            {employee.jobTitle}, {employee.level} {LEVEL_NAMES[employee.level]} · {employee.department} · {countryName(employee.country)}
          </p>
        </div>
        <div className="row">
          <button type="button" className="primary" onClick={() => setPanel('salary')}>Change salary</button>
          <button type="button" onClick={() => setPanel('profile')}>Edit details</button>
          <button type="button" onClick={() => setPanel('leaving')}>{employee.leftDate ? 'Change last day' : 'Record leaving'}</button>
        </div>
      </div>
      {done && <Notice kind="good">{done}</Notice>}
      {employee.leftDate && <Notice kind="warning">{employee.status === 'left' ? 'Left' : 'Leaves'}; last day {day(employee.leftDate)}.</Notice>}

      <div className="pair even">
        <section className="card">
          <h2>{employee.status === 'left' ? 'Last salary' : employee.status === 'upcoming' ? 'Starting salary' : 'Salary now'}</h2>
          {employee.salaryCents === null ? <p className="empty">No salary has started yet.</p> : (
            <>
              <p className="figure">{formatCents(employee.salaryCents, employee.currency!)}</p>
              <p className="muted">a year since {day(employee.salarySince!)}{employee.currency !== 'USD' && ` · about ${wholeMoney(employee.salaryUsdCents, 'USD')}`}</p>
            </>
          )}
          {next && <p>Changes to <strong>{formatCents(next.amountCents, next.currency)}</strong> on {day(next.effectiveFrom)}.</p>}
        </section>
        <section className="card">
          <h2>Against peers</h2>
          <Peers peers={peers} salary={employee.salaryCents} />
        </section>
      </div>

      <section className="card">
        <h2>Salary history</h2>
        <TableBox label="Salary history">
          <table className="lines">
            <thead><tr><th>From</th><th className="num">Annual salary</th><th className="num">Change</th><th>Reason</th><th>Note</th><th>Entered</th><th /></tr></thead>
            <tbody>
              {history.map((record) => (
                <tr key={record.id} className={record.state === 'withdrawn' || record.state === 'superseded' ? 'void' : undefined}>
                  <th scope="row">{day(record.effectiveFrom)}{record.state !== 'past' && <span className={`tag ${record.state}`}>{record.state === 'superseded' ? 'replaced' : record.state}</span>}</th>
                  <td className="num amount">{formatCents(record.amountCents, record.currency)}</td>
                  <td className="num">{record.changePercent === null ? '' : formatPercent(record.changePercent, { sign: true })}</td>
                  <td>{record.reason}</td>
                  <td className="note">{record.note}</td>
                  <td className="muted">{day(record.createdAt)}, {record.createdBy}</td>
                  <td>{(record.state === 'scheduled' || record.state === 'current') && history.filter((r) => !r.withdrawnAt).length > 1 && record.reason !== 'Starting salary' && (
                    <button type="button" onClick={() => setWithdrawing(record)}>Withdraw</button>
                  )}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableBox>
      </section>

      <div className="pair even">
        <section className="card">
          <h2>Details</h2>
          <dl className="facts">
            <div><dt>Employee ID</dt><dd>{employee.employeeNo}</dd></div>
            <div><dt>Email</dt><dd>{employee.email}</dd></div>
            <div><dt>Hired</dt><dd>{day(employee.hireDate)}</dd></div>
            <div><dt>Gender</dt><dd>{employee.gender}</dd></div>
          </dl>
        </section>
        <section className="card">
          <h2>What was changed here</h2>
          {log.data?.entries.length === 0 && <p className="empty">Nothing since this person was loaded.</p>}
          <ul className="log">
            {log.data?.entries.map((entry) => <li key={entry.id}><span className="muted">{day(entry.at)}, {entry.actor}</span> {entry.summary}</li>)}
          </ul>
        </section>
      </div>

      {panel === 'salary' && <SalaryDialog detail={data} onClose={close} onSaved={saved} />}
      {panel === 'profile' && <ProfileDialog detail={data} onClose={close} onSaved={saved} />}
      {panel === 'leaving' && <LeavingDialog detail={data} onClose={close} onSaved={saved} />}
      {withdrawing && <WithdrawDialog detail={data} record={withdrawing} onClose={() => setWithdrawing(null)} onSaved={saved} />}
    </>
  );
}

function Peers({ peers, salary }: { peers: PeerComparison | null; salary: number | null }) {
  if (!peers || salary === null) return <p className="empty">Only people who work here now are compared.</p>;
  if (peers.ratio === null) return <p className="empty">Only {people(peers.size)} in this country, department and level: too few to compare.</p>;
  const { currency } = peers;
  return (
    <>
      <p className="figure">{formatPercent(peers.ratio, { digits: 0 })} <small>of the median</small></p>
      <RangeBar
        pay={{ p25: peers.p25Cents, median: peers.medianCents, p75: peers.p75Cents }} scaleMax={Math.max(peers.maxCents!, salary) * 1.03} marker={salary}
        label={`This salary ${wholeMoney(salary, currency)}; the middle half of peers earns ${wholeMoney(peers.p25Cents, currency)} to ${wholeMoney(peers.p75Cents, currency)}`}
      />
      <p className="muted">
        {people(peers.size)} in the same country, department and level. Median {wholeMoney(peers.medianCents, currency)}; the middle half earns {wholeMoney(peers.p25Cents, currency)} to{' '}
        {wholeMoney(peers.p75Cents, currency)}. The dot is this salary.
      </p>
    </>
  );
}

interface DialogProps {
  detail: EmployeeDetail;
  onClose: () => void;
  onSaved: (message: string) => void;
}

function SalaryDialog({ detail: { employee, history }, onClose, onSaved }: DialogProps) {
  const { currencies, today } = useShared().reference;
  const [form, setForm] = useState({ amount: '', currency: employee.currency ?? 'USD', effectiveFrom: today, reason: 'Annual review', note: '' });
  const [confirmLarge, setConfirmLarge] = useState(false);
  const { busy, error, run } = useAction();
  const edit = (change: Partial<typeof form>) => {
    setForm({ ...form, ...change });
    setConfirmLarge(false);
  };

  const parsed = parseAmountToCents(form.amount);
  const base = history.find((r) => r.state !== 'withdrawn' && r.state !== 'superseded' && r.effectiveFrom <= form.effectiveFrom);
  const rate = (code: string) => currencies.find((c) => c.code === code)!.rateToUsd;
  const change = parsed.ok && base ? percentChange(convertCents(base.amountCents, rate(base.currency), rate(form.currency)), parsed.cents) : null;
  const isLarge = change !== null && Math.abs(change) > LARGE_CHANGE_PERCENT;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    run(async () => {
      await api(`/api/employees/${employee.id}/salaries`, { method: 'POST', json: { ...form, version: employee.version, confirmLarge } });
      onSaved(`Salary saved: ${parsed.ok ? formatCents(parsed.cents, form.currency) : form.amount} from ${day(form.effectiveFrom)}.`);
    });
  };
  return (
    <Dialog title="Change salary" onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        <div className="grid">
          <Field label="New annual salary"><input inputMode="decimal" autoFocus required value={form.amount} onChange={(e) => edit({ amount: e.target.value })} /></Field>
          <Field label="Currency">
            <select value={form.currency} onChange={(e) => edit({ currency: e.target.value })}>{currencies.map((c) => <option key={c.code}>{c.code}</option>)}</select>
          </Field>
          <Field label="Starts on" hint="A future day is fine"><input type="date" required value={form.effectiveFrom} onChange={(e) => edit({ effectiveFrom: e.target.value })} /></Field>
          <Field label="Reason">
            <select value={form.reason} onChange={(e) => edit({ reason: e.target.value })}>
              {REASONS.filter((r) => r !== 'Import' && r !== 'Starting salary').map((reason) => <option key={reason}>{reason}</option>)}
            </select>
          </Field>
        </div>
        <Field label="Note (optional)"><input maxLength={500} value={form.note} onChange={(e) => edit({ note: e.target.value })} /></Field>
        {form.amount && !parsed.ok && <Notice kind="warning">{parsed.error}</Notice>}
        {parsed.ok && base && change !== null && (
          <p>{formatCents(base.amountCents, base.currency)} → <strong>{formatCents(parsed.cents, form.currency)}</strong> ({formatPercent(change, { sign: true })}{base.currency !== form.currency && ' at today’s rates'})</p>
        )}
        {isLarge && (
          <label className="check"><input type="checkbox" checked={confirmLarge} onChange={(e) => setConfirmLarge(e.target.checked)} /> Yes, a change of {formatPercent(change, { sign: true })} is right</label>
        )}
        {error && <Notice kind="error">{error.message}</Notice>}
        <div className="row"><button type="submit" className="primary" disabled={busy || !parsed.ok || (isLarge && !confirmLarge)}>Save salary</button></div>
      </form>
    </Dialog>
  );
}

function ProfileDialog({ detail: { employee }, onClose, onSaved }: DialogProps) {
  const [form, setForm] = useState<ProfileForm>(
    () => Object.fromEntries((Object.keys(EMPTY_PROFILE) as (keyof ProfileForm)[]).map((key) => [key, employee[key]])) as ProfileForm,
  );
  const { busy, error, run } = useAction();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    run(async () => {
      await api(`/api/employees/${employee.id}`, { method: 'PATCH', json: { ...form, version: employee.version } });
      onSaved('Details saved.');
    });
  };
  return (
    <Dialog title="Edit details" onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        <ProfileFields form={form} onChange={(change) => setForm({ ...form, ...change })} />
        {form.country !== employee.country && <Notice kind="warning">Moving to another country leaves salary and currency as they are. Change the salary separately if it should follow.</Notice>}
        {error && <Notice kind="error">{error.message}</Notice>}
        <div className="row"><button type="submit" className="primary" disabled={busy}>Save details</button></div>
      </form>
    </Dialog>
  );
}

function LeavingDialog({ detail: { employee }, onClose, onSaved }: DialogProps) {
  const { today } = useShared().reference;
  const [lastDay, setLastDay] = useState(employee.leftDate ?? today);
  const { busy, error, run } = useAction();
  const save = (value: string | null) =>
    run(async () => {
      await api(`/api/employees/${employee.id}/leaving`, { method: 'PUT', json: { lastDay: value, version: employee.version } });
      onSaved(value ? `Last day set to ${day(value)}.` : 'Leaving undone.');
    });
  return (
    <Dialog title={employee.leftDate ? 'Change last day' : 'Record leaving'} onClose={onClose}>
      <form className="stack" onSubmit={(event) => { event.preventDefault(); save(lastDay); }}>
        <Field label="Last day" hint="Counts in the payroll up to and including this day. Salary changes planned after it are withdrawn.">
          <input type="date" required value={lastDay} onChange={(e) => setLastDay(e.target.value)} />
        </Field>
        {error && <Notice kind="error">{error.message}</Notice>}
        <div className="row">
          <button type="submit" className="primary" disabled={busy}>Save last day</button>
          {employee.leftDate && <button type="button" disabled={busy} onClick={() => save(null)}>Undo leaving</button>}
        </div>
      </form>
    </Dialog>
  );
}

function WithdrawDialog({ detail: { employee }, record, onClose, onSaved }: DialogProps & { record: SalaryRecord }) {
  const { busy, error, run } = useAction();
  const withdraw = () =>
    run(async () => {
      await api(`/api/employees/${employee.id}/salaries/${record.id}/withdraw`, { method: 'POST', json: { version: employee.version } });
      onSaved(`Withdrawn: ${formatCents(record.amountCents, record.currency)} from ${day(record.effectiveFrom)}.`);
    });
  return (
    <Dialog title="Withdraw this salary?" onClose={onClose}>
      <div className="stack">
        <p>{formatCents(record.amountCents, record.currency)} from {day(record.effectiveFrom)} will no longer count, and the salary before it applies again. The entry stays visible in the history.</p>
        {error && <Notice kind="error">{error.message}</Notice>}
        <div className="row"><button type="button" className="primary" disabled={busy} onClick={withdraw}>Withdraw salary</button></div>
      </div>
    </Dialog>
  );
}
