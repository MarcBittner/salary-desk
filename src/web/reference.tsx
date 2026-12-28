import { createContext, type ReactNode, useContext } from 'react';
import type { Reference, Session } from '../shared/types.ts';
import { type Loaded, useApi } from './api.ts';
import { Notice } from './components/ui.tsx';

interface Shared {
  reference: Reference;
  reloadReference: Loaded<Reference>['reload'];
  session: Session;
}
const SharedContext = createContext<Shared | null>(null);

export function ReferenceProvider({ session, children }: { session: Session; children: ReactNode }) {
  const { data, error, reload } = useApi<Reference>('/api/reference');
  if (!data) return error ? <Notice kind="error">{error}</Notice> : <p className="loading">Loading…</p>;
  return <SharedContext value={{ reference: data, reloadReference: reload, session }}>{children}</SharedContext>;
}

export function useShared(): Shared {
  const shared = useContext(SharedContext);
  if (!shared) throw new Error('useShared needs a ReferenceProvider around it');
  return shared;
}

export function useCountryName(): (code: string) => string {
  const { countries } = useShared().reference;
  return (code) => countries.find((country) => country.code === code)?.name ?? code;
}
