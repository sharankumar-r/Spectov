import { describe, it, expect } from 'vitest';
import { matchUrlPattern, isFirstPartyOrigin } from '../../src/policy/match.js';

describe('Policy URL & Subdomain Matching (policy/match.ts)', () => {
  it('matches exact hosts while rejecting lookalike and suffix domains', () => {
    expect(matchUrlPattern('https://example.com/*', 'https://example.com/api/data')).toBe(true);
    expect(matchUrlPattern('example.com', 'https://example.com/login')).toBe(true);

    // Subdomains should NOT match exact-host pattern
    expect(matchUrlPattern('example.com', 'https://sub.example.com/login')).toBe(false);

    // Lookalike / prefix / suffix attacks must NEVER match
    expect(matchUrlPattern('example.com', 'https://evil-example.com/steal')).toBe(false);
    expect(matchUrlPattern('example.com', 'https://example.com.evil.net/steal')).toBe(false);
    expect(matchUrlPattern('https://example.com/*', 'https://evil-example.com/steal')).toBe(false);
    expect(matchUrlPattern('https://example.com/*', 'https://example.com.evil.net/steal')).toBe(false);
  });

  it('matches only true subdomains for *.example.com globs', () => {
    expect(matchUrlPattern('*.example.com', 'https://api.example.com/v1')).toBe(true);
    expect(matchUrlPattern('*.example.com', 'https://deep.sub.example.com/v1')).toBe(true);
    expect(matchUrlPattern('https://*.example.com/*', 'https://analytics.example.com/collect')).toBe(true);

    // Bare apex domain does NOT match *.example.com (must be a true subdomain)
    expect(matchUrlPattern('*.example.com', 'https://example.com/v1')).toBe(false);
    expect(matchUrlPattern('https://*.example.com/*', 'https://example.com/collect')).toBe(false);

    // Lookalikes must NOT match
    expect(matchUrlPattern('*.example.com', 'https://evil-example.com/v1')).toBe(false);
    expect(matchUrlPattern('*.example.com', 'https://api.example.com.evil.net/v1')).toBe(false);
  });

  it('normalises uppercase characters and trailing dots in hostnames', () => {
    expect(matchUrlPattern('https://API.Example.COM/*', 'https://api.example.com./v1/items')).toBe(true);
    expect(matchUrlPattern('*.Example.COM.', 'https://METRICS.EXAMPLE.COM/hit')).toBe(true);
  });

  it('handles ports accurately', () => {
    expect(matchUrlPattern('http://127.0.0.1:4400/*', 'http://127.0.0.1:4400/egress')).toBe(true);
    expect(matchUrlPattern('http://127.0.0.1:4400/*', 'http://127.0.0.1:3000/egress')).toBe(false);
    expect(matchUrlPattern('http://127.0.0.1/*', 'http://127.0.0.1:4400/egress')).toBe(false);
    expect(matchUrlPattern('https://example.com:443/*', 'https://example.com/test')).toBe(true);
  });

  it('evaluates firstPartyOrigins safely without substring confusion', () => {
    const firstParty = ['http://127.0.0.1:3000', 'https://carenow.health'];
    expect(isFirstPartyOrigin('http://127.0.0.1:3000/api/submit', firstParty)).toBe(true);
    expect(isFirstPartyOrigin('https://carenow.health/patient', firstParty)).toBe(true);

    // Different port or lookalike domain must NOT match
    expect(isFirstPartyOrigin('http://127.0.0.1:4400/collector', firstParty)).toBe(false);
    expect(isFirstPartyOrigin('https://carenow.health.evil.com/leak', firstParty)).toBe(false);
    expect(isFirstPartyOrigin('https://evil-carenow.health/leak', firstParty)).toBe(false);
  });
});
