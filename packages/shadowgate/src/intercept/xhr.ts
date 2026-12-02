/**
 * XMLHttpRequest Interceptor Module
 */
import { recordInterception, type ChannelWrapper, globalChannelRegistry } from './registry.js';
import { parseOutgoingPayload, sanitizeDestination } from '../payload/parse.js';

let originalOpen: typeof XMLHttpRequest.prototype.open | null = null;
let originalSend: typeof XMLHttpRequest.prototype.send | null = null;
let originalSetRequestHeader: typeof XMLHttpRequest.prototype.setRequestHeader | null = null;
let isWrapped = false;

interface XhrMeta {
  url: string;
  method: string;
  async: boolean;
  headers: Array<[string, string]>;
}

const xhrMetadata = new WeakMap<XMLHttpRequest, XhrMeta>();

export function interceptXHR(): void {
  if (typeof window === 'undefined' || !window.XMLHttpRequest) return;
  if (isWrapped) return;

  originalOpen = XMLHttpRequest.prototype.open;
  originalSend = XMLHttpRequest.prototype.send;
  originalSetRequestHeader = XMLHttpRequest.prototype.setRequestHeader;

  XMLHttpRequest.prototype.open = function (
    this: XMLHttpRequest,
    ...args: [method: string, url: string | URL, ...rest: any[]]
  ) {
    const [method, url, async] = args;
    xhrMetadata.set(this, {
      method,
      url: typeof url === 'string' ? url : url.toString(),
      async: async !== false,
      headers: [],
    });
    return (originalOpen as any).apply(this, args);
  };

  XMLHttpRequest.prototype.setRequestHeader = function (
    this: XMLHttpRequest,
    ...args: [name: string, value: string]
  ) {
    const [name, value] = args;
    const meta = xhrMetadata.get(this);
    if (meta) {
      meta.headers.push([name, value]);
    }
    return originalSetRequestHeader!.apply(this, args);
  };

  XMLHttpRequest.prototype.send = function (
    this: XMLHttpRequest,
    ...args: [body?: Document | XMLHttpRequestBodyInit | null]
  ) {
    const [body] = args;
    const start = performance.now();
    const meta = xhrMetadata.get(this);
    const destination = meta?.url || (typeof window !== 'undefined' ? window.location?.href ?? '' : '');
    const cleanDestination = sanitizeDestination(destination);

    const parsed = parseOutgoingPayload(body, destination);
    const overhead = Math.max(0, performance.now() - start);

    const decision = recordInterception({
      channel: 'xhr',
      destination: cleanDestination,
      rawUrl: destination,
      rawBody: body,
      bytesBefore: parsed.totalBytes,
      bytesAfter: parsed.totalBytes,
      overheadMs: overhead,
      inspectable: parsed.inspectable,
      segments: parsed.segments,
    });

    if (decision.action === 'block') {
      try {
        Object.defineProperty(this, 'readyState', { value: 4, configurable: true });
        Object.defineProperty(this, 'status', { value: 0, configurable: true });
        this.dispatchEvent(new Event('readystatechange'));
        this.dispatchEvent(new Event('error'));
        this.dispatchEvent(new Event('loadend'));
      } catch {
        // Ignore event dispatch failures in restricted environments
      }
      return;
    }

    if (decision.modified) {
      if (decision.modifiedUrl && meta && decision.modifiedUrl !== meta.url) {
        (originalOpen as any).call(this, meta.method, decision.modifiedUrl, meta.async);
        for (const [hName, hVal] of meta.headers) {
          try {
            originalSetRequestHeader!.call(this, hName, hVal);
          } catch {
            // ignore header replay errors
          }
        }
      }
      const nextBody = decision.modifiedBody !== undefined ? decision.modifiedBody : body;
      return originalSend!.call(this, nextBody as any);
    }

    return originalSend!.apply(this, args);
  };

  isWrapped = true;
}

export function restoreXHR(): void {
  if (typeof window === 'undefined' || !window.XMLHttpRequest) return;
  if (originalOpen) {
    XMLHttpRequest.prototype.open = originalOpen;
    XMLHttpRequest.prototype.send = originalSend!;
    XMLHttpRequest.prototype.setRequestHeader = originalSetRequestHeader!;
    originalOpen = null;
    originalSend = null;
    originalSetRequestHeader = null;
  }
  isWrapped = false;
}

export const xhrWrapper: ChannelWrapper = {
  channel: 'xhr',
  install: interceptXHR,
  uninstall: restoreXHR,
  isInstalled: () => isWrapped,
};

globalChannelRegistry.register(xhrWrapper);
