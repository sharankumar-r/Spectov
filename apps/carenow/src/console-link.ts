/**
 * Link between this protected page and the ShadowGate console (via the local collector control plane).
 *
 * - Forwards ShadowGate's metadata-only audit events (ShadowGate.subscribe) to /__ledger.
 * - Sends a heartbeat with status, active config and the value-free taint summary to /__sensor.
 * - Applies policy/config overrides published from the console, validated by the SDK schema.
 *
 * Control-plane calls use the native fetch captured at import time, before ShadowGate wraps it:
 * they carry only metadata to a local endpoint and must not be intercepted (or recursively logged).
 */
import { ShadowGate, validateConfig, type EgressEvent, type ShadowGateConfig } from '@shadowgate/sdk';
import { CARENOW_SHADOWGATE_CONFIG } from './shadowgate-config.js';
import { COLLECTOR_BASE, isBroadcastCollectorMode } from './vendors.js';

export const nativeFetch: typeof fetch = window.fetch.bind(window);
export const sensorId = `carenow-${Math.random().toString(36).slice(2, 8)}`;

let activeConfig: ShadowGateConfig = CARENOW_SHADOWGATE_CONFIG;
let appliedVersion = 0;
let configError: string | null = null;
const appliedListeners = new Set<() => void>();

export function getActiveConfig(): ShadowGateConfig {
  return activeConfig;
}

/** Called after a console config is applied (ShadowGate was re-initialised, so taint state was reset). */
export function onConfigApplied(fn: () => void): () => void {
  appliedListeners.add(fn);
  return () => appliedListeners.delete(fn);
}

async function control(path: string, init?: RequestInit, timeoutMs = 1500): Promise<Response | null> {
  if (isBroadcastCollectorMode()) return null;
  const ctrl = new AbortController();
  const t = window.setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await nativeFetch(`${COLLECTOR_BASE}${path}`, { ...init, signal: ctrl.signal });
  } catch {
    return null;
  } finally {
    window.clearTimeout(t);
  }
}

/** Pull the console's published config (if any) and make it the active one. Returns true if it changed. */
export async function syncConfig(): Promise<boolean> {
  const res = await control('/__config');
  if (!res?.ok) return false;
  const { version, config } = (await res.json()) as { version: number; config: unknown };
  if (version === appliedVersion) return false;
  appliedVersion = version;
  if (config === null) {
    configError = null;
    activeConfig = CARENOW_SHADOWGATE_CONFIG;
    return true;
  }
  // The protected site's own origins are not the console's to change
  const candidate = { ...(config as object), firstPartyOrigins: CARENOW_SHADOWGATE_CONFIG.firstPartyOrigins };
  const validated = validateConfig(candidate);
  if (!validated.success) {
    configError = validated.error?.issues.map((i) => i.message).join('; ') ?? 'invalid config';
    return false;
  }
  configError = null;
  activeConfig = validated.data;
  return true;
}

function applyActiveConfig(): void {
  const status = ShadowGate.getStatus() as { initialized?: boolean; enabled?: boolean };
  if (status.initialized) {
    ShadowGate.destroy();
    ShadowGate.init(activeConfig);
    if (!status.enabled) ShadowGate.disable();
  }
  appliedListeners.forEach((fn) => fn());
}

let started = false;

export function startConsoleLink(): void {
  if (started || isBroadcastCollectorMode()) return;
  started = true;

  let queue: EgressEvent[] = [];
  ShadowGate.subscribe((event) => queue.push(event));

  window.setInterval(() => {
    if (queue.length === 0) return;
    const events = queue;
    queue = [];
    void control('/__ledger', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sensorId, events }),
    });
  }, 400);

  const heartbeat = async () => {
    const res = await control('/__sensor', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sensorId,
        page: window.location.pathname,
        status: ShadowGate.getStatus(),
        config: activeConfig,
        configError,
        appliedConfigVersion: appliedVersion,
        taint: ShadowGate.taintSummary(),
      }),
    });
    if (!res?.ok) return;
    const { configVersion } = (await res.json()) as { configVersion: number };
    if (configVersion !== appliedVersion && (await syncConfig())) applyActiveConfig();
  };
  void heartbeat();
  window.setInterval(() => void heartbeat(), 2000);
}
