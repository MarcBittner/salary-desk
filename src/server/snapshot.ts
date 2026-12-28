import { monthsBefore } from '../shared/dates.ts';
import { convertCents } from '../shared/money.ts';
import type { Gender, Level, PeerComparison } from '../shared/types.ts';
import type { Context } from './context.ts';
import type { Db } from './db.ts';
import { MIN_GROUP, percentile, summarise } from './stats.ts';

export const BELOW_PEERS = 80;
export const ABOVE_PEERS = 125;
export const NO_RAISE_MONTHS = 18;

export interface PaidPerson {
  id: number;
  employeeNo: string;
  name: string;
  country: string;
  department: string;
  jobTitle: string;
  level: Level;
  gender: Gender;
  cents: number;
  rate: number;
  since: string;
  /** Salary as a percentage of the median of peers; null when there are too few. */
  peerRatio: number | null;
  peerMedianUsdCents: number | null;
  peers: number;
}

const cache = new WeakMap<Db, { key: string; people: PaidPerson[] }>();

/** Peers do comparable work in the same labour market. */
const peerKey = (person: { country: string; department: string; level: string }) =>
  JSON.stringify([person.country, person.department, person.level]);

/** Everyone employed and paid today. Kept until the data or the day changes. */
export function paidPeople({ db, today }: Context): PaidPerson[] {
  const day = today();
  const key = `${db.changeCount()} ${day}`;
  const cached = cache.get(db);
  if (cached?.key === key) return cached.people;

  const people = db.all<PaidPerson>(
    `SELECT e.id, e.employee_no AS employeeNo, e.first_name || ' ' || e.last_name AS name, e.country, e.department,
            e.job_title AS jobTitle, e.level, e.gender, s.amount_cents AS cents, c.rate_to_usd AS rate,
            s.effective_from AS since
       FROM employees e
       JOIN salary_records s ON s.id = (
         SELECT id FROM salary_records r
          WHERE r.employee_id = e.id AND r.withdrawn_at IS NULL AND r.effective_from <= :today
          ORDER BY r.effective_from DESC, r.id DESC LIMIT 1)
       JOIN currencies c ON c.code = s.currency
      WHERE e.hire_date <= :today AND (e.left_date IS NULL OR e.left_date >= :today)`,
    { today: day },
  );
  for (const group of groupBy(people, peerKey).values()) {
    const median = group.length >= MIN_GROUP ? percentile(group.map((p) => p.cents * p.rate), 0.5) : null;
    for (const person of group) {
      person.peers = group.length;
      person.peerMedianUsdCents = median;
      person.peerRatio = median === null ? null : ((person.cents * person.rate) / median) * 100;
    }
  }
  cache.set(db, { key, people });
  return people;
}

export function groupBy<T>(items: readonly T[], keyOf: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const key = keyOf(item);
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  return groups;
}

export type PayGroup = 'below' | 'above' | 'unchanged';

export function payGroupTest({ today }: Context, group: PayGroup): (person: PaidPerson) => boolean {
  if (group === 'below') return (person) => person.peerRatio !== null && person.peerRatio < BELOW_PEERS;
  if (group === 'above') return (person) => person.peerRatio !== null && person.peerRatio > ABOVE_PEERS;
  const limit = monthsBefore(today(), NO_RAISE_MONTHS);
  return (person) => person.since <= limit;
}

export function payGroupIds(context: Context, group: PayGroup): number[] {
  return paidPeople(context).filter(payGroupTest(context, group)).map((person) => person.id);
}

export function comparePeers(context: Context, employeeId: number, currency: string): PeerComparison | null {
  const people = paidPeople(context);
  const person = people.find((candidate) => candidate.id === employeeId);
  if (!person) return null;
  const rate = context.db.get<{ rate: number }>('SELECT rate_to_usd AS rate FROM currencies WHERE code = :currency', { currency })!.rate;
  const group = people.filter((other) => peerKey(other) === peerKey(person));
  const enough = group.length >= MIN_GROUP;
  const pay = summarise(group.map((other) => convertCents(other.cents, other.rate, rate)));
  return {
    size: group.length,
    medianCents: enough ? pay.median : null,
    p25Cents: enough ? pay.p25 : null,
    p75Cents: enough ? pay.p75 : null,
    minCents: enough ? pay.min : null,
    maxCents: enough ? pay.max : null,
    ratio: person.peerRatio,
    currency,
  };
}
