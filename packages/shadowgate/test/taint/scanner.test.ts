import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { ShadowGate } from '../../src/index.js';
import type { ShadowGateConfig } from '../../src/schema.js';
import { computeSha256Hex } from '../../src/taint/encoders.js';

describe('Taint Scanner & Interception Integration (Phase 3)', () => {
  const config: ShadowGateConfig = {
    mode: 'monitor',
    firstPartyOrigins: ['http://localhost:3000'],
    policies: [
      {
        match: '*',
        defaultAction: 'allow',
      },
    ],
    transforms: {
      hashes: true,
    },
    onError: 'fail-open',
  };

  beforeEach(() => {
    window.fetch = vi.fn().mockResolvedValue(new Response('ok')) as any;
    navigator.sendBeacon = vi.fn().mockReturnValue(true) as any;
  });

  afterEach(() => {
    ShadowGate.destroy();
    vi.restoreAllMocks();
  });

  it('detects tainted email across multiple channels: URL query, nested JSON (3 levels deep), form body, base64 blob, and SHA-256 in image URL', async () => {
    ShadowGate.init(config);

    const testEmail = 'patient.smith@clinic.example.com';
    await ShadowGate.taint(testEmail, 'EMAIL');

    // 1. URL Query Egress via Fetch
    await window.fetch(`http://localhost:3000/api/track?contact=${encodeURIComponent(testEmail)}`);

    // 2. JSON Body Nested 3 Levels Deep via Fetch
    const nestedBody = JSON.stringify({
      level1: {
        level2: {
          level3: {
            userEmail: testEmail,
          },
        },
      },
    });
    await window.fetch('http://localhost:3000/api/profile', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: nestedBody,
    });

    // 3. Form-encoded body via sendBeacon
    const formBody = new URLSearchParams();
    formBody.set('recipient', testEmail);
    formBody.set('status', 'confirmed');
    navigator.sendBeacon('http://localhost:3000/api/beacon-form', formBody);

    // 4. Base64 encoded in request body
    const base64Email = Buffer.from(testEmail).toString('base64');
    await window.fetch('http://localhost:3000/api/b64-upload', {
      method: 'POST',
      body: JSON.stringify({ token: base64Email }),
    });

    // 5. SHA-256 hash in Image pixel URL
    const emailHash = await computeSha256Hex(testEmail.trim().toLowerCase());
    const img = new Image();
    img.src = `http://localhost:3000/pixel.gif?em_hash=${emailHash}&cid=pixel-101`;

    const events = ShadowGate.ledger();
    expect(events.length).toBeGreaterThanOrEqual(5);

    // Verify 1: URL Query finding
    const queryEvent = events.find((e) => e.destination.includes('/api/track'));
    expect(queryEvent?.findings.some((f) => f.via === 'taint' && f.type === 'EMAIL')).toBe(true);

    // Verify 2: Nested JSON finding
    const jsonEvent = events.find((e) => e.destination.includes('/api/profile'));
    expect(
      jsonEvent?.findings.some(
        (f) => f.via === 'taint' && f.type === 'EMAIL' && f.location.includes('body.json.level1.level2.level3'),
      ),
    ).toBe(true);

    // Verify 3: Form-encoded finding
    const formEvent = events.find((e) => e.destination.includes('/api/beacon-form'));
    expect(formEvent?.findings.some((f) => f.via === 'taint' && f.type === 'EMAIL')).toBe(true);

    // Verify 4: Base64 finding
    const b64Event = events.find((e) => e.destination.includes('/api/b64-upload'));
    expect(
      b64Event?.findings.some((f) => f.via === 'taint' && f.type === 'EMAIL' && f.encoding === 'base64'),
    ).toBe(true);

    // Verify 5: SHA-256 image URL finding
    const imgEvent = events.find((e) => e.destination.includes('/pixel.gif'));
    expect(
      imgEvent?.findings.some((f) => f.via === 'taint' && f.type === 'EMAIL' && f.encoding.includes('sha256')),
    ).toBe(true);
  });

  it('hash variants match ONLY when transforms.hashes is enabled', async () => {
    // Disabled hashes config
    const noHashConfig: ShadowGateConfig = {
      ...config,
      transforms: { hashes: false },
    };
    ShadowGate.init(noHashConfig);

    const email = 'doctor.jones@hospital.org';
    await ShadowGate.taint(email, 'EMAIL');

    const emailHash = await computeSha256Hex(email.trim().toLowerCase());
    await window.fetch(`http://localhost:3000/api/track?hash=${emailHash}`);

    const events = ShadowGate.ledger();
    expect(events).toHaveLength(1);
    // Findings should NOT contain the hash when transforms.hashes is false
    expect(events[0].findings.filter((f) => f.encoding.includes('sha256'))).toHaveLength(0);
  });

  it('random-salted hash of the same email is NOT reported as a finding (limitation respected)', async () => {
    ShadowGate.init(config);

    const email = 'patient.smith@clinic.example.com';
    await ShadowGate.taint(email, 'EMAIL');

    // Simulate third-party script computing salted hash with unknown secret salt
    const randomSalt = 'k98#mZ$randomSecretSalt!';
    const saltedHash = await computeSha256Hex(randomSalt + email);

    await window.fetch(`http://localhost:3000/api/thirdparty?custom_hash=${saltedHash}`);

    const events = ShadowGate.ledger();
    const event = events[events.length - 1];

    // Salted hash cannot be reversed or matched without salt -> must NOT report finding
    expect(event.findings.filter((f) => f.via === 'taint')).toHaveLength(0);
  });

  it('unknown encrypted/binary payload is marked inspectable: no', async () => {
    ShadowGate.init(config);

    // Binary payload
    const encryptedBytes = new Uint8Array([0xde, 0xad, 0xbe, 0xef, 0x01, 0x02, 0x03]);
    const blob = new Blob([encryptedBytes], { type: 'application/octet-stream' });

    navigator.sendBeacon('http://localhost:3000/api/binary-telemetry', blob);

    await new Promise((r) => setTimeout(r, 20));

    const events = ShadowGate.ledger();
    const lastEvent = events[events.length - 1];
    expect(lastEvent.inspectable).toBe('no');
  });

  it('performance: scanning a 10 KB payload against 200 fingerprints takes under 2 ms median', async () => {
    ShadowGate.init(config);

    // Taint 200 distinct email addresses
    for (let i = 0; i < 200; i++) {
      await ShadowGate.taint(`patient_${i}_identifier@clinic-ehr.example.com`, 'EMAIL');
    }

    // 10 KB text payload with a few target matches embedded
    const padding = 'Lorem ipsum dolor sit amet, consectetur adipiscing elit. '.repeat(150);
    const payload = `${padding} patient_100_identifier@clinic-ehr.example.com ${padding}`;
    expect(payload.length).toBeGreaterThan(10000);

    const timings: number[] = [];
    const runs = 25;

    for (let r = 0; r < runs; r++) {
      const start = performance.now();
      const matches = ShadowGate.scanTaint(payload);
      const duration = performance.now() - start;
      timings.push(duration);
      expect(matches.length).toBeGreaterThan(0);
    }

    timings.sort((a, b) => a - b);
    const medianMs = timings[Math.floor(runs / 2)];
    console.log(`[ShadowGate Benchmark] 10KB / 200 fingerprints median scan time: ${medianMs.toFixed(3)} ms`);

    // Must be under 2 ms median
    expect(medianMs).toBeLessThan(2.0);
  });

  it('zero-logging invariant: no test or log output contains the raw tainted canary', async () => {
    const consoleSpy = {
      log: vi.spyOn(console, 'log'),
      warn: vi.spyOn(console, 'warn'),
      error: vi.spyOn(console, 'error'),
    };

    ShadowGate.init(config);

    const canarySecret = 'CANARY_SENSITIVE_TAINT_99887766';
    await ShadowGate.taint(canarySecret, 'PASSWORD');

    await window.fetch('http://localhost:3000/api/auth', {
      method: 'POST',
      body: JSON.stringify({ pass: canarySecret }),
    });

    const allSpies = [consoleSpy.log, consoleSpy.warn, consoleSpy.error];
    for (const spy of allSpies) {
      for (const call of spy.mock.calls) {
        const fullCallStr = call.map((arg: any) => String(arg)).join(' ');
        expect(fullCallStr).not.toContain(canarySecret);
      }
    }

    const events = ShadowGate.ledger();
    for (const ev of events) {
      const serialized = JSON.stringify(ev);
      expect(serialized).not.toContain(canarySecret);
    }
  });
});
