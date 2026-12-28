import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { utcToday } from '../shared/dates.ts';
import { buildApp } from './app.ts';
import { readConfig } from './config.ts';
import { openDb } from './db.ts';

const { port, dataDir, account, demo } = readConfig(process.env);
mkdirSync(dataDir, { recursive: true });

// A demo and a real installation never share a file, so switching cannot mix made-up and real people.
const db = openDb(join(dataDir, demo ? 'demo.sqlite' : 'salary-desk.sqlite'));
const app = await buildApp({ db, account, demo, today: utcToday });
await app.listen({ port, host: '0.0.0.0' });
console.log(`Salary Desk listens on port ${port}${demo ? ' with demo data' : ''}`);

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, () => {
    app.close().then(() => {
      db.raw.close();
      process.exit(0);
    });
  });
}
