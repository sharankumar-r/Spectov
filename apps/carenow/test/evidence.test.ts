import { describe, it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import { buildProbes, findLeaks, maskText, summariseByVendor, type CollectorRecord } from '../src/evidence.js';

const EMAIL = 'ananya.rao.demo@example.com';
const PHONE = '+91 9876543210';

const rec = (seq: number, path: string, rawBody: string, query: Record<string, string> = {}): CollectorRecord => ({
  seq,
  ts: seq,
  method: 'POST',
  path,
  query,
  rawBody,
});

describe('CareNow leak evidence', () => {
  it('finds plain, URL-encoded, Base64 and SHA-256 forms and masks every one of them', async () => {
    const probes = await buildProbes([
      { category: 'Email', value: EMAIL },
      { category: 'Mobile', value: PHONE },
    ]);
    const emailHash = createHash('sha256').update(EMAIL).digest('hex');
    const phoneHash = createHash('sha256').update('919876543210').digest('hex');
    const records = [
      rec(1, '/analytics/collect', JSON.stringify({ email: EMAIL, url: `/book?email=${encodeURIComponent(EMAIL)}` })),
      rec(2, '/tr', '', { ev: 'Lead', em: emailHash, ph: phoneHash }),
      rec(3, '/replay', JSON.stringify({ b: Buffer.from(EMAIL).toString('base64') })),
      rec(4, '/sentry/envelope', '{"event":"booking failed"}'),
    ];

    const vendors = summariseByVendor(records, probes);
    const by = Object.fromEntries(vendors.map((v) => [v.vendor, v]));
    expect(by['Analytics']!.leaks).toEqual(expect.arrayContaining([{ category: 'Email', encoding: 'plain text' }, { category: 'Email', encoding: 'URL-encoded' }]));
    expect(by['Ad pixel']!.leaks).toEqual(expect.arrayContaining([{ category: 'Email', encoding: 'SHA-256' }, { category: 'Mobile', encoding: 'SHA-256' }]));
    expect(by['Session replay']!.leaks).toEqual([{ category: 'Email', encoding: 'Base64' }]);
    expect(by['Error monitoring']!.leaks).toEqual([]);

    const previews = vendors.map((v) => v.preview).join('\n').toLowerCase();
    expect(previews).not.toContain(EMAIL);
    expect(previews).not.toContain(emailHash);
    expect(previews).not.toContain(phoneHash);
    expect(previews).toContain('⟦email · sha-256⟧');
  });

  it('reports nothing for redacted payloads', async () => {
    const probes = await buildProbes([{ category: 'Email', value: EMAIL }]);
    const text = JSON.stringify({ event: 'form_submit', email: '', page: '/consultation/review' });
    expect(findLeaks(text, probes)).toEqual([]);
    expect(maskText(text, probes)).toBe(text);
  });
});
