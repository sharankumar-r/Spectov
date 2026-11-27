import { describe, it, expect } from 'vitest';
import { runDetectorPipeline } from '../../src/detect/pipeline.js';
import type { ScannableSegment } from '../../src/payload/parse.js';

describe('Detector Pipeline & Robustness', () => {
  const canaryValue = 'SUPER_SECRET_CANARY_VALUE_XYZ';

  it('runs detection over nested JSON segments', () => {
    const segments: ScannableSegment[] = [
      {
        location: 'body.json.user.email',
        text: 'arjun.sharma@example.com',
      },
      {
        location: 'body.json.user.phone',
        text: '+91 9876543210',
      },
    ];

    const result = runDetectorPipeline(segments, {
      minConfidence: 0.7,
      lowConfidenceAction: 'log_only',
    });

    expect(result.findings.length).toBe(2);
    expect(result.findings.some((f) => f.type === 'EMAIL' && f.location === 'body.json.user.email')).toBe(true);
    expect(result.findings.some((f) => f.type === 'PHONE_IN' && f.location === 'body.json.user.phone')).toBe(true);
    expect(result.enforcedFindings.length).toBe(2);
  });

  it('applies contextual field name heuristics (e.g. customer_email)', () => {
    const segments: ScannableSegment[] = [
      {
        location: 'query.customer_email',
        text: 'contact-at-company', // non-standard email representation
      },
    ];

    const result = runDetectorPipeline(segments, {
      minConfidence: 0.6,
    });

    // Contextual field matching recognizes field named customer_email as EMAIL
    expect(result.findings.some((f) => f.type === 'EMAIL' && f.location === 'query.customer_email')).toBe(true);
  });

  it('supports custom configured regex identifiers', () => {
    const segments: ScannableSegment[] = [
      {
        location: 'body.json.token',
        text: 'CUST-ID-987654',
      },
    ];

    const result = runDetectorPipeline(segments, {
      customRecognisers: [
        {
          type: 'HEALTH',
          pattern: /CUST-ID-\d{6}/,
          confidence: 0.95,
          reason: 'Custom customer health id pattern',
        },
      ],
    });

    expect(result.findings.length).toBe(1);
    expect(result.findings[0]?.type).toBe('HEALTH');
    expect(result.findings[0]?.confidence).toBe(0.95);
  });

  it('respects allowlists for known-safe IDs and ignores them', () => {
    const segments: ScannableSegment[] = [
      {
        location: 'body.json.order_id',
        text: '4111111111111111', // matches Luhn card, but is on allowlist
      },
    ];

    const result = runDetectorPipeline(segments, {
      allowlist: ['4111111111111111'],
    });

    expect(result.findings.length).toBe(0);
  });

  it('handles lowConfidenceAction ("log_only" by default)', () => {
    const segments: ScannableSegment[] = [
      {
        location: 'body.freeText',
        text: 'Call me at 9876543210 maybe',
      },
    ];

    // Artificially simulate low confidence scenario
    const result = runDetectorPipeline(segments, {
      minConfidence: 0.95, // higher than detector confidence
      lowConfidenceAction: 'log_only',
    });

    // Finding is recorded for visibility
    expect(result.findings.length).toBeGreaterThan(0);
    // But NOT enforced
    expect(result.enforcedFindings.length).toBe(0);
    expect(result.lowConfidenceAction).toBe('log_only');
  });

  it('robustness: handles malformed JSON without crashing', () => {
    const segments: ScannableSegment[] = [
      {
        location: 'body.text',
        text: '{"unclosed": "json',
      },
    ];

    expect(() => {
      runDetectorPipeline(segments);
    }).not.toThrow();
  });

  it('robustness: handles Unicode text and multilingual scripts (Hindi, Tamil, accented Latin)', () => {
    const segments: ScannableSegment[] = [
      {
        location: 'body.json.hindi',
        text: 'नमस्ते भारत मेरा नाम राहुल है और ईमेल rahul@example.com है',
      },
      {
        location: 'body.json.tamil',
        text: 'வணக்கம் சென்னை அஞ்சல் rahul.tamil@example.com',
      },
      {
        location: 'body.json.accented',
        text: 'René François Müller contact: rené@example.com',
      },
    ];

    const result = runDetectorPipeline(segments);
    expect(result.findings.length).toBe(3);
    expect(result.findings.every((f) => f.type === 'EMAIL')).toBe(true);
  });

  it('robustness: bounded processing time on oversized payloads', () => {
    // 500 KB random text string
    const largeText = 'random words '.repeat(40000);
    const segments: ScannableSegment[] = [
      {
        location: 'body.large',
        text: largeText,
      },
    ];

    const start = performance.now();
    const result = runDetectorPipeline(segments, { maxPayloadBytes: 32768 });
    const duration = performance.now() - start;

    // Should finish well under 100 ms due to maxPayloadBytes bound
    expect(duration).toBeLessThan(100);
    expect(result).toBeDefined();
  });

  it('zero raw data retention: findings and reasons NEVER contain raw secret or canary string', () => {
    const segments: ScannableSegment[] = [
      {
        location: 'body.json.email',
        text: `admin-${canaryValue}@example.com`,
      },
    ];

    const result = runDetectorPipeline(segments);
    expect(result.findings.length).toBe(1);

    const serialized = JSON.stringify(result);
    // Canary string must NEVER appear in serialized detector output
    expect(serialized).not.toContain(canaryValue);
  });
});
