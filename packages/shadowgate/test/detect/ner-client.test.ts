import { describe, it, expect, vi } from 'vitest';
import { NerClient } from '../../src/detect/ner-client.js';

describe('NerClient & Web Worker Fallback Resilience', () => {
  it('returns skipped result if NER is disabled in configuration', async () => {
    const client = new NerClient({ enabled: false });
    const result = await client.classify('Dr. Sharma prescribed aspirin', { timeoutMs: 300 });
    expect(result.status).toBe('skipped');
    expect(result.findings).toEqual([]);
  });

  it('marks finding as ner: skipped when worker times out (> 300ms)', async () => {
    // Create a mock worker that never responds (hanging)
    const hangingWorker = {
      postMessage: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      terminate: vi.fn(),
    } as any;

    const client = new NerClient({
      enabled: true,
      workerFactory: () => hangingWorker,
    });

    const startTime = performance.now();
    const result = await client.classify('Some patient text', { timeoutMs: 50 });
    const duration = performance.now() - startTime;

    expect(result.status).toBe('skipped');
    expect(result.reason).toContain('timeout');
    expect(result.findings).toEqual([]);
    expect(duration).toBeGreaterThanOrEqual(45);
  });

  it('respects onError="fail-open" when worker throws an unhandled error', async () => {
    const throwingWorker = {
      postMessage: vi.fn(() => {
        throw new Error('Web Worker out of memory');
      }),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      terminate: vi.fn(),
    } as any;

    const client = new NerClient({
      enabled: true,
      onError: 'fail-open',
      workerFactory: () => throwingWorker,
    });

    const result = await client.classify('Medical record text', { timeoutMs: 300 });
    expect(result.status).toBe('skipped');
    expect(result.findings).toEqual([]);
  });

  it('respects onError="fail-closed" by rethrowing when worker throws', async () => {
    const throwingWorker = {
      postMessage: vi.fn(() => {
        throw new Error('Fatal worker crash');
      }),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      terminate: vi.fn(),
    } as any;

    const client = new NerClient({
      enabled: true,
      onError: 'fail-closed',
      workerFactory: () => throwingWorker,
    });

    await expect(client.classify('Medical record text', { timeoutMs: 300 })).rejects.toThrow(
      'Fatal worker crash',
    );
  });

  it('returns parsed findings when mock worker replies successfully', async () => {
    const mockWorker = {
      postMessage: vi.fn(function (this: any, msg: any) {
        setTimeout(() => {
          this.onmessage?.({
            data: {
              id: msg.id,
              findings: [
                {
                  type: 'NAME',
                  location: 'body.text',
                  confidence: 0.92,
                  reason: 'NER Person entity',
                },
              ],
            },
          });
        }, 10);
      }),
      addEventListener: vi.fn(function (this: any, event: string, cb: any) {
        if (event === 'message') this.onmessage = cb;
      }),
      removeEventListener: vi.fn(),
      terminate: vi.fn(),
    } as any;

    const client = new NerClient({
      enabled: true,
      workerFactory: () => mockWorker,
    });

    const result = await client.classify('Patient Ananya Rao reports fever', { timeoutMs: 300 });
    expect(result.status).toBe('completed');
    expect(result.findings.length).toBe(1);
    expect(result.findings[0]?.type).toBe('NAME');
    expect(result.findings[0]?.confidence).toBe(0.92);
  });
});
