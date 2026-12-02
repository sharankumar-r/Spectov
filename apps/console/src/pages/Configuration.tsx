import type { ShadowGateConfig } from '@shadowgate/sdk';
import { useConfigDraft } from '../lib/configDraft.js';
import { Badge, Card, CodeBlock, EmptyState, Notice, PageHead } from '../components/ui.js';
import { Icon } from '../components/icons.js';
import { fmtAgo } from '../lib/format.js';
import { useConsole } from '../lib/store.js';

type Draft = ReturnType<typeof useConfigDraft>;

/** Publish / discard / revert controls plus per-page apply status, shared by Policies and Configuration. */
export function PublishBar({ d }: { d: Draft }) {
  const { now } = useConsole();
  return (
    <div className="card" style={{ padding: 12, marginBottom: 16 }}>
      <div className="row" style={{ gap: 10 }}>
        <Badge tone={d.source === 'override' ? 'primary' : 'neutral'} icon={d.source === 'override' ? 'radio' : 'shield'}>
          {d.source === 'override' ? `Console override v${d.override?.version}` : 'Built-in app configuration'}
        </Badge>
        {d.dirty ? <Badge tone="warning" icon="alert">Unpublished changes</Badge> : <span className="small faint">No unpublished changes</span>}
        <span className="spacer" />
        {d.source === 'override' && (
          <button type="button" className="btn" disabled={d.busy} onClick={d.revertToAppDefault}>
            <Icon name="refresh" /> Revert to app default
          </button>
        )}
        <button type="button" className="btn" disabled={!d.dirty || d.busy} onClick={d.discard}>
          Discard
        </button>
        <button type="button" className="btn btn-primary" disabled={!d.dirty || !d.validation.ok || d.busy} onClick={d.publish}>
          <Icon name="radio" /> Publish to protected pages
        </button>
      </div>
      {!d.validation.ok && d.draft && (
        <div style={{ marginTop: 10 }}>
          <Notice tone="danger">
            <b>Not valid (SDK schema):</b> {d.validation.errors.join(' · ')}
          </Notice>
        </div>
      )}
      {d.message && (
        <div style={{ marginTop: 10 }}>
          <Notice tone={d.message.tone}>{d.message.text}</Notice>
        </div>
      )}
      {d.applied.length > 0 && (
        <div className="row small" style={{ marginTop: 10, gap: 12 }}>
          {d.applied.map(({ sensor, state }) => (
            <span key={sensor.sensorId} className="row" style={{ gap: 6 }} title={sensor.configError ?? undefined}>
              <span className={`dot ${!sensor.online ? 'dot-off' : state === 'error' ? 'dot-bad' : state === 'pending' ? 'dot-warn' : 'dot-live'}`} />
              <span className="mono faint">{sensor.sensorId}</span>
              <span className="muted">
                {!sensor.online
                  ? `offline (${fmtAgo(sensor.lastSeen, now)})`
                  : state === 'applied'
                    ? 'running the override'
                    : state === 'pending'
                      ? 'applying…'
                      : state === 'error'
                        ? `rejected: ${sensor.configError}`
                        : 'running built-in config'}
              </span>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

export function Configuration() {
  const d = useConfigDraft();
  if (!d.draft) {
    return (
      <>
        <PageHead title="Configuration" sub="Runtime settings for the ShadowGate SDK on protected pages." />
        <Card>
          <EmptyState icon="sliders" title="No active configuration yet">
            Open the CareNow demo so the protected page can report its configuration.
          </EmptyState>
        </Card>
      </>
    );
  }
  const c = d.draft;
  const set = (patch: Partial<ShadowGateConfig>) => d.update((x) => ({ ...x, ...patch }));

  return (
    <>
      <PageHead title="Configuration" sub="Runtime settings for the ShadowGate SDK. Changes are validated with the SDK's own schema and applied live to connected pages." />
      <PublishBar d={d} />

      <div className="grid cols-2">
        <Card title="Enforcement">
          <div className="stack" style={{ gap: 14 }}>
            <label className="field">
              <span>Mode</span>
              <select className="select" value={c.mode} onChange={(e) => set({ mode: e.target.value as ShadowGateConfig['mode'] })}>
                <option value="enforce">Enforce: apply policy actions</option>
                <option value="monitor">Monitor: observe and log, never modify</option>
              </select>
            </label>
            <label className="field">
              <span>When inspection itself fails</span>
              <select className="select" value={c.onError} onChange={(e) => set({ onError: e.target.value as ShadowGateConfig['onError'] })}>
                <option value="fail-closed">Fail closed: block the request</option>
                <option value="fail-open">Fail open: send unchanged and warn</option>
              </select>
            </label>
            <label className="field">
              <span>Blocked request response</span>
              <select className="select" value={c.blockResponse ?? '204'} onChange={(e) => set({ blockResponse: e.target.value as '204' | 'reject' })}>
                <option value="204">Resolve with an empty 204 (calling scripts keep working)</option>
                <option value="reject">Reject (calling scripts see a network error)</option>
              </select>
            </label>
            <label className="row" style={{ gap: 8 }}>
              <input type="checkbox" checked={c.panel ?? false} onChange={(e) => set({ panel: e.target.checked })} />
              Show the in-page egress panel
            </label>
          </div>
        </Card>

        <Card title="Value-taint engine">
          <div className="stack" style={{ gap: 14 }}>
            <label className="row" style={{ gap: 8 }}>
              <input
                type="checkbox"
                checked={c.transforms?.hashes ?? true}
                onChange={(e) => set({ transforms: { ...(c.transforms ?? {}), hashes: e.target.checked } })}
              />
              Generate unsalted hash variants (SHA-256, SHA-1) to catch ad-pixel advanced matching
            </label>
            <label className="field">
              <span>Fingerprint lifetime (minutes)</span>
              <input
                className="input"
                type="number"
                min={1}
                value={Math.round((c.fingerprintTtlMs ?? 30 * 60_000) / 60_000)}
                onChange={(e) => set({ fingerprintTtlMs: Math.max(1, Number(e.target.value)) * 60_000 })}
              />
            </label>
            <label className="field">
              <span>Maximum tracked values</span>
              <input className="input" type="number" min={1} value={c.maxFingerprints ?? 1000} onChange={(e) => set({ maxFingerprints: Math.max(1, Math.round(Number(e.target.value))) })} />
            </label>
            <label className="field">
              <span>Maximum payload size scanned (bytes)</span>
              <input className="input" type="number" min={1024} step={1024} value={c.maxPayloadBytes ?? 65536} onChange={(e) => set({ maxPayloadBytes: Math.max(1, Math.round(Number(e.target.value))) })} />
            </label>
          </div>
        </Card>

        <Card title="Optional NER detection" sub="Status, not a setting">
          <div className="stack" style={{ gap: 12 }}>
            <dl className="kv">
              <dt>In the enforcement path</dt>
              <dd>
                <Badge tone="warning" icon="alert">Not wired</Badge>
              </dd>
              <dt>Config field</dt>
              <dd>
                <code>ner</code> is accepted by the schema ({c.ner?.enabled ? 'enabled' : 'not enabled'} here) but <code>ShadowGate.init()</code> does not read it
              </dd>
              <dt>Available API</dt>
              <dd>
                <code>NerClient</code>: a lazy Web Worker with a 300 ms timeout and fail-open/closed handling, using a regex and dictionary
                matcher (names, clinical terms). No ML model ships with the repo.
              </dd>
            </dl>
            <p className="small faint" style={{ margin: 0 }}>
              There is deliberately no toggle here: switching it would not change enforcement.
            </p>
          </div>
        </Card>

        <Card title="First-party origins" sub="Not editable here: they identify the protected site itself">
          <div className="row">
            {c.firstPartyOrigins.map((o) => (
              <span key={o} className="chip">
                {o}
              </span>
            ))}
          </div>
          <p className="small faint" style={{ marginBottom: 0 }}>
            Requests to these origins that match only the catch-all rule are allowed.
          </p>
        </Card>
      </div>

      <div style={{ marginTop: 16 }}>
        <Card title="Effective configuration (JSON)" sub="Exactly what will be passed to ShadowGate.init()">
          <CodeBlock code={JSON.stringify(c, null, 2)} />
        </Card>
      </div>
    </>
  );
}
