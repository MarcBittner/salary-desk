import { Link } from 'react-router';
import { monthsBefore } from '../../shared/dates.ts';
import { formatPercent } from '../../shared/format.ts';
import { GROUP_BYS, type GroupBy, type GroupPay, type Insights, LEVEL_NAMES, type Level, type OutlierRow, type PaySummary } from '../../shared/types.ts';
import { useApi } from '../api.ts';
import { Histogram, RangeBar, TrendChart } from '../components/charts.tsx';
import { PEOPLE_FILTERS, PeopleFilters, useUrlFilters } from '../components/Filters.tsx';
import { Field, Notice, TableBox } from '../components/ui.tsx';
import { count, day, GENDER_NAMES, people, query, shortMoney, wholeMoney } from '../display.ts';
import { useCountryName, useShared } from '../reference.tsx';

const GROUP_NAMES: Record<GroupBy, string> = {
  country: 'Country', department: 'Department', level: 'Level', jobTitle: 'Job title', gender: 'Gender',
};

export function InsightsPage() {
  const { reference } = useShared();
  const { get, set } = useUrlFilters();
  const currency = get('currency') || 'USD';
  const filters = Object.fromEntries(PEOPLE_FILTERS.map((key) => [key, get(key)]));
  const isFiltered = Object.values(filters).some(Boolean);
  const { data, error, loading } = useApi<Insights>(`/api/insights${query({ ...filters, currency })}`);
  const rate = reference.currencies.find((c) => c.code === currency);

  return (
    <>
      <h1>How we pay people</h1>
      <div className="filters">
        <PeopleFilters get={get} set={set} />
        <Field label="Show amounts in">
          <select value={currency} onChange={(e) => set({ currency: e.target.value === 'USD' ? null : e.target.value })}>
            {reference.currencies.map((c) => <option key={c.code}>{c.code}</option>)}
          </select>
        </Field>
        {isFiltered && <button type="button" onClick={() => set(Object.fromEntries(PEOPLE_FILTERS.map((key) => [key, null])))}>Clear filters</button>}
      </div>
      <p className="muted">
        Annual base salaries of everyone employed on {day(reference.today)}, converted at the rates under <Link to="/setup">Rates &amp; countries</Link>
        {rate && currency !== 'USD' && ` (1 ${currency} = ${rate.rateToUsd} USD)`}.
      </p>
      {error && <Notice kind="error">{error}</Notice>}
      {!data && !error && <p className="loading">Loading…</p>}
      {data && data.summary.headcount === 0 && (
        <p className="empty card">Nobody matches. {isFiltered ? 'Clear a filter to see more.' : <Link to="/import">Import your employees</Link>}</p>
      )}
      {data && data.summary.headcount > 0 && (
        <div className={loading ? 'refreshing' : undefined}>
          <Spend data={data} />
          <Breakdown filters={filters} currency={currency} set={set} by={(GROUP_BYS as readonly string[]).includes(get('by')) ? (get('by') as GroupBy) : 'country'} />
          <GenderGap data={data} />
          <Outliers data={data} filters={filters} />
        </div>
      )}
    </>
  );
}

function Spend({ data }: { data: Insights }) {
  const { summary, currency, trend, noRaise } = data;
  const now = trend.at(-1)!;
  const yearAgo = trend.find((point) => point.date === `${monthsBefore(now.date, 12).slice(0, 7)}-01`);
  const growth = yearAgo?.total ? ((now.total - yearAgo.total) / yearAgo.total) * 100 : null;
  return (
    <>
      <dl className="tiles">
        <div><dt>Annual payroll</dt><dd>{shortMoney(summary.total, currency)}</dd><small>{growth === null ? 'No payroll a year ago' : `${formatPercent(growth, { sign: true })} against ${day(yearAgo!.date)}`}</small></div>
        <div><dt>People</dt><dd>{count(summary.headcount)}</dd><small>{yearAgo ? `${count(yearAgo.headcount)} on ${day(yearAgo.date)}` : ''}</small></div>
        <div><dt>Median salary</dt><dd>{shortMoney(summary.median, currency)}</dd><small>half earn less, half more</small></div>
        <div><dt>Average salary</dt><dd>{shortMoney(summary.average, currency)}</dd><small>raised by the highest salaries</small></div>
        <div><dt>No change in {noRaise.months} months</dt><dd>{count(noRaise.count)}</dd><small>{formatPercent((noRaise.count / summary.headcount) * 100)} of these people</small></div>
      </dl>
      <div className="pair">
        <section className="card">
          <h2>What do we spend, and how did it move?</h2>
          <TrendChart trend={trend} currency={currency} />
          <p className="muted">Past months use today’s exchange rates, so only hiring, leaving and pay decisions move the line.</p>
        </section>
        <section className="card">
          <h2>How are salaries spread?</h2>
          <Histogram bars={data.histogram} currency={currency} median={summary.median!} />
          <p className="muted">
            The middle half earns {shortMoney(summary.p25)} to {shortMoney(summary.p75, currency)}. The last bar holds all higher salaries, up to {shortMoney(summary.max, currency)}.
          </p>
        </section>
      </div>
    </>
  );
}

function Breakdown({ by, filters, currency, set }: { by: GroupBy; filters: Record<string, string>; currency: string; set: ReturnType<typeof useUrlFilters>['set'] }) {
  const params = query({ ...filters, currency, by });
  const { data, error } = useApi<{ summary: PaySummary; groups: GroupPay[] }>(`/api/breakdown${params}`);
  const countryName = useCountryName();
  const nameOf = (key: string) =>
    by === 'country' ? countryName(key) : by === 'level' ? `${key} ${LEVEL_NAMES[key as Level]}` : by === 'gender' ? GENDER_NAMES[key] ?? key : key;
  const scaleMax = Math.max(1, ...(data?.groups.map((group) => group.p75 ?? 0) ?? [])) * 1.05;
  return (
    <section className="card">
      <div className="card-head">
        <h2>Where does the money go, and who earns what?</h2>
        <div className="row">
          <Field label="Group by">
            <select value={by} onChange={(e) => set({ by: e.target.value }, { replace: true })}>
              {GROUP_BYS.map((key) => <option key={key} value={key}>{GROUP_NAMES[key]}</option>)}
            </select>
          </Field>
          <a className="button" href={`/api/breakdown/export${params}`} download>Export table</a>
        </div>
      </div>
      {error && <Notice kind="error">{error}</Notice>}
      {data && (
        <TableBox label="Pay by group">
          <table>
            <thead>
              <tr>
                <th>{GROUP_NAMES[by]}</th><th className="num">People</th><th className="num">Payroll</th><th className="num">Share</th>
                <th className="num">Median</th><th className="wide">Middle half of salaries, median marked</th><th className="num">Lowest</th><th className="num">Highest</th>
                {by !== 'gender' && <th className="num">Gender gap</th>}
              </tr>
            </thead>
            <tbody>
              {data.groups.map((group) => (
                <tr key={group.key}>
                  <th scope="row">
                    {by === 'gender' ? nameOf(group.key) : (
                      <button type="button" className="link" title={`Show only ${nameOf(group.key)}`} onClick={() => set({ [by]: group.key })}>{nameOf(group.key)}</button>
                    )}
                  </th>
                  <td className="num">{count(group.headcount)}</td>
                  <td className="num">{shortMoney(group.total)}</td>
                  <td className="num">{formatPercent(group.share)}</td>
                  <td className="num"><strong>{wholeMoney(group.median, currency)}</strong></td>
                  <td><RangeBar pay={group} scaleMax={scaleMax} label={`${wholeMoney(group.p25, currency)} to ${wholeMoney(group.p75, currency)}, median ${wholeMoney(group.median, currency)}`} /></td>
                  <td className="num">{shortMoney(group.min)}</td>
                  <td className="num">{shortMoney(group.max)}</td>
                  {by !== 'gender' && <td className="num">{group.payGap === null ? '–' : formatPercent(group.payGap)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </TableBox>
      )}
      <p className="muted">Choose a name to look only at that group. The gender gap says how far the women’s median lies below the men’s; it needs at least five of each.</p>
    </section>
  );
}

function GenderGap({ data }: { data: Insights }) {
  const { gender } = data;
  const say = (gap: number | null) =>
    gap === null ? 'Too few people to say' : Math.abs(gap) < 0.05 ? 'No difference' : `${formatPercent(Math.abs(gap))} ${gap > 0 ? 'less' : 'more'}`;
  return (
    <section className="card">
      <h2>Do women and men earn the same?</h2>
      <div className="pair even">
        <div>
          <dl className="answers">
            <div><dt>Women against men, everyone together</dt><dd>{say(gender.overallGap)}</dd></div>
            <div><dt>Women against men doing comparable work</dt><dd>{say(gender.likeForLikeGap)}</dd></div>
          </dl>
          <p className="muted">
            The first figure compares medians and also reflects who holds which jobs. The second compares only people of the same country, department and level, where there are
            at least five women and five men; it covers {count(gender.likeForLikeWomen)} of {count(gender.women)} women.
          </p>
        </div>
        <TableBox label="Gender gap by level">
          <table>
            <thead><tr><th>Level</th><th className="num">Women</th><th className="num">Men</th><th className="num">Share of women</th><th className="num">Women earn</th></tr></thead>
            <tbody>
              {gender.byLevel.filter((row) => row.women + row.men > 0).map((row) => (
                <tr key={row.level}>
                  <th scope="row">{row.level} {LEVEL_NAMES[row.level]}</th>
                  <td className="num">{count(row.women)}</td>
                  <td className="num">{count(row.men)}</td>
                  <td className="num">{formatPercent((row.women / (row.women + row.men)) * 100, { digits: 0 })}</td>
                  <td className="num">{row.gap === null ? '–' : say(row.gap)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableBox>
      </div>
    </section>
  );
}

function Outliers({ data, filters }: { data: Insights; filters: Record<string, string> }) {
  const { outliers, noRaise } = data;
  const list = (title: string, rows: OutlierRow[], total: number, pay: string) => (
    <div>
      <h3>{title}: {count(total)}</h3>
      {rows.length === 0 ? <p className="empty">Nobody.</p> : (
        <TableBox label={title}>
          <table>
            <thead><tr><th>Name</th><th>Work</th><th className="num">Salary</th><th className="num">Of peer median</th></tr></thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <th scope="row"><Link to={`/employees/${row.id}`}>{row.name}</Link></th>
                  <td>{row.jobTitle}, {row.level}, {row.country}</td>
                  <td className="num">{shortMoney(row.amount)}</td>
                  <td className="num">{formatPercent(row.ratio, { digits: 0 })}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableBox>
      )}
      {total > 0 && <Link className="button" to={`/employees${query({ ...filters, status: 'active', pay })}`}>Show all {count(total)}</Link>}
    </div>
  );
  return (
    <section className="card">
      <h2>Whose pay needs a look?</h2>
      <p className="muted">
        Peers share country, department and level. {people(outliers.compared)} have at least four peers to compare with. Amounts in {data.currency}.
      </p>
      <div className="pair even">
        {list('Below 80% of the peer median', outliers.below, outliers.belowCount, 'below')}
        {list('Above 125% of the peer median', outliers.above, outliers.aboveCount, 'above')}
      </div>
      <p>
        {people(noRaise.count)} had no salary change in the last {noRaise.months} months.{' '}
        {noRaise.count > 0 && <Link to={`/employees${query({ ...filters, status: 'active', pay: 'unchanged' })}`}>Show them</Link>}
      </p>
    </section>
  );
}
