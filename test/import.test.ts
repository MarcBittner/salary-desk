import { beforeEach, describe, expect, test } from 'vitest';
import { addPerson, type Client, signedInClient } from './helpers.ts';

let client: Client;
beforeEach(async () => {
  client = await signedInClient();
  await addPerson(client);
});

const HEADER =
  'Employee ID,First name,Last name,Email,Country,Department,Job title,Level,Gender,Hire date,Annual salary,Currency';
const csv = (...rows: string[]) => Buffer.from([HEADER, ...rows].join('\n'));
const ADA = 'E1,Ada,Fennimore,ada.fennimore@example.com,DE,Engineering,Software Engineer,L3,woman,2024-01-01';
const BO = 'E2,Bo,Larkspur,bo.larkspur@example.com,GB,Sales,Account Executive,L2,man,2025-03-01';

const preview = (file: Buffer, name = 'pay.csv', from = '2026-06-15') =>
  client.call('POST', `/api/import/preview?filename=${name}&effectiveFrom=${from}`, file);
const apply = (file: Buffer, planHash: string, name = 'pay.csv', from = '2026-06-15') =>
  client.call('POST', `/api/import/apply?filename=${name}&effectiveFrom=${from}&planHash=${planHash}`, file);
const all = async () => (await client.call('GET', '/api/employees?sort=employeeNo')).body.rows;

describe('preview', () => {
  test('says what would change and changes nothing', async () => {
    const { status, body } = await preview(csv(`${ADA},63000,EUR`, `${BO},40000,GBP`));
    expect(status).toBe(200);
    expect(body).toMatchObject({ rows: 2, created: 1, updated: 1, salaryChanges: 1, unchanged: 0, errorCount: 0 });
    expect(body.sample[0].changes.join()).toContain('63,000');
    expect(await all()).toHaveLength(1);
  });

  test('names row and reason for each error', async () => {
    const { body } = await preview(
      csv(
        `${ADA},63.000,EUR`,
        `${BO},40000,GBP`,
        `${BO},41000,GBP`,
        'E3,,Reed,reed@example.com,GB,Sales,Account Executive,L9,man,01/02/2025,40000,GBP',
      ),
    );
    const at = (row: number) => body.errors.filter((e: any) => e.row === row).map((e: any) => e.message).join('|');
    expect(at(2)).toContain('63.000');
    expect(at(4)).toContain('row 3');
    expect(at(5)).toMatch(/First name.*Level.*Hire date/s);
  });

  test('warns about jumps, usually an extra zero', async () => {
    const { body } = await preview(csv(`${ADA},630000,EUR`));
    expect(body.errorCount).toBe(0);
    expect(body.warnings[0]).toMatchObject({ row: 2, employeeNo: 'E1' });
  });

  test('refuses a file without the column that names people', async () => {
    const result = await preview(Buffer.from('Name,Pay\nAda,1'));
    expect(result.status).toBe(422);
    expect(result.body.message).toContain('Employee ID');
  });

  test('refuses something that only claims to be a workbook', async () => {
    expect((await preview(Buffer.from('not a zip'), 'pay.xlsx')).status).toBe(422);
  });
});

describe('apply', () => {
  test('writes the previewed changes', async () => {
    const file = csv(`${ADA},63000,EUR`, `${BO},40000,GBP`);
    const { body } = await preview(file);
    expect((await apply(file, body.planHash)).status).toBe(200);
    expect((await all()).map((r: any) => [r.employeeNo, r.salaryCents, r.currency])).toEqual([
      ['E1', 6_300_000, 'EUR'],
      ['E2', 4_000_000, 'GBP'],
    ]);
    expect((await preview(file)).body).toMatchObject({ created: 0, updated: 0, unchanged: 2 });
  });

  test('is all or nothing: one bad row and no row is written', async () => {
    const file = csv(`${ADA},63000,EUR`, `${BO},oops,GBP`);
    const { body } = await preview(file);
    expect((await apply(file, body.planHash)).status).toBe(422);
    expect((await all())[0].salaryCents).toBe(6_000_000);
  });

  test('refuses when the data moved on since the preview', async () => {
    const file = csv(`${ADA},63000,EUR`);
    const { body } = await preview(file);
    const [ada] = await all();
    await client.call('POST', `/api/employees/${ada.id}/salaries`, {
      amount: '61000', currency: 'EUR', effectiveFrom: '2026-06-02', reason: 'Correction', note: '', version: ada.version,
    });
    expect((await apply(file, body.planHash)).status).toBe(409);
  });

  test('leaves blank cells, missing columns and missing people alone', async () => {
    await addPerson(client, { employeeNo: 'E2', email: 'bo@example.com' });
    const file = Buffer.from('Employee ID;Annual salary;Department\nE1;63000;\n');
    const { body } = await preview(file);
    await apply(file, body.planHash);
    const rows = await all();
    expect(rows[0]).toMatchObject({ salaryCents: 6_300_000, department: 'Engineering' });
    expect(rows[1].salaryCents).toBe(6_000_000);
  });

  test('two people may swap email addresses, but not share one', async () => {
    await addPerson(client, { employeeNo: 'E2', email: 'bo@example.com' });
    const swap = Buffer.from('Employee ID,Email\nE1,bo@example.com\nE2,ada.fennimore@example.com\n');
    const { body } = await preview(swap);
    expect(body.errorCount).toBe(0);
    expect((await apply(swap, body.planHash)).status).toBe(200);
    const share = Buffer.from('Employee ID,Email\nE1,ada.fennimore@example.com\n');
    expect((await preview(share)).body.errorCount).toBe(1);
  });
});

describe('export', () => {
  test('an exported workbook comes back in without a single change', async () => {
    await addPerson(client, { employeeNo: '=E2', email: 'bo@example.com', lastName: "+O'Hara", salary: '71000.55' });
    for (const format of ['xlsx', 'csv']) {
      const file = await client.call('GET', `/api/employees/export?format=${format}`);
      expect(file.status).toBe(200);
      const { body } = await preview(file.body, `x.${format}`);
      expect(body).toMatchObject({ rows: 2, unchanged: 2, errorCount: 0 });
    }
  });

  test('text a spreadsheet would run as a formula is neutralised in CSV', async () => {
    await addPerson(client, { employeeNo: 'E2', email: 'bo@example.com', lastName: '=1+1' });
    const file = await client.call('GET', '/api/employees/export?format=csv');
    expect(file.body.toString()).toContain(",'=1+1,");
  });
});
