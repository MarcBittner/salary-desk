import { describe, expect, test } from 'vitest';
import { readConfig } from '../src/server/config.ts';
import { monthsBefore } from '../src/shared/dates.ts';

describe('readConfig', () => {
  test('is a demo on port 8080 with data under /data unless told otherwise', () => {
    expect(readConfig({})).toMatchObject({ port: 8080, dataDir: '/data', demo: true });
  });
  test('a password makes it a private installation', () => {
    const config = readConfig({ HR_PASSWORD: 'twelve-chars-long', HR_USER: 'pay' });
    expect(config).toMatchObject({ demo: false, account: { user: 'pay', password: 'twelve-chars-long' } });
  });
  test('refuses to start with a weak password or a broken port', () => {
    expect(() => readConfig({ HR_PASSWORD: 'short' })).toThrow('HR_PASSWORD');
    expect(() => readConfig({ PORT: 'http' })).toThrow('PORT');
  });
});

test.each([
  ['2026-03-31', 1, '2026-02-28'],
  ['2026-01-15', 1, '2025-12-15'],
  ['2024-02-29', 12, '2023-02-28'],
])('%s minus %i months is %s', (day, months, expected) => {
  expect(monthsBefore(day, months)).toBe(expected);
});
