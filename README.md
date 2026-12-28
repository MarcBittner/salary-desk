# Salary Desk

Web software where an HR manager keeps the salaries of 10,000 people in several countries and answers questions about how the organisation pays them.

**Live demo: https://salary-desk-demo.tanglement.dev** Choose **Open the demo**; the sign-in is shown on that page. The people are made up.

![Insights: payroll, its trend and how salaries are spread](docs/insights.png)

![One employee: salary, peers and history](docs/employee.png)

![Import: what a file would change, before anything is written](docs/import-preview.png)

![Employee list with search, filters and export](docs/employees.png)

## What was asked, and where it is

| What was asked | How it is met | Where to see it |
|---|---|---|
| "HR team manages salary data for 10,000 employees" | The demo loads 10,000 made-up employees; the list is searched, filtered and paged. | Employees page, [seed](src/server/seed.ts), [list query](src/server/employees.ts) |
| "across multiple countries" | 10 countries to start, more can be added; each salary has its currency; reports convert at rates HR sets. | Rates & countries page, [reference data](src/server/reference.ts), [money tests](test/money.test.ts) |
| "with everything managed via excels, which is tedious" | Excel export, and import with a preview that lists problems by row. An untouched export imports as no change. | Import page, [importer](src/server/importer.ts), [tests](test/import.test.ts) |
| "We want the HR manager to manage the salaries data via web-based software" | Add, change, schedule and withdraw salaries; raise a filtered group; record leaving; change log. | Employees and Change log pages, [salaries](src/server/salaries.ts), [tests](test/salaries.test.ts) |
| "and be able to answer questions about how the org pays people" | Payroll and its trend, spread, pay by group, gender gap, people far from their peers. | Insights page, [insights](src/server/insights.ts), [tests](test/stats.test.ts) |
| "Readiness: Fully functional deployed software" | The live demo. | [salary-desk-demo.tanglement.dev](https://salary-desk-demo.tanglement.dev) |
| "You should build end-to-end, fully functional software, including backend & UI" | HTTP API, SQLite database, React pages, one container. | [API](src/server/routes.ts), [pages](src/web/App.tsx), [Dockerfile](Dockerfile) |
| "Your commit history should show the evolution of your solution through incremental commits" | Failing tests first, then rules, storage, API, pages and fixes. | Commit history |
| "Please make incremental commits so we can understand how your solution evolved" | Same history. | Commit history |
| "Show strong engineering fundamentals & product thinking" | Append-only pay history, amounts in whole hundredths, preview before bulk changes, routes closed by default. | [database](src/server/db.ts), [sign-in check](src/server/auth.ts), Choices below |
| "Write production‑quality code and tests" | Unit and API tests, a test that tries every protected route signed out, a browser walk through the pages. | [access test](test/access.test.ts), [API tests](test/api.test.ts), [browser walk](e2e/walk.spec.ts) |

## Choices

| Choice | Not taken, and why |
|---|---|
| Salary is annual gross base salary. | One total with bonus and equity: it would compare unlike things. |
| Pay history is append-only; mistakes are withdrawn and stay visible. | Editing in place: it loses what was paid and who changed it. |
| Amounts are whole hundredths; `55.000` is refused. | Floating point, or guessing between 55 and 55,000. |
| A change above 30% must be confirmed; an import warns. | Accepting it silently, or blocking it: large raises happen. |
| HR types in exchange rates. | A rate feed: reports would move on their own and depend on an outside service. |
| Medians lead. | Averages alone: a few high salaries pull them up. |
| Peers share country, department and level, five at least. | Job title across countries: it mixes labour markets. |
| The gender gap is shown overall and within peer groups. | One figure: it mostly shows who holds which job. |
| Import is all or nothing and never deletes. | Applying the good rows: the file and the data would then differ. |
| One account for the HR manager. | Users with roles: the task names one HR manager. |
| SQLite in one process, insights computed in memory and cached. | A database server: more to run than 10,000 people need. |
| `node:sqlite`, used only in `src/server/db.ts`. | A native module: the image would need building per processor. |

Every API route that reads or changes HR data needs a session. The check follows the matched route, so a new route is closed by default, and [test/access.test.ts](test/access.test.ts) tries every protected route signed out in twelve spellings, read and write.

## AI

AI-Assisted. Created by a professional software engineer with AI assistance.

## Run

```sh
docker build -t salary-desk .
docker run -p 8080:8080 -v salary-desk:/data salary-desk
```

Open http://localhost:8080 and choose **Open the demo**.

### Use with real data

Set a password. The app then starts empty, in a file of its own, without the demo sign-in and without the reset.

| Variable | Default | |
|---|---|---|
| `HR_PASSWORD` | – | At least 12 characters. Turns the demo off. |
| `HR_USER`, `HR_NAME` | `hr`, `HR Manager` | Sign-in name, and the name in the change log |
| `PORT` | `8080` | |
| `DATA_DIR` | `/data` | Holds the database. Back up this directory while the app is stopped. |
| `LOG_LEVEL` | `warn` | Salaries are never logged. |

Put https in front; the session cookie is then marked secure. The app believes the `X-Forwarded-*` headers of one proxy.

## Development

Needs Node 22.18 or newer.

```sh
npm ci
npm run dev:server   # API on 8080, data in ./.data
npm run dev:web      # pages with live reload
npm run typecheck
npm test             # rules and API, against an in-memory database
npm run build && npm run e2e   # every page and the main actions in a browser
```

The browser tests need Playwright's Chromium (`npx playwright install chromium`), or `CHROMIUM_PATH` set to one that is installed.

```
src/shared   types, money, dates: used by server and pages
src/server   routes.ts (HTTP) → employees, salaries, review, importer, insights → db.ts
src/web      React pages, one file each
test         money, dates, pay history, import, access, configuration
e2e          a walk through every page and the main actions, and the 390 px check
```
