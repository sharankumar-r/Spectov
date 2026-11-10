// @vitest-environment node
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import http from 'node:http';
import { createCollectorApp } from '../src/index.js';

describe('Mock Collector Server', () => {
  let server: http.Server;
  let baseUrl: string;

  beforeAll(async () => {
    const app = createCollectorApp();
    server = http.createServer(app);
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = server.address() as any;
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('resets records on POST /__reset', async () => {
    const res = await fetch(`${baseUrl}/__reset`, { method: 'POST' });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.status).toBe('reset');

    const check = await fetch(`${baseUrl}/__records`);
    const records = await check.json();
    expect(records.length).toBe(0);
  });

  it('records incoming POST with raw body bytes and headers', async () => {
    const payload = JSON.stringify({ event: 'page_view', user: 'anonymous' });
    const res = await fetch(`${baseUrl}/api/analytics`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Tracker-Client': 'unit-test-agent',
      },
      body: payload,
    });

    expect(res.status).toBe(200);

    const check = await fetch(`${baseUrl}/__records`);
    const records = await check.json();
    expect(records.length).toBe(1);
    expect(records[0].method).toBe('POST');
    expect(records[0].path).toBe('/api/analytics');
    expect(records[0].rawBody).toBe(payload);
    expect(records[0].headers['x-tracker-client']).toBe('unit-test-agent');
  });

  it('records incoming image pixel GET requests', async () => {
    const res = await fetch(`${baseUrl}/pixel.gif?campaign=winter2026&user=test`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/gif');

    const check = await fetch(`${baseUrl}/__records`);
    const records = await check.json();
    expect(records.length).toBe(2);
    expect(records[1].method).toBe('GET');
    expect(records[1].path).toBe('/pixel.gif');
    expect(records[1].query.campaign).toBe('winter2026');
  });
});
