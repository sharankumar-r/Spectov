import { describe, it, expect } from 'vitest';
import { generateReceipt } from '../../src/ledger/receipt.js';
import { createEgressEvent } from '../../src/schema.js';

describe('Privacy Receipt Generator (ledger/receipt.ts)', () => {
  it('generates plain-language per-destination summaries without exposing raw secrets', () => {
    const events = [
      createEgressEvent({
        channel: 'fetch',
        destination: 'http://127.0.0.1:4400/analytics/collect',
        findings: [],
        action: 'allow',
        reason: 'No sensitive findings',
        bytesBefore: 48,
        bytesAfter: 48,
        overheadMs: 0.2,
        inspectable: 'yes',
      }),
      createEgressEvent({
        channel: 'fetch',
        destination: 'http://127.0.0.1:4400/analytics/collect',
        findings: [
          {
            type: 'EMAIL',
            via: 'taint',
            encoding: 'raw',
            location: 'body.json.email',
            confidence: 1.0,
          },
          {
            type: 'HEALTH',
            via: 'taint',
            encoding: 'raw',
            location: 'body.json.symptoms',
            confidence: 1.0,
          },
        ],
        action: 'redact',
        reason: 'Matched analytics rule',
        bytesBefore: 120,
        bytesAfter: 65,
        overheadMs: 0.4,
        inspectable: 'yes',
      }),
      createEgressEvent({
        channel: 'image',
        destination: 'http://127.0.0.1:4400/tr',
        findings: [
          {
            type: 'EMAIL',
            via: 'taint',
            encoding: 'sha256_normalized',
            location: 'query.em',
            confidence: 1.0,
          },
        ],
        action: 'redact',
        reason: 'Matched pixel rule',
        bytesBefore: 140,
        bytesAfter: 70,
        overheadMs: 0.3,
        inspectable: 'yes',
      }),
    ];

    const summary = generateReceipt(events, 'http://127.0.0.1:3000');
    expect(summary.totalEvents).toBe(3);
    expect(summary.typesProtected).toContain('EMAIL');
    expect(summary.typesProtected).toContain('HEALTH');
    expect(summary.perDestination).toBeDefined();
    expect(summary.perDestination!.length).toBe(2);

    const analyticsSummary = summary.perDestination!.find((d) =>
      d.destination.includes('/analytics/collect'),
    );
    expect(analyticsSummary).toBeDefined();
    expect(analyticsSummary!.summary).toMatch(/email/i);
    expect(analyticsSummary!.summary).toMatch(/symptoms|health/i);
    expect(analyticsSummary!.summary).toMatch(/removed|redacted/i);
  });
});
