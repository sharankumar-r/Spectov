import type { EgressEvent, ShadowGateConfig, SensitiveType, TaintSummaryEntry } from '@shadowgate/sdk';

export const DEFAULT_COLLECTOR = 'http://127.0.0.1:4400';
const STORAGE_KEY = 'sg.console.collector';

export function collectorBase(): string {
  return localStorage.getItem(STORAGE_KEY) || DEFAULT_COLLECTOR;
}
export function setCollectorBase(url: string | null): void {
  if (url) localStorage.setItem(STORAGE_KEY, url.replace(/\/+$/, ''));
  else localStorage.removeItem(STORAGE_KEY);
}

/** A ledger event as stored by the collector: the SDK's EgressEvent plus the reporting sensor id. */
export type ConsoleEvent = EgressEvent & { sensorId: string };

export interface SensorStatus {
  initialized?: boolean;
  enabled?: boolean;
  mode?: string;
  policyState?: string;
  policyCount?: number;
  registeredSelectors?: string[];
}

export interface Sensor {
  sensorId: string;
  page: string;
  lastSeen: number;
  online: boolean;
  status: SensorStatus;
  config: ShadowGateConfig | null;
  configError: string | null;
  appliedConfigVersion: number;
  taint: Array<TaintSummaryEntry & { type: SensitiveType }>;
}

export interface ConfigOverride {
  version: number;
  updatedAt: number;
  config: ShadowGateConfig | null;
}

export type RunMode = 'smoke' | 'full' | 'detector';
export interface RunState {
  state: 'idle' | 'running' | 'completed' | 'failed' | 'cancelled';
  mode: RunMode | null;
  startedAt: number | null;
  finishedAt: number | null;
  exitCode: number | null;
  log: string[];
}

export interface RecordMeta {
  seq: number;
  ts: number;
  method: string;
  path: string;
  bytes: number;
}

export interface CollectorRecord extends RecordMeta {
  query: Record<string, unknown>;
  headers: Record<string, unknown>;
  rawBody: string;
}

export interface Fraction {
  numerator: number;
  denominator: number;
  value: number;
  percentage: string;
}

export interface BenchConfigMetrics {
  configName: string;
  fixtureVersion: string;
  leakageRate: Fraction;
  recall: Fraction;
  blockRedactSuccessRate: Fraction;
  precision: Fraction;
  f1: Fraction;
  falsePositiveRate: Fraction;
  analyticsPreserved: Fraction;
  byChannel: Record<string, Fraction>;
  byEncoding: Record<string, Fraction>;
  latencyMs: { samples: number; p50: number; p95: number };
  memoryBytes?: number;
}

export interface BenchResults {
  fixtureVersion: string;
  timestamp: string;
  codeVersion?: string;
  command: string;
  environment: { os: string; node: string; browser: string; firefoxStatus?: string };
  configs: BenchConfigMetrics[];
  scenarios: Array<{ id: string; name: string; isLimitation: boolean; passed: boolean; observedDetail: string }>;
  limitations: string[];
  bundleInfo?: { iifeBytes: number; iifeGzipBytes: number };
}

export interface DetectorMetrics {
  fixtureVersion: string;
  runTimestamp: string;
  totalCases: number;
  confusionMatrix: Record<'tp' | 'fn' | 'tn' | 'fp', { count: number; formula: string }>;
  metrics: Record<string, { value: number; percentage: string; numerator?: number; denominator?: number; formula: string }>;
  falsePositiveCases: unknown[];
  falseNegativeCases: unknown[];
}

export interface RepoFile {
  id: string;
  title: string;
  path: string;
  kind: 'report' | 'doc';
  exists: boolean;
  mtime: number | null;
  content?: string;
}

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${collectorBase()}${path}`, init);
  } catch {
    throw new ApiError(0, `Collector unreachable at ${collectorBase()}`);
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, (body as { error?: string }).error ?? res.statusText);
  return body as T;
}

const json = (method: string, body?: unknown): RequestInit => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: body === undefined ? undefined : JSON.stringify(body),
});

/** 404 means "not generated yet": surface that as null instead of an error. */
async function optional<T>(path: string): Promise<T | null> {
  try {
    return await request<T>(path);
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) return null;
    throw err;
  }
}

export const api = {
  health: () => request<{ status: string; count: number; lastSeq: number }>('/__health'),
  ledger: () => request<ConsoleEvent[]>('/__ledger'),
  resetLedger: () => request('/__ledger/reset', json('POST')),
  sensors: () => request<Sensor[]>('/__sensors'),
  recordsMeta: () => request<RecordMeta[]>('/__records/meta'),
  record: (seq: number) => optional<CollectorRecord>(`/__record/${seq}`),
  resetRecords: () => request('/__reset', json('POST')),
  config: () => request<ConfigOverride>('/__config'),
  publishConfig: (config: ShadowGateConfig) => request<ConfigOverride>('/__config', json('PUT', { config })),
  clearConfig: () => request<ConfigOverride>('/__config', json('DELETE')),
  runStatus: () => request<RunState>('/__runs/status'),
  startRun: (mode: RunMode) => request<RunState>('/__runs/start', json('POST', { mode })),
  cancelRun: () => request<RunState>('/__runs/cancel', json('POST')),
  benchResults: () => optional<BenchResults>('/__bench/results'),
  benchHistory: () => request<BenchResults[]>('/__bench/history'),
  detectorMetrics: () => optional<DetectorMetrics>('/__detector/metrics'),
  files: () => request<RepoFile[]>('/__files'),
  file: (id: string) => request<RepoFile>(`/__files/${encodeURIComponent(id)}`),
};
