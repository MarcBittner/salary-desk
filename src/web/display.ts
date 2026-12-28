import { formatCents } from '../shared/format.ts';

export { formatCents, formatPercent } from '../shared/format.ts';

/** Statistics are shown in whole units; cents on a median would suggest precision it does not have. */
export const wholeMoney = (cents: number | null, currency: string) =>
  cents === null ? '–' : formatCents(Math.round(cents / 100) * 100, currency);

export const shortMoney = (cents: number | null, currency?: string) => {
  if (cents === null) return '–';
  const text = (cents / 100).toLocaleString('en-US', { notation: 'compact', maximumSignificantDigits: 3 });
  return currency ? `${text} ${currency}` : text;
};

export const count = (value: number) => value.toLocaleString('en-US');

export const people = (value: number) => `${count(value)} ${value === 1 ? 'person' : 'people'}`;

export const day = (iso: string) =>
  new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-GB', {
    day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
  });

export const query = (params: Record<string, string | number | null | undefined>) => {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (value !== null && value !== undefined && value !== '') search.set(key, String(value));
  const text = search.toString();
  return text ? `?${text}` : '';
};

export const GENDER_NAMES: Record<string, string> = {
  woman: 'Women', man: 'Men', 'non-binary': 'Non-binary', undisclosed: 'Not disclosed',
};
