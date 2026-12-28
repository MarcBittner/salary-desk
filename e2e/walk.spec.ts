import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';

const PHONE = { width: 390, height: 844 };

test.beforeEach(async ({ page }) => {
  page.on('pageerror', (error) => {
    throw error;
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Open the demo' }).click();
  await expect(page.getByRole('heading', { name: 'How we pay people' })).toBeVisible();
});

const main = (page: Page) => page.getByRole('main');
const nav = (page: Page, name: string) => page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name }).click();

async function addEmployee(page: Page, number: string) {
  await page.goto('/employees/new');
  const fill = (label: string, value: string) => page.getByLabel(label, { exact: true }).fill(value);
  await fill('Employee ID', number);
  await fill('First name', 'Tilda');
  await fill('Last name', `Marrowfen${number}`);
  await fill('Email', `tilda.${number}@example.com`);
  await page.getByLabel('Country').selectOption('DE');
  await fill('Department', 'Finance');
  await fill('Job title', 'Accountant');
  await page.getByLabel('Level').selectOption('L3');
  await page.getByLabel('Gender').selectOption('woman');
  await fill('Hire date', '2024-02-01');
  await page.getByLabel('Annual starting salary').fill('60,000');
  await expect(page.getByLabel('Currency')).toHaveValue('EUR');
  await main(page).getByRole('button', { name: 'Add employee' }).click();
  await expect(page.getByRole('heading', { name: `Tilda Marrowfen${number}` })).toBeVisible();
}

test('insights answer for the whole organisation and for one group', async ({ page }) => {
  await expect(page.getByText('10,000', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Germany' }).click();
  await expect(page).toHaveURL(/country=DE/);
  await expect(page.getByRole('button', { name: 'Poland' })).toHaveCount(0);
  await page.getByLabel('Show amounts in').selectOption('EUR');
  await page.getByLabel('Group by').selectOption('level');
  await expect(page.getByRole('button', { name: 'L4 Senior' })).toBeVisible();
  const [table] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'Export table' }).click()]);
  expect(readFileSync(await table.path(), 'utf8')).toContain('Payroll (EUR)');
  await page.getByRole('link', { name: /^Show all/ }).first().click();
  await expect(page).toHaveURL(/pay=below/);
  await expect(page.getByLabel('Country')).toHaveValue('DE');
  await page.goBack();
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await expect(page.getByText('10,000', { exact: true })).toBeVisible();
});

test('find, sort and page through employees', async ({ page }) => {
  await nav(page, 'Employees');
  await page.getByRole('button', { name: 'Annual salary' }).click();
  await expect(page).toHaveURL(/sort=salary&dir=desc/);
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByText('51–100 of 10,000')).toBeVisible();
  await page.getByLabel('Search').fill('E00042');
  await expect(page.getByRole('status')).toHaveText('1 person');
  await page.getByLabel('Status').selectOption('left');
  await expect(page.getByText('Nobody matches')).toBeVisible();
});

test('one salary: change, confirm a jump, schedule, withdraw, leave and return', async ({ page }) => {
  await addEmployee(page, 'W1');
  const save = page.getByRole('button', { name: 'Save salary' });

  await page.getByRole('button', { name: 'Change salary' }).click();
  await page.getByLabel('New annual salary').fill('630000');
  await expect(save).toBeDisabled();
  await page.getByLabel('New annual salary').fill('63000');
  await expect(page.getByRole('dialog')).toContainText('+5.0%');
  await save.click();
  await expect(page.locator('.figure').first()).toHaveText('63,000 EUR');

  await page.getByRole('button', { name: 'Change salary' }).click();
  await page.getByLabel('New annual salary').fill('70000');
  await page.getByLabel('Starts on').fill('2099-01-01');
  await save.click();
  await expect(page.getByText('Changes to 70,000 EUR')).toBeVisible();
  await expect(page.locator('.figure').first()).toHaveText('63,000 EUR');

  await page.getByRole('button', { name: 'Withdraw' }).first().click();
  await page.getByRole('button', { name: 'Withdraw salary' }).click();
  await expect(page.getByText('Changes to 70,000 EUR')).toHaveCount(0);

  await page.getByRole('button', { name: 'Edit details' }).click();
  await page.getByRole('dialog').getByLabel('Job title').fill('Financial Analyst');
  await page.getByRole('button', { name: 'Save details' }).click();
  await expect(page.getByText('Job title: Accountant → Financial Analyst')).toBeVisible();

  await page.getByRole('button', { name: 'Record leaving' }).click();
  await page.getByRole('button', { name: 'Save last day' }).click();
  await expect(page.getByText(/^Leaves; last day/)).toBeVisible();
  await page.getByRole('button', { name: 'Change last day' }).click();
  await page.getByRole('button', { name: 'Undo leaving' }).click();
  await expect(page.getByRole('button', { name: 'Record leaving' })).toBeVisible();
});

test('export, edit and import back', async ({ page }) => {
  await addEmployee(page, 'W2');
  await page.goto('/employees?q=MarrowfenW2');
  await expect(page.getByRole('status')).toHaveText('1 person');
  const [exported] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'Export CSV' }).click()]);
  const text = readFileSync(await exported.path(), 'utf8');

  await nav(page, 'Import');
  const choose = (content: string) =>
    page.getByLabel(/Excel workbook/).setInputFiles({ name: 'pay.csv', mimeType: 'text/csv', buffer: Buffer.from(content) });
  await choose(text.replace('60000', '60.000'));
  await page.getByRole('button', { name: 'Check the file' }).click();
  await expect(page.getByText('1 problem to fix')).toBeVisible();
  await choose(text.replace('60000', '61500'));
  await page.getByRole('button', { name: 'Check the file' }).click();
  await expect(page.getByText('60,000 EUR → 61,500 EUR (+2.5%)')).toBeVisible();
  await page.getByRole('button', { name: 'Import changes for 1 person' }).click();
  await expect(page.getByText('Imported: 0 added, 1 changed.')).toBeVisible();
});

test('raise a whole group, set a rate, add a country, read the log, reset', async ({ page }) => {
  await page.goto('/employees?country=SG&department=People');
  await page.getByRole('button', { name: /^Give a raise/ }).click();
  await page.getByLabel('Starts on').fill('2099-04-01');
  await page.getByRole('button', { name: 'Preview' }).click();
  await page.getByRole('button', { name: /^Raise the pay of/ }).click();
  await expect(page.getByText(/will be paid 3% more/)).toBeVisible();

  await nav(page, 'Rates');
  await page.getByLabel('1 EUR in USD').fill('1.1');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Rate for EUR saved.')).toBeVisible();
  await page.getByLabel('Name').fill('Spain');
  await page.getByLabel('Two-letter code').fill('es');
  await page.getByLabel('Currency code').fill('eur');
  await page.getByRole('button', { name: 'Add country' }).click();
  await expect(page.getByRole('row', { name: /Spain ES EUR/ })).toBeVisible();

  await nav(page, 'Change log');
  await expect(page.getByText('Exchange rate for EUR changed from 1.08 to 1.1 USD')).toBeVisible();
  await expect(page.getByText(/^Pay review: /)).toBeVisible();

  await nav(page, 'Rates');
  await page.getByRole('button', { name: 'Reset demo data' }).click();
  await page.getByRole('button', { name: 'Delete and reset' }).click();
  await expect(page.getByText('back to its original state')).toBeVisible();
  await expect(page.getByLabel('1 EUR in USD')).toHaveValue('1.08');
  await expect(page.getByRole('row', { name: /Spain/ })).toHaveCount(0);
});

test('nothing is wider than a phone', async ({ page }) => {
  await page.setViewportSize(PHONE);
  const fits = async (name: string) => {
    await page.waitForLoadState('networkidle');
    expect(await page.evaluate(() => document.documentElement.scrollWidth), name).toBeLessThanOrEqual(PHONE.width);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/phone-${name}.png`, fullPage: true });
  };
  for (const [name, url] of Object.entries({ insights: '/', employees: '/employees', employee: '/employees/5', new: '/employees/new', import: '/import', setup: '/setup', log: '/log' })) {
    await page.goto(url);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await fits(name);
  }
  await page.goto('/employees/5');
  for (const dialog of ['Change salary', 'Edit details', 'Record leaving']) {
    await page.getByRole('button', { name: dialog }).click();
    await fits(dialog.replace(' ', '-'));
    await page.getByRole('button', { name: 'Close' }).click();
  }
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('button', { name: 'Open the demo' })).toBeVisible();
  await fits('sign-in');
});

test('screens at desk size', async ({ page }) => {
  test.skip(!process.env.SHOTS, 'only takes pictures');
  await page.setViewportSize({ width: 1280, height: 900 });
  for (const [name, url] of Object.entries({ insights: '/', employees: '/employees', employee: '/employees/5', import: '/import', setup: '/setup', log: '/log' })) {
    await page.goto(url);
    await page.waitForLoadState('networkidle');
    await page.screenshot({ path: `${process.env.SHOTS}/desk-${name}.png`, fullPage: true });
  }
});
