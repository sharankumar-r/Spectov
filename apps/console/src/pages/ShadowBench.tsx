import { useEffect, useMemo, useRef, useState } from 'react';
import { useAsync, useConsole } from '../lib/store.js';
import { api, type BenchConfigMetrics, type BenchResults, type RunMode } from '../lib/api.js';
import { Badge, Card, EmptyState, ErrorState, Loading, Notice, PageHead, Segmented } from '../components/ui.js';
import { Icon } from '../components/icons.js';
import { download } from '../lib/derive.js';
import { fmtBytes, fmtDateTime } from '../lib/format.js';

const CONFIG_LABEL: Record<string, string> = {
  'no-protection': 'No protection',
  'domain-blocklist': 'Domain blocklist',
  'raw-regex': 'Regex filter',
  shadowgate: 'ShadowGate',
};
const MODE_LABEL: Record<RunMode, string> = {
  smoke: 'Smoke benchmark (10 cases)',
  full: 'Full benchmark',
  detector: 'Detector evaluation',
};

/** Start / cancel a whitelisted run and stream its log. Shared by ShadowBench and Detection. */
export function RunPanel({ mode, compact, onDone }: { mode: RunMode; compact?: boolean; onDone?: () => void }) {
  const { run, connection } = useConsole();
  const [error, setError] = useState<string | null>(null);
  const [showLog, setShowLog] = useState(false);
  const mine = run?.mode === mode;
  const busy = run?.state === 'running';
  const prev = useRef(run?.state);

  useEffect(() => {
    if (prev.current === 'running' && run?.state !== 'running' && mine) onDone?.();
    prev.current = run?.state;
  }, [run?.state, mine, onDone]);

  const start = () => {
    setError(null);
    api.startRun(mode).catch((e: Error) => setError(e.message));
  };
  const cancel = () => api.cancelRun().catch((e: Error) => setError(e.message));

  const status = !mine ? 'Not run this session' : run!.state === 'running' ? 'Running' : run!.state === 'completed' ? 'Completed' : run!.state === 'failed' ? 'Failed' : run!.state === 'cancelled' ? 'Cancelled' : 'Idle';
  const tone = !mine ? 'neutral' : run!.state === 'running' ? 'secondary' : run!.state === 'completed' ? 'success' : run!.state === 'idle' ? 'neutral' : 'danger';

  const button = mine && busy ? (
    <button type="button" className="btn btn-danger" onClick={cancel}>
      <Icon name="stop" /> Cancel
    </button>
  ) : (
    <button type="button" className={`btn ${compact ? '' : 'btn-primary'}`} disabled={busy || connection !== 'live'} onClick={start} title={busy ? `A ${run?.mode} run is in progress` : undefined}>
      <Icon name="play" /> {compact ? 'Run evaluation' : `Run ${MODE_LABEL[mode].toLowerCase()}`}
    </button>
  );

  if (compact) {
    return (
      <span className="row" style={{ gap: 8 }}>
        <Badge tone={tone as 'neutral'} icon={mine && busy ? 'refresh' : undefined}>{status}</Badge>
        {button}
        {error && <span className="small" style={{ color: 'var(--danger)' }}>{error}</span>}
      </span>
    );
  }

  return (
    <div className="stack" style={{ gap: 10 }}>
      <div className="row" style={{ gap: 10 }}>
        {button}
        <Badge tone={tone as 'neutral'}>{status}</Badge>
        {mine && run!.startedAt && (
          <span className="small faint">
            started {fmtDateTime(run!.startedAt)}
            {run!.finishedAt && ` · ${((run!.finishedAt - run!.startedAt) / 1000).toFixed(0)} s`}
            {run!.exitCode !== null && ` · exit ${run!.exitCode}`}
          </span>
        )}
        {mine && run!.log.length > 0 && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowLog((s) => !s)} aria-expanded={showLog}>
            {showLog ? 'Hide log' : 'Show log'}
          </button>
        )}
      </div>
      {error && <Notice tone="danger">{error}</Notice>}
      {mine && run!.state === 'failed' && (
        <Notice tone="danger">The run failed. The log below shows why (for example, Playwright browsers not installed: <code>pnpm exec playwright install chromium</code>).</Notice>
      )}
      {mine && (showLog || busy || run!.state === 'failed') && run!.log.length > 0 && (
        <pre className="tree" tabIndex={0} style={{ maxHeight: 260, overflowY: 'auto' }} aria-live="polite">
          {run!.log.slice(-120).join('\n')}
        </pre>
      )}
    </div>
  );
}

export function ShadowBench() {
  const results = useAsync(() => api.benchResults(), []);
  const history = useAsync(() => api.benchHistory(), []);
  const [mode, setMode] = useState<RunMode>('smoke');
  const reload = () => {
    results.reload();
    history.reload();
  };

  return (
    <>
      <PageHead
        title="ShadowBench"
        sub="Reproducible evaluation in a real browser: the same canary data is pushed through every egress channel and encoding, and the mock collector records what actually leaked."
        actions={
          results.data && (
            <button type="button" className="btn" onClick={() => download(`shadowbench-${results.data!.timestamp}.json`, JSON.stringify(results.data, null, 2))}>
              <Icon name="download" /> Export results JSON
            </button>
          )
        }
      />

      <Card title="Run a benchmark" sub="Runs in Playwright Chromium against the local collector. A full run takes several minutes and resets the collector's records." className="">
        <div className="stack" style={{ gap: 12 }}>
          <Segmented<RunMode>
            label="Benchmark mode"
            value={mode}
            onChange={setMode}
            options={[
              { value: 'smoke', label: 'Smoke · 10 cases, gate check only' },
              { value: 'full', label: 'Full · 46 cases + 120 clean + scenarios A–U, writes results' },
            ]}
          />
          <RunPanel key={mode} mode={mode} onDone={reload} />
        </div>
      </Card>

      <div style={{ marginTop: 16 }}>
        {results.loading ? (
          <Card>
            <Loading rows={6} />
          </Card>
        ) : results.error ? (
          <Card>
            <ErrorState message={results.error} onRetry={results.reload} />
          </Card>
        ) : !results.data ? (
          <Card>
            <EmptyState icon="flask" title="No benchmark results yet">Run the full benchmark to produce results.</EmptyState>
          </Card>
        ) : (
          <Results data={results.data} />
        )}
      </div>

      <div style={{ marginTop: 16 }}>
        <Card title="Benchmark history" sub="Every full run is archived with its run date and code version" flush>
          {history.loading ? (
            <Loading />
          ) : history.error ? (
            <ErrorState message={history.error} onRetry={history.reload} />
          ) : (
            <HistoryTable runs={history.data ?? []} current={results.data} />
          )}
        </Card>
      </div>
    </>
  );
}

const pctCell = (v: number) => `${(v * 100).toFixed(1)}%`;

function Results({ data }: { data: BenchResults }) {
  const sg = data.configs.find((c) => c.configName === 'shadowgate');
  const noProt = data.configs.find((c) => c.configName === 'no-protection');
  const channels = Object.keys(sg?.byChannel ?? {});
  const encodings = Object.keys(sg?.byEncoding ?? {});
  const passed = data.scenarios.filter((s) => s.passed).length;

  return (
    <div className="stack">
      <div className="row small faint">
        <Badge tone="success" icon="check">Completed</Badge>
        <span>
          {data.fixtureVersion} · run {fmtDateTime(data.timestamp)} · code {data.codeVersion ?? 'not recorded (run predates versioning)'} · {data.environment.browser} · Node {data.environment.node}
        </span>
      </div>

      {sg && (
        <div className="kpis">
          <Stat label="Recall (leaks prevented)" value={sg.recall.percentage} foot={`${sg.recall.numerator} / ${sg.recall.denominator} canaries`} />
          <Stat label="Precision" value={sg.precision.percentage} foot={`${sg.precision.numerator} / ${sg.precision.denominator}`} />
          <Stat label="False-positive rate" value={sg.falsePositiveRate.percentage} foot={`${sg.falsePositiveRate.numerator} / ${sg.falsePositiveRate.denominator} clean payloads`} />
          <Stat label="Latency p50 / p95" value={`${sg.latencyMs.p50} / ${sg.latencyMs.p95} ms`} foot={`${sg.latencyMs.samples} samples${noProt ? ` · baseline ${noProt.latencyMs.p50} / ${noProt.latencyMs.p95}` : ''}`} />
          <Stat label="Analytics preserved" value={sg.analyticsPreserved.percentage} foot="clean events delivered intact" />
          <Stat
            label="SDK bundle"
            value={data.bundleInfo ? fmtBytes(data.bundleInfo.iifeGzipBytes) : '—'}
            foot={data.bundleInfo ? `gzipped · ${fmtBytes(data.bundleInfo.iifeBytes)} raw` : 'build not measured'}
          />
        </div>
      )}

      <Card title="Baseline comparison" sub="Same 46 sensitive cases and 120 clean payloads for every configuration" flush>
        <div className="table-wrap" tabIndex={0}>
          <table className="table">
            <thead>
              <tr>
                <th>Configuration</th>
                <th>Recall</th>
                <th className="num">Leakage</th>
                <th className="num">Precision</th>
                <th className="num">F1</th>
                <th className="num">False positives</th>
                <th className="num">Analytics kept</th>
                <th className="num">Latency p50 / p95</th>
              </tr>
            </thead>
            <tbody>
              {data.configs.map((c) => (
                <tr key={c.configName} style={c.configName === 'shadowgate' ? { background: 'var(--primary-soft)' } : undefined}>
                  <td>
                    <b>{CONFIG_LABEL[c.configName] ?? c.configName}</b>
                  </td>
                  <td style={{ minWidth: 180 }}>
                    <RecallBar c={c} />
                  </td>
                  <td className="num">{c.leakageRate.numerator} / {c.leakageRate.denominator}</td>
                  <td className="num">{c.precision.percentage}</td>
                  <td className="num">{c.f1.percentage}</td>
                  <td className="num">{c.falsePositiveRate.numerator} / {c.falsePositiveRate.denominator}</td>
                  <td className="num">{c.analyticsPreserved.percentage}</td>
                  <td className="num">
                    {c.latencyMs.p50} / {c.latencyMs.p95} ms
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <div className="grid cols-2">
        <Breakdown title="Recall by channel" keys={channels} configs={data.configs} pick={(c, k) => c.byChannel[k]} />
        <Breakdown title="Recall by encoding" keys={encodings} configs={data.configs} pick={(c, k) => c.byEncoding[k]} />
      </div>

      <Card title="Named scenarios" sub={`${passed} / ${data.scenarios.length} passed · limitations are expected outcomes, not failures`} actions={<a className="btn btn-sm" href="#/scenarios">All scenarios <Icon name="arrowRight" /></a>}>
        <div className="row" style={{ gap: 6 }}>
          {data.scenarios.map((s) => (
            <span key={s.id} title={`${s.name}: ${s.observedDetail}`}>
              <Badge tone={!s.passed ? 'danger' : s.isLimitation ? 'warning' : 'success'} icon={!s.passed ? 'x' : s.isLimitation ? 'alert' : 'check'}>
                {s.id}
              </Badge>
            </span>
          ))}
        </div>
      </Card>

      <Notice>
        Every number above is read from <code>bench/results/results.json</code>, written by the last full <code>pnpm bench</code>. Payload overhead
        per request (bytes before and after enforcement) is measured live in the ledger rather than in the benchmark.
      </Notice>
    </div>
  );
}

function Stat({ label, value, foot }: { label: string; value: string; foot: string }) {
  return (
    <div className="card kpi">
      <div className="kpi-label">{label}</div>
      <div className="kpi-value" style={{ fontSize: 22 }}>{value}</div>
      <div className="kpi-foot">{foot}</div>
    </div>
  );
}

function RecallBar({ c }: { c: BenchConfigMetrics }) {
  const color = c.configName === 'shadowgate' ? 'var(--primary)' : 'var(--text-3)';
  return (
    <div className="row" style={{ gap: 8, flexWrap: 'nowrap' }}>
      <div className="meter" style={{ flex: 1 }}>
        <i style={{ width: `${c.recall.value * 100}%`, background: color }} />
      </div>
      <span className="num small" style={{ width: 92 }}>
        {c.recall.percentage} <span className="faint">({c.recall.numerator}/{c.recall.denominator})</span>
      </span>
    </div>
  );
}

function Breakdown({
  title,
  keys,
  configs,
  pick,
}: {
  title: string;
  keys: string[];
  configs: BenchConfigMetrics[];
  pick: (c: BenchConfigMetrics, key: string) => { numerator: number; denominator: number; value: number } | undefined;
}) {
  return (
    <Card title={title} sub="Share of in-scope canaries prevented from reaching the collector" flush>
      <div className="table-wrap" tabIndex={0}>
        <table className="table">
          <thead>
            <tr>
              <th />
              {configs.map((c) => (
                <th key={c.configName} className="num">
                  {CONFIG_LABEL[c.configName] ?? c.configName}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {keys.map((k) => (
              <tr key={k}>
                <td className="mono small">{k}</td>
                {configs.map((c) => {
                  const f = pick(c, k);
                  return (
                    <td key={c.configName} className="num" title={f ? `${f.numerator} / ${f.denominator}` : ''}>
                      {f ? (
                        <span style={{ color: f.value === 1 ? 'var(--success)' : f.value === 0 ? 'var(--text-3)' : 'var(--warning)' }}>
                          {pctCell(f.value)}
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function HistoryTable({ runs, current }: { runs: BenchResults[]; current: BenchResults | null }) {
  const rows = useMemo(() => {
    const list = [...runs];
    if (current && !list.some((r) => r.timestamp === current.timestamp)) list.unshift(current);
    return list;
  }, [runs, current]);
  if (!rows.length) return <EmptyState icon="list" title="No history yet" />;
  return (
    <div className="table-wrap" tabIndex={0}>
      <table className="table">
        <thead>
          <tr>
            <th>Run date</th>
            <th>Code version</th>
            <th>Fixture</th>
            <th className="num">ShadowGate recall</th>
            <th className="num">False positives</th>
            <th className="num">p95 latency</th>
            <th className="num">Scenarios</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const sg = r.configs.find((c) => c.configName === 'shadowgate');
            return (
              <tr key={r.timestamp}>
                <td>{fmtDateTime(r.timestamp)}</td>
                <td className="mono small">{r.codeVersion ?? <span className="faint">not recorded</span>}</td>
                <td className="small">{r.fixtureVersion}</td>
                <td className="num">{sg?.recall.percentage ?? '—'}</td>
                <td className="num">{sg ? `${sg.falsePositiveRate.numerator}/${sg.falsePositiveRate.denominator}` : '—'}</td>
                <td className="num">{sg ? `${sg.latencyMs.p95} ms` : '—'}</td>
                <td className="num">
                  {r.scenarios.filter((s) => s.passed).length}/{r.scenarios.length}
                </td>
                <td style={{ textAlign: 'right' }}>
                  <button type="button" className="btn btn-sm" onClick={() => download(`shadowbench-${r.timestamp}.json`, JSON.stringify(r, null, 2))}>
                    <Icon name="download" /> JSON
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
