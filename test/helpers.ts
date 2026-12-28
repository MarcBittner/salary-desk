import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/server/app.ts';
import { openDb } from '../src/server/db.ts';

export const TODAY = '2026-06-15';
export const PASSWORD = 'a-long-test-password';

export interface Client {
  app: FastifyInstance;
  call: (
    method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
    url: string,
    body?: unknown,
  ) => Promise<{ status: number; body: any }>;
  setToday: (day: string) => void;
}

/** An app on an empty in-memory database, signed in, with a clock the test controls. */
export async function signedInClient({ demo = false } = {}): Promise<Client> {
  let today = TODAY;
  const app = await buildApp({
    db: openDb(':memory:'),
    account: { user: 'hr', name: 'Test HR', password: PASSWORD },
    demo,
    today: () => today,
  });
  const login = await app.inject({
    method: 'POST',
    url: '/api/session',
    payload: { user: 'hr', password: PASSWORD },
  });
  const cookie = String(login.headers['set-cookie']).split(';')[0]!;
  return {
    app,
    setToday: (day) => {
      today = day;
    },
    call: async (method, url, body) => {
      const isFile = Buffer.isBuffer(body);
      const response = await app.inject({
        method,
        url,
        headers: { cookie, ...(isFile && { 'content-type': 'application/octet-stream' }) },
        ...(body !== undefined && { payload: body as object }),
      });
      const isJson = String(response.headers['content-type']).includes('json');
      return { status: response.statusCode, body: isJson ? response.json() : response.rawPayload };
    },
  };
}

export const person = (overrides: Record<string, unknown> = {}) => ({
  employeeNo: 'E1',
  firstName: 'Ada',
  lastName: 'Fennimore',
  email: 'ada.fennimore@example.com',
  country: 'DE',
  department: 'Engineering',
  jobTitle: 'Software Engineer',
  level: 'L3',
  gender: 'woman',
  hireDate: '2024-01-01',
  salary: '60000',
  currency: 'EUR',
  ...overrides,
});

export async function addPerson(client: Client, overrides: Record<string, unknown> = {}): Promise<number> {
  const result = await client.call('POST', '/api/employees', person(overrides));
  if (result.status !== 201) throw new Error(JSON.stringify(result.body));
  return result.body.employee.id;
}
