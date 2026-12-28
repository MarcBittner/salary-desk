import { DatabaseSync, type SQLInputValue } from 'node:sqlite';

/** Each entry runs once, in order; `user_version` remembers how many have run. Append only. */
const MIGRATIONS = [
  `
  CREATE TABLE currencies (
    code        TEXT PRIMARY KEY,
    rate_to_usd REAL NOT NULL CHECK (rate_to_usd > 0),
    updated_at  TEXT NOT NULL
  ) STRICT;

  CREATE TABLE countries (
    code     TEXT PRIMARY KEY,
    name     TEXT NOT NULL,
    currency TEXT NOT NULL REFERENCES currencies(code)
  ) STRICT;

  CREATE TABLE employees (
    id          INTEGER PRIMARY KEY,
    employee_no TEXT NOT NULL UNIQUE COLLATE NOCASE,
    first_name  TEXT NOT NULL,
    last_name   TEXT NOT NULL,
    email       TEXT NOT NULL UNIQUE COLLATE NOCASE,
    country     TEXT NOT NULL REFERENCES countries(code),
    department  TEXT NOT NULL,
    job_title   TEXT NOT NULL,
    level       TEXT NOT NULL,
    gender      TEXT NOT NULL,
    hire_date   TEXT NOT NULL,
    left_date   TEXT,
    version     INTEGER NOT NULL DEFAULT 1
  ) STRICT;

  -- Rows are never changed or deleted, only marked as withdrawn: this is the pay history.
  CREATE TABLE salary_records (
    id             INTEGER PRIMARY KEY,
    employee_id    INTEGER NOT NULL REFERENCES employees(id),
    amount_cents   INTEGER NOT NULL CHECK (amount_cents > 0),
    currency       TEXT NOT NULL REFERENCES currencies(code),
    effective_from TEXT NOT NULL,
    reason         TEXT NOT NULL,
    note           TEXT NOT NULL DEFAULT '',
    created_at     TEXT NOT NULL,
    created_by     TEXT NOT NULL,
    withdrawn_at   TEXT
  ) STRICT;
  CREATE INDEX salary_live ON salary_records (employee_id, effective_from, id) WHERE withdrawn_at IS NULL;
  CREATE INDEX salary_employee ON salary_records (employee_id);

  CREATE TABLE audit (
    id          INTEGER PRIMARY KEY,
    at          TEXT NOT NULL,
    actor       TEXT NOT NULL,
    action      TEXT NOT NULL,
    employee_id INTEGER,
    summary     TEXT NOT NULL,
    in_batch    INTEGER NOT NULL DEFAULT 0
  ) STRICT;
  CREATE INDEX audit_employee ON audit (employee_id);

  CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY,
    expires_at INTEGER NOT NULL
  ) STRICT;
  `,
];

const REFERENCE: [country: string, name: string, currency: string, rateToUsd: number][] = [
  ['US', 'United States', 'USD', 1],
  ['GB', 'United Kingdom', 'GBP', 1.27],
  ['DE', 'Germany', 'EUR', 1.08],
  ['FR', 'France', 'EUR', 1.08],
  ['PL', 'Poland', 'PLN', 0.25],
  ['IN', 'India', 'INR', 0.012],
  ['SG', 'Singapore', 'SGD', 0.75],
  ['JP', 'Japan', 'JPY', 0.0067],
  ['BR', 'Brazil', 'BRL', 0.18],
  ['CA', 'Canada', 'CAD', 0.73],
];

export type Params = Record<string, SQLInputValue>;

export class Db {
  readonly raw: DatabaseSync;

  constructor(path: string) {
    this.raw = new DatabaseSync(path);
  }

  all<T>(sql: string, params: Params = {}): T[] {
    return this.prepare(sql).all(params) as T[];
  }

  get<T>(sql: string, params: Params = {}): T | undefined {
    return this.prepare(sql).get(params) as T | undefined;
  }

  run(sql: string, params: Params = {}): number {
    return Number(this.prepare(sql).run(params).lastInsertRowid);
  }

  transaction<T>(work: () => T): T {
    this.raw.exec('BEGIN IMMEDIATE');
    try {
      const result = work();
      this.raw.exec('COMMIT');
      return result;
    } catch (error) {
      this.raw.exec('ROLLBACK');
      throw error;
    }
  }

  /** Grows with every write, so results computed from the data can be reused until it moves. */
  changeCount(): number {
    return this.get<{ n: number }>('SELECT total_changes() AS n')!.n;
  }

  #statements = new Map<string, ReturnType<DatabaseSync['prepare']>>();

  private prepare(sql: string) {
    let statement = this.#statements.get(sql);
    if (!statement) {
      statement = this.raw.prepare(sql);
      statement.setAllowUnknownNamedParameters(true);
      this.#statements.set(sql, statement);
    }
    return statement;
  }
}

export function insertReference(db: Db): void {
  const now = new Date().toISOString();
  for (const [code, name, currency, rate] of REFERENCE) {
    db.run('INSERT OR IGNORE INTO currencies VALUES (:currency, :rate, :now)', { currency, rate, now });
    db.run('INSERT INTO countries VALUES (:code, :name, :currency)', { code, name, currency });
  }
}

export function openDb(path: string): Db {
  const db = new Db(path);
  db.raw.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  const { user_version: applied } = db.get<{ user_version: number }>('PRAGMA user_version')!;
  MIGRATIONS.slice(applied).forEach((sql, index) => {
    db.transaction(() => {
      db.raw.exec(sql);
      if (applied + index === 0) insertReference(db);
      db.raw.exec(`PRAGMA user_version = ${applied + index + 1}`);
    });
  });
  return db;
}
