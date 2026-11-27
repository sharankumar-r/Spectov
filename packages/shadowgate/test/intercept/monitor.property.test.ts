import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as fc from 'fast-check';
import { ShadowGate } from '../../src/index.js';
import type { ShadowGateConfig } from '../../src/schema.js';

describe('Monitor Mode Property Test (Fast-Check)', () => {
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

  beforeEach(() => {
    if (!window.fetch) {
      window.fetch = vi.fn().mockResolvedValue(new Response('ok')) as any;
    }
  });

  afterEach(() => {
    ShadowGate.destroy();
    vi.restoreAllMocks();
  });

  it('for arbitrary JSON bodies, monitor mode never modifies the outgoing body bytes', async () => {
    let capturedBody = '';
    const mockNativeFetch = vi.fn().mockImplementation(async (_input: any, init?: any) => {
      capturedBody = init?.body ?? '';
      return new Response(capturedBody);
    });
    window.fetch = mockNativeFetch;

    ShadowGate.init(config);

    await fc.assert(
      fc.asyncProperty(fc.json(), async (jsonString) => {
        capturedBody = '';
        await window.fetch('http://localhost:3000/api/prop-test', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: jsonString,
        });

        // Prove exact byte-level identity between input and what reached native fetch
        expect(capturedBody).toBe(jsonString);

        // Prove ledger recorded byte counts identically before and after
        const ledgerEvents = ShadowGate.ledger();
        const latest = ledgerEvents[ledgerEvents.length - 1];
        expect(latest).toBeDefined();
        expect(latest?.bytesBefore).toBe(jsonString.length);
        expect(latest?.bytesAfter).toBe(jsonString.length);
      }),
      { numRuns: 100 },
    );
  });
});
