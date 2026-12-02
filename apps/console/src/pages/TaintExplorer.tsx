import { useMemo, useState, type ReactNode } from 'react';
import { useConsole } from '../lib/store.js';
import { ActionBadge, Badge, Card, EmptyState, Notice, PageHead } from '../components/ui.js';
import { Icon, type IconName } from '../components/icons.js';
import { CHANNEL_LABEL, TYPE_LABEL, encodingLabel, splitDestination } from '../lib/derive.js';
import { fmtAgo, fmtTime } from '../lib/format.js';
import { navigate } from '../lib/router.js';
import type { ConsoleEvent, Sensor } from '../lib/api.js';

/** Stages of the SDK's variant generator (packages/shadowgate/src/taint/encoders.ts). */
const STAGES: Array<{ title: string; icon: IconName; desc: string; encodings: string[] }> = [
  { title: 'Normalised forms', icon: 'sliders', desc: 'Case, whitespace and digit normalisation', encodings: ['raw', 'trimmed', 'lowercase', 'uppercase', 'stripped', 'digits', 'e164'] },
  { title: 'Transport encodings', icon: 'code', desc: 'How trackers serialise values into URLs and bodies', encodings: ['urlenc', 'form', 'base64', 'base64url'] },
  { title: 'Unsalted hashes', icon: 'hash', desc: 'Advanced-matching style digests computed in the page', encodings: ['sha256_raw', 'sha256_normalized', 'sha1'] },
];

const UNSUPPORTED = [
  'Salted or peppered hashes (random salt unknown to the page)',
  'Keyed HMACs and encryption with keys ShadowGate never sees',
  'Custom transform chains that are not configured',
];

interface Entry {
  key: string;
  sensor: Sensor;
  fingerprint: string;
  type: string;
  fields: string[];
  encodings: string[];
  addedAt: number;
}

export function TaintExplorer() {
  const { sensors, events, now } = useConsole();
  const entries: Entry[] = useMemo(
    () =>
      sensors.flatMap((s) =>
        s.taint.map((t) => ({ key: `${s.sensorId}:${t.fingerprint}`, sensor: s, ...t })),
      ),
    [sensors],
  );
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const selected = entries.find((e) => e.key === selectedKey) ?? entries[0] ?? null;

  const taintEvents = useMemo(() => events.filter((e) => e.findings.some((f) => f.via === 'taint')), [events]);

  // Encoding x category matrix of real taint matches
  const matrix = useMemo(() => {
    const m = new Map<string, Map<string, number>>();
    for (const e of taintEvents)
      for (const f of e.findings)
        if (f.via === 'taint') {
          const row = m.get(f.type) ?? new Map<string, number>();
          row.set(f.encoding, (row.get(f.encoding) ?? 0) + 1);
          m.set(f.type, row);
        }
    return m;
  }, [taintEvents]);

  return (
    <>
      <PageHead
        title="Taint Explorer"
        sub="Follow a value the user typed from its input field, through every representation ShadowGate derives, to the outgoing requests where it was caught."
      />

      <Notice>
        <b style={{ color: 'var(--text)' }}>Values are never shown.</b> The SDK reports only the data category, field ids, the list of
        variant encodings it generated, and a truncated per-session HMAC fingerprint. Raw values and unkeyed hashes stay in the page's memory.
      </Notice>

      <div className="grid" style={{ gridTemplateColumns: 'minmax(260px, 320px) minmax(0, 1fr)', marginTop: 16 }}>
        <Card title="Observed values" sub={`${entries.length} tainted value${entries.length === 1 ? '' : 's'} across ${sensors.length} page${sensors.length === 1 ? '' : 's'}`} flush>
          {entries.length === 0 ? (
            <EmptyState icon="keyboard" title="No tainted values yet">
              Type into the CareNow patient form with protection on. Sensitive fields are picked up 150 ms after typing stops.
            </EmptyState>
          ) : (
            <div role="listbox" aria-label="Observed values">
              {entries.map((e) => {
                const hits = taintEvents.filter((ev) => ev.sensorId === e.sensor.sensorId && ev.findings.some((f) => f.via === 'taint' && f.type === e.type)).length;
                const active = selected?.key === e.key;
                return (
                  <button
                    key={e.key}
                    type="button"
                    role="option"
                    aria-selected={active}
                    onClick={() => setSelectedKey(e.key)}
                    style={{
                      display: 'block', width: '100%', textAlign: 'left', padding: '11px 14px', border: 0,
                      borderBottom: '1px solid var(--border)', cursor: 'pointer',
                      background: active ? 'var(--primary-soft)' : 'transparent', boxShadow: active ? 'inset 2px 0 0 var(--primary)' : undefined,
                    }}
                  >
                    <div className="row" style={{ justifyContent: 'space-between' }}>
                      <b>{TYPE_LABEL[e.type] ?? e.type}</b>
                      {hits > 0 ? <Badge tone="danger" icon="alert">{hits} caught</Badge> : <Badge>not seen in egress</Badge>}
                    </div>
                    <div className="small muted mono" style={{ marginTop: 2 }}>
                      #{e.fields.join(', #') || 'manual taint()'}
                    </div>
                    <div className="small faint">
                      fp {e.fingerprint}… · {e.encodings.length} variants · {fmtAgo(e.addedAt, now)}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </Card>

        {selected ? <Flow entry={selected} events={taintEvents} /> : (
          <Card>
            <EmptyState icon="gitBranch" title="Select a value to trace" />
          </Card>
        )}
      </div>

      <div className="grid cols-2" style={{ marginTop: 16 }}>
        <Card title="Matched representations" sub="Taint matches in egress, by data category and encoding" flush>
          {matrix.size === 0 ? (
            <EmptyState icon="hash" title="No taint matches yet" />
          ) : (
            <div className="table-wrap" tabIndex={0}>
              <table className="table">
                <thead>
                  <tr>
                    <th>Category</th>
                    <th>Representations caught</th>
                  </tr>
                </thead>
                <tbody>
                  {Array.from(matrix, ([type, row]) => (
                    <tr key={type}>
                      <td>{TYPE_LABEL[type] ?? type}</td>
                      <td>
                        <span className="row" style={{ gap: 4 }}>
                          {Array.from(row, ([enc, n]) => (
                            <span key={enc} className="variant matched">
                              {encodingLabel(enc)} <b className="num">×{n}</b>
                            </span>
                          ))}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
        <Card title="Outside the taint boundary" sub="Representations ShadowGate cannot recognise, by design">
          <ul style={{ margin: 0, paddingLeft: 18 }} className="small muted">
            {UNSUPPORTED.map((u) => (
              <li key={u} style={{ marginBottom: 6 }}>
                {u}
              </li>
            ))}
          </ul>
          <p className="small faint" style={{ margin: '10px 0 0' }}>
            These are listed in the threat model and exercised as known limitations in ShadowBench (scenarios H and U).
          </p>
        </Card>
      </div>
    </>
  );
}

function Flow({ entry, events }: { entry: Entry; events: ConsoleEvent[] }) {
  // Linked by sensor + data category: the ledger records which category and encoding matched, not which value.
  const related = events.filter((e) => e.sensorId === entry.sensor.sensorId && e.findings.some((f) => f.via === 'taint' && f.type === entry.type));
  const matchedEnc = new Set(related.flatMap((e) => e.findings.filter((f) => f.via === 'taint' && f.type === entry.type).map((f) => f.encoding)));
  const actions = new Map<string, number>();
  for (const e of related) actions.set(e.action, (actions.get(e.action) ?? 0) + 1);
  const known = new Set(STAGES.flatMap((s) => s.encodings));
  const custom = entry.encodings.filter((e) => !known.has(e));

  return (
    <Card
      title={`${TYPE_LABEL[entry.type] ?? entry.type} · taint path`}
      sub={`Fingerprint ${entry.fingerprint}… (ephemeral HMAC-SHA256, this page session only)`}
    >
      <div className="row small" style={{ marginBottom: 16, gap: 14 }}>
        <span className="row" style={{ gap: 6 }}><span className="variant">observed</span> generated by the engine</span>
        <span className="row" style={{ gap: 6 }}><span className="variant matched">matched</span> seen in an outgoing request</span>
        <span className="row" style={{ gap: 6 }}><span className="variant unsupported">not generated</span> disabled or not applicable</span>
      </div>
      <div className="flow">
        <Step icon="keyboard" title="Source field" desc="Observed sensitive input (type, autocomplete or name match)">
          {entry.fields.length ? entry.fields.map((f) => <span key={f} className="chip">#{f}</span>) : <span className="chip">registered via taint()</span>}
          <span className="chip">
            <Icon name="lock" size={11} /> value withheld
          </span>
        </Step>
        {STAGES.map((stage) => (
          <Step key={stage.title} icon={stage.icon} title={stage.title} desc={stage.desc}>
            {stage.encodings.map((enc) => {
              const generated = entry.encodings.includes(enc);
              return (
                <span key={enc} className={`variant ${matchedEnc.has(enc) ? 'matched' : generated ? '' : 'unsupported'}`} title={generated ? 'Generated by the taint engine' : 'Not generated for this value'}>
                  {matchedEnc.has(enc) && <Icon name="alert" size={11} />}
                  {encodingLabel(enc)}
                </span>
              );
            })}
          </Step>
        ))}
        {custom.length > 0 && (
          <Step icon="layers" title="Custom transforms" desc="Configured transform chains">
            {custom.map((enc) => (
              <span key={enc} className={`variant ${matchedEnc.has(enc) ? 'matched' : ''}`}>{encodingLabel(enc)}</span>
            ))}
          </Step>
        )}
        <Step
          icon="activity"
          title="Outgoing requests"
          desc={related.length ? `${related.length} request${related.length === 1 ? '' : 's'} carried a representation of this ${TYPE_LABEL[entry.type] ?? entry.type}` : 'No outgoing request has carried this value yet'}
        >
          {related.slice(-6).reverse().map((e) => {
            const f = e.findings.find((x) => x.via === 'taint' && x.type === entry.type)!;
            return (
              <button key={e.id} type="button" className="variant" style={{ cursor: 'pointer', background: 'none' }} onClick={() => navigate('egress', { event: e.id })}>
                {fmtTime(e.ts)} · {CHANNEL_LABEL[e.channel] ?? e.channel} → {splitDestination(e.destination).path} · {f.location} ({encodingLabel(f.encoding)})
              </button>
            );
          })}
        </Step>
        <Step icon="scan" title="Detection" desc="Aho-Corasick scan of every payload segment against all variants in one pass">
          <span className="chip">{matchedEnc.size} of {entry.encodings.length} variants matched</span>
        </Step>
        <Step icon="shieldCheck" title="Policy enforcement" desc="Outcome the policy engine applied to those requests">
          {actions.size ? Array.from(actions, ([a, n]) => (
            <span key={a} className="row" style={{ gap: 4 }}>
              <ActionBadge action={a} /> <span className="small num faint">×{n}</span>
            </span>
          )) : <span className="small faint">Nothing to enforce yet</span>}
        </Step>
      </div>
      <p className="small faint" style={{ margin: '4px 0 0' }}>
        Requests are linked to this value by page session and data category, which is what the metadata-only ledger records.
      </p>
    </Card>
  );
}

function Step({ icon, title, desc, children }: { icon: IconName; title: string; desc: string; children: ReactNode }) {
  return (
    <div className="flow-step">
      <div className="flow-icon">
        <Icon name={icon} />
      </div>
      <div style={{ minWidth: 0 }}>
        <div className="flow-title">{title}</div>
        <div className="flow-desc">{desc}</div>
        <div className="flow-content">{children}</div>
      </div>
    </div>
  );
}
