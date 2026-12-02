/**
 * CareNow Third-Party Vendors Harness
 * All endpoints strictly target the local collector at http://127.0.0.1:4400.
 * Zero external requests are made during development or automated tests.
 */
import * as Sentry from '@sentry/browser';
import { record as rrwebRecord } from 'rrweb';
import { createRrwebOptions } from '@shadowgate/sdk';

export const COLLECTOR_BASE = 'http://127.0.0.1:4400';

/**
 * In static serverless deployments (Vercel/Netlify without localhost collector) or ?collector=broadcast,
 * mirror outgoing telemetry safely via in-browser BroadcastChannel('shadowgate-collector') after fetch fails or offline.
 */
export function isBroadcastCollectorMode(): boolean {
  if (typeof window === 'undefined') return false;
  if (new URLSearchParams(window.location.search).get('collector') === 'broadcast') return true;
  const h = window.location.hostname;
  return h !== '127.0.0.1' && h !== 'localhost';
}

export function getCollectorBase(): string {
  if (isBroadcastCollectorMode() && typeof window !== 'undefined') {
    return `${window.location.origin}/__mock_collector`;
  }
  return COLLECTOR_BASE;
}

function broadcastCollectorRecord(path: string, body: string): void {
  if (typeof BroadcastChannel === 'undefined') return;
  try {
    const ch = new BroadcastChannel('shadowgate-collector');
    ch.postMessage({ ts: Date.now(), path, rawBody: body });
    ch.close();
  } catch {
    // Ignore if BroadcastChannel unsupported
  }
}

export interface ConsultationFormState {
  // Patient
  name: string;
  mobile: string;
  email: string;
  dob: string;
  city: string;
  aadhaar: string;
  // Appointment (non-sensitive)
  specialty: string;
  consultType: string;
  date: string;
  slot: string;
  // Health
  symptoms: string;
  duration: string;
  medications: string;
  allergies: string;
}

/**
 * Vendor 1: Google Analytics-style Telemetry
 */
export async function trackAnalyticsPageView(step: string): Promise<void> {
  const payload = JSON.stringify({
    event: 'page_view',
    page: `/consultation/${step}`,
    ts: Date.now(),
  });
  try {
    await fetch(`${getCollectorBase()}/analytics/collect`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: payload,
    });
  } catch {
    // Fallback cleanly in offline/static mode
  }
  if (isBroadcastCollectorMode()) {
    broadcastCollectorRecord('/analytics/collect', payload);
  }
}

export async function trackAnalyticsFormSubmit(form: ConsultationFormState): Promise<void> {
  const payload = JSON.stringify({
    event: 'form_submit',
    pageUrl: `${window.location.origin}/book?email=${encodeURIComponent(form.email)}&city=${encodeURIComponent(form.city)}`,
    email: form.email,
    symptoms: form.symptoms,
    mobile: form.mobile,
    // Non-sensitive funnel context that analytics legitimately needs
    specialty: form.specialty,
    consult_type: form.consultType,
  });
  try {
    await fetch(`${getCollectorBase()}/analytics/collect`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: payload,
    });
  } catch {
    // Ignore
  }
  if (isBroadcastCollectorMode()) {
    broadcastCollectorRecord('/analytics/collect', payload);
  }
}

/**
 * Vendor 2: Ad Pixel STUB
 * STUB: Replicates documented Meta/TikTok Advanced Matching pixel behavior strictly against localhost collector.
 * Normalises email & phone, computes client-side SHA-256 hex digests, and fires a tracking pixel GET request.
 */
async function sha256Hex(value: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function fireAdPixelStub(email: string, mobile: string): Promise<void> {
  const normEmail = email.trim().toLowerCase();
  const normPhone = mobile.replace(/\D/g, '');
  const emHash = normEmail ? await sha256Hex(normEmail) : '';
  const phHash = normPhone ? await sha256Hex(normPhone) : '';

  await new Promise<void>((resolve) => {
    const img = new Image();
    img.onload = () => resolve();
    img.onerror = () => resolve();
    img.src = `${getCollectorBase()}/tr?ev=Lead&em=${encodeURIComponent(emHash)}&ph=${encodeURIComponent(phHash)}`;
  });
}

/**
 * Vendor 3: rrweb Session Replay Recorder
 * Batches DOM snapshots every 2 seconds and forwards them to /replay on local collector.
 */
export interface ReplayController {
  flush: () => Promise<void>;
  stop: () => void;
}

export function startReplayRecorder(shadowGateEnabled: boolean): ReplayController {
  const bufferedEvents: any[] = [];

  const sendBatch = async () => {
    if (bufferedEvents.length === 0) return;
    const batch = bufferedEvents.splice(0, bufferedEvents.length);
    try {
      await fetch(`${getCollectorBase()}/replay`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          source: 'rrweb',
          count: batch.length,
          events: batch,
        }),
      });
    } catch {
      // Ignore collector errors
    }
  };

  const maskingOpts = shadowGateEnabled ? createRrwebOptions() : null;

  let stopFn: (() => void) | undefined;
  try {
    stopFn = rrwebRecord({
      emit(event: any) {
        bufferedEvents.push(event);
      },
      ...(maskingOpts
        ? {
            ...maskingOpts,
            maskInputOptions: { ...maskingOpts.maskInputOptions, textarea: true },
          }
        : {}),
    } as any);
  } catch {
    // Graceful fallback in non-DOM test environments
  }

  const timer = window.setInterval(() => {
    void sendBatch();
  }, 2000);

  return {
    flush: sendBatch,
    stop: () => {
      window.clearInterval(timer);
      if (stopFn) stopFn();
    },
  };
}

/**
 * Vendor 4: @sentry/browser Error Tracking
 * Uses a local fetch transport targeting http://127.0.0.1:4400/sentry/envelope so localhost
 * collector receives Sentry envelopes cleanly without external network egress.
 */
let sentryInitialized = false;

function makeCollectorSentryTransport() {
  return () => ({
    send: async (request: { body: string | Uint8Array }) => {
      try {
        const bodyText =
          typeof request.body === 'string'
            ? request.body
            : new TextDecoder().decode(request.body);
        const res = await fetch(`${getCollectorBase()}/sentry/envelope`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-sentry-envelope' },
          body: bodyText,
        });
        return { statusCode: res.status };
      } catch {
        return { statusCode: 0 };
      }
    },
    flush: async () => true,
  });
}

export function captureDeliberateBookingError(form: ConsultationFormState): void {
  if (!sentryInitialized) {
    Sentry.init({
      dsn: 'http://shadowgatekey@127.0.0.1:4400/1',
      transport: makeCollectorSentryTransport() as any,
      defaultIntegrations: false,
    });
    sentryInitialized = true;
  }

  Sentry.captureException(new Error('booking failed'), {
    extra: {
      formState: {
        name: form.name,
        mobile: form.mobile,
        email: form.email,
        dob: form.dob,
        city: form.city,
        symptoms: form.symptoms,
        aadhaar: form.aadhaar,
        medications: form.medications,
        allergies: form.allergies,
        specialty: form.specialty,
      },
    },
  });
}
