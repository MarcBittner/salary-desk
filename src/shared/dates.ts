/** Calendar days travel as YYYY-MM-DD text, which also sorts and compares correctly. */
export function isIsoDate(text: string): boolean {
  if (!/^(19|20)\d{2}-\d{2}-\d{2}$/.test(text)) return false;
  const date = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === text;
}

export const utcToday = () => new Date().toISOString().slice(0, 10);

export const laterOf = (a: string, b: string) => (a > b ? a : b);

/** Same day `months` earlier; a day the month does not have becomes its last day. */
export function monthsBefore(day: string, months: number): string {
  const [year, month, date] = day.split('-').map(Number) as [number, number, number];
  const lastOfMonth = new Date(Date.UTC(year, month - months, 0)).getUTCDate();
  return new Date(Date.UTC(year, month - 1 - months, Math.min(date, lastOfMonth))).toISOString().slice(0, 10);
}
