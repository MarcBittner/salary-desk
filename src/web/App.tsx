import { useCallback, useEffect, useState } from 'react';
import { Link, NavLink, Route, Routes, useLocation } from 'react-router';
import type { Session } from '../shared/types.ts';
import { api, SIGNED_OUT, untilServerIsUp, useAction } from './api.ts';
import { Notice } from './components/ui.tsx';
import { ChangeLogPage } from './pages/ChangeLogPage.tsx';
import { EmployeePage } from './pages/EmployeePage.tsx';
import { EmployeesPage } from './pages/EmployeesPage.tsx';
import { ImportPage } from './pages/ImportPage.tsx';
import { InsightsPage } from './pages/InsightsPage.tsx';
import { NewEmployeePage } from './pages/NewEmployeePage.tsx';
import { SetupPage } from './pages/SetupPage.tsx';
import { Introduction, SignInPage } from './pages/SignInPage.tsx';
import { ReferenceProvider } from './reference.tsx';

const PAGES = [
  ['/', 'Insights'],
  ['/employees', 'Employees'],
  ['/import', 'Import'],
  ['/setup', 'Rates & countries'],
  ['/log', 'Change log'],
] as const;

const SLOW_MS = 400;

function Opening() {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), SLOW_MS);
    return () => clearTimeout(timer);
  }, []);
  if (!slow) return <p className="loading">Loading…</p>;
  return (
    <main className="sign-in">
      <Introduction />
      <p className="muted" role="status">The data is on its way. This can take up to 20 seconds.</p>
    </main>
  );
}

export function App() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const { error, run } = useAction();
  const { pathname } = useLocation();

  const askSession = useCallback(
    () => run(async () => setSession((await untilServerIsUp(() => api<{ session: Session | null }>('/api/session'))).session)),
    [run],
  );
  useEffect(() => {
    askSession();
    const signedOut = () => setSession(null);
    window.addEventListener(SIGNED_OUT, signedOut);
    return () => window.removeEventListener(SIGNED_OUT, signedOut);
  }, [askSession]);
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);

  if (session === undefined && !error) return <Opening />;
  if (session === undefined) {
    return (
      <main>
        <Notice kind="error">{error?.message}</Notice>
        <button type="button" onClick={askSession}>Try again</button>
      </main>
    );
  }
  if (session === null) return <SignInPage onSignedIn={setSession} />;

  const signOut = () => run(async () => {
    await api('/api/session', { method: 'DELETE' });
    setSession(null);
  });
  return (
    <>
      <header className="top">
        <Link to="/" className="brand">Salary Desk</Link>
        <nav aria-label="Main">
          {PAGES.map(([to, name]) => <NavLink key={to} to={to} end={to === '/'}>{name}</NavLink>)}
        </nav>
        <div className="who">
          <span>{session.name}</span>
          <button type="button" onClick={signOut}>Sign out</button>
        </div>
      </header>
      <main>
        {session.demo && <p className="demo-note">Demo with made-up people. Try anything; the data can be reset under <Link to="/setup">Rates &amp; countries</Link>.</p>}
        <ReferenceProvider session={session}>
          <Routes>
            <Route path="/" element={<InsightsPage />} />
            <Route path="/employees" element={<EmployeesPage />} />
            <Route path="/employees/new" element={<NewEmployeePage />} />
            <Route path="/employees/:id" element={<EmployeePage />} />
            <Route path="/import" element={<ImportPage />} />
            <Route path="/setup" element={<SetupPage />} />
            <Route path="/log" element={<ChangeLogPage />} />
            <Route path="*" element={<><h1>Nothing here</h1><p>This address has no page. <Link to="/">Go to Insights</Link></p></>} />
          </Routes>
        </ReferenceProvider>
      </main>
    </>
  );
}
