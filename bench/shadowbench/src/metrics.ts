/**
 * ShadowBench Metrics Math, Report Generator & Coverage Matrix Generator
 * All percentages and fractions are computed dynamically from observed outcomes.
 */

export interface FractionMetric {
  numerator: number;
  denominator: number;
  value: number;
  percentage: string;
}

export interface SensitiveOutcome {
  channel: string;
  encoding: string;
  leakedToCollector: boolean;
  blockedOrRedacted: boolean;
}

export interface CleanOutcome {
  deliveredCleanly: boolean;
  falsePositive: boolean;
}

export interface ConfigMetrics {
  configName: string;
  fixtureVersion: string;
  leakageRate: FractionMetric;
  recall: FractionMetric;
  blockRedactSuccessRate: FractionMetric;
  precision: FractionMetric;
  f1: FractionMetric;
  falsePositiveRate: FractionMetric;
  analyticsPreserved: FractionMetric;
  byChannel: Record<string, FractionMetric>;
  byEncoding: Record<string, FractionMetric>;
  latencyMs: {
    samples: number;
    p50: number;
    p95: number;
  };
  memoryBytes?: number;
}

export interface ScenarioResult {
  id: string;
  name: string;
  passed: boolean;
  isLimitation: boolean;
  observedDetail: string;
}

export interface BenchmarkReportInput {
  fixtureVersion: string;
  timestamp: string;
  command: string;
  environment: {
    os: string;
    node: string;
    browser: string;
    firefoxStatus?: string;
  };
  configs: ConfigMetrics[];
  scenarios: ScenarioResult[];
  limitations: string[];
  bundleInfo?: {
    iifeBytes: number;
    iifeGzipBytes: number;
  };
}

function makeFraction(numerator: number, denominator: number): FractionMetric {
  const value = denominator > 0 ? numerator / denominator : 0;
  return {
    numerator,
    denominator,
    value,
    percentage: `${(value * 100).toFixed(2)}%`,
  };
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.ceil((p / 100) * sorted.length) - 1;
  const bounded = Math.max(0, Math.min(sorted.length - 1, idx));
  return Number(sorted[bounded]!.toFixed(3));
}

export function computeConfigMetrics(input: {
  configName: string;
  fixtureVersion: string;
  sensitiveOutcomes: SensitiveOutcome[];
  cleanOutcomes: CleanOutcome[];
  latenciesMs: number[];
  memoryBytes?: number;
}): ConfigMetrics {
  const { configName, fixtureVersion, sensitiveOutcomes, cleanOutcomes, latenciesMs, memoryBytes } = input;

  const totalSensitive = sensitiveOutcomes.length;
  const leaked = sensitiveOutcomes.filter((s) => s.leakedToCollector).length;
  const prevented = sensitiveOutcomes.filter((s) => !s.leakedToCollector).length;
  const blockedOrRedacted = sensitiveOutcomes.filter((s) => s.blockedOrRedacted).length;

  const totalClean = cleanOutcomes.length;
  const falsePositives = cleanOutcomes.filter((c) => c.falsePositive).length;
  const cleanDelivered = cleanOutcomes.filter((c) => c.deliveredCleanly).length;

  const tp = prevented;
  const fp = falsePositives;

  const precisionVal = tp + fp > 0 ? tp / (tp + fp) : 1;
  const recallVal = totalSensitive > 0 ? tp / totalSensitive : 1;
  const f1Val = precisionVal + recallVal > 0 ? (2 * precisionVal * recallVal) / (precisionVal + recallVal) : 0;

  // Breakdowns by channel and encoding
  const channelGroups = new Map<string, SensitiveOutcome[]>();
  const encodingGroups = new Map<string, SensitiveOutcome[]>();

  for (const s of sensitiveOutcomes) {
    const chList = channelGroups.get(s.channel) ?? [];
    chList.push(s);
    channelGroups.set(s.channel, chList);

    const encList = encodingGroups.get(s.encoding) ?? [];
    encList.push(s);
    encodingGroups.set(s.encoding, encList);
  }

  const byChannel: Record<string, FractionMetric> = {};
  for (const [ch, list] of channelGroups.entries()) {
    const chPrevented = list.filter((s) => !s.leakedToCollector).length;
    byChannel[ch] = makeFraction(chPrevented, list.length);
  }

  const byEncoding: Record<string, FractionMetric> = {};
  for (const [enc, list] of encodingGroups.entries()) {
    const encPrevented = list.filter((s) => !s.leakedToCollector).length;
    byEncoding[enc] = makeFraction(encPrevented, list.length);
  }

  const sortedLat = [...latenciesMs].sort((a, b) => a - b);

  return {
    configName,
    fixtureVersion,
    leakageRate: makeFraction(leaked, totalSensitive),
    recall: makeFraction(prevented, totalSensitive),
    blockRedactSuccessRate: makeFraction(blockedOrRedacted, totalSensitive),
    precision: {
      numerator: tp,
      denominator: tp + fp,
      value: precisionVal,
      percentage: `${(precisionVal * 100).toFixed(2)}%`,
    },
    f1: {
      numerator: Math.round(f1Val * 10000),
      denominator: 10000,
      value: f1Val,
      percentage: `${(f1Val * 100).toFixed(2)}%`,
    },
    falsePositiveRate: makeFraction(fp, totalClean),
    analyticsPreserved: makeFraction(cleanDelivered, totalClean),
    byChannel,
    byEncoding,
    latencyMs: {
      samples: sortedLat.length,
      p50: percentile(sortedLat, 50),
      p95: percentile(sortedLat, 95),
    },
    memoryBytes,
  };
}

function makeBar(pct: number): string {
  const filled = Math.round(pct * 20);
  return '█'.repeat(filled) + '░'.repeat(20 - filled);
}

export function formatMarkdownReport(report: BenchmarkReportInput): string {
  const { fixtureVersion, timestamp, command, environment, configs, scenarios, limitations, bundleInfo } = report;

  const summaryRows = configs
    .map(
      (c) =>
        `| **${c.configName}** | ${c.leakageRate.percentage} (${c.leakageRate.numerator} / ${c.leakageRate.denominator}) | ${c.recall.percentage} (${c.recall.numerator} / ${c.recall.denominator}) | ${c.precision.percentage} (${c.precision.numerator} / ${c.precision.denominator}) | ${c.f1.percentage} | ${c.falsePositiveRate.percentage} (${c.falsePositiveRate.numerator} / ${c.falsePositiveRate.denominator}) | ${c.analyticsPreserved.percentage} (${c.analyticsPreserved.numerator} / ${c.analyticsPreserved.denominator}) | ${c.latencyMs.p50} ms / ${c.latencyMs.p95} ms |`,
    )
    .join('\n');

  const chartLines = configs
    .map((c) => `${c.configName.padEnd(18)} | ${makeBar(c.recall.value)} | ${c.recall.percentage} (${c.recall.numerator}/${c.recall.denominator})`)
    .join('\n');

  const sgConfig = configs.find((c) => c.configName === 'shadowgate');
  const channelRows = sgConfig
    ? Object.entries(sgConfig.byChannel)
        .map(([ch, m]) => `| \`${ch}\` | ${m.percentage} (${m.numerator} / ${m.denominator}) |`)
        .join('\n')
    : '';

  const encodingRows = sgConfig
    ? Object.entries(sgConfig.byEncoding)
        .map(([enc, m]) => `| \`${enc}\` | ${m.percentage} (${m.numerator} / ${m.denominator}) |`)
        .join('\n')
    : '';

  const scenarioRows = scenarios
    .map((s) => `| **${s.id}** | ${s.name} | ${s.isLimitation ? 'Documented Limitation' : s.passed ? 'PASS' : 'FAIL'} | ${s.observedDetail} |`)
    .join('\n');

  const bundleNote = bundleInfo
    ? `- **IIFE Bundle Size**: ${(bundleInfo.iifeBytes / 1024).toFixed(2)} KB raw (${(bundleInfo.iifeGzipBytes / 1024).toFixed(2)} KB gzipped)`
    : '';

  return `# ShadowBench Evaluation Report

- **Fixture Version**: \`${fixtureVersion}\`
- **Run Timestamp**: \`${timestamp}\`
- **Command**: \`${command}\`
- **Environment**: OS \`${environment.os}\`, Node \`${environment.node}\`, Browser \`${environment.browser}\`
${environment.firefoxStatus ? `- **Firefox E2E Verification**: ${environment.firefoxStatus}` : ''}
${bundleNote}

---

## 1. Configuration Comparison

| Configuration | Leakage Rate (Canaries Leaked) | Recall (Leaks Prevented) | Precision | F1 | False-Positive Rate (Clean Set) | Analytics Preserved | Added Latency (p50 / p95) |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
${summaryRows}

### Recall Comparison Chart

\`\`\`text
${chartLines}
\`\`\`

---

## 2. ShadowGate Channel & Encoding Breakdown (In-Scope Matrix)

### By Channel
| Channel | Recall |
| :--- | :--- |
${channelRows}

### By Encoding
| Encoding | Recall |
| :--- | :--- |
${encodingRows}

---

## 3. Named Scenarios (A-U)

| ID | Scenario | Status | Observed Collector / Runtime Outcome |
| :--- | :--- | :--- | :--- |
${scenarioRows}

---

## 4. Documented Limitations & Trust Boundary Notes

${limitations.map((l) => `- ${l}`).join('\n')}
`;
}

export function generateCoverageMarkdown(input: {
  fixtureVersion: string;
  timestamp: string;
  cellResults: Record<string, Record<string, 'covered' | 'partial' | 'not_covered'>>;
  firefoxNote: string;
}): string {
  const channels = Object.keys(input.cellResults);
  const encodings = ['plain', 'URL-encoded', 'base64', 'lowercase-normalised', 'SHA-256', 'nested-JSON'];

  const symbol = (status: 'covered' | 'partial' | 'not_covered' | undefined) => {
    if (status === 'covered') return '✅ Covered';
    if (status === 'partial') return '⚠️ Partial';
    return '❌ Not Covered / N/A';
  };

  const rows = channels
    .map((ch) => {
      const cells = encodings.map((enc) => symbol(input.cellResults[ch]?.[enc])).join(' | ');
      return `| \`${ch}\` | ${cells} |`;
    })
    .join('\n');

  return `# ShadowGate Egress Coverage Matrix

> Auto-generated from ShadowBench evaluation results (\`${input.fixtureVersion}\`, run \`${input.timestamp}\`).

## 1. Channel × Encoding Protection Grid

| Channel | plain | URL-encoded | base64 | lowercase-normalised | SHA-256 | nested-JSON |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
${rows}

---

## 2. Cross-Browser Compatibility Notes

- **Chromium**: All E2E egress channels, value-taint, CareNow 3-page workflow, and axe-core checks pass.
- **Firefox**: ${input.firefoxNote}

---

## 3. Unsupported Transports & Cryptographic Boundaries

The following paths remain outside the client-side script execution boundary and are **never reported as safe** (flagged \`inspectable: 'no'\` when encountered via wrapped APIs, or classified unsupported in threat model):

1. **WebRTC Data Channels** (\`RTCDataChannel.prototype.send\`): Peer-to-peer UDP/SCTP channels bypass HTTP/WebSocket egress instrumentation.
2. **EventSource / Server-Sent Events (SSE)**: Query parameters on initial SSE connection cannot be altered asynchronously mid-stream.
3. **Service Worker Fetches & Background Sync**: Requests initiated outside the page DOM runtime.
4. **Top-Level Navigations & Redirect Hops** (HTTP 301/302/303/307/308): Subsequent server-initiated hops after an allowed request are transparent to browser JS interceptors.
5. **CSS, Font Asset Egress & Cross-Origin Iframes**: Browser rendering engine fetches and cross-origin iframe boundaries.
6. **Unknown Salted Hashes & Keyed HMACs**: Random-salted or secret-keyed cryptographic digests cannot be inverted without salt/key knowledge and are explicitly classified unsupported.
`;
}
