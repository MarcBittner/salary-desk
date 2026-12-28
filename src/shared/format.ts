/** `1,234,567.50 EUR`: the code instead of a sign, because $ alone names several currencies. */
export function formatCents(cents: number, currency: string): string {
  const units = cents / 100;
  const digits = Number.isInteger(units) ? 0 : 2;
  const text = units.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return `${text} ${currency}`;
}

export function formatPercent(value: number, { sign = false, digits = 1 } = {}): string {
  const rounded = Number(value.toFixed(digits)) + 0;
  return `${sign && rounded > 0 ? '+' : ''}${rounded.toFixed(digits)}%`;
}
