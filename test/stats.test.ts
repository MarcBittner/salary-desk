import { describe, expect, test } from 'vitest';
import { payGap, percentile, summarise } from '../src/server/stats.ts';

describe('percentile', () => {
  test('interpolates between neighbours', () => {
    expect(percentile([10, 20, 30, 40], 0.5)).toBe(25);
    expect(percentile([10, 20, 30, 40], 0.25)).toBe(17.5);
    expect(percentile([10], 0.9)).toBe(10);
  });
  test('has no answer for nobody', () => {
    expect(percentile([], 0.5)).toBeNull();
  });
});

test('summarise does not need sorted input and leaves it alone', () => {
  const input = [30, 10, 20];
  expect(summarise(input)).toEqual({
    headcount: 3, total: 60, average: 20, min: 10, p25: 15, median: 20, p75: 25, max: 30,
  });
  expect(input).toEqual([30, 10, 20]);
});

describe('payGap', () => {
  test('is the share of the men’s median that women earn less', () => {
    expect(payGap([80, 80, 80, 80, 80], [100, 100, 100, 100, 100])).toBeCloseTo(20);
  });
  test('is negative where women earn more', () => {
    expect(payGap([110, 110, 110, 110, 110], [100, 100, 100, 100, 100])).toBeCloseTo(-10);
  });
  test('is withheld when either side has fewer than five people', () => {
    expect(payGap([80, 80, 80, 80], [100, 100, 100, 100, 100])).toBeNull();
    expect(payGap([80, 80, 80, 80, 80], [100])).toBeNull();
  });
});
