import { useMemo, useState } from 'react';
import { PolicyEngine, parseOutgoingPayload, runDetectorPipeline, type CustomRecogniser, type SensitiveType } from '@shadowgate/sdk';
import { useConsole, useEffectiveConfig, useAsync } from '../lib/store.js';
import { api } from '../lib/api.js';
import { ActionBadge, Badge, Card, EmptyState, ErrorState, Loading, Notice, PageHead } from '../components/ui.js';
import { Icon } from '../components/icons.js';
import { TYPE_LABEL } from '../lib/derive.js';
import { fmtDateTime } from '../lib/format.js';
import { RunPanel } from './ShadowBench.js';

/** What each deterministic recogniser in packages/shadowgate/src/detect/recognisers.ts checks. */
const CATALOGUE: Array<{ type: SensitiveType; method: string; validation: string; confidence: number }> = [
  { type: 'AADHAAR', method: '12 digits, first digit 2–9, optional separators', validation: 'Verhoeff checksum (dihedral group D5)', confidence: 1 },
  { type: 'PAN', method: 'AAAAA9999A structure', validation: 'Structural', confidence: 0.95 },
  { type: 'GSTIN', method: 'State code + PAN + entity + Z + check char', validation: 'Modulo-36 checksum', confidence: 1 },
  { type: 'CARD', method: '13–19 digits, optional separators', validation: 'Luhn checksum (ISO/IEC 7812)', confidence: 0.95 },
  { type: 'IFSC', method: '4 letters + 0 + 6 alphanumerics', validation: 'Structural', confidence: 0.95 },
  { type: 'UPI', method: 'handle@psp with a provider suffix', validation: 'Disambiguated from email (no TLD)', confidence: 0.95 },
  { type: 'EMAIL', method: 'local@domain.tld (Unicode aware)', validation: 'Structural', confidence: 0.95 },
  { type: 'PHONE_IN', method: '10 digits starting 6–9, optional +91 / 91 / 0', validation: 'Structural', confidence: 0.9 },
  { type: 'DOB', method: 'DD/MM/YYYY or DD Mon YYYY', validation: 'Plausible calendar date', confidence: 0.85 },
];

const SAMPLE = JSON.stringify(
  {
    event: 'lead',
    customer_email: 'test.patient@example.com',
    phone: '+91 98765 43210',
    aadhaar: '2345 6789 0124',
    note: 'Card 4111 1111 1111 1111, PAN ABCDE1234F, pay to clinic@okaxis',
    page: '/consultation/review',
  },
  null,
  2,
);

export function Detection() {
  const { events } = useConsole();
  const { config } = useEffectiveConfig();
  const metrics = useAsync(() => api.detectorMetrics(), []);
  const [text, setText] = useState(SAMPLE);
  const [destination, setDestination] = useState('http://127.0.0.1:4400/analytics/collect');
  const [custom, setCustom] = useState<Array<{ type: SensitiveType; pattern: string }>>([]);

  const stats = useMemo(() => {
    const m = new Map<string, { recogniser: number; taint: number; ner: number }>();
    for (const e of events)
      for (const f of e.findings) {
        const row = m.get(f.type) ?? { recogniser: 0, taint: 0, ner: 0 };
        row[f.via]++;
        m.set(f.type, row);
      }
    return m;
  }, [events]);

  const test = useMemo(() => {
    const customRecognisers: CustomRecogniser[] = [];
    const badPatterns: string[] = [];
    for (const c of custom) {
      if (!c.pattern) continue;
      try {
        customRecognisers.push({ type: c.type, pattern: new RegExp(c.pattern, 'g'), confidence: 0.9, reason: 'Custom regex recogniser' });
      } catch {
        badPatterns.push(c.pattern);
      }
    }
    const parsed = parseOutgoingPayload(text, destination);
    const result = runDetectorPipeline(parsed.segments, {
      minConfidence: config?.minConfidence ?? 0.7,
      lowConfidenceAction: config?.lowConfidenceAction ?? 'log_only',
      customRecognisers,
    });
    let decision = null;
    if (config) {
      try {
        decision = new PolicyEngine(config).evaluateRequest({ destination, channel: 'fetch', inspectable: parsed.inspectable, findings: result.findings });
      } catch {
        decision = null;
      }
    }
    return { parsed, result, decision, badPatterns };
  }, [text, destination, custom, config]);

  return (
    <>
      <PageHead
        title="Detection"
        sub="How ShadowGate recognises sensitive data it never saw typed: deterministic, checksum-validated recognisers that run on every payload segment."
      />

      <div className="grid cols-main-side" style={{ marginBottom: 16 }}>
        <Card title="Deterministic recognisers" sub="Always on · same input, same answer" flush>
          <div className="table-wrap" tabIndex={0}>
            <table className="table">
              <thead>
                <tr>
                  <th>Category</th>
                  <th>Recognition method</th>
                  <th>Validation</th>
                  <th className="num">Confidence</th>
                  <th className="num">Matches (live)</th>
                </tr>
              </thead>
              <tbody>
                {CATALOGUE.map((c) => (
                  <tr key={c.type}>
                    <td>
                      <b>{TYPE_LABEL[c.type]}</b>
                    </td>
                    <td className="small muted">{c.method}</td>
                    <td className="small">
                      {c.validation.includes('checksum') ? <Badge tone="success" icon="check">{c.validation}</Badge> : c.validation}
                    </td>
                    <td className="num">{Math.round(c.confidence * 100)}%</td>
                    <td className="num">{stats.get(c.type)?.recogniser ?? 0}</td>
                  </tr>
                ))}
                <tr>
                  <td>
                    <b>Field-name context</b>
                  </td>
                  <td className="small muted">Keys like customer_email, mobile, aadhaar, dob, address, password</td>
                  <td className="small">Boosts or adds findings by location</td>
                  <td className="num">75–90%</td>
                  <td className="num">—</td>
                </tr>
                <tr>
                  <td>
                    <b>Custom regex</b>
                  </td>
                  <td className="small muted">Pipeline option <code>customRecognisers</code></td>
                  <td className="small">Developer supplied</td>
                  <td className="num">configurable</td>
                  <td className="num">—</td>
                </tr>
              </tbody>
            </table>
          </div>
        </Card>

        <div className="stack">
          <Card title="Taint matching" sub="Exact values the user typed, in any derived form">
            <p className="small muted" style={{ marginTop: 0 }}>
              Not a recogniser: it matches the actual values observed in sensitive fields, including hashed and encoded forms, with confidence 1.0.
            </p>
            <div className="row">
              <Badge tone="primary">{Array.from(stats.values()).reduce((n, s) => n + s.taint, 0)} taint matches</Badge>
              <a className="btn btn-sm" href="#/taint">
                Taint Explorer <Icon name="arrowRight" />
              </a>
            </div>
          </Card>
          <Card title="Optional NER (separate)" sub="Probabilistic, off the main thread">
            <Notice tone="warning">
              <code>NerClient</code> runs a lightweight regex and dictionary worker for names and clinical terms with a 300 ms timeout. It is a
              standalone API: the interception pipeline does not call it, so no live finding comes from NER (live NER matches:{' '}
              {Array.from(stats.values()).reduce((n, s) => n + s.ner, 0)}).
            </Notice>
          </Card>
        </div>
      </div>

      <Card title="Detection tester" sub="Runs the SDK's real parser, detector pipeline and policy engine in this browser. Use synthetic data only." className="" >
        <div className="grid cols-2">
          <div className="stack" style={{ gap: 10 }}>
            <label className="field">
              <span>Destination</span>
              <input className="input mono" value={destination} onChange={(e) => setDestination(e.target.value)} />
            </label>
            <label className="field">
              <span>Outgoing payload (JSON, form-encoded or text)</span>
              <textarea className="textarea" rows={12} value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} />
            </label>
            <div className="stack" style={{ gap: 6 }}>
              <span className="small muted">Custom regex recognisers</span>
              {custom.map((c, i) => (
                <div key={i} className="row" style={{ gap: 6 }}>
                  <select className="select" aria-label="Category" value={c.type} onChange={(e) => setCustom(custom.map((x, j) => (j === i ? { ...x, type: e.target.value as SensitiveType } : x)))}>
                    {Object.entries(TYPE_LABEL).map(([v, l]) => (
                      <option key={v} value={v}>
                        {l}
                      </option>
                    ))}
                  </select>
                  <input className="input mono" style={{ flex: 1 }} aria-label="Regex pattern" placeholder="e.g. MRN-\d{6}" value={c.pattern} onChange={(e) => setCustom(custom.map((x, j) => (j === i ? { ...x, pattern: e.target.value } : x)))} />
                  <button type="button" className="btn btn-ghost icon-btn" aria-label="Remove recogniser" onClick={() => setCustom(custom.filter((_, j) => j !== i))}>
                    <Icon name="x" />
                  </button>
                </div>
              ))}
              <div>
                <button type="button" className="btn btn-sm" onClick={() => setCustom([...custom, { type: 'HEALTH', pattern: '' }])}>
                  <Icon name="plus" /> Add regex
                </button>
              </div>
              {test.badPatterns.length > 0 && <Notice tone="danger">Invalid regex: {test.badPatterns.join(', ')}</Notice>}
            </div>
          </div>
          <div className="stack" style={{ gap: 10 }}>
            <div className="row small">
              <Badge>{test.parsed.segments.length} segments</Badge>
              <Badge tone={test.parsed.inspectable === 'yes' ? 'success' : 'warning'}>inspectable: {test.parsed.inspectable}</Badge>
              <Badge tone="primary">{test.result.findings.length} findings</Badge>
              {test.decision && (
                <span className="row" style={{ gap: 6 }}>
                  policy → <ActionBadge action={test.decision.overallAction} />
                </span>
              )}
            </div>
            {test.result.findings.length === 0 ? (
              <EmptyState icon="scan" title="No sensitive data detected" />
            ) : (
              <div className="table-wrap card" tabIndex={0}>
                <table className="table">
                  <thead>
                    <tr>
                      <th>Category</th>
                      <th>Method</th>
                      <th>Location</th>
                      <th className="num">Conf.</th>
                      <th>Enforced</th>
                      <th>Applied policy</th>
                    </tr>
                  </thead>
                  <tbody>
                    {test.result.findings.map((f, i) => {
                      const fa = test.decision?.findingActions.find((a) => a.finding === f);
                      return (
                        <tr key={i}>
                          <td>{TYPE_LABEL[f.type] ?? f.type}</td>
                          <td className="small" title={f.reason}>
                            {f.via}
                          </td>
                          <td className="mono small">{f.location}</td>
                          <td className="num">{Math.round(f.confidence * 100)}%</td>
                          <td>{test.result.enforcedFindings.includes(f) ? <Badge tone="success" icon="check">yes</Badge> : <Badge>below threshold</Badge>}</td>
                          <td>{fa ? <ActionBadge action={fa.action} /> : '—'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            {test.decision ? <p className="small faint" style={{ margin: 0 }}>{test.decision.reason}</p> : <Notice tone="warning">No active configuration reported, so the policy column is empty.</Notice>}
          </div>
        </div>
      </Card>

      <div style={{ marginTop: 16 }}>
        <Card title="Detector evaluation" sub="Precision and recall on the labelled synthetic fixture (fixtures/detector.v1.json)" actions={<RunPanel mode="detector" compact onDone={metrics.reload} />}>
          {metrics.loading ? (
            <Loading />
          ) : metrics.error ? (
            <ErrorState message={metrics.error} onRetry={metrics.reload} />
          ) : !metrics.data ? (
            <EmptyState icon="flask" title="Not run yet">Run the detector evaluation to generate metrics.</EmptyState>
          ) : (
            <div className="grid cols-3" style={{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' }}>
              {Object.entries(metrics.data.metrics).map(([k, m]) => (
                <div key={k} className="card kpi">
                  <div className="kpi-label">{k.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase())}</div>
                  <div className="kpi-value">{m.percentage}</div>
                  <div className="kpi-foot">
                    {m.numerator !== undefined ? `${m.numerator} / ${m.denominator} · ` : ''}
                    {m.formula}
                  </div>
                </div>
              ))}
              <p className="small faint" style={{ gridColumn: '1 / -1', margin: 0 }}>
                {metrics.data.totalCases} cases ({metrics.data.fixtureVersion}) · run {fmtDateTime(metrics.data.runTimestamp)} · TP {metrics.data.confusionMatrix.tp.count}, FP{' '}
                {metrics.data.confusionMatrix.fp.count}, TN {metrics.data.confusionMatrix.tn.count}, FN {metrics.data.confusionMatrix.fn.count}
              </p>
            </div>
          )}
        </Card>
      </div>
    </>
  );
}
