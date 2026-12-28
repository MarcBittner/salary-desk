import type { Account } from './context.ts';

export interface Config {
  port: number;
  dataDir: string;
  account: Account;
  demo: boolean;
}

/** Shown on the sign-in page, so it guards nothing: demo mode holds made-up people only. */
const DEMO_ACCOUNT: Account = { user: 'hr@demo.example', name: 'HR Manager', password: 'open-the-demo' };
const MIN_PASSWORD = 12;

/** Setting HR_PASSWORD turns the demo into an empty, private installation. */
export function readConfig(env: NodeJS.ProcessEnv): Config {
  const port = Number(env.PORT || 8080);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`PORT must be a port number, got "${env.PORT}"`);
  }
  const base = { port, dataDir: env.DATA_DIR || '/data' };
  if (!env.HR_PASSWORD) return { ...base, account: DEMO_ACCOUNT, demo: true };
  if (env.HR_PASSWORD.length < MIN_PASSWORD) throw new Error(`HR_PASSWORD needs at least ${MIN_PASSWORD} characters`);
  return {
    ...base,
    demo: false,
    account: { user: env.HR_USER || 'hr', name: env.HR_NAME || 'HR Manager', password: env.HR_PASSWORD },
  };
}
