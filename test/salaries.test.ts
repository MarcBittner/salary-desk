import { beforeEach, describe, expect, test } from 'vitest';
import { addPerson, type Client, signedInClient } from './helpers.ts';

let client: Client;
let id: number;

beforeEach(async () => {
  client = await signedInClient();
  id = await addPerson(client);
});

const change = async (overrides: Record<string, unknown> = {}) => {
  const { body } = await client.call('GET', `/api/employees/${id}`);
  return client.call('POST', `/api/employees/${id}/salaries`, {
    amount: '63000',
    currency: 'EUR',
    effectiveFrom: '2026-06-01',
    reason: 'Annual review',
    note: '',
    version: body.employee.version,
    ...overrides,
  });
};
const detail = async () => (await client.call('GET', `/api/employees/${id}`)).body;

describe('which salary counts', () => {
  test('the latest one that has started', async () => {
    expect((await change()).status).toBe(201);
    const { employee, history } = await detail();
    expect(employee.salaryCents).toBe(6_300_000);
    expect(history[0]).toMatchObject({ state: 'current', changePercent: 5 });
    expect(history[1]).toMatchObject({ state: 'past', amountCents: 6_000_000 });
  });

  test('a future change waits for its day, then counts on that day', async () => {
    await change({ effectiveFrom: '2026-07-01' });
    expect((await detail()).employee.salaryCents).toBe(6_000_000);
    client.setToday('2026-06-30');
    expect((await detail()).employee.salaryCents).toBe(6_000_000);
    client.setToday('2026-07-01');
    expect((await detail()).employee.salaryCents).toBe(6_300_000);
  });

  test('a change entered later for an earlier date does not replace a newer salary', async () => {
    await change();
    await change({ amount: '61000', effectiveFrom: '2025-06-01' });
    const { employee, history } = await detail();
    expect(employee.salaryCents).toBe(6_300_000);
    expect(history.map((r: any) => r.amountCents)).toEqual([6_300_000, 6_100_000, 6_000_000]);
  });

  test('a second entry for the same day replaces the first and keeps it on record', async () => {
    await change();
    await change({ amount: '62000', reason: 'Correction' });
    const { employee, history } = await detail();
    expect(employee.salaryCents).toBe(6_200_000);
    expect(history.map((r: any) => r.state)).toEqual(['current', 'superseded', 'past']);
    expect(history[0].changePercent).toBeCloseTo(3.33, 1);
  });
});

describe('what is refused', () => {
  test('a start before the hire date', async () => {
    expect((await change({ effectiveFrom: '2023-12-31' })).status).toBe(422);
  });
  test('a date that does not exist', async () => {
    expect((await change({ effectiveFrom: '2026-02-30' })).status).toBe(422);
  });
  test('an amount that would need guessing', async () => {
    const result = await change({ amount: '63.000,00' });
    expect(result.status).toBe(422);
    expect(result.body.message).toContain('not an amount');
  });
  test('a currency without a rate', async () => {
    expect((await change({ currency: 'XXX' })).status).toBe(422);
  });
  test('a change above 30% until it is confirmed', async () => {
    const refused = await change({ amount: '630000' });
    expect(refused).toMatchObject({ status: 422, body: { code: 'LARGE_CHANGE' } });
    expect((await detail()).employee.salaryCents).toBe(6_000_000);
    expect((await change({ amount: '630000', confirmLarge: true })).status).toBe(201);
  });
  test('a change based on an outdated page', async () => {
    const { employee } = await detail();
    await change();
    const late = await change({ amount: '99', version: employee.version });
    expect(late).toMatchObject({ status: 409, body: { code: 'CONFLICT' } });
  });
});

describe('withdrawing', () => {
  const withdraw = async (recordId: number) =>
    client.call('POST', `/api/employees/${id}/salaries/${recordId}/withdraw`, {
      version: (await detail()).employee.version,
    });

  test('gives back the salary before and keeps the entry visible', async () => {
    await change();
    const recordId = (await detail()).history[0].id;
    expect((await withdraw(recordId)).status).toBe(200);
    const { employee, history } = await detail();
    expect(employee.salaryCents).toBe(6_000_000);
    expect(history.map((r: any) => r.state).sort()).toEqual(['current', 'withdrawn']);
  });

  test('never leaves a person without any salary', async () => {
    expect((await withdraw((await detail()).history[0].id)).status).toBe(422);
  });
});

describe('leaving', () => {
  const leave = async (lastDay: string | null) =>
    client.call('PUT', `/api/employees/${id}/leaving`, {
      lastDay,
      version: (await detail()).employee.version,
    });

  test('counts through the last day and drops changes planned after it', async () => {
    await change({ effectiveFrom: '2026-09-01' });
    expect((await leave('2026-06-30')).status).toBe(200);
    expect((await detail()).history[0].state).toBe('withdrawn');
    client.setToday('2026-06-30');
    expect((await detail()).employee.status).toBe('active');
    client.setToday('2026-07-01');
    expect((await detail()).employee.status).toBe('left');
    expect((await change({ effectiveFrom: '2026-07-01' })).status).toBe(422);
  });

  test('can be undone', async () => {
    await leave('2026-06-01');
    await leave(null);
    expect((await detail()).employee.status).toBe('active');
  });
});

test('every change is written to the change log with the person who made it', async () => {
  await change();
  const { body } = await client.call('GET', `/api/audit?employeeId=${id}`);
  expect(body.entries).toHaveLength(2);
  expect(body.entries[0]).toMatchObject({ actor: 'Test HR', employeeName: 'Ada Fennimore' });
  expect(body.entries[0].summary).toContain('63,000');
});
