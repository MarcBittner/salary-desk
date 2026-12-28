import { describe, expect, test } from 'vitest';
import { convertCents, parseAmountToCents, percentChange } from '../src/shared/money.ts';

describe('parseAmountToCents', () => {
  test.each([
    ['55000', 5_500_000],
    ['55000.5', 5_500_050],
    ['55,000.50', 5_500_050],
    ['1,234,567', 123_456_700],
    [' 0.29 ', 29],
    [55000.29, 5_500_029],
  ])('reads %j', (input, cents) => {
    expect(parseAmountToCents(input)).toEqual({ ok: true, cents });
  });

  test.each(['', 'abc', '-5', '0', '55.000', '55.000,50', '5,50', '1,2345', '1e6', '12.345', '$500', Number.NaN, Infinity])(
    'refuses %j instead of guessing',
    (input) => {
      expect(parseAmountToCents(input).ok).toBe(false);
    },
  );

  test('refuses amounts no annual salary can have', () => {
    expect(parseAmountToCents('10000000001').ok).toBe(false);
  });
});

describe('convertCents', () => {
  test('goes through the reporting rate and rounds to a whole cent', () => {
    expect(convertCents(100_00, 1.25, 1)).toBe(125_00);
    expect(convertCents(100_00, 1, 1.25)).toBe(80_00);
    expect(convertCents(1, 0.0067, 1)).toBe(0);
  });

  test('same currency is untouched whatever the rate', () => {
    expect(convertCents(123_456_789, 0.0067, 0.0067)).toBe(123_456_789);
  });
});

test('percentChange', () => {
  expect(percentChange(100, 110)).toBeCloseTo(10);
  expect(percentChange(200, 150)).toBeCloseTo(-25);
});
