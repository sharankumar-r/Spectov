import { useMemo, useState } from 'react';
import { PolicyEngine, type Action, type Channel, type Finding, type PolicyRule, type SensitiveType, type ShadowGateConfig } from '@shadowgate/sdk';
import { useConsole } from '../lib/store.js';
import { useConfigDraft } from '../lib/configDraft.js';
import { ActionBadge, Badge, Card, EmptyState, Notice, PageHead } from '../components/ui.js';
import { Icon } from '../components/icons.js';
import { ALL_ACTIONS, ACTION_LABEL, CHANNEL_LABEL, TYPE_LABEL, summariseDestinations } from '../lib/derive.js';
import { PublishBar } from './Configuration.js';

const FALLBACKS = new Set(['*', 'default', 'https://*/*', 'http*://*/*']);
const TYPES = Object.keys(TYPE_LABEL) as SensitiveType[];

interface Sample {
  id: number;
  destination: string;
  channel: Channel;
  inspectable: 'yes' | 'partial' | 'no';
  types: SensitiveType[];
  confidence: number;
}

export function Policies() {
  const d = useConfigDraft();
  const { events } = useConsole();
  const rules = d.draft?.policies ?? [];

  const setRule = (i: number, patch: Partial<PolicyRule>) =>
    d.update((c) => {
      c.policies[i] = { ...c.policies[i]!, ...patch };
      return c;
    });
  const move = (i: number, dir: -1 | 1) =>
    d.update((c) => {
      const [r] = c.policies.splice(i, 1);
      c.policies.splice(i + dir, 0, r!);
      return c;
    });
  const remove = (i: number) =>
    d.update((c) => {
      c.policies.splice(i, 1);
      return c;
    });
  const add = () =>
    d.update((c) => {
      const fallbackAt = c.policies.findIndex((p) => FALLBACKS.has(p.match));
      c.policies.splice(fallbackAt === -1 ? c.policies.length : fallbackAt, 0, { match: 'http://127.0.0.1:4400/new-vendor/*', defaultAction: 'redact' });
      return c;
    });

  const fallbackIndex = rules.findIndex((p) => FALLBACKS.has(p.match));
  const shadowed = fallbackIndex !== -1 && fallbackIndex < rules.length - 1;

  if (!d.draft) {
    return (
      <>
        <PageHead title="Policy Centre" sub="Declarative egress policies, evaluated in order: the first matching rule wins." />
        <Card>
          <EmptyState icon="shieldCheck" title="No active configuration yet">
            Open the CareNow demo so the protected page can report its configuration. You can then edit and publish policies here.
          </EmptyState>
        </Card>
      </>
    );
  }

  return (
    <>
      <PageHead
        title="Policy Centre"
        sub="Declarative egress policies, evaluated top to bottom: the first rule whose pattern matches the destination wins. A catch-all rule is required."
      />
      <PublishBar d={d} />

      {shadowed && (
        <div style={{ marginBottom: 16 }}>
          <Notice tone="warning">
            The catch-all rule (#{fallbackIndex + 1}) sits above other rules, so the rules below it will never match. Move it to the bottom.
          </Notice>
        </div>
      )}

      <div className="grid cols-main-side" style={{ gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 0.9fr)' }}>
        <div className="stack">
          <Card
            title="Evaluation order"
            sub={`${rules.length} rules · patterns match destination URLs (host, port and path; * is a wildcard)`}
            actions={
              <button type="button" className="btn btn-sm" onClick={add}>
                <Icon name="plus" /> Add rule
              </button>
            }
            flush
          >
            {rules.map((rule, i) => (
              <RuleEditor
                key={i}
                index={i}
                rule={rule}
                isFallback={FALLBACKS.has(rule.match)}
                canUp={i > 0}
                canDown={i < rules.length - 1}
                onChange={(p) => setRule(i, p)}
                onMove={(dir) => move(i, dir)}
                onRemove={() => remove(i)}
              />
            ))}
          </Card>

          <Card title="Detection thresholds" sub="Apply to every rule">
            <div className="grid cols-2">
              <label className="field">
                <span>Minimum confidence to enforce: {(d.draft.minConfidence ?? 0.7).toFixed(2)}</span>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={d.draft.minConfidence ?? 0.7}
                  onChange={(e) => d.update((c) => ({ ...c, minConfidence: Number(e.target.value) }))}
                />
              </label>
              <label className="field">
                <span>Below the threshold</span>
                <select
                  className="select"
                  value={d.draft.lowConfidenceAction ?? 'log_only'}
                  onChange={(e) => d.update((c) => ({ ...c, lowConfidenceAction: e.target.value as 'log_only' | 'allow' | 'redact' }))}
                >
                  <option value="log_only">Log only</option>
                  <option value="allow">Allow</option>
                  <option value="redact">Redact anyway</option>
                </select>
              </label>
            </div>
          </Card>
        </div>

        <PolicyPreview rules={rules} events={events} draft={d.draft} valid={d.validation.ok} />
      </div>
    </>
  );
}

function RuleEditor({
  index,
  rule,
  isFallback,
  canUp,
  canDown,
  onChange,
  onMove,
  onRemove,
}: {
  index: number;
  rule: PolicyRule;
  isFallback: boolean;
  canUp: boolean;
  canDown: boolean;
  onChange: (p: Partial<PolicyRule>) => void;
  onMove: (dir: -1 | 1) => void;
  onRemove: () => void;
}) {
  const overrides = Object.entries(rule.perType ?? {}) as Array<[SensitiveType, Action]>;
  const setOverrides = (list: Array<[SensitiveType, Action]>) =>
    onChange({ perType: list.length ? (Object.fromEntries(list) as PolicyRule['perType']) : undefined });

  return (
    <div style={{ padding: 14, borderBottom: '1px solid var(--border)', background: isFallback ? 'var(--surface-2)' : undefined }}>
      <div className="row" style={{ gap: 8, alignItems: 'flex-end' }}>
        <span className="badge" style={{ height: 32, minWidth: 32, justifyContent: 'center' }} aria-label={`Rule ${index + 1}`}>
          {index + 1}
        </span>
        <label className="field" style={{ flex: '1 1 260px' }}>
          <span>Destination pattern {isFallback && <Badge tone="secondary">catch-all</Badge>}</span>
          <input className="input mono" value={rule.match} onChange={(e) => onChange({ match: e.target.value })} spellCheck={false} />
        </label>
        <label className="field">
          <span>Default action</span>
          <select className="select" value={rule.defaultAction} onChange={(e) => onChange({ defaultAction: e.target.value as Action })}>
            {ALL_ACTIONS.map((a) => (
              <option key={a} value={a}>
                {ACTION_LABEL[a]}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Uninspectable payload</span>
          <select
            className="select"
            value={rule.onUninspectable ?? ''}
            onChange={(e) => onChange({ onUninspectable: (e.target.value || undefined) as PolicyRule['onUninspectable'] })}
          >
            <option value="">Default (block)</option>
            <option value="allow">Allow</option>
            <option value="block">Block</option>
            <option value="log_only">Log only</option>
          </select>
        </label>
        <label className="field">
          <span>On error</span>
          <select className="select" value={rule.onError ?? ''} onChange={(e) => onChange({ onError: (e.target.value || undefined) as PolicyRule['onError'] })}>
            <option value="">Inherit</option>
            <option value="fail-closed">Fail closed</option>
            <option value="fail-open">Fail open</option>
          </select>
        </label>
        <div className="row" style={{ gap: 2 }}>
          <button type="button" className="btn btn-ghost icon-btn" disabled={!canUp} onClick={() => onMove(-1)} aria-label={`Move rule ${index + 1} up`}>
            <Icon name="arrowUp" />
          </button>
          <button type="button" className="btn btn-ghost icon-btn" disabled={!canDown} onClick={() => onMove(1)} aria-label={`Move rule ${index + 1} down`}>
            <Icon name="arrowDown" />
          </button>
          <button type="button" className="btn btn-ghost icon-btn btn-danger" onClick={onRemove} aria-label={`Delete rule ${index + 1}`}>
            <Icon name="trash" />
          </button>
        </div>
      </div>
      <div className="row" style={{ marginTop: 10, paddingLeft: 40, gap: 6 }}>
        <span className="small faint">Per-category overrides:</span>
        {overrides.map(([type, action], oi) => (
          <span key={type} className="row" style={{ gap: 4, border: '1px solid var(--border-strong)', borderRadius: 5, padding: '2px 4px 2px 8px' }}>
            <span className="small">{TYPE_LABEL[type]}</span>
            <select
              className="select"
              style={{ height: 24, fontSize: 12 }}
              aria-label={`Action for ${TYPE_LABEL[type]}`}
              value={action}
              onChange={(e) => setOverrides(overrides.map((o, j) => (j === oi ? [type, e.target.value as Action] : o)))}
            >
              {ALL_ACTIONS.map((a) => (
                <option key={a} value={a}>
                  {ACTION_LABEL[a]}
                </option>
              ))}
            </select>
            <button type="button" className="btn btn-ghost btn-sm" aria-label={`Remove ${TYPE_LABEL[type]} override`} onClick={() => setOverrides(overrides.filter((_, j) => j !== oi))}>
              <Icon name="x" />
            </button>
          </span>
        ))}
        <select
          className="select"
          style={{ height: 26, fontSize: 12 }}
          value=""
          aria-label="Add per-category override"
          onChange={(e) => e.target.value && setOverrides([...overrides, [e.target.value as SensitiveType, 'redact']])}
        >
          <option value="">+ category…</option>
          {TYPES.filter((t) => !overrides.some(([o]) => o === t)).map((t) => (
            <option key={t} value={t}>
              {TYPE_LABEL[t]}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}

let sampleSeq = 0;

function PolicyPreview({
  rules,
  events,
  draft,
  valid,
}: {
  rules: PolicyRule[];
  events: ReturnType<typeof useConsole>['events'];
  draft: ShadowGateConfig;
  valid: boolean;
}) {
  const observed = useMemo(() => summariseDestinations(events).slice(0, 4), [events]);
  const [samples, setSamples] = useState<Sample[]>(() => {
    const base: Sample[] = observed.map((o) => ({
      id: ++sampleSeq,
      destination: o.destination,
      channel: (o.channels[0] ?? 'fetch') as Channel,
      inspectable: 'yes',
      types: (o.types.length ? o.types : ['EMAIL']) as SensitiveType[],
      confidence: 1,
    }));
    const extra: Sample[] = [
      { id: ++sampleSeq, destination: 'http://127.0.0.1:4400/analytics/collect', channel: 'beacon', inspectable: 'yes', types: ['EMAIL', 'HEALTH'], confidence: 1 },
      { id: ++sampleSeq, destination: 'https://unknown-tracker.example/collect', channel: 'image', inspectable: 'yes', types: ['PHONE_IN'], confidence: 0.9 },
      { id: ++sampleSeq, destination: 'http://127.0.0.1:4400/replay', channel: 'websocket', inspectable: 'no', types: [], confidence: 1 },
    ];
    return [...base, ...extra].slice(0, 6);
  });

  const engine = useMemo(() => {
    if (!valid) return null;
    try {
      return new PolicyEngine(draft);
    } catch {
      return null;
    }
  }, [draft, valid]);

  const patch = (id: number, p: Partial<Sample>) => setSamples((s) => s.map((x) => (x.id === id ? { ...x, ...p } : x)));

  return (
    <Card
      title="Live policy preview"
      sub="Sample requests evaluated by the SDK's PolicyEngine against the draft above"
      actions={
        <button
          type="button"
          className="btn btn-sm"
          onClick={() => setSamples((s) => [...s, { id: ++sampleSeq, destination: 'https://example.com/collect', channel: 'fetch', inspectable: 'yes', types: ['EMAIL'], confidence: 1 }])}
        >
          <Icon name="plus" /> Sample
        </button>
      }
    >
      {!engine ? (
        <Notice tone="warning">Fix the validation errors to see the preview.</Notice>
      ) : (
        <div className="stack" style={{ gap: 12 }}>
          {samples.map((s) => {
            const findings: Finding[] = s.types.map((type) => ({ type, via: 'recogniser', encoding: 'raw', location: 'body.field', confidence: s.confidence }));
            const result = engine.evaluateRequest({ destination: s.destination, channel: s.channel, inspectable: s.inspectable, findings });
            const ruleIndex = rules.findIndex((r) => r.match === result.matchedPattern);
            return (
              <div key={s.id} className="card" style={{ padding: 12, background: 'var(--surface-2)' }}>
                <div className="row" style={{ gap: 6 }}>
                  <input className="input mono" style={{ flex: '1 1 220px' }} aria-label="Sample destination" value={s.destination} onChange={(e) => patch(s.id, { destination: e.target.value })} />
                  <select className="select" aria-label="Sample channel" value={s.channel} onChange={(e) => patch(s.id, { channel: e.target.value as Channel })}>
                    {Object.entries(CHANNEL_LABEL).map(([v, l]) => (
                      <option key={v} value={v}>
                        {l}
                      </option>
                    ))}
                  </select>
                  <button type="button" className="btn btn-ghost icon-btn" aria-label="Remove sample" onClick={() => setSamples((x) => x.filter((y) => y.id !== s.id))}>
                    <Icon name="x" />
                  </button>
                </div>
                <div className="row" style={{ gap: 6, marginTop: 8 }}>
                  <select className="select" style={{ height: 26, fontSize: 12 }} aria-label="Payload inspectability" value={s.inspectable} onChange={(e) => patch(s.id, { inspectable: e.target.value as Sample['inspectable'] })}>
                    <option value="yes">Inspectable</option>
                    <option value="partial">Partially inspectable</option>
                    <option value="no">Uninspectable (binary)</option>
                  </select>
                  {s.types.map((t) => (
                    <button key={t} type="button" className="chip" style={{ cursor: 'pointer', background: 'none' }} onClick={() => patch(s.id, { types: s.types.filter((x) => x !== t) })} aria-label={`Remove ${TYPE_LABEL[t]}`}>
                      {TYPE_LABEL[t]} ×
                    </button>
                  ))}
                  <select className="select" style={{ height: 26, fontSize: 12 }} value="" aria-label="Add detected category" onChange={(e) => e.target.value && patch(s.id, { types: [...s.types, e.target.value as SensitiveType] })}>
                    <option value="">+ detected…</option>
                    {TYPES.filter((t) => !s.types.includes(t)).map((t) => (
                      <option key={t} value={t}>
                        {TYPE_LABEL[t]}
                      </option>
                    ))}
                  </select>
                  <label className="row small faint" style={{ gap: 4 }}>
                    conf.
                    <input type="range" min={0} max={1} step={0.05} value={s.confidence} onChange={(e) => patch(s.id, { confidence: Number(e.target.value) })} aria-label="Detection confidence" />
                    <span className="num">{s.confidence.toFixed(2)}</span>
                  </label>
                </div>
                <div className="row" style={{ marginTop: 10, gap: 8 }}>
                  <Icon name="arrowRight" />
                  <ActionBadge action={result.overallAction} />
                  <span className="small muted">
                    {ruleIndex >= 0 ? `Rule #${ruleIndex + 1}` : result.isFirstParty ? 'First-party' : 'Rule'} · {result.reason}
                  </span>
                </div>
              </div>
            );
          })}
          <p className="small faint" style={{ margin: 0 }}>
            Rules match on destination; the channel is shown because it changes how the action is applied (e.g. a blocked image pixel never loads).
          </p>
        </div>
      )}
    </Card>
  );
}
