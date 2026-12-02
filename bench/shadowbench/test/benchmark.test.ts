import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  generateBenchmarkMatrix,
  generateCleanTrafficSet,
  NAMED_SCENARIOS,
} from '../src/cases.js';
import { computeConfigMetrics, formatMarkdownReport } from '../src/metrics.js';

describe('ShadowBench Determinism, Metrics Math & Non-Hardcoded Audit', () => {
  it('generates identical deterministic matrix and clean set across runs with fixed seed', () => {
    const run1Matrix = generateBenchmarkMatrix(20261206);
    const run2Matrix = generateBenchmarkMatrix(20261206);
    expect(run1Matrix).toEqual(run2Matrix);
    expect(run1Matrix.length).toBeGreaterThanOrEqual(40);

    const clean1 = generateCleanTrafficSet(20261206, 120);
    const clean2 = generateCleanTrafficSet(20261206, 120);
    expect(clean1).toEqual(clean2);
    expect(clean1.length).toBeGreaterThanOrEqual(100);
  });

  it('defines all 21 named scenarios A through U with expected outcomes', () => {
    const letters = 'ABCDEFGHIJKLMNOPQRSTU'.split('');
    expect(NAMED_SCENARIOS.map((s) => s.id)).toEqual(letters);
    // H, N, U are explicit threat-model limitations
    const h = NAMED_SCENARIOS.find((s) => s.id === 'H');
    const n = NAMED_SCENARIOS.find((s) => s.id === 'N');
    const u = NAMED_SCENARIOS.find((s) => s.id === 'U');
    expect(h?.isLimitation).toBe(true);
    expect(n?.isLimitation).toBe(true);
    expect(u?.isLimitation).toBe(true);
  });

  it('computes exact metrics matching a hand-computed example (zero rounding fabrication)', () => {
    // Hand-computed example:
    // Sensitive attempts (in-scope): 4 total -> 3 prevented, 1 leaked
    // Clean attempts: 4 total -> 3 allowed cleanly, 1 false positive (blocked/redacted)
    // Recall = 3/4 = 0.75
    // Leakage rate = 1/4 = 0.25
    // FPR = 1/4 = 0.25
    // Precision = TP / (TP + FP) = 3 / (3 + 1) = 0.75
    // F1 = 2 * 0.75 * 0.75 / (0.75 + 0.75) = 0.75
    // Latency samples: [1, 2, 3, 4, 10] -> sorted median (p50)=3, p95=10
    const metrics = computeConfigMetrics({
      configName: 'test-config',
      fixtureVersion: 'shadowbench.v1',
      sensitiveOutcomes: [
        { channel: 'fetch-JSON', encoding: 'plain', leakedToCollector: false, blockedOrRedacted: true },
        { channel: 'fetch-query', encoding: 'URL-encoded', leakedToCollector: false, blockedOrRedacted: true },
        { channel: 'image-pixel', encoding: 'SHA-256', leakedToCollector: false, blockedOrRedacted: true },
        { channel: 'beacon-string', encoding: 'base64', leakedToCollector: true, blockedOrRedacted: false },
      ],
      cleanOutcomes: [
        { deliveredCleanly: true, falsePositive: false },
        { deliveredCleanly: true, falsePositive: false },
        { deliveredCleanly: true, falsePositive: false },
        { deliveredCleanly: false, falsePositive: true },
      ],
      latenciesMs: [10, 2, 1, 4, 3],
    });

    expect(metrics.leakageRate.numerator).toBe(1);
    expect(metrics.leakageRate.denominator).toBe(4);
    expect(metrics.leakageRate.value).toBeCloseTo(0.25, 6);

    expect(metrics.recall.numerator).toBe(3);
    expect(metrics.recall.denominator).toBe(4);
    expect(metrics.recall.value).toBeCloseTo(0.75, 6);

    expect(metrics.falsePositiveRate.numerator).toBe(1);
    expect(metrics.falsePositiveRate.denominator).toBe(4);
    expect(metrics.falsePositiveRate.value).toBeCloseTo(0.25, 6);

    expect(metrics.precision.numerator).toBe(3);
    expect(metrics.precision.denominator).toBe(4);
    expect(metrics.f1.value).toBeCloseTo(0.75, 6);

    expect(metrics.analyticsPreserved.numerator).toBe(3);
    expect(metrics.analyticsPreserved.denominator).toBe(4);
    expect(metrics.latencyMs.p50).toBe(3);
    expect(metrics.latencyMs.p95).toBe(10);
  });

  it('formatted report includes numerator/denominator, fixture version, run timestamp, and limitation disclosures', () => {
    const sampleMetrics = computeConfigMetrics({
      configName: 'shadowgate',
      fixtureVersion: 'shadowbench.v1',
      sensitiveOutcomes: [
        { channel: 'fetch-JSON', encoding: 'plain', leakedToCollector: false, blockedOrRedacted: true },
      ],
      cleanOutcomes: [{ deliveredCleanly: true, falsePositive: false }],
      latenciesMs: [0.4],
    });

    const md = formatMarkdownReport({
      fixtureVersion: 'shadowbench.v1',
      timestamp: '2026-12-05T10:00:00.000Z',
      command: 'pnpm bench',
      environment: { os: 'win32', node: 'v22.14.0', browser: 'Chromium' },
      configs: [sampleMetrics],
      scenarios: [],
      limitations: ['Unknown salted hashes', 'WebRTC data channels'],
    });

    expect(md).toContain('shadowbench.v1');
    expect(md).toContain('2026-12-05T10:00:00.000Z');
    expect(md).toContain('1 / 1');
    expect(md).toContain('Unknown salted hashes');
  });

  it('no hard-coded benchmark percentages exist in bench/shadowbench/src', () => {
    const srcDir = path.resolve(__dirname, '../src');
    if (!fs.existsSync(srcDir)) return;
    const files = fs.readdirSync(srcDir).filter((f) => f.endsWith('.ts'));
    for (const file of files) {
      const content = fs.readFileSync(path.join(srcDir, file), 'utf8');
      // Benchmark runner & generator must compute metrics dynamically, never embed hardcoded "100.00%" summary strings
      expect(content).not.toMatch(/recall:\s*['"]?100(\.0+)?%/i);
      expect(content).not.toMatch(/leakageRate:\s*['"]?0(\.0+)?%/i);
    }
  });
});
