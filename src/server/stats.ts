import type { PaySummary } from '../shared/types.ts';

/** Below this a median says more about single people than about a group. */
export const MIN_GROUP = 5;

const ascending = (values: readonly number[]) => Float64Array.from(values).sort();

function percentileOfSorted(sorted: ArrayLike<number>, p: number): number | null {
  if (sorted.length === 0) return null;
  const position = (sorted.length - 1) * p;
  const low = sorted[Math.floor(position)]!;
  const high = sorted[Math.ceil(position)]!;
  return low + (high - low) * (position - Math.floor(position));
}

export function percentile(values: readonly number[], p: number): number | null {
  return percentileOfSorted(ascending(values), p);
}

export function summarise(values: readonly number[]): PaySummary {
  const sorted = ascending(values);
  const total = values.reduce((sum, value) => sum + value, 0);
  const at = (p: number) => percentileOfSorted(sorted, p);
  return {
    headcount: values.length,
    total,
    average: values.length ? total / values.length : null,
    min: at(0),
    p25: at(0.25),
    median: at(0.5),
    p75: at(0.75),
    max: at(1),
  };
}

/** Percent by which the women's median lies below the men's median. */
export function payGap(women: readonly number[], men: readonly number[]): number | null {
  if (women.length < MIN_GROUP || men.length < MIN_GROUP) return null;
  const menMedian = percentile(men, 0.5)!;
  return ((menMedian - percentile(women, 0.5)!) / menMedian) * 100;
}
