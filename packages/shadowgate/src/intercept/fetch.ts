/**
 * Fetch Interceptor Module
 */
import {
  recordInterception,
  type ChannelWrapper,
  globalChannelRegistry,
  isEnforcementActive,
} from './registry.js';
import {
  parseOutgoingPayload,
  sanitizeDestination,
  isSupportedBlobMime,
} from '../payload/parse.js';

let originalFetch: typeof window.fetch | null = null;
let isWrapped = false;

export function getOriginalFetch(): typeof window.fetch {
  if (originalFetch) return originalFetch;
  if (typeof window !== 'undefined' && window.fetch) return window.fetch;
  return globalThis.fetch;
}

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
      if (body === undefined) {
        try {
          const cloned = input.clone();
          const text = await cloned.text();
          if (text.length > 0) {
            body = text;
          }
        } catch {
          // If cloning or reading fails, keep body as undefined
        }
      }
    } else {
      destination = typeof input === 'string' ? input : input.toString();
    }

    // In enforce mode, read supported Blob bodies before transmission so policies can inspect & redact
    let rawBodyForParsing: unknown = body;
    if (
      isEnforcementActive() &&
      typeof Blob !== 'undefined' &&
      body instanceof Blob &&
      isSupportedBlobMime(body.type)
    ) {
      try {
        rawBodyForParsing = await body.text();
      } catch {
        rawBodyForParsing = body;
      }
    }

    const cleanDestination = sanitizeDestination(destination);
    const parsed = parseOutgoingPayload(rawBodyForParsing, destination);
    const overhead = Math.max(0, performance.now() - start);

    const decision = recordInterception({
      channel: 'fetch',
      destination: cleanDestination,
      rawUrl: destination,
      rawBody: rawBodyForParsing,
      bytesBefore: parsed.totalBytes,
      bytesAfter: parsed.totalBytes,
      overheadMs: overhead,
      inspectable: parsed.inspectable,
      segments: parsed.segments,
    });

    if (decision.action === 'block') {
      if (decision.blockResponse === 'reject') {
        throw new TypeError('Request blocked by ShadowGate security policy');
      }
      return new Response(null, { status: 204 });
    }

    if (decision.modified) {
      const nextUrl = decision.modifiedUrl ?? destination;
      const nextBody = decision.modifiedBody !== undefined ? decision.modifiedBody : rawBodyForParsing;

      if (isRequest && input instanceof Request) {
        const reqInit: RequestInit = {
          method: input.method,
          headers: input.headers,
          credentials: input.credentials,
          mode: input.mode,
          cache: input.cache,
          redirect: input.redirect,
          referrer: input.referrer,
          integrity: input.integrity,
          keepalive: input.keepalive,
          signal: init?.signal ?? input.signal,
        };
        if (input.method !== 'GET' && input.method !== 'HEAD' && nextBody !== undefined && nextBody !== null) {
          reqInit.body = nextBody as BodyInit;
        }
        const newReq = new Request(nextUrl, reqInit);
        return originalFetch!.call(this, newReq);
      }

      const nextInit: RequestInit = { ...(init ?? {}) };
      if (nextBody !== undefined && nextBody !== null && (nextInit.method ?? 'GET') !== 'GET') {
        nextInit.body = nextBody as BodyInit;
      } else if (init?.body !== undefined && nextBody !== undefined) {
        nextInit.body = nextBody as BodyInit;
      }
      return originalFetch!.call(this, nextUrl, nextInit);
    }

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
