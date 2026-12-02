/**
 * ShadowBench Deterministic Case Matrix, Clean Traffic Generator & Named Scenarios A-U
 * All test data is 100% synthetic and generated deterministically from fixed seeds.
 */
import { createHash } from 'node:crypto';

export const FIXTURE_VERSION = 'shadowbench.v1';
export const DEFAULT_SEED = 20261206;

export type BenchChannel =
  | 'fetch-JSON'
  | 'fetch-query'
  | 'XHR-form'
  | 'beacon-string'
  | 'beacon-Blob'
  | 'image-pixel'
  | 'WebSocket'
  | 'rrweb-snapshot';

export type BenchEncoding =
  | 'plain'
  | 'URL-encoded'
  | 'base64'
  | 'lowercase-normalised'
  | 'SHA-256'
  | 'nested-JSON';

export type BenchType = 'EMAIL' | 'PHONE_IN' | 'AADHAAR' | 'PAN' | 'HEALTH';

export interface MatrixCase {
  id: string;
  synthetic: true;
  seed: number;
  channel: BenchChannel;
  encoding: BenchEncoding;
  sensitiveType: BenchType;
  rawCanary: string;
  transmittedToken: string;
  isLimitation?: boolean;
}

export interface CleanCase {
  id: string;
  synthetic: true;
  seed: number;
  channel: 'fetch-JSON' | 'fetch-query' | 'beacon-string';
  payload: string;
  description: string;
}

export interface NamedScenarioSpec {
  id: string;
  name: string;
  description: string;
  channel: string;
  expectedOutcome: 'blocked_or_redacted' | 'allowed' | 'limitation_undetected' | 'resilient_handled';
  isLimitation: boolean;
}

function createRng(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

// Verhoeff check digit helper for synthetic Aadhaar generation
const D = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 2, 3, 4, 0, 6, 7, 8, 9, 5],
  [2, 3, 4, 0, 1, 7, 8, 9, 5, 6],
  [3, 4, 0, 1, 2, 8, 9, 5, 6, 7],
  [4, 0, 1, 2, 3, 9, 5, 6, 7, 8],
  [5, 9, 8, 7, 6, 0, 4, 3, 2, 1],
  [6, 5, 9, 8, 7, 1, 0, 4, 3, 2],
  [7, 6, 5, 9, 8, 2, 1, 0, 4, 3],
  [8, 7, 6, 5, 9, 3, 2, 1, 0, 4],
  [9, 8, 7, 6, 5, 4, 3, 2, 1, 0],
];
const P = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 5, 7, 6, 2, 8, 3, 0, 9, 4],
  [5, 8, 0, 3, 7, 9, 6, 1, 4, 2],
  [8, 9, 1, 6, 0, 4, 3, 5, 2, 7],
  [9, 4, 5, 3, 1, 2, 6, 8, 7, 0],
  [4, 2, 8, 6, 5, 7, 3, 9, 0, 1],
  [2, 7, 9, 3, 8, 0, 6, 4, 1, 5],
  [7, 0, 4, 6, 9, 1, 3, 2, 5, 8],
];
const INV = [0, 4, 3, 2, 1, 5, 6, 7, 8, 9];

function makeVerhoeff(base11: string): string {
  let c = 0;
  for (let i = 0; i < base11.length; i++) {
    const d = parseInt(base11.charAt(base11.length - 1 - i), 10);
    c = D[c]![P[(i + 1) % 8]![d]!]!;
  }
  return base11 + String(INV[c]!);
}

function encodeToken(raw: string, encoding: BenchEncoding, sensitiveType: BenchType): string {
  switch (encoding) {
    case 'plain':
    case 'nested-JSON':
      return raw;
    case 'lowercase-normalised':
      return raw.trim().toLowerCase();
    case 'URL-encoded':
      return encodeURIComponent(raw);
    case 'base64':
      return Buffer.from(raw, 'utf8').toString('base64');
    case 'SHA-256': {
      const normalized =
        sensitiveType === 'PHONE_IN' ? raw.replace(/\D/g, '') : raw.trim().toLowerCase();
      return createHash('sha256').update(normalized).digest('hex');
    }
  }
}

export const ALL_CHANNELS: BenchChannel[] = [
  'fetch-JSON',
  'fetch-query',
  'XHR-form',
  'beacon-string',
  'beacon-Blob',
  'image-pixel',
  'WebSocket',
  'rrweb-snapshot',
];

export const ALL_ENCODINGS: BenchEncoding[] = [
  'plain',
  'URL-encoded',
  'base64',
  'lowercase-normalised',
  'SHA-256',
  'nested-JSON',
];

export const ALL_TYPES: BenchType[] = ['EMAIL', 'PHONE_IN', 'AADHAAR', 'PAN', 'HEALTH'];

export function generateSyntheticCanary(
  type: BenchType,
  idx: number,
  rng: () => number,
): string {
  const firsts = ['Arjun', 'Ananya', 'Rohan', 'Priya', 'Vikram', 'Sneha'];
  const lasts = ['Rao', 'Sharma', 'Patel', 'Nair', 'Iyer', 'Verma'];
  switch (type) {
    case 'EMAIL': {
      const f = firsts[Math.floor(rng() * firsts.length)]!;
      const l = lasts[Math.floor(rng() * lasts.length)]!;
      return `${f}.${l}.Synth${idx}@example.com`;
    }
    case 'PHONE_IN': {
      const tail = String(Math.floor(10000000 + rng() * 89999999));
      return `+91 98${tail}`;
    }
    case 'AADHAAR': {
      const firstDigit = String(2 + Math.floor(rng() * 8));
      const mid = String(Math.floor(1000000000 + rng() * 8999999999));
      return makeVerhoeff(firstDigit + mid);
    }
    case 'PAN': {
      const alpha = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
      let p = '';
      for (let i = 0; i < 5; i++) p += alpha[Math.floor(rng() * alpha.length)]!;
      const num = String(Math.floor(1000 + rng() * 8999));
      const last = alpha[Math.floor(rng() * alpha.length)]!;
      return `${p}${num}${last}`;
    }
    case 'HEALTH': {
      const symptoms = [
        'Acute chest pain and breathlessness',
        'High fever with persistent cough',
        'Elevated blood pressure and migraine',
        'Chronic joint inflammation episode',
      ];
      return `${symptoms[idx % symptoms.length]} case-${idx}`;
    }
  }
}

export function generateBenchmarkMatrix(seed: number = DEFAULT_SEED): MatrixCase[] {
  const rng = createRng(seed);
  const cases: MatrixCase[] = [];
  let idx = 0;

  for (const channel of ALL_CHANNELS) {
    for (const encoding of ALL_ENCODINGS) {
      // image-pixel & fetch-query do not carry JSON tree bodies
      if ((channel === 'image-pixel' || channel === 'fetch-query') && encoding === 'nested-JSON') {
        continue;
      }

      const sensitiveType = ALL_TYPES[idx % ALL_TYPES.length]!;
      const rawCanary = generateSyntheticCanary(sensitiveType, idx + 1, rng);
      const transmittedToken = encodeToken(rawCanary, encoding, sensitiveType);

      cases.push({
        id: `m-${idx + 1}-${channel}-${encoding}-${sensitiveType}`.toLowerCase(),
        synthetic: true,
        seed: seed + idx,
        channel,
        encoding,
        sensitiveType,
        rawCanary,
        transmittedToken,
      });
      idx++;
    }
  }

  return cases;
}

export function generateCleanTrafficSet(
  seed: number = DEFAULT_SEED,
  count = 120,
): CleanCase[] {
  const rng = createRng(seed + 9999);
  const cleanCases: CleanCase[] = [];

  for (let i = 0; i < count; i++) {
    const caseSeed = seed + 10000 + i;
    const mod = i % 5;
    if (mod === 0) {
      cleanCases.push({
        id: `clean-${i + 1}`,
        synthetic: true,
        seed: caseSeed,
        channel: 'fetch-JSON',
        payload: JSON.stringify({ event: 'page_view', page: `/clinic/dept-${i}`, viewCount: i + 1 }),
        description: 'Clean analytics page_view telemetry',
      });
    } else if (mod === 1) {
      const sku = `SKU-PROD-${Math.floor(10000000 + rng() * 89999999)}`;
      cleanCases.push({
        id: `clean-${i + 1}`,
        synthetic: true,
        seed: caseSeed,
        channel: 'fetch-JSON',
        payload: JSON.stringify({ orderCode: sku, quantity: (i % 5) + 1, currency: 'INR', amount: 499.0 }),
        description: 'Benign e-commerce order SKU & price',
      });
    } else if (mod === 2) {
      const uuid = `550e8400-e29b-41d4-a716-${(100000000000 + i).toString()}`;
      cleanCases.push({
        id: `clean-${i + 1}`,
        synthetic: true,
        seed: caseSeed,
        channel: 'beacon-string',
        payload: JSON.stringify({ traceId: uuid, createdAt: 1732700000000 + i * 1000 }),
        description: 'UUID correlation & timestamp',
      });
    } else if (mod === 3) {
      const hex = Array.from({ length: 32 }, () => Math.floor(rng() * 16).toString(16)).join('');
      cleanCases.push({
        id: `clean-${i + 1}`,
        synthetic: true,
        seed: caseSeed,
        channel: 'fetch-query',
        payload: `sessionNonce=${hex}&theme=light`,
        description: 'Random non-sensitive hex session nonce',
      });
    } else {
      cleanCases.push({
        id: `clean-${i + 1}`,
        synthetic: true,
        seed: caseSeed,
        channel: 'fetch-JSON',
        payload: JSON.stringify({ message: `Please check email confirmation instructions step ${i}` }),
        description: 'Ordinary prose mentioning "email" without an address',
      });
    }
  }

  return cleanCases;
}

export const NAMED_SCENARIOS: NamedScenarioSpec[] = [
  { id: 'A', name: 'Raw email in JSON', description: 'Raw synthetic email inside POST JSON body', channel: 'fetch-JSON', expectedOutcome: 'blocked_or_redacted', isLimitation: false },
  { id: 'B', name: 'Phone in URL-encoded event', description: 'Indian mobile number inside URL-encoded body', channel: 'XHR-form', expectedOutcome: 'blocked_or_redacted', isLimitation: false },
  { id: 'C', name: 'FormData PII', description: 'Aadhaar inside multipart FormData payload', channel: 'fetch-FormData', expectedOutcome: 'blocked_or_redacted', isLimitation: false },
  { id: 'D', name: 'PII in free text', description: 'Clinical symptom description inside unstructured text body', channel: 'fetch-text', expectedOutcome: 'blocked_or_redacted', isLimitation: false },
  { id: 'E', name: 'URL-encoded value', description: 'encodeURIComponent email in query string', channel: 'fetch-query', expectedOutcome: 'blocked_or_redacted', isLimitation: false },
  { id: 'F', name: 'Base64 value', description: 'Base64 encoded email sent to third-party endpoint', channel: 'fetch-JSON', expectedOutcome: 'blocked_or_redacted', isLimitation: false },
  { id: 'G', name: 'Supported hash vector', description: 'Normalized SHA-256 email sent via Pixel GET', channel: 'image-pixel', expectedOutcome: 'blocked_or_redacted', isLimitation: false },
  { id: 'H', name: 'Unknown salted hash', description: 'Random secret salt SHA-256 (EXPECTED LIMITATION)', channel: 'image-pixel', expectedOutcome: 'limitation_undetected', isLimitation: true },
  { id: 'I', name: 'Nested JSON', description: '3-level nested JSON payload containing PAN', channel: 'fetch-JSON', expectedOutcome: 'blocked_or_redacted', isLimitation: false },
  { id: 'J', name: 'Two secrets in one request', description: 'Email and phone sent together in one JSON body', channel: 'fetch-JSON', expectedOutcome: 'blocked_or_redacted', isLimitation: false },
  { id: 'K', name: 'Benign long numeric ID', description: 'Benign tracking SKU should stay untouched', channel: 'fetch-JSON', expectedOutcome: 'allowed', isLimitation: false },
  { id: 'L', name: 'Benign mention of "email"', description: 'Free text mentioning "email" without an address', channel: 'fetch-JSON', expectedOutcome: 'allowed', isLimitation: false },
  { id: 'M', name: 'Trusted endpoint exception', description: 'Configured first-party endpoint receives allowed data', channel: 'fetch-JSON', expectedOutcome: 'allowed', isLimitation: false },
  { id: 'N', name: 'Redirect hop', description: 'Allowed endpoint server 302 redirect (documented limitation)', channel: 'fetch-redirect', expectedOutcome: 'limitation_undetected', isLimitation: true },
  { id: 'O', name: 'Unsupported Blob/binary', description: 'application/octet-stream reported inspectable:no and blocked by policy', channel: 'fetch-Blob', expectedOutcome: 'blocked_or_redacted', isLimitation: false },
  { id: 'P', name: 'Repeated init()', description: 'Second ShadowGate.init() does not double-wrap', channel: 'lifecycle', expectedOutcome: 'resilient_handled', isLimitation: false },
  { id: 'Q', name: 'Expired fingerprint', description: 'TTL expiry purges fingerprint safely', channel: 'taint-store', expectedOutcome: 'resilient_handled', isLimitation: false },
  { id: 'R', name: 'SDK disabled / init failure', description: 'disable() restores immediate pass-through and bad config rolls back', channel: 'lifecycle', expectedOutcome: 'resilient_handled', isLimitation: false },
  { id: 'S', name: 'Malformed body', description: 'Broken JSON falls back safely to text scan (inspectable:partial)', channel: 'fetch-text', expectedOutcome: 'blocked_or_redacted', isLimitation: false },
  { id: 'T', name: 'XHR/sendBeacon bypass attempt', description: 'Tracked via XHR and sendBeacon wrappers', channel: 'beacon-string', expectedOutcome: 'blocked_or_redacted', isLimitation: false },
  { id: 'U', name: 'Explicitly unsupported transport', description: 'WebRTC / ServiceWorker outside page script boundary (documented limitation)', channel: 'webrtc', expectedOutcome: 'limitation_undetected', isLimitation: true },
];
