import { useCallback, useEffect, useState } from 'react';

export class ApiError extends Error {
  readonly code: string;
  readonly status: number;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export const SIGNED_OUT = 'salary-desk:signed-out';

interface Options {
  method?: 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  json?: unknown;
  file?: File;
  signal?: AbortSignal;
}

export async function api<T>(url: string, { method, json, file, signal }: Options = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      method: method ?? 'GET',
      signal: signal ?? null,
      ...(json !== undefined && { body: JSON.stringify(json), headers: { 'content-type': 'application/json' } }),
      ...(file && { body: file, headers: { 'content-type': 'application/octet-stream' } }),
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new ApiError(0, 'OFFLINE', 'The server cannot be reached. Check the connection and try again');
  }
  if (response.status === 204) return undefined as T;
  if (!response.ok) {
    // A proxy in between may answer an error without JSON.
    const body = await response.json().catch(() => ({}));
    if (body.code === 'SIGNED_OUT') window.dispatchEvent(new Event(SIGNED_OUT));
    throw new ApiError(response.status, body.code ?? 'UNKNOWN', body.message ?? `The server answered ${response.status}`);
  }
  return (await response.json()) as T;
}

const NOT_UP_YET = [0, 429, 502, 503, 504];
const RETRY_MS = 2_000;
const RETRY_FOR_MS = 60_000;

/** Asks again while the server is still starting; any other error is passed on at once. */
export async function untilServerIsUp<T>(ask: () => Promise<T>): Promise<T> {
  const lastTry = Date.now() + RETRY_FOR_MS;
  for (;;) {
    try {
      return await ask();
    } catch (error) {
      const startingUp = error instanceof ApiError && NOT_UP_YET.includes(error.status);
      if (!startingUp || Date.now() + RETRY_MS > lastTry) throw error;
    }
    await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
  }
}

export interface Loaded<T> {
  data: T | null;
  error: string | null;
  loading: boolean;
  reload: () => void;
}

/** Keeps showing the previous answer while the next one loads, so filtering does not make the page jump. */
export function useApi<T>(url: string): Loaded<T> {
  const [state, setState] = useState<Omit<Loaded<T>, 'reload'>>({ data: null, error: null, loading: true });
  const [round, setRound] = useState(0);
  useEffect(() => {
    const abort = new AbortController();
    setState((before) => ({ ...before, loading: true }));
    api<T>(url, { signal: abort.signal }).then(
      (data) => {
        if (!abort.signal.aborted) setState({ data, error: null, loading: false });
      },
      (error: Error) => {
        if (!abort.signal.aborted) setState({ data: null, error: error.message, loading: false });
      },
    );
    return () => abort.abort();
  }, [url, round]);
  const reload = useCallback(() => setRound((n) => n + 1), []);
  return { ...state, reload };
}

/** Runs one write at a time and keeps its error for display. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const run = useCallback(async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught : new ApiError(0, 'UNKNOWN', String(caught)));
    } finally {
      setBusy(false);
    }
  }, []);
  return { busy, error, run, clear: useCallback(() => setError(null), []) };
}
