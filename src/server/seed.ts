import type { Gender, Level, Reason } from '../shared/types.ts';
import { type Context, writeAudit } from './context.ts';
import { insertReference } from './db.ts';

const ACTIVE = 10_000;
const FORMER = 650;
const SEEDED_BY = 'Demo data';

const FIRST: Record<'woman' | 'man', string[]> = {
  woman: 'Alba Amara Anika Beata Brisa Carla Chika Dalia Elin Emi Esme Farah Freya Greta Hana Ines Ingrid Isla Jaya Joana Kaori Keiko Lena Leona Lucia Maeve Malika Marta Mei Mila Nadia Nia Noor Olga Petra Priya Rania Rosa Saanvi Selma Sofia Tamsin Thea Uma Vera Wanda Yara Yui Zofia Zuri'.split(' '),
  man: 'Aarav Abel Anton Arjun Bruno Caio Cyril Dario Dev Emil Enzo Felix Finn Goran Hugo Idris Ivo Jakub Jonas Kai Kenji Lars Leon Luca Marek Mateo Milo Nico Nikhil Omar Oskar Otto Pablo Pavel Quentin Rafael Ravi Rhys Rohan Ryo Samir Sota Stefan Tariq Theo Tomas Viktor Wei Yusuf Zane'.split(' '),
};
const LAST = 'Abernook Adlerwald Amberley Ashgrove Barrowmere Belcastro Birkenfeld Blackwell Bramblewood Brightwater Cardoval Castellane Coldbrook Copperfield Dallimore Delacroft Dunmarrow Eastvale Eichenau Elderwick Fairbourne Falkenrath Fernhollow Foxglove Galloway Glenfield Goldhurst Greymoor Hartwell Hawthorne Hazelton Holmbeck Ironwood Jasperson Juniper Kestrelman Kingsmere Kirschbaum Lakeridge Larkin Lindqvarn Longacre Maplethorpe Marchetti Meadowes Millbrook Moorland Nakagami Nightingale Northway Oakhurst Okabara Overbeck Palmgren Pemberwick Pinehurst Quillfeather Rainford Ravenscroft Redfern Ridgeway Rivermont Rosenthal Rowanstone Saltmarsh Sandoval Seabrook Silverlake Stonebridge Summerfield Sundaresh Tanglewood Thornbury Thistledown Underhill Valecrest Verdansky Vinterberg Wainscott Westerly Whitlock Wildermuth Windermere Winterbourne Woodrowe Yamasato Yarrow Zielonka'.split(' ');

/** Salary levels of a labour market against the US, and how the people are spread. */
const COUNTRIES: { code: string; share: number; market: number; roundTo: number }[] = [
  { code: 'US', share: 28, market: 1, roundTo: 500 },
  { code: 'IN', share: 20, market: 0.3, roundTo: 10_000 },
  { code: 'GB', share: 13, market: 0.76, roundTo: 250 },
  { code: 'DE', share: 11, market: 0.74, roundTo: 250 },
  { code: 'PL', share: 8, market: 0.45, roundTo: 500 },
  { code: 'FR', share: 6, market: 0.68, roundTo: 250 },
  { code: 'BR', share: 5, market: 0.33, roundTo: 500 },
  { code: 'CA', share: 4, market: 0.78, roundTo: 500 },
  { code: 'JP', share: 3, market: 0.6, roundTo: 50_000 },
  { code: 'SG', share: 2, market: 0.82, roundTo: 500 },
];

const DEPARTMENTS: { name: string; share: number; pay: number; women: number; titles: string[] }[] = [
  { name: 'Engineering', share: 30, pay: 1.2, women: 0.27, titles: ['Software Engineer', 'Data Engineer', 'Quality Engineer'] },
  { name: 'Sales', share: 18, pay: 1, women: 0.42, titles: ['Account Executive', 'Sales Engineer', 'Partner Manager'] },
  { name: 'Customer Support', share: 16, pay: 0.7, women: 0.55, titles: ['Support Specialist', 'Customer Success Manager'] },
  { name: 'Operations', share: 13, pay: 0.78, women: 0.45, titles: ['Operations Analyst', 'Logistics Coordinator', 'Facilities Manager'] },
  { name: 'Product', share: 7, pay: 1.18, women: 0.44, titles: ['Product Manager', 'Product Designer'] },
  { name: 'Marketing', share: 6, pay: 0.88, women: 0.6, titles: ['Marketing Manager', 'Content Strategist'] },
  { name: 'Finance', share: 6, pay: 0.95, women: 0.52, titles: ['Financial Analyst', 'Accountant'] },
  { name: 'People', share: 4, pay: 0.84, women: 0.68, titles: ['HR Partner', 'Recruiter'] },
];

const LEVELS: { level: Level; share: number; usd: number }[] = [
  { level: 'L1', share: 15, usd: 52_000 },
  { level: 'L2', share: 25, usd: 67_000 },
  { level: 'L3', share: 27, usd: 86_000 },
  { level: 'L4', share: 18, usd: 111_000 },
  { level: 'L5', share: 10, usd: 143_000 },
  { level: 'L6', share: 4, usd: 192_000 },
  { level: 'L7', share: 1, usd: 285_000 },
];

/** mulberry32: the same seed gives the same people on every machine. */
function randomSource(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

const addDays = (day: string, days: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** Loads 10,000 made-up people plus former employees, with pay histories leading up to today. */
export function seedDemo(context: Context): void {
  const { db } = context;
  const today = context.today();
  const random = randomSource(20_24);
  const between = (low: number, high: number) => low + random() * (high - low);
  const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)]!;
  const weighted = <T extends { share: number }>(items: readonly T[]): T => {
    let ticket = random() * items.reduce((sum, item) => sum + item.share, 0);
    return items.find((item) => (ticket -= item.share) < 0) ?? items[0]!;
  };
  const rates = new Map(
    db
      .all<{ code: string; currency: string; rate: number }>(
        'SELECT c.code, c.currency, x.rate_to_usd AS rate FROM countries c JOIN currencies x ON x.code = c.currency',
      )
      .map((row) => [row.code, row]),
  );
  const emails = new Map<string, number>();
  const reviewYear = Number(today.slice(0, 4)) - (today.slice(5) < '04-01' ? 1 : 0);

  const addSalary = (id: number, cents: number, currency: string, from: string, reason: Reason) =>
    db.run(
      `INSERT INTO salary_records (employee_id, amount_cents, currency, effective_from, reason, created_at, created_by)
       VALUES (:id, :cents, :currency, :from, :reason, :at, :by)`,
      { id, cents, currency, from, reason, at: `${from > today ? today : from}T09:00:00.000Z`, by: SEEDED_BY },
    );

  for (let number = 1; number <= ACTIVE + FORMER; number++) {
    const left = number > ACTIVE;
    const country = weighted(COUNTRIES);
    const department = weighted(DEPARTMENTS);
    let grade = weighted(LEVELS);
    const roll = random();
    const gender: Gender = roll < 0.01 ? 'non-binary' : roll < 0.03 ? 'undisclosed' : random() < department.women ? 'woman' : 'man';
    // Fewer women at the top and slightly lower pay for the same work: the pattern the gap report is there to find.
    if (gender === 'woman' && LEVELS.indexOf(grade) >= 4 && random() < 0.35) grade = LEVELS[LEVELS.indexOf(grade) - 2]!;

    const firstName = pick(FIRST[gender === 'woman' || (gender !== 'man' && random() < 0.5) ? 'woman' : 'man']);
    const lastName = pick(LAST);
    const mailbox = `${firstName}.${lastName}`.toLowerCase();
    const namesakes = (emails.get(mailbox) ?? 0) + 1;
    emails.set(mailbox, namesakes);

    const tenureDays = Math.floor(30 + random() ** 1.6 * 365 * 11);
    const leftDate = left ? addDays(today, -Math.floor(between(1, 700))) : null;
    const hireDate = addDays(leftDate ?? today, -tenureDays);
    const id = db.run(
      `INSERT INTO employees (employee_no, first_name, last_name, email, country, department, job_title, level, gender, hire_date, left_date)
       VALUES (:no, :firstName, :lastName, :email, :country, :department, :title, :level, :gender, :hireDate, :leftDate)`,
      {
        no: `E${String(number).padStart(5, '0')}`,
        firstName,
        lastName,
        email: `${mailbox}${namesakes > 1 ? namesakes : ''}@example.com`,
        country: country.code,
        department: department.name,
        title: pick(department.titles),
        level: grade.level,
        gender,
        hireDate,
        leftDate,
      },
    );

    const { currency, rate } = rates.get(country.code)!;
    const oddity = random();
    const spread = oddity < 0.012 ? between(0.62, 0.76) : oddity > 0.985 ? between(1.32, 1.6) : between(0.89, 1.11);
    const target = (grade.usd * department.pay * country.market * spread * (gender === 'woman' ? 0.965 : 1)) / rate;
    const rounded = (amount: number) => Math.max(country.roundTo, Math.round(amount / country.roundTo) * country.roundTo) * 100;

    const reviews: { from: string; reason: Reason; factor: number }[] = [];
    const skipsRecent = random() < 0.07 ? 2 : 0;
    for (let year = Number(hireDate.slice(0, 4)) + 1; year <= reviewYear - skipsRecent; year++) {
      const from = `${year}-04-01`;
      if ((leftDate && from > leftDate) || random() < 0.12) continue;
      const promoted = random() < 0.08;
      reviews.push({ from, reason: promoted ? 'Promotion' : 'Annual review', factor: promoted ? between(1.09, 1.16) : between(1.015, 1.055) });
    }
    let amount = target / reviews.reduce((product, review) => product * review.factor, 1);
    addSalary(id, rounded(amount), currency, hireDate, 'Starting salary');
    for (const review of reviews) {
      amount *= review.factor;
      addSalary(id, rounded(amount), currency, review.from, review.reason);
    }
    if (!left && random() < 0.015) {
      addSalary(id, rounded(amount * between(1.03, 1.12)), currency, addDays(today, Math.floor(between(10, 80))), 'Market adjustment');
    }
  }
  writeAudit(context, { action: 'demo', summary: `Demo data loaded: ${ACTIVE.toLocaleString('en-US')} made-up employees and ${FORMER} former ones` });
}

export function resetDemo(context: Context): void {
  const { db } = context;
  db.transaction(() => {
    for (const table of ['salary_records', 'employees', 'audit', 'countries', 'currencies']) db.run(`DELETE FROM ${table}`);
    insertReference(db);
    seedDemo(context);
  });
}
