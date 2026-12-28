import { laterOf } from '../shared/dates.ts';
import { formatCents, formatPercent } from '../shared/format.ts';
import { parseAmountToCents } from '../shared/money.ts';
import { type EmployeeRow, type ImportChange, type ImportIssue, type ImportPreview, LARGE_CHANGE_PERCENT } from '../shared/types.ts';
import { type Context, writeAudit } from './context.ts';
import {
  bumpVersion,
  describeChanges,
  hireDateProblem,
  insertEmployee,
  listEmployees,
  listSchema,
  type Profile,
  PROFILE_KEYS,
  PROFILE_LABELS,
  profileChanges,
  profileSchema,
  writeProfile,
} from './employees.ts';
import { conflict, invalid } from './errors.ts';
import { ratesByCurrency } from './reference.ts';
import { hashPlan } from './review.ts';
import { changeBetween, insertSalary, liveSalaries } from './salaries.ts';
import type { Cell } from './spreadsheet.ts';

const MAX_ROWS = 20_000;
const ISSUES_SHOWN = 100;
const CHANGES_SHOWN = 50;

const SALARY = 'Annual salary';
const CURRENCY = 'Currency';
/** Exported to be read, not imported: when a salary starts is chosen for the whole file. */
const INFORMATIVE = ['Paid since', 'Status'];
const COLUMNS = [...Object.values(PROFILE_LABELS), SALARY, CURRENCY];

export const EXPORT_HEADER = [...COLUMNS, ...INFORMATIVE];

export const exportRow = (e: EmployeeRow): Cell[] => [
  ...PROFILE_KEYS.map((key) => e[key]),
  e.salaryCents === null ? null : e.salaryCents / 100,
  e.currency,
  e.salarySince,
  e.status,
];

interface PlannedSalary {
  cents: number;
  currency: string;
  effectiveFrom: string;
}
interface NewPerson {
  kind: 'new';
  profile: Profile;
  salary: PlannedSalary;
}
interface ChangedPerson {
  kind: 'changed';
  id: number;
  version: number;
  patch: Partial<Profile>;
  salary: PlannedSalary | null;
}
interface Plan {
  steps: (NewPerson | ChangedPerson)[];
  preview: Omit<ImportPreview, 'planHash'>;
}

const normalise = (title: string) => title.toLowerCase().replace(/[^a-z]/g, '');

function readHeader(header: string[]): { positions: Map<string, number>; ignored: string[] } {
  const known = new Map(COLUMNS.map((title) => [normalise(title), title]));
  const positions = new Map<string, number>();
  const ignored: string[] = [];
  header.forEach((title, index) => {
    const column = known.get(normalise(title));
    if (column && positions.has(column)) throw invalid(`The column "${column}" is there twice`);
    if (column) positions.set(column, index);
    else if (title && !INFORMATIVE.some((name) => normalise(name) === normalise(title))) ignored.push(title);
  });
  if (!positions.has(PROFILE_LABELS.employeeNo)) {
    throw invalid('The first row needs a column "Employee ID". Export the employees to get a file with all columns');
  }
  return { positions, ignored };
}

function planImport(context: Context, table: string[][], effectiveFrom: string): Plan {
  const { db } = context;
  const { positions, ignored } = readHeader(table[0] ?? []);
  const rows = table.slice(1);
  if (rows.length > MAX_ROWS) throw invalid(`The file has ${rows.length} rows; at most ${MAX_ROWS} fit in one import`);

  const rates = ratesByCurrency(db);
  const countryCurrency = new Map(
    db.all<{ code: string; currency: string }>('SELECT code, currency FROM countries').map((c) => [c.code, c.currency]),
  );
  const existing = new Map(
    listEmployees(context, listSchema.parse({})).rows.map((employee) => [employee.employeeNo.toLowerCase(), employee]),
  );
  const departments = new Set([...existing.values()].map((employee) => employee.department));

  const steps: Plan['steps'] = [];
  const errors: ImportIssue[] = [];
  const warnings: ImportIssue[] = [];
  const sample: ImportChange[] = [];
  const firstSeen = new Map<string, number>();
  const newEmails: { row: number; employeeNo: string; email: string; id: number | null }[] = [];
  let filled = 0;
  let unchanged = 0;
  let payrollDeltaUsdCents = 0;

  rows.forEach((cells, index) => {
    if (cells.every((cell) => cell === '')) return;
    filled++;
    const row = index + 2;
    const at = (column: string) => cells[positions.get(column) ?? -1] ?? '';
    const employeeNo = at(PROFILE_LABELS.employeeNo);
    const problems: string[] = [];
    const doubts: string[] = [];

    const before = existing.get(employeeNo.toLowerCase());
    const seenAt = firstSeen.get(employeeNo.toLowerCase());
    if (employeeNo && seenAt) problems.push(`Employee ID ${employeeNo} is already in row ${seenAt}`);
    else firstSeen.set(employeeNo.toLowerCase(), row);

    const given = Object.fromEntries(
      PROFILE_KEYS.flatMap((key) => {
        const value = at(PROFILE_LABELS[key]);
        return value === '' || (before && key === 'employeeNo') ? [] : [[key, value]];
      }),
    );
    const parsed = (before ? profileSchema.partial() : profileSchema).safeParse(given);
    if (!parsed.success) {
      problems.push(...new Map(parsed.error.issues.map((issue) => [issue.path[0], issue.message])).values());
    }
    const patch = parsed.data ?? {};
    if (patch.country && !countryCurrency.has(patch.country)) {
      problems.push(`Country "${patch.country}" is not set up; use a two-letter code from Rates & countries`);
    }
    if (patch.department && !departments.has(patch.department)) {
      doubts.push(`"${patch.department}" is a new department`);
      departments.add(patch.department);
    }

    const salaryText = at(SALARY);
    const country = patch.country ?? before?.country ?? '';
    const currency = at(CURRENCY).toUpperCase() || before?.currency || countryCurrency.get(country) || '';
    if (at(CURRENCY) && !rates.has(currency)) problems.push(`Currency "${currency}" has no exchange rate here`);
    const amount = salaryText === '' ? null : parseAmountToCents(salaryText);
    if (amount && !amount.ok) problems.push(amount.error);
    if (!before && !amount) problems.push('Annual salary is missing');
    if (before && !amount && before.currency && currency !== before.currency) {
      problems.push('A new currency needs the new annual salary as well');
    }
    if (before && patch.hireDate && patch.hireDate !== before.hireDate) {
      const problem = hireDateProblem(db, before, patch.hireDate);
      if (problem) problems.push(problem);
    }

    let salary: PlannedSalary | null = null;
    const changes: string[] = [];
    if (amount?.ok && problems.length === 0) {
      const target = { amountCents: amount.cents, currency };
      const start = laterOf(effectiveFrom, patch.hireDate ?? before?.hireDate ?? effectiveFrom);
      const planned = { cents: amount.cents, currency, effectiveFrom: start };
      if (!before) {
        salary = planned;
        changes.push(`Starts on ${formatCents(amount.cents, currency)} from ${start}`);
        payrollDeltaUsdCents += Math.round(amount.cents * rates.get(currency)!);
      } else if (before.salaryCents !== amount.cents || before.currency !== currency) {
        const live = liveSalaries(db, before.id);
        const inEffect = live.findLast((record) => record.effectiveFrom <= start);
        const later = live.find((record) => record.effectiveFrom > start);
        if (inEffect?.amountCents !== amount.cents || inEffect.currency !== currency) {
          const change = before.salaryCents === null
            ? null
            : changeBetween(rates, { amountCents: before.salaryCents, currency: before.currency! }, target);
          if (before.leftDate && before.leftDate < start) {
            problems.push(`Has left (last day ${before.leftDate}), so the salary cannot change`);
          } else if (later && later.effectiveFrom <= context.today()) {
            problems.push(`Already has a newer salary from ${later.effectiveFrom}; choose a later start date`);
          } else {
            salary = planned;
            if (later) doubts.push(`Another change is already planned for ${later.effectiveFrom} and will still happen`);
            if (change !== null && Math.abs(change) > LARGE_CHANGE_PERCENT) {
              doubts.push(`Salary changes by ${formatPercent(change, { sign: true })}: ${formatCents(before.salaryCents!, before.currency!)} → ${formatCents(amount.cents, currency)}`);
            }
            changes.push(
              `Salary: ${before.salaryCents === null ? 'none' : formatCents(before.salaryCents, before.currency!)} → ${formatCents(amount.cents, currency)}${change === null ? '' : ` (${formatPercent(change, { sign: true })})`} from ${start}`,
            );
            payrollDeltaUsdCents += Math.round(amount.cents * rates.get(currency)! - (before.salaryUsdCents ?? 0));
          }
        }
      }
    }

    warnings.push(...doubts.map((message) => ({ row, employeeNo, message })));
    if (problems.length > 0) {
      errors.push(...problems.map((message) => ({ row, employeeNo, message })));
      return;
    }
    if (patch.email && patch.email.toLowerCase() !== before?.email.toLowerCase()) {
      newEmails.push({ row, employeeNo, email: patch.email.toLowerCase(), id: before?.id ?? null });
    }
    if (before) {
      changes.unshift(...describeChanges(before, patch));
      if (changes.length === 0) {
        unchanged++;
        return;
      }
      steps.push({ kind: 'changed', id: before.id, version: before.version, patch, salary });
    } else {
      steps.push({ kind: 'new', profile: profileSchema.parse(given), salary: salary! });
    }
    if (sample.length < CHANGES_SHOWN) {
      const names = { ...before, ...patch };
      sample.push({ row, employeeNo, name: `${names.firstName} ${names.lastName}`, kind: before ? 'changed' : 'new', changes });
    }
  });

  errors.push(...sharedEmails(newEmails, [...existing.values()]));
  errors.sort((a, b) => a.row - b.row);
  if (ignored.length) warnings.unshift({ row: 1, employeeNo: '', message: `Columns not used: ${ignored.join(', ')}` });

  const created = steps.filter((step) => step.kind === 'new').length;
  return {
    steps,
    preview: {
      rows: filled,
      created,
      updated: steps.length - created,
      salaryChanges: steps.filter((step) => step.kind === 'changed' && step.salary).length,
      unchanged,
      errors: errors.slice(0, ISSUES_SHOWN),
      errorCount: errors.length,
      warnings: warnings.slice(0, ISSUES_SHOWN),
      warningCount: warnings.length,
      sample,
      effectiveFrom,
      payrollDeltaUsdCents,
    },
  };
}

/** Compares how addresses stand after the import, so people may swap them within one file. */
function sharedEmails(
  changed: { row: number; employeeNo: string; email: string; id: number | null }[],
  existing: EmployeeRow[],
): ImportIssue[] {
  const moved = new Set(changed.map((entry) => entry.id));
  const taken = new Set(existing.filter((employee) => !moved.has(employee.id)).map((employee) => employee.email.toLowerCase()));
  const issues: ImportIssue[] = [];
  for (const { row, employeeNo, email } of changed) {
    if (taken.has(email)) issues.push({ row, employeeNo, message: `Email ${email} belongs to someone else` });
    taken.add(email);
  }
  return issues;
}

const planKey = (plan: Plan) => hashPlan([plan.preview.effectiveFrom, plan.steps]);

export function previewImport(context: Context, table: string[][], effectiveFrom: string): ImportPreview {
  const plan = planImport(context, table, effectiveFrom);
  return { ...plan.preview, planHash: planKey(plan) };
}

export function applyImport(
  context: Context,
  table: string[][],
  options: { effectiveFrom: string; planHash: string; filename: string },
): { created: number; updated: number } {
  const { db } = context;
  return db.transaction(() => {
    const plan = planImport(context, table, options.effectiveFrom);
    if (plan.preview.errorCount > 0) throw invalid('The file still has errors, so nothing was imported');
    if (planKey(plan) !== options.planHash) throw conflict('The data changed since the preview. Preview the file again');
    if (plan.steps.length === 0) throw invalid('The file holds no changes');

    const before = new Map(listEmployees(context, listSchema.parse({})).rows.map((employee) => [employee.id, employee]));
    // Addresses are freed first, so that a swap does not trip over the unique index halfway.
    for (const step of plan.steps) {
      if (step.kind === 'changed' && profileChanges(before.get(step.id)!, step.patch).includes('email')) {
        db.run(`UPDATE employees SET email = 'moving:' || id WHERE id = :id`, { id: step.id });
      }
    }
    for (const step of plan.steps) {
      if (step.kind === 'new') {
        const id = insertEmployee(db, step.profile);
        insertSalary(context, id, { ...step.salary, reason: 'Starting salary', note: 'Imported' });
        writeAudit(context, { action: 'employee', employeeId: id, inBatch: true, summary: `Imported with ${formatCents(step.salary.cents, step.salary.currency)} from ${step.salary.effectiveFrom}` });
        continue;
      }
      const employee = before.get(step.id)!;
      writeProfile(context, employee, step.patch, true);
      if (step.salary) {
        insertSalary(context, step.id, { ...step.salary, reason: 'Import', note: options.filename });
        bumpVersion(db, step.id);
        const old = employee.salaryCents === null ? '' : `${formatCents(employee.salaryCents, employee.currency!)} → `;
        writeAudit(context, { action: 'salary', employeeId: step.id, inBatch: true, summary: `Import: ${old}${formatCents(step.salary.cents, step.salary.currency)} from ${step.salary.effectiveFrom}` });
      }
    }
    const { created, updated, salaryChanges } = plan.preview;
    writeAudit(context, { action: 'import', summary: `Imported ${options.filename}: ${created} added, ${updated} changed, ${salaryChanges} new salaries` });
    return { created, updated };
  });
}
