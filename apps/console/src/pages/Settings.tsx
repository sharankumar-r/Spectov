import { useState } from 'react';
import { api, collectorBase, setCollectorBase, DEFAULT_COLLECTOR } from '../lib/api.js';
import { useConsole } from '../lib/store.js';
import { Badge, Card, Notice, PageHead } from '../components/ui.js';
import { Icon } from '../components/icons.js';
import { fmtAgo } from '../lib/format.js';

export function Settings() {
  const { connection, events, records, sensors, override, now } = useConsole();
  const [url, setUrl] = useState(collectorBase());
  const [test, setTest] = useState<{ ok: boolean; text: string } | null>(null);
  const [msg, setMsg] = useState<{ tone: 'info' | 'danger'; text: string } | null>(null);

  const testConnection = async () => {
    setTest(null);
    try {
      const res = await fetch(`${url.replace(/\/+$/, '')}/__health`);
      const body = (await res.json()) as { count?: number };
      setTest({ ok: res.ok, text: res.ok ? `Reachable · ${body.count ?? 0} records held` : `HTTP ${res.status}` });
    } catch {
      setTest({ ok: false, text: 'Not reachable from this browser' });
    }
  };

  const save = () => {
    setCollectorBase(url === DEFAULT_COLLECTOR ? null : url);
    window.location.reload();
  };

  const act = async (fn: () => Promise<unknown>, done: string) => {
    setMsg(null);
    try {
      await fn();
      setMsg({ tone: 'info', text: done });
    } catch (err) {
      setMsg({ tone: 'danger', text: (err as Error).message });
    }
  };

  return (
    <>
      <PageHead title="Settings" sub="Connection and data controls for this console. Everything runs locally; there are no accounts." />
      {msg && (
        <div style={{ marginBottom: 16 }}>
          <Notice tone={msg.tone}>{msg.text}</Notice>
        </div>
      )}
      <div className="grid cols-2">
        <Card title="Collector connection" sub="The local control plane the console reads from">
          <div className="stack" style={{ gap: 12 }}>
            <label className="field">
              <span>Collector URL</span>
              <input className="input mono" value={url} onChange={(e) => setUrl(e.target.value)} />
            </label>
            <div className="row">
              <button type="button" className="btn" onClick={testConnection}>
                <Icon name="radio" /> Test connection
              </button>
              <button type="button" className="btn btn-primary" disabled={url === collectorBase()} onClick={save}>
                Save & reconnect
              </button>
              {test && <Badge tone={test.ok ? 'success' : 'danger'} icon={test.ok ? 'check' : 'x'}>{test.text}</Badge>}
            </div>
            <dl className="kv">
              <dt>Stream</dt>
              <dd>{connection}</dd>
              <dt>Ledger events</dt>
              <dd className="num">{events.length}</dd>
              <dt>Collector records</dt>
              <dd className="num">{records.length} (metadata loaded)</dd>
            </dl>
          </div>
        </Card>

        <Card title="Protected pages (sensors)" sub="Pages running ShadowGate report a heartbeat every 2 s">
          {sensors.length === 0 ? (
            <p className="muted small" style={{ margin: 0 }}>No page has connected yet. Open the CareNow demo.</p>
          ) : (
            <div className="stack" style={{ gap: 8 }}>
              {sensors.map((s) => (
                <div key={s.sensorId} className="row" style={{ justifyContent: 'space-between' }}>
                  <span className="row" style={{ gap: 6 }}>
                    <span className={`dot ${s.online ? 'dot-live' : 'dot-off'}`} />
                    <span className="mono small">{s.sensorId}</span>
                  </span>
                  <span className="small muted">
                    {s.status.enabled ? s.status.mode : 'protection off'} · {fmtAgo(s.lastSeen, now)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card title="Session data" sub="Clear local evidence between demo runs">
          <div className="stack" style={{ gap: 10 }}>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <span className="small">Privacy ledger held by the collector ({events.length} events)</span>
              <button type="button" className="btn btn-danger" onClick={() => act(api.resetLedger, 'Ledger cleared.')}>
                <Icon name="trash" /> Clear ledger
              </button>
            </div>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <span className="small">Requests the mock collector received ({records.length})</span>
              <button type="button" className="btn btn-danger" onClick={() => act(api.resetRecords, 'Collector records cleared.')}>
                <Icon name="trash" /> Clear records
              </button>
            </div>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <span className="small">Published policy override {override?.config ? `(v${override.version})` : '(none)'}</span>
              <button type="button" className="btn" disabled={!override?.config} onClick={() => act(api.clearConfig, 'Override removed; pages use their built-in config.')}>
                <Icon name="refresh" /> Remove override
              </button>
            </div>
          </div>
        </Card>

        <Card title="Data handling">
          <ul className="small muted" style={{ margin: 0, paddingLeft: 18 }}>
            <li>The console never receives raw values: pages forward the SDK's metadata-only events, re-whitelisted by the collector.</li>
            <li>Payload views show structure (keys, types, lengths), never values.</li>
            <li>The collector binds to 127.0.0.1 and rejects state changes from non-local browser origins.</li>
            <li>Operator profile: local single-user console; there is no login.</li>
          </ul>
        </Card>
      </div>
    </>
  );
}
