/**
 * Leak evidence for the demo, computed from what the mock collector actually recorded.
 *
 * The page knows the synthetic values the patient typed, so it can check every collector record for
 * them in the encodings trackers use. Previews never print those values: each occurrence is replaced
 * with a token such as ⟦EMAIL · SHA-256⟧.
 */

export interface Probe {
  category: string;
  encoding: string;
  needle: string;
}

export interface CollectorRecord {
  seq: number;
  ts: number;
  method: string;
  path: string;
  query: Record<string, unknown>;
  rawBody: string;
}

export interface Leak {
  category: string;
  encoding: string;
}

export interface VendorEvidence {
  vendor: string;
  requests: number;
  bytes: number;
  leaks: Leak[];
  preview: string;
}

export const VENDORS: Array<{ name: string; match: (path: string) => boolean }> = [
  { name: 'Analytics', match: (p) => p.includes('/analytics') },
  { name: 'Ad pixel', match: (p) => p.startsWith('/tr') || p.includes('/tr?') },
  { name: 'Session replay', match: (p) => p.includes('/replay') },
  { name: 'Error monitoring', match: (p) => p.includes('/sentry') },
];

async function sha256Hex(value: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
}

function base64(value: string): string {
  const bytes = new TextEncoder().encode(value);
  let bin = '';
  bytes.forEach((b) => (bin += String.fromCharCode(b)));
  return btoa(bin);
}

/** Every representation of each typed value that we will look for in collector records. */
export async function buildProbes(values: Array<{ category: string; value: string }>): Promise<Probe[]> {
  const probes: Probe[] = [];
  const add = (category: string, encoding: string, needle: string) => {
    if (needle.length >= 4 && !probes.some((p) => p.needle === needle)) probes.push({ category, encoding, needle });
  };
  for (const { category, value } of values) {
    const v = value.trim();
    if (v.length < 4) continue;
    add(category, 'plain text', v);
    add(category, 'lowercase', v.toLowerCase());
    add(category, 'URL-encoded', encodeURIComponent(v));
    add(category, 'Base64', base64(v));
    const digits = v.replace(/\D/g, '');
    if (category === 'Mobile' && digits.length >= 10) {
      add(category, 'digits', digits);
      add(category, 'digits', digits.slice(-10));
      add(category, 'SHA-256', await sha256Hex(digits));
      add(category, 'SHA-256', await sha256Hex(digits.slice(-10)));
    }
    if (category === 'Email') add(category, 'SHA-256', await sha256Hex(v.toLowerCase()));
  }
  // Longest first so masking replaces whole values before their substrings
  return probes.sort((a, b) => b.needle.length - a.needle.length);
}

function recordText(r: CollectorRecord): string {
  const query = Object.entries(r.query ?? {})
    .map(([k, v]) => `${k}=${String(v)}`)
    .join('&');
  return `${r.method} ${r.path}${query ? `?${query}` : ''}\n${r.rawBody ?? ''}`;
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function findLeaks(text: string, probes: Probe[]): Leak[] {
  const lower = text.toLowerCase();
  const leaks: Leak[] = [];
  for (const p of probes) {
    const hit = p.encoding === 'SHA-256' ? lower.includes(p.needle) : text.includes(p.needle);
    if (hit && !leaks.some((l) => l.category === p.category && l.encoding === p.encoding)) {
      leaks.push({ category: p.category, encoding: p.encoding });
    }
  }
  return leaks;
}

/** Replace every probed value with a category token. */
export function maskText(text: string, probes: Probe[]): string {
  let out = text;
  for (const p of probes) {
    out = out.replace(new RegExp(escapeRe(p.needle), p.encoding === 'SHA-256' ? 'gi' : 'g'), `⟦${p.category.toUpperCase()} · ${p.encoding}⟧`);
  }
  return out;
}

/** Up to 700 chars, starting just before the first masked leak so large payloads still show it. */
export function previewWindow(masked: string, size = 700): string {
  const first = masked.indexOf('⟦');
  const start = first > 160 ? first - 160 : 0;
  const slice = masked.slice(start, start + size);
  return `${start > 0 ? '…' : ''}${slice}${start + size < masked.length ? '…' : ''}`;
}

export function summariseByVendor(records: CollectorRecord[], probes: Probe[]): VendorEvidence[] {
  return VENDORS.map(({ name, match }) => {
    const mine = records.filter((r) => match(r.path));
    const leaks: Leak[] = [];
    for (const r of mine)
      for (const l of findLeaks(recordText(r), probes))
        if (!leaks.some((x) => x.category === l.category && x.encoding === l.encoding)) leaks.push(l);
    // Prefer the most revealing request for the preview
    const sample = mine.slice().sort((a, b) => findLeaks(recordText(b), probes).length - findLeaks(recordText(a), probes).length)[0];
    return {
      vendor: name,
      requests: mine.length,
      bytes: mine.reduce((n, r) => n + (r.rawBody?.length ?? 0), 0),
      leaks,
      preview: sample ? previewWindow(maskText(recordText(sample), probes)) : '',
    };
  });
}
