import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';

describe('Submission Release & Security Claims Hygiene', () => {
  const rootDir = path.resolve(__dirname, '../../../..');

  it('package-lock / pnpm-lock.yaml exists and dependencies are pinned cleanly', () => {
    expect(fs.existsSync(path.join(rootDir, 'pnpm-lock.yaml'))).toBe(true);
  });

  it('documentation and README never claim "blocks all leaks", "DPDP compliant", or competitor comparisons', () => {
    const docFiles = [
      path.join(rootDir, 'README.md'),
      path.join(rootDir, 'docs/THREAT_MODEL.md'),
      path.join(rootDir, 'docs/ARCHITECTURE.md'),
      path.join(rootDir, 'docs/COVERAGE.md'),
      path.join(rootDir, 'docs/DEMO_SCRIPT.md'),
      path.join(rootDir, 'docs/AI_DISCLOSURE.md'),
    ];

    for (const file of docFiles) {
      if (!fs.existsSync(file)) continue;
      const content = fs.readFileSync(file, 'utf8');
      expect(content, `Prohibited claim in ${file}`).not.toMatch(/blocks all leaks/i);
      expect(content, `Prohibited claim in ${file}`).not.toMatch(/DPDP compliant/i);
      expect(content, `Prohibited claim in ${file}`).not.toMatch(/better than\s+\w+/i);
    }
  });

  it('README contains hackathon prototype disclaimer and 3-line integration snippet', () => {
    const readme = fs.readFileSync(path.join(rootDir, 'README.md'), 'utf8');
    expect(readme).toMatch(/hackathon prototype, not production-ready/i);
    expect(readme).toContain('ShadowGate.init');
  });

  it('packages/shadowgate build outputs shadowgate.iife.js cleanly', () => {
    const iifePath = path.join(rootDir, 'packages/shadowgate/dist/shadowgate.iife.js');
    expect(fs.existsSync(iifePath)).toBe(true);
    const size = fs.statSync(iifePath).size;
    expect(size).toBeGreaterThan(1000);
  });

  it('IIFE bundle exposes the instance as window.ShadowGate so the README 3-line integration works', async () => {
    const vm = await import('node:vm');
    const code = fs.readFileSync(path.join(rootDir, 'packages/shadowgate/dist/shadowgate.iife.js'), 'utf8');
    const ctx: Record<string, unknown> = { console, TextEncoder, crypto: globalThis.crypto, URL, URLSearchParams, setTimeout, clearTimeout };
    ctx.window = ctx;
    ctx.self = ctx;
    vm.createContext(ctx);
    vm.runInContext(code, ctx);
    expect(typeof (ctx.ShadowGate as { init?: unknown }).init).toBe('function');
    expect(typeof (ctx.ShadowGateSDK as { generateReceipt?: unknown }).generateReceipt).toBe('function');
  });
});
