import { type FormEvent, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import type { EmployeeDetail } from '../../shared/types.ts';
import { api, useAction } from '../api.ts';
import { EMPTY_PROFILE, ProfileFields } from '../components/ProfileFields.tsx';
import { Field, Notice } from '../components/ui.tsx';
import { useShared } from '../reference.tsx';

export function NewEmployeePage() {
  const { reference, reloadReference } = useShared();
  const [profile, setProfile] = useState(EMPTY_PROFILE);
  const [salary, setSalary] = useState('');
  const [chosenCurrency, setChosenCurrency] = useState('');
  const { busy, error, run } = useAction();
  const navigate = useNavigate();
  const currency = chosenCurrency || reference.countries.find((c) => c.code === profile.country)?.currency || 'USD';

  const submit = (event: FormEvent) => {
    event.preventDefault();
    run(async () => {
      const { employee } = await api<EmployeeDetail>('/api/employees', { method: 'POST', json: { ...profile, salary, currency } });
      reloadReference();
      navigate(`/employees/${employee.id}`);
    });
  };
  return (
    <>
      <p><Link to="/employees">← Employees</Link></p>
      <h1>Add employee</h1>
      <form className="card stack" onSubmit={submit}>
        <ProfileFields form={profile} onChange={(change) => setProfile({ ...profile, ...change })} />
        <div className="grid">
          <Field label="Annual starting salary" hint="From the hire date"><input inputMode="decimal" required value={salary} onChange={(e) => setSalary(e.target.value)} /></Field>
          <Field label="Currency" hint="Follows the country unless you choose another">
            <select value={currency} onChange={(e) => setChosenCurrency(e.target.value)}>
              {reference.currencies.map((c) => <option key={c.code}>{c.code}</option>)}
            </select>
          </Field>
        </div>
        {error && <Notice kind="error">{error.message}</Notice>}
        <div className="row"><button type="submit" className="primary" disabled={busy}>Add employee</button></div>
      </form>
    </>
  );
}
