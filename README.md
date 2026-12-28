# Salary Desk

Web software for an HR manager who looks after the salaries of 10,000 people in several countries and has done it in Excel so far. It keeps the salaries, and it answers questions about how the organisation pays people.

## Try it

```sh
docker build -t salary-desk .
docker run -p 8080:8080 -v salary-desk:/data salary-desk
```

Open http://localhost:8080 and choose **Open the demo**. The sign-in shown there is `hr@demo.example` / `open-the-demo`. The first start loads 10,000 made-up employees, 650 former ones and their pay histories.

## What it does

| Page | For |
|---|---|
| **Insights** | Payroll and its last two years, how salaries are spread, pay by country, department, level, job title or gender, the gender gap overall and for comparable work, people far from their peers, people without a change in 18 months. Everything can be filtered and shown in any currency. |
| **Employees** | Search, filter, sort, export to Excel or CSV. Give one raise to everybody in the filtered list, with a preview. |
| **One employee** | Salary now, peers, full history. Change or schedule a salary, withdraw a mistake, edit details, record leaving and undo it. |
| **Import** | Upload the workbook. It shows new people, changes, problems by row and suspicious jumps before anything is written. |
| **Rates & countries** | Exchange rates, additional countries, reset of the demo. |
| **Change log** | Who changed what and when. |

Excel stays usable: export, edit, import. An untouched export comes back as "nothing to import"; a test holds that.

## Decisions

The task leaves these open. Each is what I chose and why.

**Pay**
- **Salary means annual gross base salary.** Bonus, equity and part-time shares are not modelled; adding them to one number would make comparisons wrong.
- **Pay history is append-only.** A salary has a start date. The one that counts is the latest that has started. Mistakes are withdrawn or corrected and stay visible, because "what did we pay in March, and who changed it" is a question HR gets asked.
- **Amounts are whole hundredths, never floating point.** `55.000` is refused, not guessed: it is 55 thousand in Germany and 55 in the US.
- **A change above 30% must be confirmed**, in the form by a tick and in an import as a warning. It is usually an extra zero.
- **Rates are typed in by HR**, not fetched. Reports then change when HR decides, and nothing depends on an outside service. The rates delivered are examples. Past payroll uses today's rates, so the trend shows pay decisions and not currency markets.
- **The currency follows the person, not the country.** The country only suggests it.

**Answers**
- **Medians first**, since a few high salaries pull averages up.
- **Peers are people of the same country, department and level.** Fewer than five means no comparison. "Far" is below 80% or above 125% of their median.
- **The gender gap is given twice**: all medians, and within peer groups weighted by the women in them. The first alone mostly shows who holds which job. Gaps need five women and five men.
- **Filters use what a person is today**, also for past months: transfers between departments are not kept as history.

**Changing data**
- **Import is all or nothing.** People missing from the file are left alone; an import never deletes. When the new salaries start is chosen once for the file, since the exported "Paid since" date would otherwise be read as a backdated change.
- **Preview and apply are tied together by a hash of the plan.** If the data moved in between, applying is refused with 409. Edits of one person carry a version for the same reason.
- **A group raise skips** people whose pay already changes on or after that day, so running it twice does not raise twice.

**Running it**
- **One account**, as the task names one HR manager. Several people with different rights would be the first extension; the change log already stores a name.
- **SQLite in one process.** 10,000 people and some 60,000 salary entries take about 10 MB. The insights are computed in memory from one query and cached until something changes. It would not suit several servers. In the container with 512 MB, checking a workbook of all 10,650 people takes about two seconds, during which other requests wait; memory stays below 200 MB.
- **`node:sqlite` instead of a native module**, so the image builds alike on x64 and ARM. Node 22 still calls the module experimental; it is used in one file, `src/server/db.ts`.
- **"Today" is the UTC date.**

## Use with real data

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
npm run build && npm run e2e   # every page and action in a browser
```

The browser tests need Playwright's Chromium (`npx playwright install chromium`), or `CHROMIUM_PATH` set to one that is installed.

```
src/shared   types, money, dates: used by server and pages
src/server   routes.ts (HTTP) → employees, salaries, review, importer, insights → db.ts
src/web      React pages, one file each
test         money, dates, pay history, import, access, insights
e2e          a walk through every page and action, and the 390 px check
```

## Not built

Several users with roles, approval steps, bonus and equity, salary bands, transfer history, and changing several people's details at once other than by import.
