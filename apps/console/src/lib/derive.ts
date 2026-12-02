import { generateReceipt, type Action, type EgressEvent } from '@shadowgate/sdk';
import type { ConsoleEvent } from './api.js';

/** Chart groups for policy actions, in the validated colour order. */
export type ActionGroup = 'allowed' | 'dropped' | 'redacted' | 'blocked';
export const ACTION_GROUPS: Array<{ key: ActionGroup; label: string; color: string; actions: Action[] }> = [
  { key: 'allowed', label: 'Allowed', color: 'var(--series-allow)', actions: ['allow', 'log_only'] },
  { key: 'dropped', label: 'Dropped', color: 'var(--series-drop)', actions: ['drop'] },
  { key: 'redacted', label: 'Redacted', color: 'var(--series-redact)', actions: ['redact', 'generalise'] },
  { key: 'blocked', label: 'Blocked', color: 'var(--series-block)', actions: ['block'] },
];
export const ALL_ACTIONS: Action[] = ['allow', 'log_only', 'generalise', 'redact', 'drop', 'block'];

export function groupOf(action: string): ActionGroup {
  return ACTION_GROUPS.find((g) => (g.actions as string[]).includes(action))?.key ?? 'allowed';
}

export const ACTION_LABEL: Record<string, string> = {
  allow: 'Allowed',
  log_only: 'Logged',
  generalise: 'Generalised',
  redact: 'Redacted',
  drop: 'Dropped',
  block: 'Blocked',
};

export const CHANNEL_LABEL: Record<string, string> = {
  fetch: 'fetch',
  xhr: 'XHR',
  beacon: 'sendBeacon',
  image: 'Image pixel',
  websocket: 'WebSocket',
  form: 'Form submit',
};

export const TYPE_LABEL: Record<string, string> = {
  EMAIL: 'Email',
  PHONE_IN: 'Indian mobile',
  AADHAAR: 'Aadhaar',
  PAN: 'PAN',
  GSTIN: 'GSTIN',
  IFSC: 'IFSC',
  UPI: 'UPI ID',
  CARD: 'Payment card',
  DOB: 'Date of birth',
  NAME: 'Name',
  ADDRESS: 'Address',
  HEALTH: 'Health text',
  PASSWORD: 'Password',
};

export const ENCODING_LABEL: Record<string, string> = {
  raw: 'Raw value',
  trimmed: 'Trimmed',
  lowercase: 'Lowercase',
  uppercase: 'Uppercase',
  stripped: 'Whitespace stripped',
  digits: 'Digits only',
  e164: 'E.164 phone',
  urlenc: 'URL-encoded',
  form: 'Form-encoded',
  base64: 'Base64',
  base64url: 'Base64url',
  sha256_raw: 'SHA-256 (raw)',
  sha256_normalized: 'SHA-256 (normalised)',
  sha1: 'SHA-1',
};
export const encodingLabel = (e: string) => ENCODING_LABEL[e] ?? (e.startsWith('custom:') ? `Custom: ${e.slice(7)}` : e);

/** Sensitive = at least one finding the engine did not ignore. */
export const isSensitive = (e: EgressEvent) => e.findings.length > 0;
export const typesOf = (e: EgressEvent) => Array.from(new Set(e.findings.map((f) => f.type)));

export interface DestinationSummary {
  destination: string;
  host: string;
  path: string;
  label: string;
  total: number;
  sensitive: number;
  findings: number;
  byGroup: Record<ActionGroup, number>;
  byAction: Record<string, number>;
  types: string[];
  channels: string[];
  lastTs: number;
  bytesBefore: number;
  bytesAfter: number;
}

export function splitDestination(destination: string): { host: string; path: string } {
  try {
    const u = new URL(destination);
    return { host: u.host, path: u.pathname };
  } catch {
    return { host: destination, path: '' };
  }
}

/** Vendor label from the SDK's own receipt logic, so the console and the receipt agree. */
export function destinationLabel(destination: string, events: EgressEvent[]): string {
  const first = events[0];
  const label = first ? generateReceipt([stripSensor(first)], first.origin).perDestination?.[0]?.label : undefined;
  return !label || label === destination ? splitDestination(destination).host : label;
}

export function stripSensor(e: EgressEvent): EgressEvent {
  const { sensorId: _sensorId, ...rest } = e as ConsoleEvent;
  return rest;
}

export function summariseDestinations(events: EgressEvent[]): DestinationSummary[] {
  const map = new Map<string, EgressEvent[]>();
  for (const e of events) {
    const list = map.get(e.destination) ?? [];
    list.push(e);
    map.set(e.destination, list);
  }
  return Array.from(map, ([destination, list]) => {
    const byGroup: Record<ActionGroup, number> = { allowed: 0, dropped: 0, redacted: 0, blocked: 0 };
    const byAction: Record<string, number> = {};
    for (const e of list) {
      byGroup[groupOf(e.action)]++;
      byAction[e.action] = (byAction[e.action] ?? 0) + 1;
    }
    return {
      destination,
      ...splitDestination(destination),
      label: destinationLabel(destination, list),
      total: list.length,
      sensitive: list.filter(isSensitive).length,
      findings: list.reduce((n, e) => n + e.findings.length, 0),
      byGroup,
      byAction,
      types: Array.from(new Set(list.flatMap(typesOf))),
      channels: Array.from(new Set(list.map((e) => e.channel))),
      lastTs: Math.max(...list.map((e) => e.ts)),
      bytesBefore: list.reduce((n, e) => n + e.bytesBefore, 0),
      bytesAfter: list.reduce((n, e) => n + e.bytesAfter, 0),
    };
  }).sort((a, b) => b.lastTs - a.lastTs);
}

export interface Bucket {
  start: number;
  counts: Record<ActionGroup, number>;
  total: number;
}

/** Fixed-width time buckets ending now; empty buckets are kept so gaps read as gaps. */
export function bucketEvents(events: EgressEvent[], now: number, windowMs: number, buckets: number): Bucket[] {
  const size = windowMs / buckets;
  const start = now - windowMs;
  const out: Bucket[] = Array.from({ length: buckets }, (_, i) => ({
    start: start + i * size,
    counts: { allowed: 0, dropped: 0, redacted: 0, blocked: 0 },
    total: 0,
  }));
  for (const e of events) {
    const idx = Math.floor((e.ts - start) / size);
    const b = out[idx];
    if (!b) continue;
    b.counts[groupOf(e.action)]++;
    b.total++;
  }
  return out;
}

export function countBy<T>(items: T[], key: (t: T) => string): Array<[string, number]> {
  const m = new Map<string, number>();
  for (const it of items) m.set(key(it), (m.get(key(it)) ?? 0) + 1);
  return Array.from(m).sort((a, b) => b[1] - a[1]);
}

/** Human summary of what a single enforcement did, never including values. */
export function privacyImpact(e: EgressEvent): string {
  const types = typesOf(e).map((t) => TYPE_LABEL[t] ?? t);
  const what = types.length ? types.join(', ') : 'no sensitive data';
  switch (e.action) {
    case 'block':
      return `Request stopped before leaving the browser (${what} detected).`;
    case 'drop':
      return `Sensitive fields dropped from the payload (${what}).`;
    case 'redact':
      return types.length ? `${what} removed from the payload; the rest was delivered.` : 'Delivered; nothing needed removing.';
    case 'generalise':
      return `${what} coarsened (age band, city, masked digits) before delivery.`;
    case 'log_only':
      return `Delivered unchanged and logged (${what}).`;
    default:
      return types.length ? `Delivered with ${what} (allowed by policy).` : 'Delivered; no sensitive data detected.';
  }
}

export function toCsv(rows: Array<Record<string, unknown>>): string {
  if (rows.length === 0) return '';
  const cols = Object.keys(rows[0]!);
  const esc = (v: unknown) => {
    const s = v === undefined || v === null ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [cols.join(','), ...rows.map((r) => cols.map((c) => esc(r[c])).join(','))].join('\n');
}

export function download(filename: string, content: string, type = 'application/json'): void {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
