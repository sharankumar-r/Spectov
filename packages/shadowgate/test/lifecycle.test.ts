import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { ShadowGate } from '../src/index.js';
import type { ShadowGateConfig } from '../src/schema.js';

describe('ShadowGate Lifecycle & Native Reference Restoration', () => {
  const baseConfig: ShadowGateConfig = {
    mode: 'enforce',
    firstPartyOrigins: ['http://localhost:3000'],
    policies: [
      {
        match: '*',
        defaultAction: 'allow',
      },
    ],
    onError: 'fail-open',
  };

  let originalFetch: typeof window.fetch;
  let originalSendBeacon: typeof navigator.sendBeacon;

  beforeEach(() => {
    if (!window.fetch) {
      window.fetch = globalThis.fetch ?? ((() => Promise.resolve(new Response())) as any);
    }
    if (!navigator.sendBeacon) {
      navigator.sendBeacon = (() => true) as any;
    }
    originalFetch = window.fetch;
    originalSendBeacon = navigator.sendBeacon;
  });

  afterEach(() => {
    ShadowGate.destroy();
  });

  it('init then destroy leaves window.fetch === the original reference', () => {
    expect(window.fetch).toBe(originalFetch);

    ShadowGate.init(baseConfig);
    // After init, fetch is wrapped
    expect(window.fetch).not.toBe(originalFetch);

    ShadowGate.destroy();
    // After destroy, fetch must strictly equal original reference
    expect(window.fetch).toBe(originalFetch);
  });

  it('init then destroy also leaves navigator.sendBeacon === original reference', () => {
    ShadowGate.init(baseConfig);
    expect(navigator.sendBeacon).not.toBe(originalSendBeacon);

    ShadowGate.destroy();
    expect(navigator.sendBeacon).toBe(originalSendBeacon);
  });
});
