/** Annual amounts are whole hundredths of the currency unit, so sums stay exact. */
const MAX_CENTS = 1_000_000_000_000;

export type ParsedAmount = { ok: true; cents: number } | { ok: false; error: string };

const PLAIN = /^\d+(\.\d{1,2})?$/;
const GROUPED = /^\d{1,3}(,\d{3})+(\.\d{1,2})?$/;

export function parseAmountToCents(input: string | number): ParsedAmount {
  const text = String(input).trim();
  if (text === '') return { ok: false, error: 'Salary is empty' };
  if (!PLAIN.test(text) && !GROUPED.test(text)) {
    return {
      ok: false,
      error: `"${text.slice(0, 30)}" is not an amount. Write it like 55000, 55000.50 or 55,000.50`,
    };
  }
  const [units = '0', fraction = ''] = text.replaceAll(',', '').split('.');
  const cents = Number(units) * 100 + Number(fraction.padEnd(2, '0'));
  if (cents <= 0) return { ok: false, error: 'Salary must be more than zero' };
  if (cents > MAX_CENTS) return { ok: false, error: 'Salary is too large to be an annual salary' };
  return { ok: true, cents };
}

/** Rates say how many reporting units (USD) one unit of the currency is worth. */
export function convertCents(cents: number, fromRate: number, toRate: number): number {
  return fromRate === toRate ? cents : Math.round((cents * fromRate) / toRate);
}

export function percentChange(from: number, to: number): number {
  return ((to - from) / from) * 100;
}

/** Applies a percentage and rounds to whole currency units, as pay letters do. */
export function raiseCents(cents: number, percent: number): number {
  return Math.round((cents * (100 + percent)) / 10_000) * 100;
}
