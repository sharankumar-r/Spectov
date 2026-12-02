import { useMemo } from 'react';
import { generateReceipt, type ReceiptSummary } from '@shadowgate/sdk';
import { ActionBadge, Badge, Notice, Loading } from './ui.js';
import { Icon } from './icons.js';
import { api, collectorBase, type CollectorRecord, type ConsoleEvent, type RecordMeta } from '../lib/api.js';
import { useAsync, useConsole } from '../lib/store.js';
import {
  CHANNEL_LABEL,
  TYPE_LABEL,
  encodingLabel,
  privacyImpact,
  splitDestination,
  stripSensor,
  typesOf,
} from '../lib/derive.js';
import { fmtBytes, fmtDateTime, fmtMs, fmtTime } from '../lib/format.js';

export function TypeChips({ types }: { types: string[] }) {
  if (types.length === 0) return <span className="faint">—</span>;
  return (
    <span className="row" style={{ gap: 4 }}>
      {types.map((t) => (
        <span key={t} className="chip">
          {TYPE_LABEL[t] ?? t}
        </span>
      ))}
    </span>
  );
}

export function EventsTable({
  events,
  selectedId,
  onSelect,
  compact,
}: {
  events: ConsoleEvent[];
  selectedId?: string | null;
  onSelect?: (e: ConsoleEvent) => void;
  compact?: boolean;
}) {
  const { freshIds } = useConsole();
  return (
    <div className="table-wrap" tabIndex={0}>
      <table className="table">
        <thead>
          <tr>
            <th>Time</th>
            <th>Destination</th>
            <th>Channel</th>
            <th>Data categories</th>
            <th>Action</th>
            {!compact && <th>Detection reason</th>}
          </tr>
        </thead>
        <tbody>
          {events.map((e) => {
            const { host, path } = splitDestination(e.destination);
            return (
              <tr
                key={e.id}
                className={`${onSelect ? 'clickable' : ''} ${freshIds.has(e.id) ? 'fresh' : ''}`}
                aria-selected={selectedId === e.id}
                onClick={onSelect ? () => onSelect(e) : undefined}
                tabIndex={onSelect ? 0 : undefined}
                onKeyDown={onSelect ? (k) => k.key === 'Enter' && onSelect(e) : undefined}
              >
                <td className="num mono faint">{fmtTime(e.ts)}</td>
                <td className="trunc" title={e.destination}>
                  <span className="mono">{path || host}</span>
                  <span className="faint small"> {host}</span>
                </td>
                <td>{CHANNEL_LABEL[e.channel] ?? e.channel}</td>
                <td>
                  <TypeChips types={typesOf(e)} />
                </td>
                <td>
                  <ActionBadge action={e.action} />
                </td>
                {!compact && (
                  <td className="trunc muted small" title={e.reason}>
                    {e.reason}
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Finds the collector record that most plausibly corresponds to an event: same path, closest after it. */
export function correlateRecord(e: ConsoleEvent, records: RecordMeta[]): RecordMeta | null {
  const dest = splitDestination(e.destination);
  let collectorHost = '';
  try {
    collectorHost = new URL(collectorBase()).host;
  } catch {
    // keep empty
  }
  if (dest.host !== collectorHost) return null;
  const candidates = records.filter((r) => r.path === dest.path && r.ts >= e.ts - 1500 && r.ts <= e.ts + 6000);
  candidates.sort((a, b) => Math.abs(a.ts - e.ts) - Math.abs(b.ts - e.ts));
  return candidates[0] ?? null;
}

/**
 * Shape of what the collector received, with every value withheld. Keys, types and lengths are enough
 * to see what was removed (empty strings mark redactions) without re-exposing anything.
 */
export function payloadStructure(record: CollectorRecord): string {
  const out: string[] = [];
  const shape = (v: unknown): string => {
    if (v === null) return 'null';
    if (typeof v === 'string') return v === '' ? '‹empty — redacted›' : `‹string · ${v.length} chars›`;
    if (typeof v === 'number' || typeof v === 'boolean') return `‹${typeof v}›`;
    return '';
  };
  const walk = (v: unknown, indent: string, depth: number) => {
    if (Array.isArray(v)) {
      v.slice(0, 3).forEach((item, i) => {
        if (item && typeof item === 'object') {
          out.push(`${indent}[${i}]`);
          if (depth < 4) walk(item, indent + '  ', depth + 1);
          else out.push(`${indent}  …`);
        } else out.push(`${indent}[${i}] ${shape(item)}`);
      });
      if (v.length > 3) out.push(`${indent}… ${v.length - 3} more items`);
      return;
    }
    if (v && typeof v === 'object') {
      const entries = Object.entries(v as Record<string, unknown>);
      entries.slice(0, 25).forEach(([k, val]) => {
        if (val && typeof val === 'object') {
          out.push(`${indent}${k}${Array.isArray(val) ? ` [${val.length}]` : ''}`);
          if (depth < 4) walk(val, indent + '  ', depth + 1);
          else out.push(`${indent}  …`);
        } else out.push(`${indent}${k}: ${shape(val)}`);
      });
      if (entries.length > 25) out.push(`${indent}… ${entries.length - 25} more keys`);
    }
  };

  const queryKeys = Object.keys(record.query ?? {});
  if (queryKeys.length) {
    out.push('query');
    walk(record.query, '  ', 1);
  }
  const body = record.rawBody ?? '';
  if (body) {
    out.push(`body · ${fmtBytes(body.length)}`);
    const parsed = parseBody(body);
    if (parsed.kind === 'json') walk(parsed.value, '  ', 1);
    else if (parsed.kind === 'lines') parsed.value.forEach((line, i) => {
      out.push(`  line ${i + 1}`);
      walk(line, '    ', 2);
    });
    else if (parsed.kind === 'form') walk(parsed.value, '  ', 1);
    else out.push(`  ‹text · ${body.length} chars›`);
  }
  if (!out.length) out.push('‹no query or body›');
  return out.join('\n');
}

function parseBody(body: string):
  | { kind: 'json'; value: unknown }
  | { kind: 'lines'; value: unknown[] }
  | { kind: 'form'; value: Record<string, string> }
  | { kind: 'text' } {
  try {
    return { kind: 'json', value: JSON.parse(body) };
  } catch {
    // not single JSON
  }
  const lines = body.split('\n').filter(Boolean);
  const parsed = lines.map((l) => {
    try {
      return JSON.parse(l) as unknown;
    } catch {
      return undefined;
    }
  });
  if (lines.length > 1 && parsed.every((p) => p !== undefined)) return { kind: 'lines', value: parsed };
  if (/^[\w.%-]+=/.test(body) && !body.includes(' ')) {
    return { kind: 'form', value: Object.fromEntries(new URLSearchParams(body)) };
  }
  return { kind: 'text' };
}

export function EventInspector({ event }: { event: ConsoleEvent }) {
  const { records } = useConsole();
  const match = useMemo(() => correlateRecord(event, records), [event, records]);
  const recordState = useAsync(() => (match ? api.record(match.seq) : Promise.resolve(null)), [match?.seq]);
  const { host, path } = splitDestination(event.destination);
  const removed = Math.max(0, event.bytesBefore - event.bytesAfter);
  const onCollector = (() => {
    try {
      return host === new URL(collectorBase()).host;
    } catch {
      return false;
    }
  })();

  return (
    <div className="stack" style={{ gap: 18 }}>
      <div className="row">
        <ActionBadge action={event.action} />
        <Badge>{CHANNEL_LABEL[event.channel] ?? event.channel}</Badge>
        <Badge tone={event.inspectable === 'yes' ? 'success' : event.inspectable === 'partial' ? 'warning' : 'danger'} icon="scan">
          Inspectable: {event.inspectable}
        </Badge>
      </div>

      <dl className="kv">
        <dt>Destination</dt>
        <dd className="mono small">
          {host}
          <b style={{ color: 'var(--text)' }}>{path}</b>
        </dd>
        <dt>Time</dt>
        <dd>{fmtDateTime(event.ts)}</dd>
        <dt>Page origin</dt>
        <dd className="mono small">{event.origin || '—'}</dd>
        <dt>Applied policy</dt>
        <dd>{event.reason}</dd>
        <dt>Inspection cost</dt>
        <dd className="num">{fmtMs(event.overheadMs)}</dd>
        <dt>Bytes</dt>
        <dd className="num">
          {fmtBytes(event.bytesBefore)} → {fmtBytes(event.bytesAfter)}
          {removed > 0 && <span className="faint"> ({fmtBytes(removed)} removed)</span>}
        </dd>
      </dl>

      <div>
        <h3 style={{ fontSize: 13, marginBottom: 8 }}>Detected sensitive data</h3>
        {event.findings.length === 0 ? (
          <p className="muted small" style={{ margin: 0 }}>No sensitive values matched in this request.</p>
        ) : (
          <div className="table-wrap card" tabIndex={0}>
            <table className="table">
              <thead>
                <tr>
                  <th>Category</th>
                  <th>Method</th>
                  <th>Representation</th>
                  <th>Location</th>
                  <th className="num">Conf.</th>
                </tr>
              </thead>
              <tbody>
                {event.findings.map((f, i) => (
                  <tr key={i}>
                    <td>{TYPE_LABEL[f.type] ?? f.type}</td>
                    <td>
                      <Badge tone={f.via === 'taint' ? 'primary' : f.via === 'ner' ? 'warning' : 'secondary'}>{f.via}</Badge>
                    </td>
                    <td className="small">{encodingLabel(f.encoding)}</td>
                    <td className="mono small">{f.location}</td>
                    <td className="num">{Math.round(f.confidence * 100)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div>
        <h3 style={{ fontSize: 13, marginBottom: 4 }}>Enforcement result</h3>
        <p className="muted small" style={{ margin: '0 0 10px' }}>{privacyImpact(event)}</p>
        {!onCollector ? (
          <Notice>This destination is not the local mock collector, so delivery can't be independently observed here.</Notice>
        ) : event.action === 'block' ? (
          match ? (
            <Notice tone="danger">A collector record exists for this path at this time — check it; a blocked request should not arrive.</Notice>
          ) : (
            <Notice>
              <b style={{ color: 'var(--success)' }}>Verified:</b> no matching request reached the collector.
            </Notice>
          )
        ) : !match ? (
          <Notice tone="warning">No matching collector record yet (records are correlated by path and time).</Notice>
        ) : recordState.loading ? (
          <Loading rows={3} />
        ) : recordState.data ? (
          <>
            <div className="small faint" style={{ marginBottom: 6 }}>
              Collector record #{match.seq} · received {fmtTime(match.ts)} · values withheld, structure shown
            </div>
            <pre className="tree" tabIndex={0}>{payloadStructure(recordState.data)}</pre>
          </>
        ) : (
          <Notice tone="warning">The collector no longer holds record #{match.seq} (it was reset).</Notice>
        )}
      </div>
    </div>
  );
}

export function ReceiptView({ receipt }: { receipt: ReceiptSummary }) {
  const c = receipt.actionCounts;
  const removed = (c.redact ?? 0) + (c.drop ?? 0) + (c.generalise ?? 0);
  return (
    <div className="stack" style={{ gap: 14 }}>
      <div className="grid cols-3" style={{ gap: 10 }}>
        <div className="card kpi">
          <div className="kpi-label">Requests inspected</div>
          <div className="kpi-value">{receipt.totalEvents}</div>
        </div>
        <div className="card kpi">
          <div className="kpi-label">Cleaned before sending</div>
          <div className="kpi-value">{removed}</div>
        </div>
        <div className="card kpi">
          <div className="kpi-label">Blocked</div>
          <div className="kpi-value">{c.block ?? 0}</div>
        </div>
      </div>
      <div>
        <h3 style={{ fontSize: 13, marginBottom: 8 }}>Data categories protected</h3>
        <TypeChips types={receipt.typesProtected} />
      </div>
      <div>
        <h3 style={{ fontSize: 13, marginBottom: 8 }}>What each destination received</h3>
        <div className="stack" style={{ gap: 8 }}>
          {(receipt.perDestination ?? []).map((d) => (
            <div key={d.destination} className="card" style={{ padding: '10px 12px' }}>
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <b>{d.label}</b>
                <span className="faint small">
                  {d.totalRequests} request{d.totalRequests === 1 ? '' : 's'}
                </span>
              </div>
              <div className="small muted" style={{ marginTop: 2 }}>
                {d.summary}
              </div>
              <div className="mono small faint" style={{ marginTop: 4 }}>{d.destination}</div>
            </div>
          ))}
        </div>
      </div>
      <p className="small faint" style={{ margin: 0 }}>
        <Icon name="lock" size={12} /> Generated by the SDK's <code>generateReceipt()</code> from metadata-only ledger events. No raw values were stored.
      </p>
    </div>
  );
}

export function receiptFor(events: ConsoleEvent[]): ReceiptSummary {
  return generateReceipt(events.map(stripSensor), events[0]?.origin ?? '');
}
