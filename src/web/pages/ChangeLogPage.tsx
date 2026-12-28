import { Link } from 'react-router';
import type { AuditEntry } from '../../shared/types.ts';
import { useApi } from '../api.ts';
import { useUrlFilters } from '../components/Filters.tsx';
import { Notice, Pager, TableBox } from '../components/ui.tsx';

const time = (iso: string) => new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });

export function ChangeLogPage() {
  const { get, set } = useUrlFilters();
  const page = Math.max(1, Number(get('page')) || 1);
  const { data, error } = useApi<{ entries: AuditEntry[]; total: number; pageSize: number }>(`/api/audit?page=${page}`);
  return (
    <>
      <h1>Change log</h1>
      <p className="muted">Who changed what, newest first. An import or a raise for a group is one line here; each person’s own page shows their part.</p>
      {error && <Notice kind="error">{error}</Notice>}
      {data?.total === 0 && <p className="card empty">Nothing has been changed yet.</p>}
      {data && data.total > 0 && (
        <>
          <TableBox label="Change log">
            <table>
              <thead><tr><th>When</th><th>Who</th><th>Employee</th><th>What</th></tr></thead>
              <tbody>
                {data.entries.map((entry) => (
                  <tr key={entry.id}>
                    <td className="nowrap">{time(entry.at)}</td>
                    <td className="nowrap">{entry.actor}</td>
                    <td className="nowrap">{entry.employeeName ? <Link to={`/employees/${entry.employeeId}`}>{entry.employeeName}</Link> : ''}</td>
                    <td className="wrap">{entry.summary}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableBox>
          <Pager page={page} pageSize={data.pageSize} total={data.total} onPage={(next) => set({ page: String(next) })} />
        </>
      )}
    </>
  );
}
