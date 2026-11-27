/**
 * Beacon Interceptor Module
 */
import { recordInterception, type ChannelWrapper, globalChannelRegistry } from './registry.js';
import { parseOutgoingPayload, sanitizeDestination, isSupportedBlobMime } from '../payload/parse.js';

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

    // Call native sendBeacon immediately with original unmodified data
    const result = originalSendBeacon!.call(this, url, data);

    // If data is a Blob, read asynchronously for ledger only
    if (typeof Blob !== 'undefined' && data instanceof Blob) {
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
            bytesBefore: data.size,
            bytesAfter: data.size,
            overheadMs: Math.max(0, performance.now() - start),
            inspectable: 'no',
          });
        });
    } else {
      const parsed = parseOutgoingPayload(data, destination);
      const overhead = Math.max(0, performance.now() - start);

      recordInterception({
        channel: 'beacon',
        destination: cleanDestination,
        bytesBefore: parsed.totalBytes,
        bytesAfter: parsed.totalBytes,
        overheadMs: overhead,
        inspectable: parsed.inspectable,
        segments: parsed.segments,
      });
    }

    return result;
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
