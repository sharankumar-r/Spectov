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
  headers: Record<string, string>;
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
      headers: {},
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
      meta.headers[name.toLowerCase()] = value;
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

    recordInterception({
      channel: 'xhr',
      destination: cleanDestination,
      bytesBefore: parsed.totalBytes,
      bytesAfter: parsed.totalBytes,
      overheadMs: overhead,
      inspectable: parsed.inspectable,
      segments: parsed.segments,
    });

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
