/**
 * Beacon Interceptor Module
 */
import {
  recordInterception,
  type ChannelWrapper,
  globalChannelRegistry,
  isEnforcementActive,
} from './registry.js';
import { getOriginalFetch } from './fetch.js';
import {
  parseOutgoingPayload,
  sanitizeDestination,
  isSupportedBlobMime,
} from '../payload/parse.js';

let originalSendBeacon: typeof navigator.sendBeacon | null = null;
let isWrapped = false;

export function interceptBeacon(): void {
  if (typeof navigator === 'undefined' || !navigator.sendBeacon) return;
  if (isWrapped) return;

  originalSendBeacon = navigator.sendBeacon;

  navigator.sendBeacon = function (
    this: Navigator,
    url: string | URL,
    data?: BodyInit | null,
  ): boolean {
    const start = performance.now();
    const destination = typeof url === 'string' ? url : url.toString();
    const cleanDestination = sanitizeDestination(destination);
    const isBlob = typeof Blob !== 'undefined' && data instanceof Blob;

    // Async Blob path in enforce mode: return true synchronously, inspect/clean asynchronously, re-send via keepalive fetch
    if (isBlob && isEnforcementActive()) {
      const isSupported = isSupportedBlobMime(data.type);

      const processAndSend = async () => {
        try {
          const text = isSupported ? await data.text() : '';
          const parsed = isSupported
            ? parseOutgoingPayload(text, destination)
            : { totalBytes: data.size, inspectable: 'no' as const, segments: [] };

          const decision = recordInterception({
            channel: 'beacon',
            destination: cleanDestination,
            rawUrl: destination,
            rawBody: isSupported ? text : data,
            bytesBefore: data.size,
            bytesAfter: data.size,
            overheadMs: Math.max(0, performance.now() - start),
            inspectable: parsed.inspectable,
            segments: parsed.segments,
          });

          if (decision.action === 'block') {
            return;
          }

          const finalUrl = decision.modifiedUrl ?? destination;
          const finalBody = decision.modified
            ? (decision.modifiedBody as BodyInit)
            : isSupported
              ? new Blob([text], { type: data.type })
              : data;

          const fetchFn = getOriginalFetch();
          await fetchFn(finalUrl, {
            method: 'POST',
            keepalive: true,
            body: finalBody,
          });
        } catch {
          recordInterception({
            channel: 'beacon',
            destination: cleanDestination,
            rawUrl: destination,
            bytesBefore: data.size,
            bytesAfter: data.size,
            overheadMs: Math.max(0, performance.now() - start),
            inspectable: 'no',
          });
        }
      };

      void processAndSend();
      return true;
    }

    // Monitor mode Blob path: call originalSendBeacon immediately, inspect async for ledger only
    if (isBlob) {
      const result = originalSendBeacon!.call(this, url, data);
      const isSupported = isSupportedBlobMime(data.type);
      data
        .text()
        .then((text) => {
          const parsed = isSupported
            ? parseOutgoingPayload(text, destination)
            : { totalBytes: data.size, inspectable: 'no' as const, segments: [] };
          recordInterception({
            channel: 'beacon',
            destination: cleanDestination,
            rawUrl: destination,
            bytesBefore: data.size,
            bytesAfter: data.size,
            overheadMs: Math.max(0, performance.now() - start),
            inspectable: isSupported ? 'yes' : 'no',
            segments: parsed.segments,
          });
        })
        .catch(() => {
          recordInterception({
            channel: 'beacon',
            destination: cleanDestination,
            rawUrl: destination,
            bytesBefore: data.size,
            bytesAfter: data.size,
            overheadMs: Math.max(0, performance.now() - start),
            inspectable: 'no',
          });
        });

      return result;
    }

    // Synchronous non-Blob payload inspection
    const parsed = parseOutgoingPayload(data, destination);
    const overhead = Math.max(0, performance.now() - start);

    const decision = recordInterception({
      channel: 'beacon',
      destination: cleanDestination,
      rawUrl: destination,
      rawBody: data,
      bytesBefore: parsed.totalBytes,
      bytesAfter: parsed.totalBytes,
      overheadMs: overhead,
      inspectable: parsed.inspectable,
      segments: parsed.segments,
    });

    if (decision.action === 'block') {
      return true;
    }

    if (decision.modified) {
      const nextUrl = decision.modifiedUrl ?? url;
      const nextData = decision.modifiedBody !== undefined ? (decision.modifiedBody as BodyInit) : data;
      return originalSendBeacon!.call(this, nextUrl, nextData);
    }

    return originalSendBeacon!.call(this, url, data);
  };

  isWrapped = true;
}

export function restoreBeacon(): void {
  if (typeof navigator === 'undefined' || !navigator.sendBeacon) return;
  if (originalSendBeacon) {
    navigator.sendBeacon = originalSendBeacon;
    originalSendBeacon = null;
  }
  isWrapped = false;
}

export const beaconWrapper: ChannelWrapper = {
  channel: 'beacon',
  install: interceptBeacon,
  uninstall: restoreBeacon,
  isInstalled: () => isWrapped,
};

globalChannelRegistry.register(beaconWrapper);
