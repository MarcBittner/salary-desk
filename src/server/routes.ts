import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { parseAmountToCents } from '../shared/money.ts';
import { type AuditEntry, type EmployeeDetail, GROUP_BYS, REASONS } from '../shared/types.ts';
import type { Context } from './context.ts';
import {
  createEmployee,
  filterSchema,
  getEmployee,
  isoDate,
  listEmployees,
  listSchema,
  profileSchema,
  setLastDay,
  updateEmployee,
} from './employees.ts';
import { invalid, notFound } from './errors.ts';
import { applyImport, EXPORT_HEADER, exportRow, previewImport } from './importer.ts';
import { readBreakdown, readInsights } from './insights.ts';
import { addCountry, readReference, updateRate } from './reference.ts';
import { applyReview, previewReview } from './review.ts';
import { changeSalary, salaryHistory, withdrawSalary } from './salaries.ts';
import { resetDemo } from './seed.ts';
import { comparePeers } from './snapshot.ts';
import { type Cell, readTable, writeCsv, writeWorkbook } from './spreadsheet.ts';

const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

const id = z.coerce.number().int().positive();
const idParams = z.object({ id });
const version = z.number().int();
const currency = z.string().trim().toUpperCase().length(3, 'Currency is a three-letter code');
const page = z.coerce.number().int().min(1).max(100_000).default(1);
const amount = z.union([z.string().max(40), z.number()]);
const rateToUsd = z.number('Rate must be a number').positive('Rate must be more than zero').max(1_000_000);

const cents = (value: string | number): number => {
  const parsed = parseAmountToCents(value);
  if (!parsed.ok) throw invalid(parsed.error);
  return parsed.cents;
};

const salarySchema = z.object({
  amount,
  currency,
  effectiveFrom: isoDate('Start date'),
  reason: z.enum(REASONS),
  note: z.string().trim().max(500).default(''),
  version,
  confirmLarge: z.boolean().default(false),
});
const reviewSchema = z.object({
  percent: z.number('Percentage must be a number').min(0.1, 'Raise must be at least 0.1%').max(30, 'Raise must be at most 30%'),
  effectiveFrom: isoDate('Start date'),
  reason: z.enum(REASONS),
  filters: listSchema,
});
const planHash = z.string().length(64);
const importQuery = z.object({ filename: z.string().min(1).max(200), effectiveFrom: isoDate('Start date') });

export async function registerRoutes(app: FastifyInstance, context: Context): Promise<void> {
  const { db, today } = context;

  const detail = (employeeId: number): EmployeeDetail => {
    const employee = getEmployee(context, employeeId);
    return {
      employee,
      history: salaryHistory(context, employeeId),
      peers: employee.currency ? comparePeers(context, employeeId, employee.currency) : null,
    };
  };

  app.get('/api/reference', async () => readReference(context));

  app.get('/api/employees', async (request) => {
    const query = listSchema.extend({ page, pageSize: z.coerce.number().int().min(1).max(200).default(50) }).parse(request.query);
    return listEmployees(context, query, query);
  });

  app.get('/api/employees/export', async (request, reply) => {
    const { format, ...query } = listSchema.extend({ format: z.enum(['xlsx', 'csv']) }).parse(request.query);
    const table: Cell[][] = [EXPORT_HEADER, ...listEmployees(context, query).rows.map(exportRow)];
    return reply
      .header('content-disposition', `attachment; filename="employees-${today()}.${format}"`)
      .type(format === 'csv' ? 'text/csv; charset=utf-8' : XLSX)
      .send(format === 'csv' ? writeCsv(table) : await writeWorkbook(table));
  });

  app.post('/api/employees', async (request, reply) => {
    const { salary, currency: paidIn, ...profile } = profileSchema.extend({ salary: amount, currency }).parse(request.body);
    if (!db.get('SELECT 1 FROM currencies WHERE code = :paidIn', { paidIn })) throw invalid(`Currency ${paidIn} has no exchange rate here`);
    const created = createEmployee(context, profile, { cents: cents(salary), currency: paidIn });
    return reply.code(201).send(detail(created));
  });

  app.get('/api/employees/:id', async (request) => detail(idParams.parse(request.params).id));

  app.patch('/api/employees/:id', async (request) => {
    const params = idParams.parse(request.params);
    const { version: seen, ...patch } = profileSchema.partial().extend({ version }).parse(request.body);
    updateEmployee(context, params.id, patch, seen);
    return detail(params.id);
  });

  app.put('/api/employees/:id/leaving', async (request) => {
    const params = idParams.parse(request.params);
    const body = z.object({ lastDay: isoDate('Last day').nullable(), version }).parse(request.body);
    setLastDay(context, params.id, body.lastDay, body.version);
    return detail(params.id);
  });

  app.post('/api/employees/:id/salaries', async (request, reply) => {
    const params = idParams.parse(request.params);
    const { amount: text, version: seen, confirmLarge, ...salary } = salarySchema.parse(request.body);
    changeSalary(context, params.id, { ...salary, cents: cents(text) }, { version: seen, confirmLarge });
    return reply.code(201).send(detail(params.id));
  });

  app.post('/api/employees/:id/salaries/:recordId/withdraw', async (request) => {
    const params = z.object({ id, recordId: id }).parse(request.params);
    withdrawSalary(context, params.id, params.recordId, z.object({ version }).parse(request.body).version);
    return detail(params.id);
  });

  app.get('/api/insights', async (request) => {
    const { currency: shown, ...filters } = filterSchema.extend({ currency: currency.default('USD') }).parse(request.query);
    return readInsights(context, filters, shown);
  });

  const breakdownQuery = filterSchema.extend({ currency: currency.default('USD'), by: z.enum(GROUP_BYS) });
  app.get('/api/breakdown', async (request) => {
    const { currency: shown, by, ...filters } = breakdownQuery.parse(request.query);
    return readBreakdown(context, by, filters, shown);
  });

  app.get('/api/breakdown/export', async (request, reply) => {
    const { currency: shown, by, ...filters } = breakdownQuery.parse(request.query);
    const money = (value: number | null) => (value === null ? null : Math.round(value) / 100);
    const { groups } = readBreakdown(context, by, filters, shown);
    const header = [by, 'People', `Payroll (${shown})`, 'Share %', 'Lowest', '25th percentile', 'Median', 'Average', '75th percentile', 'Highest', 'Gender gap %'];
    return reply
      .header('content-disposition', `attachment; filename="pay-by-${by}-${today()}.csv"`)
      .type('text/csv; charset=utf-8')
      .send(
        writeCsv([
          header,
          ...groups.map((g) => [
            g.key, g.headcount, money(g.total), Number(g.share.toFixed(2)), money(g.min), money(g.p25), money(g.median),
            money(g.average), money(g.p75), money(g.max), g.payGap === null ? null : Number(g.payGap.toFixed(2)),
          ]),
        ]),
      );
  });

  app.post('/api/review/preview', async (request) => previewReview(context, reviewSchema.parse(request.body)));
  app.post('/api/review/apply', async (request) => {
    const { planHash: seen, ...review } = reviewSchema.extend({ planHash }).parse(request.body);
    return applyReview(context, review, seen);
  });

  app.addContentTypeParser('application/octet-stream', { parseAs: 'buffer', bodyLimit: MAX_UPLOAD_BYTES }, (_request, body, done) =>
    done(null, body),
  );
  const upload = (body: unknown): Buffer => {
    if (!Buffer.isBuffer(body)) throw invalid('Send the file itself as the request body');
    return body;
  };
  app.post('/api/import/preview', { bodyLimit: MAX_UPLOAD_BYTES }, async (request) => {
    const { filename, effectiveFrom } = importQuery.parse(request.query);
    return previewImport(context, await readTable(upload(request.body), filename), effectiveFrom);
  });
  app.post('/api/import/apply', { bodyLimit: MAX_UPLOAD_BYTES }, async (request) => {
    const options = importQuery.extend({ planHash }).parse(request.query);
    return applyImport(context, await readTable(upload(request.body), options.filename), options);
  });

  app.put('/api/currencies/:code', async (request) => {
    const { code } = z.object({ code: currency }).parse(request.params);
    updateRate(context, code, z.object({ rateToUsd }).parse(request.body).rateToUsd);
    return readReference(context);
  });

  app.post('/api/countries', async (request, reply) => {
    const body = z
      .object({
        code: z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/, 'Country code is two letters'),
        name: z.string().trim().min(1, 'Name is missing').max(60),
        currency,
        rateToUsd: rateToUsd.optional(),
      })
      .parse(request.body);
    addCountry(context, body);
    return reply.code(201).send(readReference(context));
  });

  app.get('/api/audit', async (request) => {
    const query = z.object({ page, employeeId: id.optional() }).parse(request.query);
    const pageSize = 50;
    const where = query.employeeId ? 'a.employee_id = :employeeId' : 'a.in_batch = 0';
    const params = { employeeId: query.employeeId ?? null, limit: pageSize, offset: (query.page - 1) * pageSize };
    return {
      entries: db.all<AuditEntry>(
        `SELECT a.id, a.at, a.actor, a.action, a.summary, a.employee_id AS employeeId,
                e.first_name || ' ' || e.last_name AS employeeName
           FROM audit a LEFT JOIN employees e ON e.id = a.employee_id
          WHERE ${where} ORDER BY a.id DESC LIMIT :limit OFFSET :offset`,
        params,
      ),
      total: db.get<{ n: number }>(`SELECT count(*) AS n FROM audit a WHERE ${where}`, params)!.n,
      pageSize,
    };
  });

  app.post('/api/demo/reset', async () => {
    if (!context.demo) throw notFound('There is no demo data here');
    resetDemo(context);
    return { ok: true };
  });
}
