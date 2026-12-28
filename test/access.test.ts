import type { FastifyInstance, RouteOptions } from 'fastify';
import { beforeAll, describe, expect, test } from 'vitest';
import { buildApp } from '../src/server/app.ts';
import { openDb } from '../src/server/db.ts';
import { PASSWORD, person, TODAY } from './helpers.ts';

/** Everything a signed-out visitor may reach; `/*` is the files of the page. A new route is closed until it is marked public. */
const PUBLIC = ['DELETE /api/session', 'GET /*', 'GET /api/session', 'GET /api/sign-in-hint', 'GET /health', 'POST /api/session'];

const PROTECTED = [
  'GET /api/audit',
  'GET /api/breakdown',
  'GET /api/breakdown/export',
  'GET /api/employees',
  'GET /api/employees/1',
  'GET /api/employees/export',
  'GET /api/insights',
  'GET /api/reference',
  'PATCH /api/employees/1',
  'POST /api/countries',
  'POST /api/demo/reset',
  'POST /api/employees',
  'POST /api/employees/1/salaries',
  'POST /api/employees/1/salaries/1/withdraw',
  'POST /api/import/apply',
  'POST /api/import/preview',
  'POST /api/review/apply',
  'POST /api/review/preview',
  'PUT /api/currencies/EUR',
  'PUT /api/employees/1/leaving',
];

/** Other ways to write one address. The router decodes some of them before it picks the route. */
const SPELLINGS: Record<string, (path: string) => string> = {
  plain: (path) => path,
  'encoded letter': (path) => path.replace('/api', '/%61pi'),
  'encoded prefix': (path) => path.replace('/api', '/%61%70%69'),
  'encoded last part': (path) => path.replace(/[^/]+$/, (part) => `%${part.charCodeAt(0).toString(16)}${part.slice(1)}`),
  'encoded twice': (path) => path.replace('/api', '/%2561pi'),
  'encoded slash': (path) => path.replace('/api/', '/api%2F'),
  'doubled slash in front': (path) => `/${path}`,
  'doubled slash inside': (path) => path.replace('/api/', '/api//'),
  'upper case': (path) => path.replace('/api', '/API'),
  'dot segment': (path) => path.replace('/api/', '/health/../api/'),
  'slash at the end': (path) => `${path}/`,
  'with a query': (path) => `${path}?x=/api/session`,
};

describe('signed out', () => {
  const routes: RouteOptions[] = [];
  const db = openDb(':memory:');
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await buildApp(
      { db, account: { user: 'hr', name: 'Test HR', password: PASSWORD }, demo: true, today: () => TODAY },
      (route) => routes.push(route),
    );
  });

  test('the two lists name every route there is, and only the public ones are open', () => {
    const name = ({ method, url, constraints }: RouteOptions) => `${String(method).replace('HEAD,GET', 'GET')} ${url}${constraints ? JSON.stringify(constraints) : ''}`;
    // Fastify answers HEAD wherever there is a GET. A HEAD of its own would stay in the list.
    const gets = routes.filter((route) => route.method === 'GET').map((route) => route.url);
    const own = routes.filter((route) => !(route.method === 'HEAD' && gets.includes(route.url)));
    const concrete = (list: RouteOptions[]) =>
      list.map((route) => name(route).replace(':recordId', '1').replace(':id', '1').replace(':code', 'EUR')).sort();
    expect(concrete(own.filter((route) => route.config?.public))).toEqual([...PUBLIC].sort());
    expect(concrete(own.filter((route) => !route.config?.public))).toEqual([...PROTECTED].sort());
  });

  test.each(Object.entries(SPELLINGS))('%s: nothing is read and nothing is written', async (_name, spell) => {
    const rowsWritten = () => db.get<{ n: number }>('SELECT total_changes() AS n')!.n;
    const before = rowsWritten();
    const page = (await app.inject('/')).body;
    for (const route of PROTECTED) {
      const [method, path] = route.split(' ') as ['GET' | 'POST' | 'PUT' | 'PATCH', string];
      const url = spell(path);
      const response = await app.inject({ method, url, ...(method !== 'GET' && { payload: person() }) });
      // An address no route has gets the empty start page, as every deep link does.
      const isStartPage = response.statusCode === 200 && method === 'GET' && response.body === page;
      if (!isStartPage) expect([400, 401, 403, 404], `${method} ${url}`).toContain(response.statusCode);
    }
    expect(rowsWritten()).toBe(before);
  });

  test('an address the router decodes to a route is stopped at that route', async () => {
    for (const spell of [SPELLINGS.plain!, SPELLINGS['encoded letter']!, SPELLINGS['encoded last part']!]) {
      for (const route of PROTECTED) {
        const [method, path] = route.split(' ') as ['GET' | 'POST' | 'PUT' | 'PATCH', string];
        expect((await app.inject({ method, url: spell(path) })).statusCode, `${method} ${spell(path)}`).toBe(401);
      }
    }
  });
});
