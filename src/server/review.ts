import { createHash } from 'node:crypto';
import { formatPercent } from '../shared/format.ts';
import { raiseCents } from '../shared/money.ts';
import type { Reason, ReviewPreview } from '../shared/types.ts';
import { type Context, writeAudit } from './context.ts';
import { bumpVersion, listEmployees, type ListQuery } from './employees.ts';
import { conflict, invalid } from './errors.ts';
import { ratesByCurrency } from './reference.ts';
import { insertSalary, liveSalaries } from './salaries.ts';

export interface Review {
  percent: number;
  effectiveFrom: string;
  reason: Reason;
  filters: ListQuery;
}

interface Raise {
  id: number;
  version: number;
  employeeNo: string;
  name: string;
  currency: string;
  beforeCents: number;
  afterCents: number;
}

export function hashPlan(plan: unknown): string {
  return createHash('sha256').update(JSON.stringify(plan)).digest('hex');
}

/** A person whose pay already changes on or after the day is skipped, never raised twice. */
function planReview(context: Context, review: Review): { raises: Raise[]; skipped: number } {
  const { rows } = listEmployees(context, { ...review.filters, status: 'active' });
  const raises: Raise[] = [];
  for (const employee of rows) {
    const live = liveSalaries(context.db, employee.id);
    const last = live.at(-1);
    const leftBefore = employee.leftDate !== null && employee.leftDate < review.effectiveFrom;
    if (!last || last.effectiveFrom >= review.effectiveFrom || leftBefore) continue;
    raises.push({
      id: employee.id,
      version: employee.version,
      employeeNo: employee.employeeNo,
      name: `${employee.firstName} ${employee.lastName}`,
      currency: last.currency,
      beforeCents: last.amountCents,
      afterCents: raiseCents(last.amountCents, review.percent),
    });
  }
  return { raises, skipped: rows.length - raises.length };
}

export function previewReview(context: Context, review: Review): ReviewPreview {
  const { raises, skipped } = planReview(context, review);
  const rates = ratesByCurrency(context.db);
  const usd = (key: 'beforeCents' | 'afterCents') =>
    raises.reduce((sum, raise) => sum + Math.round(raise[key] * rates.get(raise.currency)!), 0);
  return {
    people: raises.length,
    skipped,
    beforeUsdCents: usd('beforeCents'),
    afterUsdCents: usd('afterCents'),
    effectiveFrom: review.effectiveFrom,
    planHash: hashPlan([review.effectiveFrom, review.reason, raises]),
    sample: raises.slice(0, 5).map(({ employeeNo, name, currency, beforeCents, afterCents }) => ({
      employeeNo, name, currency, beforeCents, afterCents,
    })),
  };
}

export function applyReview(context: Context, review: Review, planHash: string): { people: number } {
  const { db } = context;
  const { effectiveFrom, reason } = review;
  return db.transaction(() => {
    const { raises } = planReview(context, review);
    if (hashPlan([effectiveFrom, reason, raises]) !== planHash) {
      throw conflict('The data changed since the preview. Preview again before applying');
    }
    if (raises.length === 0) throw invalid('Nobody would get a raise');
    const change = formatPercent(review.percent, { sign: true, digits: 2 });
    for (const raise of raises) {
      insertSalary(context, raise.id, { cents: raise.afterCents, currency: raise.currency, effectiveFrom, reason, note: `Pay review ${change}` });
      bumpVersion(db, raise.id);
      writeAudit(context, { action: 'salary', employeeId: raise.id, inBatch: true, summary: `${reason}: ${change} from ${effectiveFrom} (pay review)` });
    }
    writeAudit(context, { action: 'review', summary: `Pay review: ${raises.length} people ${change} from ${effectiveFrom} (${reason})` });
    return { people: raises.length };
  });
}
