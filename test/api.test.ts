import { describe, expect, test } from 'vitest';
import { addPerson, signedInClient } from './helpers.ts';

describe('sign-in', () => {
  test('nothing about pay is readable without a session', async () => {
    const { app } = await signedInClient();
    for (const url of ['/api/employees', '/api/insights', '/api/employees/export?format=csv', '/api/audit', '/api/reference', '/api/nothing']) {
      expect((await app.inject(url)).statusCode, url).toBe(401);
    }
    expect((await app.inject('/health')).statusCode).toBe(200);
  });

  test('a wrong password gets no cookie, and signing out ends the session', async () => {
    const { app, call } = await signedInClient();
    const wrong = await app.inject({ method: 'POST', url: '/api/session', payload: { user: 'hr', password: 'x' } });
    expect(wrong.statusCode).toBe(401);
    expect(wrong.headers['set-cookie']).toBeUndefined();
    expect((await call('DELETE', '/api/session')).status).toBe(204);
    expect((await call('GET', '/api/employees')).status).toBe(401);
  });

  test('the cookie is marked secure behind an https proxy', async () => {
    const { app } = await signedInClient();
    const response = await app.inject({
      method: 'POST', url: '/api/session',
      headers: { 'x-forwarded-proto': 'https' },
      payload: { user: 'hr', password: 'a-long-test-password' },
    });
    expect(response.headers['set-cookie']).toMatch(/HttpOnly.*Secure/i);
  });
});

describe('employees', () => {
  test('search treats wildcard characters as text', async () => {
    const client = await signedInClient();
    await addPerson(client);
    expect((await client.call('GET', '/api/employees?q=ada%20fen')).body.total).toBe(1);
    expect((await client.call('GET', '/api/employees?q=%25')).body.total).toBe(0);
    expect((await client.call('GET', "/api/employees?q=';drop")).body.total).toBe(0);
  });

  test('sorting by pay compares across currencies', async () => {
    const client = await signedInClient();
    await addPerson(client, { salary: '9000000', currency: 'JPY', country: 'JP' });
    await addPerson(client, { employeeNo: 'E2', email: 'b@example.com', salary: '90000', currency: 'GBP' });
    const { body } = await client.call('GET', '/api/employees?sort=salary&dir=desc');
    expect(body.rows.map((r: any) => r.employeeNo)).toEqual(['E2', 'E1']);
  });

  test('duplicate employee ID or email is refused in words', async () => {
    const client = await signedInClient();
    await addPerson(client);
    const result = await client.call('POST', '/api/employees', {
      employeeNo: 'e1', firstName: 'A', lastName: 'B', email: 'x@example.com', country: 'DE', department: 'Sales',
      jobTitle: 'Rep', level: 'L1', gender: 'man', hireDate: '2025-01-01', salary: '1000', currency: 'EUR',
    });
    expect(result).toMatchObject({ status: 409 });
    expect(result.body.message).toContain('already');
  });

  test('bad parameters answer 4xx, never 5xx', async () => {
    const client = await signedInClient();
    for (const url of ['/api/employees?page=-1', '/api/employees?sort=password', '/api/employees/abc', '/api/employees/999', '/api/breakdown?by=nope']) {
      const { status } = await client.call('GET', url);
      expect(status, url).toBeGreaterThanOrEqual(400);
      expect(status, url).toBeLessThan(500);
    }
  });
});

describe('insights', () => {
  test('add up across currencies and leave out leavers and future starters', async () => {
    const client = await signedInClient();
    await client.call('PUT', '/api/currencies/EUR', { rateToUsd: 2 });
    await addPerson(client, { salary: '50000' });
    await addPerson(client, { employeeNo: 'E2', email: 'b@example.com', country: 'US', currency: 'USD', salary: '60000' });
    await addPerson(client, { employeeNo: 'E3', email: 'c@example.com', hireDate: '2026-07-01' });
    const { body } = await client.call('GET', '/api/insights');
    expect(body.summary).toMatchObject({ headcount: 2, total: 160_000_00, median: 80_000_00 });
    expect((await client.call('GET', '/api/insights?currency=EUR')).body.summary.total).toBe(80_000_00);
    expect((await client.call('GET', '/api/insights?country=US')).body.summary.total).toBe(60_000_00);
    const groups = (await client.call('GET', '/api/breakdown?by=country')).body.groups;
    expect(groups.map((g: any) => [g.key, g.total])).toEqual([['DE', 100_000_00], ['US', 60_000_00]]);
  });

  test('peers are people of the same country, department and level', async () => {
    const client = await signedInClient();
    const id = await addPerson(client, { salary: '40000' });
    for (let i = 2; i <= 6; i++) {
      await addPerson(client, { employeeNo: `E${i}`, email: `p${i}@example.com`, salary: '60000' });
    }
    await addPerson(client, { employeeNo: 'E9', email: 'p9@example.com', salary: '900000', level: 'L4' });
    const { peers } = (await client.call('GET', `/api/employees/${id}`)).body;
    expect(peers).toMatchObject({ size: 6, medianCents: 6_000_000 });
    expect(peers.ratio).toBeCloseTo(66.7, 1);
    const { outliers } = (await client.call('GET', '/api/insights')).body;
    expect(outliers.below.map((o: any) => o.employeeNo)).toEqual(['E1']);
    expect((await client.call('GET', '/api/employees?pay=below')).body.total).toBe(1);
  });
});

describe('pay review', () => {
  const review = { percent: 3, effectiveFrom: '2026-07-01', reason: 'Annual review', filters: { country: 'DE' } };

  test('raises exactly the previewed people', async () => {
    const client = await signedInClient();
    await addPerson(client);
    await addPerson(client, { employeeNo: 'E2', email: 'b@example.com', country: 'US', currency: 'USD' });
    const preview = await client.call('POST', '/api/review/preview', review);
    expect(preview.body).toMatchObject({ people: 1, sample: [{ beforeCents: 6_000_000, afterCents: 6_180_000 }] });
    const applied = await client.call('POST', '/api/review/apply', { ...review, planHash: preview.body.planHash });
    expect(applied.status).toBe(200);
    client.setToday('2026-07-01');
    const { rows } = (await client.call('GET', '/api/employees?sort=employeeNo')).body;
    expect(rows.map((r: any) => r.salaryCents)).toEqual([6_180_000, 6_000_000]);
    expect((await client.call('POST', '/api/review/apply', { ...review, planHash: preview.body.planHash })).status).toBe(409);
  });

  test('skips people who already have a change on or after that day', async () => {
    const client = await signedInClient();
    const id = await addPerson(client);
    await client.call('POST', `/api/employees/${id}/salaries`, {
      amount: '61000', currency: 'EUR', effectiveFrom: '2026-07-01', reason: 'Promotion', note: '', version: 1,
    });
    expect((await client.call('POST', '/api/review/preview', review)).body).toMatchObject({ people: 0, skipped: 1 });
  });
});

test('demo data: 10,000 people, and reset brings them back', async () => {
  const client = await signedInClient({ demo: true });
  const count = async () => (await client.call('GET', '/api/employees?status=active')).body.total;
  expect(await count()).toBe(10_000);
  await addPerson(client);
  expect(await count()).toBe(10_001);
  expect((await client.call('POST', '/api/demo/reset')).status).toBe(200);
  expect(await count()).toBe(10_000);
  const plain = await signedInClient();
  expect((await plain.call('POST', '/api/demo/reset')).status).toBe(404);
});
