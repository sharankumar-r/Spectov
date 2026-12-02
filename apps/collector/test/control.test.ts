// @vitest-environment node
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import http from 'node:http';
import { createCollectorApp } from '../src/index.js';

describe('Collector control plane', () => {
  let server: http.Server;
  let base: string;

  beforeAll(async () => {
    server = http.createServer(createCollectorApp());
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
    base = `http://127.0.0.1:${(server.address() as any).port}`;
  });
  afterAll(() => new Promise<void>((r) => server.close(() => r())));

  const post = (path: string, body: unknown, origin?: string) =>
    fetch(`${base}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(origin ? { Origin: origin } : {}) },
      body: JSON.stringify(body),
    });

  it('stores ledger events with unknown keys stripped and does not record them as egress', async () => {
    const before = await (await fetch(`${base}/__records`)).json();
    const res = await post(
      '/__ledger',
      {
        sensorId: 's1',
        events: [
          {
            id: 'sg-1',
            ts: 1,
            origin: 'http://127.0.0.1:3000',
            channel: 'fetch',
            destination: 'http://127.0.0.1:4400/analytics/collect',
            findings: [{ type: 'EMAIL', via: 'taint', encoding: 'raw', location: 'body.email', confidence: 1, rawValue: 'leak@example.com' }],
            action: 'redact',
            reason: 'r',
            bytesBefore: 10,
            bytesAfter: 5,
            overheadMs: 0.1,
            inspectable: 'yes',
            payload: 'leak@example.com',
          },
        ],
      },
      'http://127.0.0.1:3000',
    );
    expect(await res.json()).toEqual({ accepted: 1 });

    const ledger = await (await fetch(`${base}/__ledger`)).json();
    expect(ledger).toHaveLength(1);
    expect(JSON.stringify(ledger)).not.toContain('leak@example.com');
    expect(ledger[0].sensorId).toBe('s1');

    const after = await (await fetch(`${base}/__records`)).json();
    expect(after.length).toBe(before.length);
  });

  it('rejects state changes from untrusted browser origins', async () => {
    expect((await post('/__ledger', { id: 'x', ts: 1 }, 'https://evil.example')).status).toBe(403);
    expect((await post('/__runs/start', { mode: 'smoke' }, 'https://evil.example')).status).toBe(403);
  });

  it('publishes a versioned config override and validates run modes and file ids', async () => {
    const put = await fetch(`${base}/__config`, {
      method: 'PUT',
      body: JSON.stringify({ config: { policies: [{ match: '*', defaultAction: 'block' }] } }),
    });
    const published = await put.json();
    expect(published.version).toBe(1);
    expect((await (await fetch(`${base}/__config`)).json()).config.policies[0].defaultAction).toBe('block');

    expect((await post('/__runs/start', { mode: 'rm -rf /' })).status).toBe(400);
    expect((await fetch(`${base}/__files/..%2Fsecrets`)).status).toBe(404);
  });

  it('returns only newer records with ?after=<seq>', async () => {
    await fetch(`${base}/vendor/a`, { method: 'POST', body: 'a' });
    const all = await (await fetch(`${base}/__records`)).json();
    const last = all[all.length - 1].seq;
    await fetch(`${base}/vendor/b`, { method: 'POST', body: 'b' });
    const newer = await (await fetch(`${base}/__records?after=${last}`)).json();
    expect(newer.map((r: any) => r.path)).toEqual(['/vendor/b']);
  });
});
