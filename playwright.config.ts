import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig } from '@playwright/test';

const PORT = Number(process.env.E2E_PORT ?? 8099);
/** An already installed browser to use instead of the one Playwright downloads. */
const CHROMIUM = process.env.CHROMIUM_PATH;

export default defineConfig({
  testDir: 'e2e',
  workers: 1,
  timeout: 20_000,
  use: { baseURL: `http://localhost:${PORT}`, launchOptions: { args: ['--no-sandbox'], ...(CHROMIUM && { executablePath: CHROMIUM }) } },
  webServer: {
    command: 'npm start',
    url: `http://localhost:${PORT}/health`,
    env: { PORT: String(PORT), DATA_DIR: process.env.E2E_DATA_DIR ?? mkdtempSync(join(tmpdir(), 'salary-desk-e2e-')) },
  },
});
