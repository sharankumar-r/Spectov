import { useMemo, useState } from 'react';
import { useConsole } from '../lib/store.js';
import { ActionBadge, Card, Drawer, EmptyState, PageHead, SearchInput, Select } from '../components/ui.js';
import { EventInspector, ReceiptView, TypeChips, receiptFor } from '../components/events.js';
import { Icon } from '../components/icons.js';
import { ALL_ACTIONS, ACTION_LABEL, CHANNEL_LABEL, TYPE_LABEL, download, privacyImpact, splitDestination, toCsv, typesOf } from '../lib/derive.js';
import { fmtDateTime } from '../lib/format.js';
import { navigate } from '../lib/router.js';

const PAGE = 50;

export function Ledger({ params }: { params: URLSearchParams }) {
  const { events } = useConsole();
  const [query, setQuery] = useState('');
  const [action, setAction] = useState('');
  const [type, setType] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const selected = events.find((e) => e.id === params.get('entry'));

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return events
      .filter((e) => !action || e.action === action)
      .filter((e) => !type || e.findings.some((f) => f.type === type))
      .filter(
        (e) =>
          !q ||
          [e.destination, e.reason, e.channel, e.action, ...typesOf(e).map((t) => TYPE_LABEL[t] ?? t)].join(' ').toLowerCase().includes(q),
      )
      .slice()
      .reverse();
  }, [events, query, action, type]);

  const exportRows = () =>
    filtered.map((e) => ({
      id: e.id,
      timestamp: new Date(e.ts).toISOString(),
      destination: e.destination,
      channel: e.channel,
      categories: typesOf(e).join(' '),
      action: e.action,
      reason: e.reason,
      bytesBefore: e.bytesBefore,
      bytesAfter: e.bytesAfter,
      inspectable: e.inspectable,
    }));

  return (
    <>
      <PageHead
        title="Privacy Ledger"
        sub="The audit history ShadowGate keeps: metadata only, by construction. No payloads, values or reusable hashes are ever stored."
        actions={
          <>
            <button type="button" className="btn" disabled={!filtered.length} onClick={() => download('shadowgate-ledger.csv', toCsv(exportRows()), 'text/csv')}>
              <Icon name="download" /> CSV
            </button>
            <button type="button" className="btn" disabled={!filtered.length} onClick={() => download('shadowgate-ledger.json', JSON.stringify(filtered, null, 2))}>
              <Icon name="download" /> JSON
            </button>
          </>
        }
      />

      <div className="card" style={{ padding: 12, marginBottom: 16 }}>
        <div className="row" style={{ gap: 10 }}>
          <SearchInput value={query} onChange={setQuery} placeholder="Search destination, category, reason" />
          <Select label="Action" value={action} onChange={setAction} options={[{ value: '', label: 'All actions' }, ...ALL_ACTIONS.map((a) => ({ value: a, label: ACTION_LABEL[a] ?? a }))]} />
          <Select label="Data category" value={type} onChange={setType} options={[{ value: '', label: 'All categories' }, ...Object.entries(TYPE_LABEL).map(([value, label]) => ({ value, label }))]} />
          <span className="spacer" />
          <span className="small faint">
            {filtered.length} of {events.length} entries
          </span>
        </div>
      </div>

      <Card flush>
        {filtered.length === 0 ? (
          <EmptyState icon="book" title={events.length ? 'No entries match' : 'The ledger is empty'}>
            {events.length ? 'Try clearing the filters.' : 'Entries are written as protected pages send traffic.'}
          </EmptyState>
        ) : (
          <>
            <div className="table-wrap" tabIndex={0}>
              <table className="table">
                <thead>
                  <tr>
                    <th>Timestamp</th>
                    <th>Destination</th>
                    <th>Channel</th>
                    <th>Data categories</th>
                    <th>Action</th>
                    <th>Reason</th>
                    <th>Privacy impact</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.slice(0, limit).map((e) => (
                    <tr key={e.id} className="clickable" tabIndex={0} onClick={() => navigate('ledger', { entry: e.id })} onKeyDown={(k) => k.key === 'Enter' && navigate('ledger', { entry: e.id })}>
                      <td className="num small" style={{ whiteSpace: 'nowrap' }}>{fmtDateTime(e.ts)}</td>
                      <td className="mono small trunc" title={e.destination}>{splitDestination(e.destination).path || e.destination}</td>
                      <td>{CHANNEL_LABEL[e.channel] ?? e.channel}</td>
                      <td><TypeChips types={typesOf(e)} /></td>
                      <td><ActionBadge action={e.action} /></td>
                      <td className="small muted trunc" title={e.reason}>{e.reason}</td>
                      <td className="small trunc" title={privacyImpact(e)}>{privacyImpact(e)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {filtered.length > limit && (
              <div style={{ padding: 12, textAlign: 'center', borderTop: '1px solid var(--border)' }}>
                <button type="button" className="btn" onClick={() => setLimit((l) => l + PAGE)}>
                  Show {Math.min(PAGE, filtered.length - limit)} more
                </button>
              </div>
            )}
          </>
        )}
      </Card>

      {selected && (
        <Drawer title="Ledger entry" onClose={() => navigate('ledger')}>
          <section>
            <h3 style={{ fontSize: 13, marginBottom: 8 }}>Privacy receipt for this request</h3>
            <ReceiptView receipt={receiptFor([selected])} />
          </section>
          <section>
            <h3 style={{ fontSize: 13, marginBottom: 8 }}>Request detail</h3>
            <EventInspector event={selected} />
          </section>
        </Drawer>
      )}
    </>
  );
}
