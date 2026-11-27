/**
 * Fetch Interceptor Module
 */
import { recordInterception, type ChannelWrapper, globalChannelRegistry } from './registry.js';
import { parseOutgoingPayload, sanitizeDestination } from '../payload/parse.js';

let originalFetch: typeof window.fetch | null = null;
let isWrapped = false;

export function interceptFetch(): void {
  if (typeof window === 'undefined' || !window.fetch) return;
  if (isWrapped) return;

  originalFetch = window.fetch;

  window.fetch = async function (
    this: any,
    ...args: [input: RequestInfo | URL, init?: RequestInit]
  ): Promise<Response> {
    const start = performance.now();
    const [input, init] = args;

    let destination = '';
    let body: unknown = init?.body;
    let isRequest = false;

    if (typeof Request !== 'undefined' && input instanceof Request) {
      isRequest = true;
      destination = input.url;
      try {
        const cloned = input.clone();
        body = await cloned.text();
      } catch {
        // If cloning or reading fails, keep body as undefined
      }
    } else {
      destination = typeof input === 'string' ? input : input.toString();
    }

    const cleanDestination = sanitizeDestination(destination);
    const parsed = parseOutgoingPayload(body, destination);
    const overhead = Math.max(0, performance.now() - start);

    recordInterception({
      channel: 'fetch',
      destination: cleanDestination,
      bytesBefore: parsed.totalBytes,
      bytesAfter: parsed.totalBytes,
      overheadMs: overhead,
      inspectable: parsed.inspectable,
      segments: parsed.segments,
    });

    if (isRequest) {
      return originalFetch!.call(this, input, init);
    }
    return originalFetch!.apply(this, args);
  };

  isWrapped = true;
}

export function restoreFetch(): void {
  if (typeof window === 'undefined') return;
  if (originalFetch) {
    window.fetch = originalFetch;
    originalFetch = null;
  }
  isWrapped = false;
}

export const fetchWrapper: ChannelWrapper = {
  channel: 'fetch',
  install: interceptFetch,
  uninstall: restoreFetch,
  isInstalled: () => isWrapped,
};

globalChannelRegistry.register(fetchWrapper);
