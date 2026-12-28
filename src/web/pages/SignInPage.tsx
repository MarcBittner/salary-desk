import { type FormEvent, useState } from 'react';
import type { Session } from '../../shared/types.ts';
import { api, useAction, useApi } from '../api.ts';
import { Field, Notice } from '../components/ui.tsx';

interface Credentials {
  user: string;
  password: string;
}

export function Introduction() {
  return (
    <>
      <h1>Salary Desk</h1>
      <p>Salaries of the whole organisation, across countries, in one place.</p>
    </>
  );
}

export function SignInPage({ onSignedIn }: { onSignedIn: (session: Session) => void }) {
  const { data } = useApi<{ demo: Credentials | null }>('/api/sign-in-hint');
  const [form, setForm] = useState<Credentials>({ user: '', password: '' });
  const { busy, error, run } = useAction();
  const signIn = (credentials: Credentials) =>
    run(async () => {
      const { session } = await api<{ session: Session }>('/api/session', { method: 'POST', json: credentials });
      onSignedIn(session);
    });
  return (
    <main className="sign-in">
      <Introduction />
      {data?.demo && (
        <section className="card demo-door">
          <h2>Look around the demo</h2>
          <p>10,000 made-up employees in 10 countries.</p>
          <button type="button" className="primary" disabled={busy} onClick={() => signIn(data.demo!)}>Open the demo</button>
          <p className="muted">Or sign in below as <code>{data.demo.user}</code> with password <code>{data.demo.password}</code></p>
        </section>
      )}
      <form
        className="card stack"
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          signIn(form);
        }}
      >
        <Field label="User">
          <input autoComplete="username" required value={form.user} onChange={(e) => setForm({ ...form, user: e.target.value })} />
        </Field>
        <Field label="Password">
          <input type="password" autoComplete="current-password" required value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
        </Field>
        {error && <Notice kind="error">{error.message}</Notice>}
        <button type="submit" disabled={busy}>Sign in</button>
      </form>
    </main>
  );
}
