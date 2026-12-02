import { useMemo, useState } from 'react';
import { useConsole } from '../lib/store.js';
import { Card, EmptyState, PageHead, SearchInput, Segmented, Select } from '../components/ui.js';
import { ActionLegend, CountBars, OutcomeBars, StackedTimeline } from '../components/charts.js';
import { EventInspector, EventsTable } from '../components/events.js';
import { Icon } from '../components/icons.js';
import {
  ACTION_GROUPS,
  CHANNEL_LABEL,
  TYPE_LABEL,
  bucketEvents,
  countBy,
  groupOf,
  summariseDestinations,
  typesOf,
  type ActionGroup,
} from '../lib/derive.js';
import { navigate } from '../lib/router.js';
import type { ConsoleEvent } from '../lib/api.js';

type Outcome = 'all' | ActionGroup;

export function LiveEgress({ params }: { params: URLSearchParams }) {
  const { events, now, connection } = useConsole();
  const [outcome, setOutcome] = useState<Outcome>((params.get('outcome') as Outcome) ?? 'all');
  const [destination, setDestination] = useState(params.get('d') ?? '');
  const [channel, setChannel] = useState('');
  const [category, setCategory] = useState('');
  const [query, setQuery] = useState('');
  const [paused, setPaused] = useState<ConsoleEvent[] | null>(null);
  const selectedId = params.get('event');

  const source = paused ?? events;
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return source
      .filter((e) => outcome === 'all' || groupOf(e.action) === outcome)
      .filter((e) => !destination || e.destination === destination)
      .filter((e) => !channel || e.channel === channel)
      .filter((e) => !category || e.findings.some((f) => f.type === category))
      .filter((e) => !q || `${e.destination} ${e.reason} ${e.action} ${e.channel} ${typesOf(e).join(' ')}`.toLowerCase().includes(q))
      .slice()
      .reverse();
  }, [source, outcome, destination, channel, category, query]);

  const selected = events.find((e) => e.id === selectedId) ?? null;
  const destinations = useMemo(() => summariseDestinations(source), [source]);
  const buckets = useMemo(() => bucketEvents(filtered, now, 5 * 60_000, 30), [filtered, now]);
  const outcomeCounts = useMemo(() => {
    const c: Record<Outcome, number> = { all: source.length, allowed: 0, dropped: 0, redacted: 0, blocked: 0 };
    for (const e of source) c[groupOf(e.action)]++;
    return c;
  }, [source]);
  const select = (e: ConsoleEvent) => navigate('egress', { event: e.id });

  return (
    <>
      <PageHead
        title="Live Egress Observatory"
        sub="Every outbound request a protected page tried to make, as ShadowGate saw and enforced it."
        actions={
          <>
            <span className={`badge ${paused ? 'badge-warning' : connection === 'live' ? 'badge-success' : 'badge-danger'}`} role="status">
              <span className={`dot ${paused ? 'dot-warn' : connection === 'live' ? 'dot-live' : 'dot-bad'}`} />
              {paused ? `Paused · ${events.length - paused.length} new` : connection === 'live' ? 'Live' : 'Disconnected'}
            </span>
            <button type="button" className="btn" onClick={() => setPaused(paused ? null : events.slice())}>
              <Icon name={paused ? 'play' : 'pause'} /> {paused ? 'Resume' : 'Pause stream'}
            </button>
          </>
        }
      />

      <div className="card" style={{ padding: 12, marginBottom: 16 }}>
        <div className="row" style={{ gap: 10 }}>
          <Segmented
            label="Outcome"
            value={outcome}
            onChange={setOutcome}
            options={[
              { value: 'all', label: <>All <span className="faint num">{outcomeCounts.all}</span></> },
              ...ACTION_GROUPS.map((g) => ({
                value: g.key as Outcome,
                label: (
                  <>
                    <i className="dot" style={{ background: g.color, borderRadius: 2 }} />
                    {g.label} <span className="faint num">{outcomeCounts[g.key]}</span>
                  </>
                ),
              })),
            ]}
          />
          <Select
            label="Destination"
            value={destination}
            onChange={setDestination}
            options={[{ value: '', label: 'All destinations' }, ...destinations.map((d) => ({ value: d.destination, label: `${d.label} · ${d.path}` }))]}
          />
          <Select
            label="Channel"
            value={channel}
            onChange={setChannel}
            options={[{ value: '', label: 'All channels' }, ...Object.entries(CHANNEL_LABEL).map(([value, label]) => ({ value, label }))]}
          />
          <Select
            label="Data category"
            value={category}
            onChange={setCategory}
            options={[{ value: '', label: 'All data categories' }, ...Object.entries(TYPE_LABEL).map(([value, label]) => ({ value, label }))]}
          />
          <span className="spacer" />
          <SearchInput value={query} onChange={setQuery} placeholder="Search destination, reason…" />
        </div>
      </div>

      <div className="grid cols-main-side">
        <div className="stack">
          <Card title="Request timeline" sub="Last 5 minutes, filtered" actions={<ActionLegend />}>
            {buckets.some((b) => b.total) ? (
              <StackedTimeline buckets={buckets} height={150} label="Request timeline" />
            ) : (
              <p className="muted small" style={{ margin: 0 }}>No matching requests in the last 5 minutes.</p>
            )}
          </Card>
          <Card title="Request stream" sub={`${filtered.length} of ${source.length} requests`} flush>
            {filtered.length ? (
              <div style={{ maxHeight: 560, overflowY: 'auto' }}>
                <EventsTable events={filtered.slice(0, 400)} selectedId={selectedId} onSelect={select} />
              </div>
            ) : source.length ? (
              <EmptyState icon="search" title="No requests match these filters" />
            ) : (
              <EmptyState icon="radio" title="Waiting for traffic">
                Nothing has been intercepted yet. Open the CareNow demo and move through the booking flow; each request it makes
                appears here as it happens.
              </EmptyState>
            )}
          </Card>
          <div className="grid cols-2">
            <Card title="Destination breakdown">
              {destinations.length ? (
                <OutcomeBars
                  onSelect={setDestination}
                  rows={destinations.map((d) => ({ key: d.destination, label: d.label, sub: d.path, counts: d.byGroup, total: d.total }))}
                />
              ) : (
                <p className="muted small" style={{ margin: 0 }}>No destinations yet.</p>
              )}
            </Card>
            <Card title="Channel distribution">
              {source.length ? (
                <CountBars rows={countBy(source, (e) => CHANNEL_LABEL[e.channel] ?? e.channel)} />
              ) : (
                <p className="muted small" style={{ margin: 0 }}>No channels yet.</p>
              )}
            </Card>
          </div>
        </div>

        <aside className="card" style={{ alignSelf: 'start', position: 'sticky', top: 72 }} aria-label="Request inspector">
          <div className="card-head">
            <div>
              <h2>Request inspector</h2>
              <div className="card-sub">{selected ? selected.id : 'Select a request from the stream'}</div>
            </div>
            {selected && (
              <button type="button" className="btn btn-ghost icon-btn" aria-label="Close inspector" onClick={() => navigate('egress')}>
                <Icon name="x" />
              </button>
            )}
          </div>
          <div className="card-body" style={{ maxHeight: 'calc(100vh - 150px)', overflowY: 'auto' }}>
            {selected ? (
              <EventInspector event={selected} />
            ) : (
              <EmptyState icon="scan" title="Nothing selected">
                Pick a request to see detected data, the policy that applied, and what the collector actually received.
              </EmptyState>
            )}
          </div>
        </aside>
      </div>
    </>
  );
}
