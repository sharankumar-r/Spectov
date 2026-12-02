/**
 * Local control plane for the ShadowGate console.
 *
 * - Ledger: metadata-only EgressEvents forwarded by the demo page (same shape as the SDK's strict
 *   EgressEvent schema; unknown keys are dropped, so raw values cannot be smuggled in).
 * - Sensors: heartbeat status, value-free taint summary and active config from each demo page.
 * - Config: a policy/config override the console publishes and demo pages apply live.
 * - Runs: fixed, whitelisted repository scripts (ShadowBench, detector metrics). No user input reaches a shell.
 * - Files: whitelisted report and documentation files.
 * - Stream: Server-Sent Events pushing all of the above to the console.
 */
import type { Express, Request, Response } from 'express';
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');

const MAX_LEDGER = 2000;
const MAX_LOG_LINES = 400;
const TRUSTED_ORIGIN = /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/;

// ---------- helpers ----------

/** State-changing endpoints only accept requests from local pages (or non-browser clients). */
function isTrustedOrigin(req: Request): boolean {
  const origin = req.headers.origin;
  return origin === undefined || TRUSTED_ORIGIN.test(origin);
}

function readJsonBody(req: Request): unknown {
  if (!Buffer.isBuffer(req.body) || req.body.length === 0) return undefined;
  if (req.body.length > 512 * 1024) return undefined;
  try {
    return JSON.parse(req.body.toString('utf-8'));
  } catch {
    return undefined;
  }
}

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown, max = 2048): string => (typeof v === 'string' ? v.slice(0, max) : '');
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

// ---------- ledger ----------

export interface LedgerFinding {
  type: string;
  via: string;
  encoding: string;
  location: string;
  confidence: number;
  reason?: string;
}

export interface LedgerEvent {
  id: string;
  ts: number;
  origin: string;
  channel: string;
  destination: string;
  findings: LedgerFinding[];
  action: string;
  reason: string;
  bytesBefore: number;
  bytesAfter: number;
  overheadMs: number;
  inspectable: string;
  sensorId: string;
}

/** Whitelist-copy an incoming event; mirrors the SDK's strict EgressEvent schema. */
export function sanitizeLedgerEvent(raw: unknown, sensorId: string): LedgerEvent | null {
  if (!isObj(raw) || typeof raw.id !== 'string' || typeof raw.ts !== 'number') return null;
  const findings = Array.isArray(raw.findings) ? raw.findings.slice(0, 200) : [];
  return {
    id: str(raw.id, 64),
    ts: num(raw.ts),
    origin: str(raw.origin, 256),
    channel: str(raw.channel, 32),
    destination: str(raw.destination, 2048),
    findings: findings.filter(isObj).map((f) => ({
      type: str(f.type, 32),
      via: str(f.via, 32),
      encoding: str(f.encoding, 64),
      location: str(f.location, 256),
      confidence: num(f.confidence),
      ...(typeof f.reason === 'string' ? { reason: str(f.reason, 256) } : {}),
    })),
    action: str(raw.action, 32),
    reason: str(raw.reason, 512),
    bytesBefore: num(raw.bytesBefore),
    bytesAfter: num(raw.bytesAfter),
    overheadMs: num(raw.overheadMs),
    inspectable: str(raw.inspectable, 16),
    sensorId: str(sensorId, 64),
  };
}

// ---------- shared state ----------

export const ledger: LedgerEvent[] = [];

interface SensorState {
  sensorId: string;
  page: string;
  lastSeen: number;
  status: Record<string, unknown>;
  config: unknown;
  configError: string | null;
  appliedConfigVersion: number;
  taint: Array<Record<string, unknown>>;
}
const sensors = new Map<string, SensorState>();

let configOverride: { version: number; updatedAt: number; config: unknown } = {
  version: 0,
  updatedAt: 0,
  config: null,
};

type RunMode = 'smoke' | 'full' | 'detector';
const RUN_SCRIPTS: Record<RunMode, string> = {
  smoke: 'bench:smoke',
  full: 'bench',
  detector: 'detector:metrics',
};
interface RunState {
  state: 'idle' | 'running' | 'completed' | 'failed' | 'cancelled';
  mode: RunMode | null;
  startedAt: number | null;
  finishedAt: number | null;
  exitCode: number | null;
  log: string[];
}
let run: RunState = { state: 'idle', mode: null, startedAt: null, finishedAt: null, exitCode: null, log: [] };
let runProcess: ChildProcess | null = null;

// ---------- SSE ----------

const streams = new Set<Response>();

export function broadcast(type: string, data: unknown): void {
  const frame = `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of streams) res.write(frame);
}

function sensorView(s: SensorState) {
  return { ...s, online: Date.now() - s.lastSeen < 8000 };
}

function runView(withLog = true) {
  return withLog ? run : { ...run, log: run.log.slice(-20) };
}

// ---------- files ----------

const FILES: Record<string, { title: string; path: string; kind: 'report' | 'doc' }> = {
  'bench-report': { title: 'ShadowBench Report', path: 'bench/results/REPORT.md', kind: 'report' },
  'detector-report': { title: 'Detector Metrics Report', path: 'reports/detector-metrics.md', kind: 'report' },
  coverage: { title: 'Egress Coverage Matrix', path: 'docs/COVERAGE.md', kind: 'report' },
  audit: { title: 'Repository Audit', path: 'AUDIT.md', kind: 'report' },
  readme: { title: 'README', path: 'README.md', kind: 'doc' },
  architecture: { title: 'Architecture', path: 'docs/ARCHITECTURE.md', kind: 'doc' },
  'threat-model': { title: 'Threat Model', path: 'docs/THREAT_MODEL.md', kind: 'doc' },
  decisions: { title: 'Decision Log', path: 'docs/DECISIONS.md', kind: 'doc' },
  'demo-script': { title: 'Demo Script', path: 'docs/DEMO_SCRIPT.md', kind: 'doc' },
  'ai-disclosure': { title: 'AI Disclosure', path: 'docs/AI_DISCLOSURE.md', kind: 'doc' },
};

function readJsonFile(rel: string): unknown {
  const p = resolve(ROOT_DIR, rel);
  if (!existsSync(p)) return null;
  try {
    return JSON.parse(readFileSync(p, 'utf-8'));
  } catch {
    return null;
  }
}

// ---------- routes ----------

export function mountControlPlane(app: Express): void {
  app.get('/__stream', (req, res) => {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    });
    res.write(`retry: 2000\n\n`);
    streams.add(res);
    const keepAlive = setInterval(() => res.write(': ping\n\n'), 15000);
    req.on('close', () => {
      clearInterval(keepAlive);
      streams.delete(res);
    });
  });

  // Ledger
  app.get('/__ledger', (_req, res) => {
    res.json(ledger);
  });
  app.post('/__ledger', (req, res) => {
    if (!isTrustedOrigin(req)) return void res.status(403).json({ error: 'untrusted origin' });
    const body = readJsonBody(req);
    const items = isObj(body) && Array.isArray(body.events) ? body.events : [body];
    const sensorId = isObj(body) ? str(body.sensorId, 64) : '';
    let accepted = 0;
    for (const item of items.slice(0, 100)) {
      const ev = sanitizeLedgerEvent(item, sensorId);
      if (!ev || ledger.some((e) => e.id === ev.id)) continue;
      ledger.push(ev);
      if (ledger.length > MAX_LEDGER) ledger.shift();
      broadcast('ledger', ev);
      accepted++;
    }
    res.json({ accepted });
  });
  app.post('/__ledger/reset', (req, res) => {
    if (!isTrustedOrigin(req)) return void res.status(403).json({ error: 'untrusted origin' });
    ledger.length = 0;
    broadcast('ledger-reset', {});
    res.json({ status: 'reset' });
  });

  // Sensors (demo pages running the SDK)
  app.get('/__sensors', (_req, res) => {
    res.json(Array.from(sensors.values(), sensorView));
  });
  app.post('/__sensor', (req, res) => {
    if (!isTrustedOrigin(req)) return void res.status(403).json({ error: 'untrusted origin' });
    const body = readJsonBody(req);
    if (!isObj(body) || typeof body.sensorId !== 'string') return void res.status(400).json({ error: 'bad sensor' });
    const taint = Array.isArray(body.taint) ? body.taint.filter(isObj).slice(0, 200) : [];
    const state: SensorState = {
      sensorId: str(body.sensorId, 64),
      page: str(body.page, 512),
      lastSeen: Date.now(),
      status: isObj(body.status) ? body.status : {},
      config: isObj(body.config) ? body.config : null,
      configError: typeof body.configError === 'string' ? str(body.configError, 1024) : null,
      appliedConfigVersion: num(body.appliedConfigVersion),
      // Value-free by construction in the SDK; re-whitelisted here.
      taint: taint.map((t) => ({
        fingerprint: str(t.fingerprint, 16),
        type: str(t.type, 32),
        addedAt: num(t.addedAt),
        fields: Array.isArray(t.fields) ? t.fields.map((f) => str(f, 128)).slice(0, 20) : [],
        encodings: Array.isArray(t.encodings) ? t.encodings.map((e) => str(e, 64)).slice(0, 50) : [],
      })),
    };
    sensors.set(state.sensorId, state);
    broadcast('sensor', sensorView(state));
    res.json({ configVersion: configOverride.version });
  });

  // Config override published by the console
  app.get('/__config', (_req, res) => {
    res.json(configOverride);
  });
  app.put('/__config', (req, res) => {
    if (!isTrustedOrigin(req)) return void res.status(403).json({ error: 'untrusted origin' });
    const body = readJsonBody(req);
    if (!isObj(body) || !isObj(body.config) || !Array.isArray(body.config.policies)) {
      return void res.status(400).json({ error: 'config with a policies array is required' });
    }
    configOverride = { version: configOverride.version + 1, updatedAt: Date.now(), config: body.config };
    broadcast('config', configOverride);
    res.json(configOverride);
  });
  app.delete('/__config', (req, res) => {
    if (!isTrustedOrigin(req)) return void res.status(403).json({ error: 'untrusted origin' });
    configOverride = { version: configOverride.version + 1, updatedAt: Date.now(), config: null };
    broadcast('config', configOverride);
    res.json(configOverride);
  });

  // Whitelisted script runs
  app.get('/__runs/status', (_req, res) => {
    res.json(runView());
  });
  app.post('/__runs/start', (req, res) => {
    if (!isTrustedOrigin(req)) return void res.status(403).json({ error: 'untrusted origin' });
    const body = readJsonBody(req);
    const mode = isObj(body) ? body.mode : undefined;
    if (mode !== 'smoke' && mode !== 'full' && mode !== 'detector') {
      return void res.status(400).json({ error: 'mode must be smoke, full or detector' });
    }
    if (run.state === 'running') return void res.status(409).json({ error: 'a run is already in progress' });

    run = { state: 'running', mode, startedAt: Date.now(), finishedAt: null, exitCode: null, log: [] };
    const pnpm = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm';
    const child = spawn(pnpm, ['run', RUN_SCRIPTS[mode]], { cwd: ROOT_DIR, shell: true, env: process.env });
    runProcess = child;
    // ANSI colour codes: ESC [ ... m
    const ANSI_RE = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g');
    const onData = (chunk: Buffer) => {
      // Strip ANSI colour codes before storing
      const lines = chunk.toString('utf-8').replace(ANSI_RE, '').split(/\r?\n/).filter(Boolean);
      run.log.push(...lines);
      if (run.log.length > MAX_LOG_LINES) run.log.splice(0, run.log.length - MAX_LOG_LINES);
      broadcast('run', runView(false));
    };
    child.stdout?.on('data', onData);
    child.stderr?.on('data', onData);
    child.on('close', (code) => {
      if (run.state === 'running') run.state = code === 0 ? 'completed' : 'failed';
      run.exitCode = code;
      run.finishedAt = Date.now();
      runProcess = null;
      broadcast('run', runView(false));
    });
    child.on('error', (err) => {
      run.log.push(`Failed to start: ${err.message}`);
      run.state = 'failed';
      run.finishedAt = Date.now();
      runProcess = null;
      broadcast('run', runView(false));
    });
    broadcast('run', runView(false));
    res.status(202).json(runView());
  });
  app.post('/__runs/cancel', (req, res) => {
    if (!isTrustedOrigin(req)) return void res.status(403).json({ error: 'untrusted origin' });
    if (!runProcess?.pid) return void res.status(409).json({ error: 'nothing running' });
    run.state = 'cancelled';
    if (process.platform === 'win32') {
      spawn('taskkill', ['/pid', String(runProcess.pid), '/T', '/F']);
    } else {
      runProcess.kill('SIGTERM');
    }
    res.json(runView());
  });

  // Benchmark results and history
  app.get('/__bench/results', (_req, res) => {
    const data = readJsonFile('bench/results/results.json');
    if (!data) return void res.status(404).json({ available: false });
    res.json(data);
  });
  app.get('/__bench/history', (_req, res) => {
    const dir = resolve(ROOT_DIR, 'bench/results/history');
    const entries = existsSync(dir)
      ? readdirSync(dir)
          .filter((f) => f.endsWith('.json'))
          .map((f) => readJsonFile(`bench/results/history/${f}`))
          .filter(isObj)
      : [];
    entries.sort((a, b) => str(b.timestamp).localeCompare(str(a.timestamp)));
    res.json(entries);
  });
  app.get('/__detector/metrics', (_req, res) => {
    const data = readJsonFile('reports/detector-metrics.json');
    if (!data) return void res.status(404).json({ available: false });
    res.json(data);
  });

  // Whitelisted files
  app.get('/__files', (_req, res) => {
    res.json(
      Object.entries(FILES).map(([id, f]) => {
        const p = resolve(ROOT_DIR, f.path);
        const exists = existsSync(p);
        return { id, ...f, exists, mtime: exists ? statSync(p).mtimeMs : null };
      }),
    );
  });
  app.get('/__files/:id', (req, res) => {
    const f = FILES[req.params.id ?? ''];
    if (!f) return void res.status(404).json({ error: 'unknown file' });
    const p = resolve(ROOT_DIR, f.path);
    if (!existsSync(p)) return void res.status(404).json({ error: 'file not generated yet' });
    res.json({ id: req.params.id, ...f, mtime: statSync(p).mtimeMs, content: readFileSync(p, 'utf-8') });
  });
}
