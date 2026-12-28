import type { Db } from './db.ts';

export interface Account {
  user: string;
  name: string;
  password: string;
}

export interface Context {
  db: Db;
  account: Account;
  /** Demo mode: made-up people are loaded, the sign-in is shown and the data can be reset. */
  demo: boolean;
  /** Which day it is decides which salary counts, so it is passed in and tests can set it. */
  today: () => string;
}

export function writeAudit(
  { db, account }: Context,
  entry: { action: string; summary: string; employeeId?: number; inBatch?: boolean },
): void {
  db.run(
    `INSERT INTO audit (at, actor, action, employee_id, summary, in_batch)
     VALUES (:at, :actor, :action, :employeeId, :summary, :inBatch)`,
    {
      at: new Date().toISOString(),
      actor: account.name,
      action: entry.action,
      employeeId: entry.employeeId ?? null,
      summary: entry.summary,
      inBatch: entry.inBatch ? 1 : 0,
    },
  );
}
