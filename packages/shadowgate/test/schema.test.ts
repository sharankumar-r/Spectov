import { describe, it, expect } from 'vitest';
import { validateConfig, validateEgressEvent, ShadowGateConfigSchema } from '../src/schema.js';

describe('ShadowGate Schema Validation', () => {
  const validBaseConfig = {
    mode: 'enforce' as const,
    firstPartyOrigins: ['https://example.com'],
    policies: [
      {
        match: 'https://analytics.example.com/*',
        defaultAction: 'redact' as const,
      },
      {
        match: '*',
        defaultAction: 'drop' as const,
      },
    ],
    onError: 'fail-closed' as const,
  };

  it('accepts a valid configuration with a fallback policy', () => {
    const result = validateConfig(validBaseConfig);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.mode).toBe('enforce');
      expect(result.data.policies.length).toBe(2);
    }
  });

  it('rejects a configuration with missing destination/match in policy', () => {
    const invalidConfig = {
      ...validBaseConfig,
      policies: [
        {
          // missing match
          defaultAction: 'redact' as const,
        },
        {
          match: '*',
          defaultAction: 'drop' as const,
        },
      ],
    };
    const result = ShadowGateConfigSchema.safeParse(invalidConfig);
    expect(result.success).toBe(false);
  });

  it('rejects a configuration with an invalid action', () => {
    const invalidConfig = {
      ...validBaseConfig,
      policies: [
        {
          match: 'https://tracker.com/*',
          defaultAction: 'destroy_everything', // invalid action
        },
        {
          match: '*',
          defaultAction: 'drop' as const,
        },
      ],
    };
    const result = ShadowGateConfigSchema.safeParse(invalidConfig);
    expect(result.success).toBe(false);
  });

  it('rejects a malformed config (missing required mode / onError)', () => {
    const malformed = {
      policies: [
        {
          match: '*',
          defaultAction: 'drop' as const,
        },
      ],
    };
    const result = ShadowGateConfigSchema.safeParse(malformed);
    expect(result.success).toBe(false);
  });

  it('rejects a configuration with missing fallback policy', () => {
    const configWithoutFallback = {
      mode: 'enforce' as const,
      firstPartyOrigins: ['https://example.com'],
      policies: [
        {
          match: 'https://analytics.example.com/*',
          defaultAction: 'redact' as const,
        },
      ],
      onError: 'fail-closed' as const,
    };
    const result = validateConfig(configWithoutFallback);
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.some((i) => i.message.includes('fallback policy'))).toBe(true);
    }
  });

  it('validates egress events and rejects events attempting to hold raw secrets', () => {
    const event = {
      id: 'evt-123',
      ts: Date.now(),
      origin: 'https://example.com',
      channel: 'fetch' as const,
      destination: 'https://api.example.com/v1',
      findings: [
        {
          type: 'EMAIL' as const,
          via: 'taint' as const,
          encoding: 'raw',
          location: 'body.user.email',
          confidence: 0.99,
        },
      ],
      action: 'redact' as const,
      reason: 'Rule matched',
      bytesBefore: 120,
      bytesAfter: 100,
      overheadMs: 0.45,
      inspectable: 'yes' as const,
    };

    const validated = validateEgressEvent(event);
    expect(validated.success).toBe(true);

    // Verify type safety: raw payload or raw value cannot be part of the schema
    const rogueEvent = {
      ...event,
      rawValue: 'super_secret_password',
      rawPayload: '{"password": "super_secret_password"}',
    };
    const parsed = validateEgressEvent(rogueEvent);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      // Zod strip removes unknown keys by default, ensuring raw values cannot be stored
      expect('rawValue' in parsed.data).toBe(false);
      expect('rawPayload' in parsed.data).toBe(false);
    }
  });
});
