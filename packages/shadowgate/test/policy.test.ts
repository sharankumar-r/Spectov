import { describe, it, expect } from 'vitest';
import { PolicyEngine } from '../src/policy/engine.js';
import type { ShadowGateConfig } from '../src/schema.js';

describe('Policy Engine Resolution', () => {
  const config: ShadowGateConfig = {
    mode: 'enforce',
    firstPartyOrigins: ['https://carenow.health'],
    policies: [
      {
        match: 'https://api.carenow.health/*',
        defaultAction: 'allow',
      },
      {
        match: 'https://*.google-analytics.com/*',
        defaultAction: 'redact',
        perType: {
          PASSWORD: 'drop',
          HEALTH: 'block',
        },
      },
      {
        match: '*', // Fallback policy
        defaultAction: 'drop',
        onError: 'fail-closed',
        onUninspectable: 'block',
      },
    ],
    onError: 'fail-closed',
  };

  const engine = new PolicyEngine(config);

  it('matches explicit first-party policy', () => {
    const decision = engine.evaluate('https://api.carenow.health/v1/patient');
    expect(decision.action).toBe('allow');
    expect(decision.matchedPattern).toBe('https://api.carenow.health/*');
  });

  it('matches explicit third-party policy with per-type override', () => {
    const decisionGeneral = engine.evaluate('https://region1.google-analytics.com/g/collect');
    expect(decisionGeneral.action).toBe('redact');

    const decisionPassword = engine.evaluate(
      'https://region1.google-analytics.com/g/collect',
      'PASSWORD',
    );
    expect(decisionPassword.action).toBe('drop');

    const decisionHealth = engine.evaluate(
      'https://region1.google-analytics.com/g/collect',
      'HEALTH',
    );
    expect(decisionHealth.action).toBe('block');
  });

  it('routes unknown destination to configured fallback policy default', () => {
    const decisionUnknown = engine.evaluate('https://unknown-ad-network.evilcorp.biz/track');
    expect(decisionUnknown.action).toBe('drop');
    expect(decisionUnknown.matchedPattern).toBe('*');
    expect(decisionUnknown.isFallback).toBe(true);
  });

  it('honors fail-closed vs fail-open settings for destination classes', () => {
    expect(engine.getDestinationFailureMode('https://api.carenow.health/v1')).toBe('fail-closed');
    expect(engine.getDestinationFailureMode('https://unknown-destination.org')).toBe('fail-closed');
  });
});
