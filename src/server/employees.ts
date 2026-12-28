import { z } from 'zod';
import { isIsoDate } from '../shared/dates.ts';
import { formatCents } from '../shared/format.ts';
import {
  type Employee,
  type EmployeeRow,
  GENDERS,
  LEVELS,
  STATUSES,
} from '../shared/types.ts';
import { type Context, writeAudit } from './context.ts';
import type { Db, Params } from './db.ts';
import { conflict, invalid, notFound } from './errors.ts';
import { insertSalary, liveSalaries, withdrawRecord } from './salaries.ts';
import { payGroupIds } from './snapshot.ts';

const text = (label: string, max: number) =>
  z.string({ error: `${label} is missing` }).trim().min(1, `${label} is missing`).max(max, `${label} is longer than ${max} characters`);

export const isoDate = (label: string) =>
  z.string({ error: `${label} is missing` }).refine(isIsoDate, `${label} must be a real date written YYYY-MM-DD`);

export const profileSchema = z.object({
  employeeNo: text('Employee ID', 40),
  firstName: text('First name', 100),
  lastName: text('Last name', 100),
  email: text('Email', 200).pipe(z.email('Email is not an email address')),
  country: text('Country', 60),
  department: text('Department', 80),
  jobTitle: text('Job title', 120),
  level: z.enum(LEVELS, `Level must be one of ${LEVELS.join(', ')}`),
  gender: z.enum(GENDERS, `Gender must be one of ${GENDERS.join(', ')}`),
  hireDate: isoDate('Hire date'),
});
export type Profile = z.infer<typeof profileSchema>;

export const PROFILE_LABELS: Record<keyof Profile, string> = {
  employeeNo: 'Employee ID',
  firstName: 'First name',
  lastName: 'Last name',
  email: 'Email',
  country: 'Country',
  department: 'Department',
  jobTitle: 'Job title',
  level: 'Level',
  gender: 'Gender',
  hireDate: 'Hire date',
};

export const PROFILE_COLUMNS: Record<keyof Profile, string> = {
  employeeNo: 'employee_no',
  firstName: 'first_name',
  lastName: 'last_name',
  email: 'email',
  country: 'country',
  department: 'department',
  jobTitle: 'job_title',
  level: 'level',
  gender: 'gender',
  hireDate: 'hire_date',
};

export const PROFILE_KEYS = Object.keys(PROFILE_COLUMNS) as (keyof Profile)[];

export const filterSchema = z.object({
  country: z.string().optional(),
  department: z.string().optional(),
  level: z.enum(LEVELS).optional(),
  jobTitle: z.string().optional(),
});
export type Filters = z.infer<typeof filterSchema>;

export const listSchema = filterSchema.extend({
  q: z.string().trim().max(100).optional(),
  status: z.enum(STATUSES).optional(),
  pay: z.enum(['below', 'above', 'unchanged']).optional(),
  sort: z.enum(['name', 'employeeNo', 'country', 'department', 'jobTitle', 'level', 'hireDate', 'salary']).default('name'),
  dir: z.enum(['asc', 'desc']).default('asc'),
});
export type ListQuery = z.infer<typeof listSchema>;

const STATUS_SQL = `CASE WHEN e.left_date < :today THEN 'left' WHEN e.hire_date > :today THEN 'upcoming' ELSE 'active' END`;

/** People who have not started yet show the salary they will start on. */
const SELECT = `
  SELECT e.id, e.employee_no AS employeeNo, e.first_name AS firstName, e.last_name AS lastName, e.email,
         e.country, e.department, e.job_title AS jobTitle, e.level, e.gender,
         e.hire_date AS hireDate, e.left_date AS leftDate, e.version, ${STATUS_SQL} AS status,
         s.amount_cents AS salaryCents, s.currency, s.effective_from AS salarySince,
         s.amount_cents * c.rate_to_usd AS salaryUsdCents`;
const FROM = `
  FROM employees e
  LEFT JOIN salary_records s ON s.id = (
    SELECT id FROM salary_records r
     WHERE r.employee_id = e.id AND r.withdrawn_at IS NULL AND r.effective_from <= max(:today, e.hire_date)
     ORDER BY r.effective_from DESC, r.id DESC LIMIT 1)
  LEFT JOIN currencies c ON c.code = s.currency`;

const SORT_SQL: Record<ListQuery['sort'], string> = {
  name: 'e.last_name COLLATE NOCASE :dir, e.first_name COLLATE NOCASE :dir',
  employeeNo: 'e.employee_no :dir',
  country: 'e.country :dir',
  department: 'e.department :dir',
  jobTitle: 'e.job_title :dir',
  level: 'e.level :dir',
  hireDate: 'e.hire_date :dir',
  salary: 'salaryUsdCents :dir NULLS LAST',
};

function whereClause(context: Context, query: ListQuery): { where: string; params: Params } {
  const conditions: string[] = [];
  const params: Params = { today: context.today() };
  const equals = { country: 'e.country', department: 'e.department', level: 'e.level', jobTitle: 'e.job_title', status: STATUS_SQL };
  for (const [key, column] of Object.entries(equals)) {
    const value = query[key as keyof typeof equals];
    if (value) {
      conditions.push(`${column} = :${key}`);
      params[key] = value;
    }
  }
  if (query.q) {
    conditions.push(`(e.first_name || ' ' || e.last_name || ' ' || e.employee_no || ' ' || e.email) LIKE :q ESCAPE '\\'`);
    params.q = `%${query.q.replace(/[\\%_]/g, '\\$&')}%`;
  }
  if (query.pay) {
    conditions.push('e.id IN (SELECT value FROM json_each(:payIds))');
    params.payIds = JSON.stringify(payGroupIds(context, query.pay));
  }
  return { where: conditions.length ? ` WHERE ${conditions.join(' AND ')}` : '', params };
}

export function listEmployees(
  context: Context,
  query: ListQuery,
  page?: { page: number; pageSize: number },
): { rows: EmployeeRow[]; total: number } {
  const { where, params } = whereClause(context, query);
  const order = ` ORDER BY ${SORT_SQL[query.sort].replaceAll(':dir', query.dir)}, e.id`;
  const limit = page ? ' LIMIT :limit OFFSET :offset' : '';
  if (page) Object.assign(params, { limit: page.pageSize, offset: (page.page - 1) * page.pageSize });
  const rows = context.db.all<EmployeeRow>(SELECT + FROM + where + order + limit, params);
  const total = page
    ? context.db.get<{ n: number }>(`SELECT count(*) AS n FROM employees e${where}`, params)!.n
    : rows.length;
  return { rows, total };
}

export function getEmployee(context: Context, id: number): EmployeeRow {
  const row = context.db.get<EmployeeRow>(`${SELECT}${FROM} WHERE e.id = :id`, { id, today: context.today() });
  if (!row) throw notFound('There is no such employee');
  return row;
}

export function expectVersion(employee: Employee, version: number): void {
  if (employee.version !== version) {
    throw conflict('Someone changed this employee in the meantime. Reload the page and look again');
  }
}

export function bumpVersion(db: Db, id: number): void {
  db.run('UPDATE employees SET version = version + 1 WHERE id = :id', { id });
}

export function assertCountry(db: Db, code: string): void {
  if (!db.get('SELECT 1 FROM countries WHERE code = :code', { code })) {
    throw invalid(`Country "${code}" is not set up. Add it under Rates & countries`);
  }
}

function assertUnique(db: Db, profile: Partial<Profile>, ownId = 0): void {
  for (const key of ['employeeNo', 'email'] as const) {
    const value = profile[key];
    if (value && db.get(`SELECT 1 FROM employees WHERE ${PROFILE_COLUMNS[key]} = :value AND id <> :ownId`, { value, ownId })) {
      throw conflict(`${PROFILE_LABELS[key]} ${value} already belongs to someone else`);
    }
  }
}

export function insertEmployee(db: Db, profile: Profile): number {
  return db.run(
    `INSERT INTO employees (${Object.values(PROFILE_COLUMNS).join(', ')})
     VALUES (${PROFILE_KEYS.map((key) => `:${key}`).join(', ')})`,
    { ...profile },
  );
}

export function createEmployee(
  context: Context,
  profile: Profile,
  salary: { cents: number; currency: string },
): number {
  const { db } = context;
  assertCountry(db, profile.country);
  assertUnique(db, profile);
  return db.transaction(() => {
    const id = insertEmployee(db, profile);
    insertSalary(context, id, { ...salary, effectiveFrom: profile.hireDate, reason: 'Starting salary', note: '' });
    writeAudit(context, {
      action: 'employee',
      employeeId: id,
      summary: `Added with a starting salary of ${formatCents(salary.cents, salary.currency)} from ${profile.hireDate}`,
    });
    return id;
  });
}

export function profileChanges(before: Employee, patch: Partial<Profile>): (keyof Profile)[] {
  return PROFILE_KEYS.filter((key) => patch[key] !== undefined && patch[key] !== before[key]);
}

export function describeChanges(before: Employee, patch: Partial<Profile>): string[] {
  return profileChanges(before, patch).map((key) => `${PROFILE_LABELS[key]}: ${before[key]} → ${patch[key]}`);
}

/** Says why a hire date cannot move, or null when it can. */
export function hireDateProblem(db: Db, before: Employee, hireDate: string): string | null {
  if (before.leftDate && hireDate > before.leftDate) return `Hire date cannot be after the last day (${before.leftDate})`;
  const live = liveSalaries(db, before.id);
  const movable = live[0]?.effectiveFrom === before.hireDate ? live.slice(1) : live;
  const blocking = movable.find((record) => record.effectiveFrom < hireDate);
  return blocking ? `Hire date cannot be after a salary that started on ${blocking.effectiveFrom}` : null;
}

/** Must run inside a transaction. The starting salary moves along with the hire date. */
export function writeProfile(context: Context, before: Employee, patch: Partial<Profile>, inBatch = false): void {
  const { db } = context;
  const changed = profileChanges(before, patch);
  if (changed.length === 0) return;
  if (changed.includes('hireDate')) {
    const problem = hireDateProblem(db, before, patch.hireDate!);
    if (problem) throw invalid(problem);
    const first = liveSalaries(db, before.id)[0];
    if (first?.effectiveFrom === before.hireDate) {
      withdrawRecord(db, first.id);
      insertSalary(context, before.id, {
        cents: first.amountCents, currency: first.currency, effectiveFrom: patch.hireDate!, reason: first.reason, note: first.note,
      });
    }
  }
  db.run(
    `UPDATE employees SET ${changed.map((key) => `${PROFILE_COLUMNS[key]} = :${key}`).join(', ')}, version = version + 1 WHERE id = :id`,
    { ...patch, id: before.id },
  );
  writeAudit(context, {
    action: 'employee', employeeId: before.id, inBatch, summary: describeChanges(before, patch).join('; '),
  });
}

export function updateEmployee(context: Context, id: number, patch: Partial<Profile>, version: number): void {
  const before = getEmployee(context, id);
  expectVersion(before, version);
  if (patch.country) assertCountry(context.db, patch.country);
  assertUnique(context.db, patch, id);
  context.db.transaction(() => writeProfile(context, before, patch));
}

export function setLastDay(context: Context, id: number, lastDay: string | null, version: number): void {
  const { db } = context;
  const before = getEmployee(context, id);
  expectVersion(before, version);
  if (lastDay && lastDay < before.hireDate) throw invalid(`The last day cannot be before the hire date (${before.hireDate})`);
  db.transaction(() => {
    db.run('UPDATE employees SET left_date = :lastDay, version = version + 1 WHERE id = :id', { id, lastDay });
    const dropped = lastDay ? liveSalaries(db, id).filter((record) => record.effectiveFrom > lastDay) : [];
    for (const record of dropped) withdrawRecord(db, record.id);
    writeAudit(context, {
      action: 'leaving',
      employeeId: id,
      summary: lastDay
        ? `Last day set to ${lastDay}${dropped.length ? `; ${dropped.length} later salary change(s) withdrawn` : ''}`
        : `Leaving on ${before.leftDate} undone`,
    });
  });
}
