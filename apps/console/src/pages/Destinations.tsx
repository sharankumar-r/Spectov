import { useMemo, useState } from 'react';
import { PolicyEngine, type SensitiveType } from '@shadowgate/sdk';
import { useConsole, useEffectiveConfig } from '../lib/store.js';
import { ActionBadge, Badge, Card, Drawer, EmptyState, Notice, PageHead, SearchInput } from '../components/ui.js';
import { ActionLegend, OutcomeBars } from '../components/charts.js';
import { EventsTable, TypeChips } from '../components/events.js';
import { Icon } from '../components/icons.js';
import { CHANNEL_LABEL, TYPE_LABEL, summariseDestinations, type DestinationSummary } from '../lib/derive.js';
import { fmtAgo, fmtBytes } from '../lib/format.js';
import { navigate } from '../lib/router.js';

export function Destinations({ params }: { params: URLSearchParams }) {
  const { events, now } = useConsole();
  const [query, setQuery] = useState('');
  const all = useMemo(() => summariseDestinations(events), [events]);
  const list = all.filter((d) => `${d.label} ${d.destination}`.toLowerCase().includes(query.toLowerCase()));
  const selected = all.find((d) => d.destination === params.get('d'));

  return (
    <>
      <PageHead
        title="Destinations"
        sub="Every endpoint protected pages sent data to, what was detected on the way, and why each one is treated the way it is."
        actions={<SearchInput value={query} onChange={setQuery} placeholder="Filter destinations" />}
      />

      {all.length === 0 ? (
        <Card>
          <EmptyState icon="globe" title="No destinations observed yet">
            Destinations appear when a protected page makes outbound requests.
          </EmptyState>
        </Card>
      ) : (
        <div className="stack">
          <Card title="Traffic by destination" actions={<ActionLegend />}>
            <OutcomeBars
              onSelect={(d) => navigate('destinations', { d })}
              rows={list.map((d) => ({ key: d.destination, label: d.label, sub: d.path, counts: d.byGroup, total: d.total }))}
            />
          </Card>
          <Card flush title={`${list.length} destination${list.length === 1 ? '' : 's'}`}>
            <div className="table-wrap" tabIndex={0}>
              <table className="table">
                <thead>
                  <tr>
                    <th>Destination</th>
                    <th className="num">Requests</th>
                    <th className="num">Sensitive</th>
                    <th className="num">Redacted</th>
                    <th className="num">Blocked</th>
                    <th>Data seen</th>
                    <th>Last activity</th>
                    <th>Policy</th>
                  </tr>
                </thead>
                <tbody>
                  {list.map((d) => (
                    <tr key={d.destination} className="clickable" tabIndex={0} onClick={() => navigate('destinations', { d: d.destination })} onKeyDown={(k) => k.key === 'Enter' && navigate('destinations', { d: d.destination })}>
                      <td>
                        <b>{d.label}</b>
                        <div className="mono small faint">
                          {d.host}
                          {d.path}
                        </div>
                      </td>
                      <td className="num">{d.total}</td>
                      <td className="num">{d.sensitive}</td>
                      <td className="num">{d.byGroup.redacted}</td>
                      <td className="num">{d.byGroup.blocked}</td>
                      <td>
                        <TypeChips types={d.types} />
                      </td>
                      <td className="faint">{fmtAgo(d.lastTs, now)}</td>
                      <td>
                        <PolicyCell destination={d.destination} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {selected && <DestinationDrawer d={selected} onClose={() => navigate('destinations')} />}
    </>
  );
}

function usePolicyDecision(destination: string, types: string[] = []) {
  const { config } = useEffectiveConfig();
  return useMemo(() => {
    if (!config) return null;
    try {
      const engine = new PolicyEngine(config);
      return {
        base: engine.evaluate(destination),
        perType: types.map((t) => ({ type: t, decision: engine.evaluate(destination, t as SensitiveType) })),
      };
    } catch {
      return null;
    }
  }, [config, destination, types.join(',')]);
}

function PolicyCell({ destination }: { destination: string }) {
  const decision = usePolicyDecision(destination);
  if (!decision) return <span className="faint">—</span>;
  return (
    <span className="row" style={{ gap: 6 }}>
      <ActionBadge action={decision.base.action} />
      {decision.base.isFallback && <span className="small faint">fallback</span>}
    </span>
  );
}

function DestinationDrawer({ d, onClose }: { d: DestinationSummary; onClose: () => void }) {
  const { events } = useConsole();
  const decision = usePolicyDecision(d.destination, d.types);
  const list = events.filter((e) => e.destination === d.destination).slice().reverse();
  const saved = d.bytesBefore - d.bytesAfter;

  return (
    <Drawer title={d.label} onClose={onClose}>
      <div className="mono small muted">{d.destination}</div>
      <div className="grid cols-3" style={{ gap: 10 }}>
        <div className="card kpi">
          <div className="kpi-label">Requests</div>
          <div className="kpi-value">{d.total}</div>
        </div>
        <div className="card kpi">
          <div className="kpi-label">With sensitive data</div>
          <div className="kpi-value">{d.sensitive}</div>
        </div>
        <div className="card kpi">
          <div className="kpi-label">Bytes removed</div>
          <div className="kpi-value" style={{ fontSize: 20 }}>{fmtBytes(Math.max(0, saved))}</div>
        </div>
      </div>

      <section>
        <h3 style={{ fontSize: 13, marginBottom: 8 }}>Why this destination is treated this way</h3>
        {decision ? (
          <div className="stack" style={{ gap: 10 }}>
            <Notice>
              {decision.base.isFirstParty && decision.base.matchedPattern === 'first_party' ? (
                <>This is a first-party origin with no specific rule, so traffic is allowed.</>
              ) : decision.base.isFallback ? (
                <>
                  No specific rule matches, so the required fallback rule <code>*</code> applies with default action{' '}
                  <b>{decision.base.action}</b>. Unknown destinations are treated conservatively by design, not because they are judged malicious.
                </>
              ) : (
                <>
                  Matched rule <code>{decision.base.matchedPattern}</code> (first matching rule wins) with default action <b>{decision.base.action}</b>.
                </>
              )}
            </Notice>
            <dl className="kv">
              <dt>Uninspectable payloads</dt>
              <dd>{decision.base.onUninspectable}</dd>
              <dt>On inspection error</dt>
              <dd>{decision.base.onError}</dd>
              <dt>Channels used</dt>
              <dd>{d.channels.map((c) => CHANNEL_LABEL[c] ?? c).join(', ')}</dd>
            </dl>
            {decision.perType.length > 0 && (
              <div className="table-wrap card" tabIndex={0}>
                <table className="table">
                  <thead>
                    <tr>
                      <th>Data category seen</th>
                      <th>Action for this category</th>
                    </tr>
                  </thead>
                  <tbody>
                    {decision.perType.map(({ type, decision: dec }) => (
                      <tr key={type}>
                        <td>{TYPE_LABEL[type] ?? type}</td>
                        <td>
                          <ActionBadge action={dec.action} /> <span className="small faint">{dec.reason}</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : (
          <Notice tone="warning">The active configuration hasn't been reported yet, so the policy can't be explained.</Notice>
        )}
      </section>

      <section>
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
          <h3 style={{ fontSize: 13 }}>Activity</h3>
          <button type="button" className="btn btn-sm" onClick={() => navigate('egress')}>
            Open in Live Egress <Icon name="arrowRight" />
          </button>
        </div>
        <div className="card">
          <EventsTable events={list.slice(0, 50)} compact onSelect={(e) => navigate('egress', { event: e.id })} />
        </div>
        <div className="row small faint" style={{ marginTop: 8 }}>
          {Object.entries(d.byAction).map(([a, n]) => (
            <Badge key={a}>
              {a} ×{n}
            </Badge>
          ))}
        </div>
      </section>
    </Drawer>
  );
}
