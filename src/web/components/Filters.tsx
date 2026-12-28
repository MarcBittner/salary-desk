import { useCallback } from 'react';
import { useSearchParams } from 'react-router';
import { LEVEL_NAMES, LEVELS } from '../../shared/types.ts';
import { useShared } from '../reference.tsx';
import { Field } from './ui.tsx';

export const PEOPLE_FILTERS = ['country', 'department', 'level', 'jobTitle'] as const;

/** Filters live in the address, so a filtered view can be bookmarked, shared and reached with Back. */
export function useUrlFilters() {
  const [params, setParams] = useSearchParams();
  const get = (key: string) => params.get(key) ?? '';
  const set = useCallback(
    (changes: Record<string, string | null>, { replace = false } = {}) =>
      setParams(
        (before) => {
          const next = new URLSearchParams(before);
          next.delete('page');
          for (const [key, value] of Object.entries(changes)) {
            if (value) next.set(key, value);
            else next.delete(key);
          }
          return next;
        },
        { replace },
      ),
    [setParams],
  );
  return { params, get, set };
}

export function PeopleFilters({ get, set }: Pick<ReturnType<typeof useUrlFilters>, 'get' | 'set'>) {
  const { countries, departments, jobTitles } = useShared().reference;
  const options: Record<(typeof PEOPLE_FILTERS)[number], [label: string, all: string, values: [string, string][]]> = {
    country: ['Country', 'All countries', countries.map((c) => [c.code, c.name])],
    department: ['Department', 'All departments', departments.map((d) => [d, d])],
    level: ['Level', 'All levels', LEVELS.map((l) => [l, `${l} ${LEVEL_NAMES[l]}`])],
    jobTitle: ['Job title', 'All job titles', jobTitles.map((t) => [t, t])],
  };
  return PEOPLE_FILTERS.map((key) => {
    const [label, all, values] = options[key];
    return (
      <Field key={key} label={label}>
        <select value={get(key)} onChange={(event) => set({ [key]: event.target.value })}>
          <option value="">{all}</option>
          {values.map(([value, name]) => <option key={value} value={value}>{name}</option>)}
        </select>
      </Field>
    );
  });
}
