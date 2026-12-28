import type { Country, Currency, Reference } from '../shared/types.ts';
import { type Context, writeAudit } from './context.ts';
import type { Db } from './db.ts';
import { conflict, invalid, notFound } from './errors.ts';

export function listCurrencies(db: Db): Currency[] {
  return db.all('SELECT code, rate_to_usd AS rateToUsd, updated_at AS updatedAt FROM currencies ORDER BY code');
}

export function ratesByCurrency(db: Db): Map<string, number> {
  return new Map(listCurrencies(db).map((currency) => [currency.code, currency.rateToUsd]));
}

export function rateOf(db: Db, currency: string): number {
  const rate = ratesByCurrency(db).get(currency);
  if (rate === undefined) throw invalid(`There is no exchange rate for "${currency}". Add it under Rates & countries`);
  return rate;
}

export function readReference({ db, today }: Context): Reference {
  const distinct = (column: 'department' | 'job_title') =>
    db.all<{ value: string }>(`SELECT DISTINCT ${column} AS value FROM employees ORDER BY 1`).map((row) => row.value);
  return {
    today: today(),
    countries: db.all<Country>(
      `SELECT c.code, c.name, c.currency, count(e.id) AS headcount
         FROM countries c
         LEFT JOIN employees e ON e.country = c.code AND e.hire_date <= :today
          AND (e.left_date IS NULL OR e.left_date >= :today)
        GROUP BY c.code ORDER BY c.name`,
      { today: today() },
    ),
    currencies: listCurrencies(db),
    departments: distinct('department'),
    jobTitles: distinct('job_title'),
  };
}

export function updateRate(context: Context, code: string, rateToUsd: number): void {
  const { db } = context;
  const before = db.get<{ rate: number }>('SELECT rate_to_usd AS rate FROM currencies WHERE code = :code', { code });
  if (!before) throw notFound(`Currency ${code} is not set up`);
  if (code === 'USD') throw invalid('USD is what every rate is measured in; its own rate is always 1');
  db.transaction(() => {
    db.run('UPDATE currencies SET rate_to_usd = :rateToUsd, updated_at = :now WHERE code = :code', {
      code, rateToUsd, now: new Date().toISOString(),
    });
    writeAudit(context, { action: 'rate', summary: `Exchange rate for ${code} changed from ${before.rate} to ${rateToUsd} USD` });
  });
}

export function addCountry(
  context: Context,
  input: { code: string; name: string; currency: string; rateToUsd?: number | undefined },
): void {
  const { db } = context;
  const { code, name, currency } = input;
  if (!Intl.supportedValuesOf('currency').includes(currency)) throw invalid(`"${currency}" is not a currency code`);
  if (db.get('SELECT 1 FROM countries WHERE code = :code OR name = :name COLLATE NOCASE', { code, name })) {
    throw conflict(`${name} (${code}) is already set up`);
  }
  db.transaction(() => {
    if (!ratesByCurrency(db).has(currency)) {
      if (input.rateToUsd === undefined) throw invalid(`${currency} is new here, so its rate to USD is needed`);
      db.run('INSERT INTO currencies VALUES (:currency, :rate, :now)', {
        currency, rate: input.rateToUsd, now: new Date().toISOString(),
      });
    }
    db.run('INSERT INTO countries VALUES (:code, :name, :currency)', { code, name, currency });
    writeAudit(context, { action: 'country', summary: `Country ${name} (${code}) added, paid in ${currency}` });
  });
}
