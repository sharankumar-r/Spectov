import { describe, it, expect, afterEach, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { ShadowGate } from '../src/index.js';
import { TaintStore } from '../src/taint/store.js';
import type { EgressEvent } from '../src/schema.js';

describe('Console hooks: taint summary & event subscription', () => {
  afterEach(() => ShadowGate.destroy());

  it('taint summary lists field, type and encodings but never the value or an unkeyed hash', async () => {
    const store = new TaintStore();
    const email = 'summary.canary@example.com';
    await store.updateField('cn-email', email, 'EMAIL');

    const summary = store.summary();
    expect(summary).toHaveLength(1);
    expect(summary[0]).toMatchObject({ type: 'EMAIL', fields: ['cn-email'] });
    expect(summary[0]!.encodings).toEqual(expect.arrayContaining(['raw', 'base64', 'sha256_normalized']));
    expect(summary[0]!.fingerprint).toMatch(/^[0-9a-f]{12}$/);

    const serialized = JSON.stringify(summary).toLowerCase();
    expect(serialized).not.toContain(email);
    expect(serialized).not.toContain(createHash('sha256').update(email).digest('hex'));
    expect(serialized).not.toContain(Buffer.from(email).toString('base64').toLowerCase());
  });

  it('subscribe() receives each recorded event and stops after unsubscribe', async () => {
    const realFetch = window.fetch;
    window.fetch = vi.fn().mockResolvedValue(new Response()) as any;
    ShadowGate.init({
      mode: 'monitor',
      firstPartyOrigins: [],
      policies: [{ match: '*', defaultAction: 'allow' }],
      onError: 'fail-open',
    });

    const seen: EgressEvent[] = [];
    const unsubscribe = ShadowGate.subscribe((e) => seen.push(e));
    const throwing = ShadowGate.subscribe(() => {
      throw new Error('bad listener');
    });

    await window.fetch('http://collector.test/a', { method: 'POST', body: '{"x":1}' }).catch(() => {});
    expect(seen).toHaveLength(1);
    expect(seen[0]).toEqual(ShadowGate.ledger()[0]);

    unsubscribe();
    throwing();
    await window.fetch('http://collector.test/b', { method: 'POST', body: '{}' }).catch(() => {});
    expect(seen).toHaveLength(1);
    expect(ShadowGate.ledger()).toHaveLength(2);
    ShadowGate.destroy();
    window.fetch = realFetch;
  });
});
