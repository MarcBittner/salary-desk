import { monthsBefore } from '../shared/dates.ts';
import { convertCents } from '../shared/money.ts';
import { type GroupBy, type GroupPay, type Insights, LEVELS, type OutlierRow, type PaySummary } from '../shared/types.ts';
import type { Context } from './context.ts';
import type { Filters } from './employees.ts';
import { rateOf } from './reference.ts';
import { groupBy, NO_RAISE_MONTHS, type PaidPerson, paidPeople, payGroupTest } from './snapshot.ts';
import { payGap, percentile, summarise } from './stats.ts';

const TREND_MONTHS = 24;
const OUTLIERS_SHOWN = 8;

const matching = (people: PaidPerson[], filters: Filters) =>
  people.filter((person) =>
    (['country', 'department', 'level', 'jobTitle'] as const).every((key) => !filters[key] || person[key] === filters[key]),
  );

const genderSplit = (people: PaidPerson[], amount: (person: PaidPerson) => number) => {
  const of = (gender: string) => people.filter((person) => person.gender === gender).map(amount);
  return { women: of('woman'), men: of('man') };
};

export function readBreakdown(context: Context, by: GroupBy, filters: Filters, currency: string): { summary: PaySummary; groups: GroupPay[] } {
  const rate = rateOf(context.db, currency);
  const amount = (person: PaidPerson) => convertCents(person.cents, person.rate, rate);
  const people = matching(paidPeople(context), filters);
  const summary = summarise(people.map(amount));
  const groups = [...groupBy(people, (person) => person[by])].map(([key, members]) => {
    const pay = summarise(members.map(amount));
    const { women, men } = genderSplit(members, amount);
    return { key, ...pay, share: (pay.total / summary.total) * 100, payGap: by === 'gender' ? null : payGap(women, men) };
  });
  groups.sort((a, b) => (by === 'level' ? a.key.localeCompare(b.key) : b.total - a.total));
  return { summary, groups };
}

export function readInsights(context: Context, filters: Filters, currency: string): Insights {
  const rate = rateOf(context.db, currency);
  const amount = (person: PaidPerson) => convertCents(person.cents, person.rate, rate);
  const people = matching(paidPeople(context), filters);
  const { women, men } = genderSplit(people, amount);

  const asOutlier = (person: PaidPerson): OutlierRow => ({
    id: person.id,
    name: person.name,
    employeeNo: person.employeeNo,
    jobTitle: person.jobTitle,
    country: person.country,
    department: person.department,
    level: person.level,
    amount: amount(person),
    peerMedian: Math.round(person.peerMedianUsdCents! / rate),
    peers: person.peers,
    ratio: person.peerRatio!,
  });
  const below = people.filter(payGroupTest(context, 'below')).sort((a, b) => a.peerRatio! - b.peerRatio!);
  const above = people.filter(payGroupTest(context, 'above')).sort((a, b) => b.peerRatio! - a.peerRatio!);

  return {
    currency,
    summary: summarise(people.map(amount)),
    histogram: histogram(people.map(amount)),
    trend: readTrend(context, filters, rate),
    gender: {
      women: women.length,
      men: men.length,
      overallGap: payGap(women, men),
      ...likeForLikeGap(people, amount),
      byLevel: LEVELS.map((level) => {
        const split = genderSplit(people.filter((person) => person.level === level), amount);
        return { level, women: split.women.length, men: split.men.length, gap: payGap(split.women, split.men) };
      }),
    },
    outliers: {
      below: below.slice(0, OUTLIERS_SHOWN).map(asOutlier),
      belowCount: below.length,
      above: above.slice(0, OUTLIERS_SHOWN).map(asOutlier),
      aboveCount: above.length,
      compared: people.filter((person) => person.peerRatio !== null).length,
    },
    noRaise: { months: NO_RAISE_MONTHS, count: people.filter(payGroupTest(context, 'unchanged')).length },
  };
}

function likeForLikeGap(people: PaidPerson[], amount: (person: PaidPerson) => number) {
  let weighted = 0;
  let women = 0;
  for (const group of groupBy(people, (p) => JSON.stringify([p.country, p.department, p.level])).values()) {
    const split = genderSplit(group, amount);
    const gap = payGap(split.women, split.men);
    if (gap === null) continue;
    weighted += gap * split.women.length;
    women += split.women.length;
  }
  return { likeForLikeGap: women ? weighted / women : null, likeForLikeWomen: women };
}

/** Even steps up to the 98th percentile; the few highest salaries share the last bar. */
function histogram(amounts: number[]): Insights['histogram'] {
  if (amounts.length === 0) return [];
  const { min, max } = summarise(amounts);
  const step = niceStep((percentile(amounts, 0.98)! - min!) / 14);
  const start = Math.floor(min! / step) * step;
  const bars = Math.min(16, Math.floor((max! - start) / step) + 1);
  const counts = new Array<number>(bars).fill(0);
  for (const value of amounts) counts[Math.min(bars - 1, Math.floor((value - start) / step))]!++;
  return counts.map((count, index) => ({
    from: start + index * step,
    to: index === bars - 1 ? Math.max(max!, start + bars * step) : start + (index + 1) * step,
    count,
  }));
}

function niceStep(raw: number): number {
  const minimum = 100_00;
  if (raw <= minimum) return minimum;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 2.5, 5, 10].map((factor) => factor * magnitude).find((step) => step >= raw)!;
}

/** Payroll on the first of each month, at today's exchange rates so that only pay decisions move it. */
function readTrend({ db, today }: Context, filters: Filters, rate: number): Insights['trend'] {
  const firstOfMonth = `${today().slice(0, 7)}-01`;
  const dates = Array.from({ length: TREND_MONTHS }, (_, i) => monthsBefore(firstOfMonth, TREND_MONTHS - 1 - i));
  if (today() !== firstOfMonth) dates.push(today());
  const points = dates.map((date) => ({ date, total: 0, headcount: 0 }));

  const records = db.all<{ id: number; hired: string; left: string | null; cents: number; from: string; rate: number }>(
    `SELECT e.id, e.hire_date AS hired, e.left_date AS left, s.amount_cents AS cents, s.effective_from AS "from",
            c.rate_to_usd AS rate
       FROM employees e
       JOIN salary_records s ON s.employee_id = e.id AND s.withdrawn_at IS NULL
       JOIN currencies c ON c.code = s.currency
      WHERE s.effective_from <= :today AND (e.left_date IS NULL OR e.left_date >= :first)
        AND (:country IS NULL OR e.country = :country) AND (:department IS NULL OR e.department = :department)
        AND (:level IS NULL OR e.level = :level) AND (:jobTitle IS NULL OR e.job_title = :jobTitle)
      ORDER BY e.id, s.effective_from, s.id`,
    {
      today: today(),
      first: dates[0]!,
      country: filters.country ?? null,
      department: filters.department ?? null,
      level: filters.level ?? null,
      jobTitle: filters.jobTitle ?? null,
    },
  );
  records.forEach((record, index) => {
    const next = records[index + 1];
    const until = next?.id === record.id ? next.from : null;
    for (const point of points) {
      if (point.date < record.from || point.date < record.hired) continue;
      if (until && point.date >= until) break;
      if (record.left && point.date > record.left) break;
      point.total += convertCents(record.cents, record.rate, rate);
      point.headcount++;
    }
  });
  return points;
}
