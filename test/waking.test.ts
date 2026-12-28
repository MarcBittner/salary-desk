import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { ApiError, untilServerIsUp } from '../src/web/api.ts';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

test('a server that is starting is asked every 2 seconds for a minute, any other error counts at once', async () => {
  const failing = (status: number, times = Infinity) => {
    let left = times;
    return vi.fn(async () => {
      if (left-- > 0) throw new ApiError(status, 'UNKNOWN', `answered ${status}`);
      return 'here';
    });
  };

  for (const status of [0, 429, 502, 503, 504]) {
    const ask = failing(status, 3);
    const answer = untilServerIsUp(ask);
    await vi.advanceTimersByTimeAsync(5_999);
    expect(ask, `${status}`).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(1);
    expect(await answer).toBe('here');
  }

  const never = failing(503);
  const outcome = untilServerIsUp(never).catch((error: ApiError) => error.status);
  await vi.advanceTimersByTimeAsync(120_000);
  expect(await outcome).toBe(503);
  expect(never).toHaveBeenCalledTimes(31);

  for (const status of [401, 404, 500]) {
    const ask = failing(status);
    await expect(untilServerIsUp(ask)).rejects.toMatchObject({ status });
    expect(ask).toHaveBeenCalledTimes(1);
  }
});
