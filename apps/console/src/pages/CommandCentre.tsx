import { useMemo, useState } from 'react';
import { useConsole, useEffectiveConfig } from '../lib/store.js';
import { ActionBadge, Badge, Card, Drawer, EmptyState, PageHead, Segmented } from '../components/ui.js';
import { ActionLegend, OutcomeBars, StackedTimeline } from '../components/charts.js';
import { EventsTable, ReceiptView, TypeChips, receiptFor } from '../components/events.js';
import { Icon } from '../components/icons.js';
import { bucketEvents, groupOf, isSensitive, summariseDestinations, type ActionGroup } from '../lib/derive.js';
import { fmtAgo, fmtDateTime } from '../lib/format.js';
import { href, navigate } from '../lib/router.js';
import type { ConsoleEvent } from '../lib/api.js';

const WINDOWS = { '5m': 5 * 60_000, '15m': 15 * 60_000, '1h': 60 * 60_000 } as const;
type WindowKey = keyof typeof WINDOWS;

export function CommandCentre() {
  const { events, sensors, now, connection } = useConsole();
  const { config, source } = useEffectiveConfig();
  const [win, setWin] = useState<WindowKey>('15m');
  const [receiptSensor, setReceiptSensor] = useState<string | null>(null);

  const counts = useMemo(() => {
    const byGroup: Record<ActionGroup, number> = { allowed: 0, dropped: 0, redacted: 0, blocked: 0 };
    for (const e of events) byGroup[groupOf(e.action)]++;
    return byGroup;
  }, [events]);
  const sensitive = events.filter(isSensitive).length;
  const destinations = useMemo(() => summariseDestinations(events), [events]);
  const buckets = useMemo(() => bucketEvents(events, now, WINDOWS[win], 30), [events, now, win]);
  const recent = events.slice(-8).reverse();
  const online = sensors.filter((s) => s.online);
  const protecting = online.find((s) => s.status.enabled);
  const sessions = useMemo(() => {
    const by = new Map<string, ConsoleEvent[]>();
    for (const e of events) by.set(e.sensorId, [...(by.get(e.sensorId) ?? []), e]);
    return Array.from(by, ([sensorId, list]) => ({ sensorId, list, last: list[list.length - 1]!.ts })).sort((a, b) => b.last - a.last);
  }, [events]);
  const receiptSession = sessions.find((s) => s.sensorId === receiptSensor);

  const protectionValue = protecting ? (protecting.status.mode === 'enforce' ? 'Enforcing' : 'Monitoring') : online.length ? 'Off' : 'No sensor';
  const fallback = config?.policies.find((p) => p.match === '*');

  return (
    <>
      <PageHead
        title="Privacy Command Centre"
        sub="Monitor sensitive data movement and enforce privacy policies across your website."
        actions={
          <>
            <span className={`badge ${protecting?.status.mode === 'enforce' ? 'badge-success' : 'badge-warning'}`}>
              <Icon name={protecting ? 'shieldCheck' : 'alert'} size={11} />
              {protecting ? `${protectionValue} on ${online.length} page${online.length === 1 ? '' : 's'}` : 'No protected page connected'}
            </span>
            <a className="btn" href="http://127.0.0.1:3000/" target="_blank" rel="noreferrer">
              <Icon name="external" /> Open CareNow demo
            </a>
          </>
        }
      />

      {connection === 'offline' && events.length === 0 ? (
        <Card>
          <EmptyState icon="alert" title="The local collector isn't reachable">
            Start everything with <code>pnpm dev</code>. The console reads ShadowGate's ledger from the collector at 127.0.0.1:4400.
          </EmptyState>
        </Card>
      ) : null}

      <div className="kpis" style={{ marginBottom: 16 }}>
        <Kpi label="Requests inspected" value={events.length} foot="outbound calls seen by ShadowGate" icon="activity" />
        <Kpi label="Sensitive matches" value={sensitive} foot={`${events.reduce((n, e) => n + e.findings.length, 0)} findings in total`} icon="scan" />
        <Kpi label="Requests redacted" value={counts.redacted} foot="values removed or generalised" icon="eraser" />
        <Kpi label="Requests blocked" value={counts.blocked} foot={`${counts.dropped} more dropped`} icon="ban" />
        <Kpi label="Destinations" value={destinations.length} foot="distinct endpoints" icon="globe" />
        <Kpi
          label="Protection"
          value={protectionValue}
          foot={protecting ? `heartbeat ${fmtAgo(protecting.lastSeen, now)}` : 'open CareNow to connect'}
          icon="shield"
          small
        />
      </div>

      <div className="grid cols-main-side" style={{ marginBottom: 16 }}>
        <Card
          title="Egress activity"
          sub="Outbound requests per interval, by policy outcome"
          actions={
            <Segmented
              label="Time window"
              value={win}
              onChange={setWin}
              options={Object.keys(WINDOWS).map((k) => ({ value: k as WindowKey, label: k }))}
            />
          }
        >
          <div style={{ marginBottom: 10 }}>
            <ActionLegend counts={buckets.reduce((acc, b) => {
              for (const k of Object.keys(b.counts) as ActionGroup[]) acc[k] = (acc[k] ?? 0) + b.counts[k];
              return acc;
            }, {} as Partial<Record<ActionGroup, number>>)} />
          </div>
          {buckets.some((b) => b.total) ? (
            <StackedTimeline buckets={buckets} label="Egress activity" />
          ) : (
            <EmptyState icon="activity" title={`No outbound requests in the last ${win}`}>
              Book a consultation in the CareNow demo to generate real traffic.
            </EmptyState>
          )}
        </Card>

        <Card title="Protection configuration" sub={source === 'override' ? 'Published from this console' : source === 'sensor' ? 'Reported by the protected page' : 'Not reported yet'} actions={<a className="btn btn-sm" href={href('policies')}>Policies</a>}>
          {config ? (
            <dl className="kv">
              <dt>Mode</dt>
              <dd>
                <Badge tone={config.mode === 'enforce' ? 'success' : 'warning'}>{config.mode}</Badge>
              </dd>
              <dt>Active policies</dt>
              <dd>{config.policies.length} rules, first match wins</dd>
              <dt>Fallback rule</dt>
              <dd>{fallback ? <ActionBadge action={fallback.defaultAction} /> : '—'}</dd>
              <dt>On inspection error</dt>
              <dd>
                <Badge tone={config.onError === 'fail-closed' ? 'success' : 'warning'}>{config.onError}</Badge>
              </dd>
              <dt>Hash matching</dt>
              <dd>{config.transforms?.hashes === false ? 'Disabled' : 'SHA-256 / SHA-1 variants on'}</dd>
              <dt>Unsupported</dt>
              <dd className="small muted">WebRTC, SSE, Service Workers, CSS/font fetches, cross-origin iframes, salted hashes</dd>
            </dl>
          ) : (
            <EmptyState icon="sliders" title="No configuration reported">
              Open the CareNow demo; the protected page reports its active configuration here.
            </EmptyState>
          )}
        </Card>
      </div>

      <div className="grid cols-main-side" style={{ marginBottom: 16 }}>
        <Card title="Recent security events" flush actions={<a className="btn btn-sm" href={href('egress')}>Live egress <Icon name="arrowRight" /></a>}>
          {recent.length ? (
            <EventsTable events={recent} onSelect={(e) => navigate('egress', { event: e.id })} />
          ) : (
            <EmptyState icon="list" title="No events yet">Every outbound request ShadowGate inspects appears here.</EmptyState>
          )}
        </Card>
        <Card title="Destination overview" sub="Where data is going and what happened to it" actions={<a className="btn btn-sm" href={href('destinations')}>All</a>}>
          {destinations.length ? (
            <>
              <OutcomeBars
                onSelect={(d) => navigate('destinations', { d })}
                rows={destinations.slice(0, 7).map((d) => ({
                  key: d.destination,
                  label: d.label,
                  sub: d.sensitive ? `${d.sensitive} sensitive` : undefined,
                  counts: d.byGroup,
                  total: d.total,
                }))}
              />
              <div style={{ marginTop: 12 }}>
                <ActionLegend />
              </div>
            </>
          ) : (
            <EmptyState icon="globe" title="No destinations observed" />
          )}
        </Card>
      </div>

      <Card title="Privacy receipts" sub="One per protected page session, generated with the SDK's receipt builder" flush>
        {sessions.length ? (
          <div className="table-wrap" tabIndex={0}>
            <table className="table">
              <thead>
                <tr>
                  <th>Session</th>
                  <th>Last activity</th>
                  <th className="num">Requests</th>
                  <th>Data protected</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {sessions.slice(0, 6).map((s) => {
                  const r = receiptFor(s.list);
                  return (
                    <tr key={s.sensorId} className="clickable" onClick={() => setReceiptSensor(s.sensorId)}>
                      <td className="mono small">{s.sensorId || 'unknown'}</td>
                      <td>{fmtDateTime(s.last)}</td>
                      <td className="num">{s.list.length}</td>
                      <td>
                        <TypeChips types={r.typesProtected} />
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <button type="button" className="btn btn-sm">
                          <Icon name="receipt" /> Open receipt
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState icon="receipt" title="No receipts yet">Receipts appear once a protected page sends traffic.</EmptyState>
        )}
      </Card>

      {receiptSession && (
        <Drawer title="Privacy receipt" onClose={() => setReceiptSensor(null)}>
          <div className="small faint mono">Session {receiptSession.sensorId}</div>
          <ReceiptView receipt={receiptFor(receiptSession.list)} />
        </Drawer>
      )}
    </>
  );
}

function Kpi({ label, value, foot, icon, small }: { label: string; value: number | string; foot: string; icon: Parameters<typeof Icon>[0]['name']; small?: boolean }) {
  return (
    <div className="card kpi">
      <div className="kpi-label">
        <Icon name={icon} size={13} />
        {label}
      </div>
      <div className="kpi-value" style={small ? { fontSize: 20, marginTop: 8 } : undefined}>
        {typeof value === 'number' ? value.toLocaleString() : value}
      </div>
      <div className="kpi-foot">{foot}</div>
    </div>
  );
}
