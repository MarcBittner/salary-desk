import { GENDERS, LEVEL_NAMES, LEVELS } from '../../shared/types.ts';
import { GENDER_NAMES } from '../display.ts';
import { useShared } from '../reference.tsx';
import { Field } from './ui.tsx';

export const EMPTY_PROFILE = {
  employeeNo: '', firstName: '', lastName: '', email: '', country: '', department: '', jobTitle: '', level: '', gender: '', hireDate: '',
};
export type ProfileForm = typeof EMPTY_PROFILE;

export function ProfileFields({ form, onChange }: { form: ProfileForm; onChange: (change: Partial<ProfileForm>) => void }) {
  const { countries, departments, jobTitles } = useShared().reference;
  const text = (key: keyof ProfileForm) => ({
    required: true,
    value: form[key],
    onChange: (event: { target: { value: string } }) => onChange({ [key]: event.target.value }),
  });
  return (
    <div className="grid">
      <Field label="Employee ID"><input maxLength={40} {...text('employeeNo')} /></Field>
      <Field label="First name"><input maxLength={100} {...text('firstName')} /></Field>
      <Field label="Last name"><input maxLength={100} {...text('lastName')} /></Field>
      <Field label="Email"><input type="email" maxLength={200} {...text('email')} /></Field>
      <Field label="Country">
        <select {...text('country')}>
          <option value="">Choose</option>
          {countries.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
        </select>
      </Field>
      <Field label="Department"><input list="departments" maxLength={80} {...text('department')} /></Field>
      <Field label="Job title"><input list="job-titles" maxLength={120} {...text('jobTitle')} /></Field>
      <Field label="Level">
        <select {...text('level')}>
          <option value="">Choose</option>
          {LEVELS.map((l) => <option key={l} value={l}>{l} {LEVEL_NAMES[l]}</option>)}
        </select>
      </Field>
      <Field label="Gender">
        <select {...text('gender')}>
          <option value="">Choose</option>
          {GENDERS.map((g) => <option key={g} value={g}>{{ woman: 'Woman', man: 'Man' }[g as string] ?? GENDER_NAMES[g]}</option>)}
        </select>
      </Field>
      <Field label="Hire date"><input type="date" {...text('hireDate')} /></Field>
      <datalist id="departments">{departments.map((d) => <option key={d} value={d} />)}</datalist>
      <datalist id="job-titles">{jobTitles.map((t) => <option key={t} value={t} />)}</datalist>
    </div>
  );
}
