/**
 * Beacon Interceptor Module
 */
let originalSendBeacon: typeof navigator.sendBeacon | null = null;

export function interceptBeacon(): void {
  if (typeof navigator === 'undefined' || !navigator.sendBeacon) return;
  if (!originalSendBeacon) {
    originalSendBeacon = navigator.sendBeacon;
  }

  navigator.sendBeacon = function (url: string | URL, data?: BodyInit | null): boolean {
    return originalSendBeacon!.call(this, url, data);
  };
}

export function restoreBeacon(): void {
  if (typeof navigator === 'undefined' || !navigator.sendBeacon) return;
  if (originalSendBeacon) {
    navigator.sendBeacon = originalSendBeacon;
    originalSendBeacon = null;
  }
}
