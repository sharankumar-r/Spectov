import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { ShadowGate } from '../../src/index.js';
import type { ShadowGateConfig } from '../../src/schema.js';

describe('Zero-Logging & No Raw Value Invariant', () => {
  const canaryValue = 'CANARY_SENSITIVE_SECRET_TOKEN_998877';

  const config: ShadowGateConfig = {
    mode: 'monitor',
    firstPartyOrigins: ['http://localhost:3000'],
    policies: [
      {
        match: '*',
        defaultAction: 'allow',
      },
    ],
    onError: 'fail-open',
  };

  let consoleSpy: {
    log: any;
    info: any;
    warn: any;
    error: any;
    debug: any;
  };

  beforeEach(() => {
    // Mock native fetch to avoid real DNS lookups in unit tests
    window.fetch = vi.fn().mockResolvedValue(new Response('ok')) as any;
    navigator.sendBeacon = vi.fn().mockReturnValue(true) as any;

    consoleSpy = {
      log: vi.spyOn(console, 'log'),
      info: vi.spyOn(console, 'info'),
      warn: vi.spyOn(console, 'warn'),
      error: vi.spyOn(console, 'error'),
      debug: vi.spyOn(console, 'debug'),
    };
  });

  afterEach(() => {
    ShadowGate.destroy();
    vi.restoreAllMocks();
  });

  it('never logs raw canary values to console across any channel or taint interaction', async () => {
    ShadowGate.init(config);

    // 1. Taint registration
    ShadowGate.taint(canaryValue, 'PASSWORD');

    // 2. Fetch egress containing canary in body and query
    await window.fetch(`http://localhost:3000/log?secret=${canaryValue}`, {
      method: 'POST',
      body: JSON.stringify({ token: canaryValue }),
    });

    // 3. SendBeacon containing canary
    navigator.sendBeacon('http://localhost:3000/beacon', canaryValue);

    // 4. Image GET containing canary
    const img = new Image();
    img.src = `http://localhost:3000/pixel.gif?auth=${canaryValue}`;

    // Verify: No console method was ever called with the canary string
    const allSpies = [
      consoleSpy.log,
      consoleSpy.info,
      consoleSpy.warn,
      consoleSpy.error,
      consoleSpy.debug,
    ];

    for (const spy of allSpies) {
      for (const call of spy.mock.calls) {
        const fullCallStr = call
          .map((arg: any) => (typeof arg === 'object' ? JSON.stringify(arg) : String(arg)))
          .join(' ');
        expect(fullCallStr).not.toContain(canaryValue);
      }
    }

    // Verify: In-memory ledger never contains canary in destination or any other field
    const ledgerEvents = ShadowGate.ledger();
    expect(ledgerEvents.length).toBeGreaterThan(0);
    for (const event of ledgerEvents) {
      expect(event.destination).not.toContain(canaryValue);
      expect(event.destination).not.toContain('?');
      const serialized = JSON.stringify(event);
      expect(serialized).not.toContain(canaryValue);
    }
  });
});
