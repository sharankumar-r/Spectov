import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

describe('THREAT_MODEL.md Doc-Lint Test', () => {
  const threatModelPath = resolve(__dirname, '../../../docs/THREAT_MODEL.md');

  it('exists on disk', () => {
    expect(existsSync(threatModelPath)).toBe(true);
  });

  it('mentions required channels and unsupported transports section', () => {
    const content = readFileSync(threatModelPath, 'utf-8');

    // Required channels mentioned
    expect(content).toMatch(/fetch/i);
    expect(content).toMatch(/XHR/);
    expect(content).toMatch(/sendBeacon/);
    expect(content).toMatch(/image/i);
    expect(content).toMatch(/WebSocket/i);
    expect(content).toMatch(/form/i);

    // Section "Unsupported transports" must exist
    expect(content).toMatch(/## .*Unsupported transports/i);

    // Must mention unsupported examples
    expect(content).toMatch(/WebRTC/i);
    expect(content).toMatch(/EventSource/i);
    expect(content).toMatch(/Service Worker/i);

    // Negative constraints check: no forbidden marketing claims
    expect(content).not.toMatch(/blocks all leaks/i);
    expect(content).not.toMatch(/DPDP compliant/i);
    expect(content).not.toMatch(/better than/i);
    expect(content).not.toMatch(/universal browser privacy/i);
    expect(content).not.toMatch(/arbitrary-hash detection/i);

    // Required positioning phrases present
    expect(content).toMatch(/reduces accidental data leakage/i);
    expect(content).toMatch(/supports data minimisation/i);
  });
});
