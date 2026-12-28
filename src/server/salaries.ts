import { formatCents, formatPercent } from '../shared/format.ts';
import { convertCents, percentChange } from '../shared/money.ts';
import { LARGE_CHANGE_PERCENT, type Reason, type SalaryRecord } from '../shared/types.ts';
import { type Context, writeAudit } from './context.ts';
import type { Db } from './db.ts';
import { bumpVersion, expectVersion, getEmployee } from './employees.ts';
import { invalid, notFound } from './errors.ts';
import { rateOf, ratesByCurrency } from './reference.ts';

type StoredRecord = Omit<SalaryRecord, 'state' | 'changePercent'>;

const SELECT = `
  SELECT id, amount_cents AS amountCents, currency, effective_from AS effectiveFrom, reason, note,
         created_at AS createdAt, created_by AS createdBy, withdrawn_at AS withdrawnAt
    FROM salary_records WHERE employee_id = :employeeId`;

export interface NewSalary {
  cents: number;
  currency: string;
  effectiveFrom: string;
  reason: Reason;
  note: string;
}

/** Oldest first. Of several entries for one day only the last entered is live. */
export function liveSalaries(db: Db, employeeId: number): StoredRecord[] {
  return db
    .all<StoredRecord>(`${SELECT} AND withdrawn_at IS NULL ORDER BY effective_from, id`, { employeeId })
    .filter((record, index, all) => all[index + 1]?.effectiveFrom !== record.effectiveFrom);
}

export function insertSalary(context: Context, employeeId: number, salary: NewSalary): void {
  context.db.run(
    `INSERT INTO salary_records (employee_id, amount_cents, currency, effective_from, reason, note, created_at, created_by)
     VALUES (:employeeId, :cents, :currency, :effectiveFrom, :reason, :note, :now, :by)`,
    { employeeId, ...salary, now: new Date().toISOString(), by: context.account.name },
  );
}

export function withdrawRecord(db: Db, id: number): void {
  db.run('UPDATE salary_records SET withdrawn_at = :now WHERE id = :id', { id, now: new Date().toISOString() });
}

export function salaryHistory({ db, today }: Context, employeeId: number): SalaryRecord[] {
  const rates = ratesByCurrency(db);
  const live = liveSalaries(db, employeeId);
  const current = live.findLast((record) => record.effectiveFrom <= today());
  return db
    .all<StoredRecord>(`${SELECT} ORDER BY effective_from DESC, id DESC`, { employeeId })
    .map((record) => {
      const position = live.findIndex((other) => other.id === record.id);
      const before = live[position - 1];
      const state = record.withdrawnAt
        ? 'withdrawn'
        : position < 0
          ? 'superseded'
          : record.id === current?.id
            ? 'current'
            : record.effectiveFrom > today()
              ? 'scheduled'
              : 'past';
      return { ...record, state, changePercent: before ? changeBetween(rates, before, record) : null };
    });
}

/** Across currencies the change is measured at today's rates. */
export function changeBetween(
  rates: Map<string, number>,
  before: { amountCents: number; currency: string },
  after: { amountCents: number; currency: string },
): number {
  const comparable = convertCents(before.amountCents, rates.get(before.currency)!, rates.get(after.currency)!);
  return percentChange(comparable, after.amountCents);
}

export function changeSalary(
  context: Context,
  employeeId: number,
  salary: NewSalary,
  { version, confirmLarge }: { version: number; confirmLarge: boolean },
): void {
  const { db } = context;
  const employee = getEmployee(context, employeeId);
  expectVersion(employee, version);
  rateOf(db, salary.currency);
  if (salary.effectiveFrom < employee.hireDate) {
    throw invalid(`A salary cannot start before the hire date (${employee.hireDate})`);
  }
  if (employee.leftDate && salary.effectiveFrom > employee.leftDate) {
    throw invalid(`A salary cannot start after the last day (${employee.leftDate})`);
  }
  const before = liveSalaries(db, employeeId).findLast((record) => record.effectiveFrom <= salary.effectiveFrom);
  const change = before && changeBetween(ratesByCurrency(db), before, { amountCents: salary.cents, currency: salary.currency });
  if (change !== undefined && Math.abs(change) > LARGE_CHANGE_PERCENT && !confirmLarge) {
    throw invalid(`This changes the salary by ${formatPercent(change, { sign: true })}. Confirm it if that is right`, 'LARGE_CHANGE');
  }
  db.transaction(() => {
    insertSalary(context, employeeId, salary);
    bumpVersion(db, employeeId);
    writeAudit(context, {
      action: 'salary',
      employeeId,
      summary: `${salary.reason}: ${before ? `${formatCents(before.amountCents, before.currency)} → ` : ''}${formatCents(salary.cents, salary.currency)}${change === undefined ? '' : ` (${formatPercent(change, { sign: true })})`} from ${salary.effectiveFrom}`,
    });
  });
}

export function withdrawSalary(context: Context, employeeId: number, recordId: number, version: number): void {
  const { db } = context;
  const employee = getEmployee(context, employeeId);
  expectVersion(employee, version);
  const live = db.all<StoredRecord>(`${SELECT} AND withdrawn_at IS NULL ORDER BY effective_from, id`, { employeeId });
  const record = live.find((candidate) => candidate.id === recordId);
  if (!record) throw notFound('There is no such salary entry, or it is already withdrawn');
  const startsAfterHire = (other: StoredRecord) => other.effectiveFrom > employee.hireDate;
  if (live.filter((other) => other.id !== recordId).every(startsAfterHire) && !startsAfterHire(record)) {
    throw invalid('The starting salary cannot be withdrawn. Enter a correction for the same day instead');
  }
  if (live.length === 1) throw invalid('The only salary cannot be withdrawn. Enter a correction for the same day instead');
  db.transaction(() => {
    withdrawRecord(db, recordId);
    bumpVersion(db, employeeId);
    writeAudit(context, {
      action: 'salary',
      employeeId,
      summary: `Withdrew ${formatCents(record.amountCents, record.currency)} from ${record.effectiveFrom} (${record.reason})`,
    });
  });
}
