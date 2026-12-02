import { useState } from 'react';
import { useAsync } from '../lib/store.js';
import { api } from '../lib/api.js';
import { Badge, Card, EmptyState, ErrorState, Loading, PageHead, SearchInput, Segmented } from '../components/ui.js';
import { fmtDateTime } from '../lib/format.js';

type Filter = 'all' | 'protection' | 'limitation' | 'failed';

export function Scenarios() {
  const results = useAsync(() => api.benchResults(), []);
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');

  const scenarios = (results.data?.scenarios ?? [])
    .filter((s) => filter === 'all' || (filter === 'failed' ? !s.passed : filter === 'limitation' ? s.isLimitation : !s.isLimitation))
    .filter((s) => `${s.id} ${s.name} ${s.observedDetail}`.toLowerCase().includes(query.toLowerCase()));

  return (
    <>
      <PageHead
        title="Test Scenarios"
        sub="Named end-to-end attack scenarios (A–U) from ShadowBench. Protection scenarios must stop the leak; limitation scenarios document what ShadowGate cannot see and must behave as the threat model says."
        actions={<SearchInput value={query} onChange={setQuery} placeholder="Search scenarios" />}
      />
      {results.loading ? (
        <Card><Loading rows={6} /></Card>
      ) : results.error ? (
        <Card><ErrorState message={results.error} onRetry={results.reload} /></Card>
      ) : !results.data ? (
        <Card>
          <EmptyState icon="list" title="Not run yet" action={<a className="btn" href="#/bench">Go to ShadowBench</a>}>
            Scenarios are executed as part of a full benchmark run.
          </EmptyState>
        </Card>
      ) : (
        <>
          <div className="row" style={{ marginBottom: 12, justifyContent: 'space-between' }}>
            <Segmented<Filter>
              label="Scenario filter"
              value={filter}
              onChange={setFilter}
              options={[
                { value: 'all', label: `All ${results.data.scenarios.length}` },
                { value: 'protection', label: 'Protection' },
                { value: 'limitation', label: 'Known limitations' },
                { value: 'failed', label: `Failed ${results.data.scenarios.filter((s) => !s.passed).length}` },
              ]}
            />
            <span className="small faint">From the run of {fmtDateTime(results.data.timestamp)}</span>
          </div>
          <Card flush>
            {scenarios.length === 0 ? (
              <EmptyState icon="search" title="No scenarios match" />
            ) : (
              <div className="table-wrap" tabIndex={0}>
                <table className="table">
                  <thead>
                    <tr>
                      <th>ID</th>
                      <th>Scenario</th>
                      <th>Kind</th>
                      <th>Result</th>
                      <th>Observed at the collector</th>
                    </tr>
                  </thead>
                  <tbody>
                    {scenarios.map((s) => (
                      <tr key={s.id}>
                        <td className="mono"><b>{s.id}</b></td>
                        <td>{s.name}</td>
                        <td>{s.isLimitation ? <Badge tone="warning" icon="alert">Limitation</Badge> : <Badge tone="secondary" icon="shield">Protection</Badge>}</td>
                        <td>{s.passed ? <Badge tone="success" icon="check">Passed</Badge> : <Badge tone="danger" icon="x">Failed</Badge>}</td>
                        <td className="mono small muted">{s.observedDetail}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
          {results.data.limitations.length > 0 && (
            <div style={{ marginTop: 16 }}>
              <Card title="Documented limitations">
                <ul style={{ margin: 0, paddingLeft: 18 }} className="small muted">
                  {results.data.limitations.map((l) => (
                    <li key={l} style={{ marginBottom: 6 }}>{l}</li>
                  ))}
                </ul>
              </Card>
            </div>
          )}
        </>
      )}
    </>
  );
}
