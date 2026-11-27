import type { Finding } from '../schema.js';

export interface NerClientOptions {
  enabled?: boolean;
  modelId?: string;
  minScore?: number;
  onError?: 'fail-open' | 'fail-closed';
  workerFactory?: () => Worker;
}

export interface NerClassificationResult {
  status: 'completed' | 'skipped';
  findings: Finding[];
  reason?: string;
}

export class NerClient {
  private enabled: boolean;
  private onError: 'fail-open' | 'fail-closed';
  private workerFactory?: () => Worker;
  private worker: Worker | null = null;
  private initialized = false;

  constructor(options: NerClientOptions = {}) {
    this.enabled = options.enabled ?? false;
    this.onError = options.onError ?? 'fail-open';
    this.workerFactory = options.workerFactory;
  }

  private initWorker(): void {
    if (this.initialized || !this.enabled) return;
    try {
      if (this.workerFactory) {
        this.worker = this.workerFactory();
      } else if (typeof Worker !== 'undefined') {
        // In browser runtime, create web worker
        this.worker = new Worker(new URL('../worker/ner.worker.js', import.meta.url), {
          type: 'module',
        });
      }
      this.initialized = true;
    } catch (err) {
      if (this.onError === 'fail-closed') {
        throw err;
      }
      this.worker = null;
      this.initialized = true;
    }
  }

  public async classify(
    text: string,
    options: { timeoutMs?: number; location?: string } = {},
  ): Promise<NerClassificationResult> {
    if (!this.enabled) {
      return { status: 'skipped', findings: [], reason: 'ner_disabled' };
    }

    try {
      this.initWorker();
    } catch (err) {
      if (this.onError === 'fail-closed') throw err;
      return { status: 'skipped', findings: [], reason: 'worker_init_failed' };
    }

    if (!this.worker) {
      return { status: 'skipped', findings: [], reason: 'worker_unavailable' };
    }

    const worker = this.worker;
    const timeoutMs = options.timeoutMs ?? 300;
    const reqId = `req-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
    const location = options.location ?? 'body.text';

    return new Promise<NerClassificationResult>((resolve, reject) => {
      let timer: any = null;

      const cleanup = () => {
        if (timer) clearTimeout(timer);
        if (worker && (worker as any).removeEventListener) {
          (worker as any).removeEventListener('message', onMessage);
          (worker as any).removeEventListener('error', onErrorHandler);
        }
      };

      const onMessage = (event: MessageEvent) => {
        if (event.data && event.data.id === reqId) {
          cleanup();
          const findings: Finding[] = (event.data.findings ?? []).map((f: any) => ({
            type: f.type,
            via: 'ner' as const,
            encoding: 'raw',
            location: f.location ?? location,
            confidence: f.confidence ?? 0.85,
            reason: f.reason ?? 'NER classified sensitive entity',
          }));
          resolve({ status: 'completed', findings });
        }
      };

      const onErrorHandler = (error: any) => {
        cleanup();
        if (this.onError === 'fail-closed') {
          reject(error instanceof Error ? error : new Error(String(error)));
        } else {
          resolve({ status: 'skipped', findings: [], reason: 'ner_worker_error' });
        }
      };

      timer = setTimeout(() => {
        cleanup();
        resolve({ status: 'skipped', findings: [], reason: `ner_timeout_${timeoutMs}ms` });
      }, timeoutMs);

      try {
        if ((worker as any).addEventListener) {
          (worker as any).addEventListener('message', onMessage);
          (worker as any).addEventListener('error', onErrorHandler);
        } else {
          (worker as any).onmessage = onMessage;
          (worker as any).onerror = onErrorHandler;
        }

        worker.postMessage({ id: reqId, text });
      } catch (err) {
        cleanup();
        if (this.onError === 'fail-closed') {
          reject(err);
        } else {
          resolve({ status: 'skipped', findings: [], reason: 'ner_postmessage_error' });
        }
      }
    });
  }

  public terminate(): void {
    if (this.worker && typeof this.worker.terminate === 'function') {
      this.worker.terminate();
    }
    this.worker = null;
    this.initialized = false;
  }
}
