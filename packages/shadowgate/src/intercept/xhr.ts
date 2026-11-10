/**
 * XMLHttpRequest Interceptor Module
 */
let originalOpen: typeof XMLHttpRequest.prototype.open | null = null;
let originalSend: typeof XMLHttpRequest.prototype.send | null = null;

export function interceptXHR(): void {
  if (typeof window === 'undefined' || !window.XMLHttpRequest) return;
  if (!originalOpen) {
    originalOpen = XMLHttpRequest.prototype.open;
    originalSend = XMLHttpRequest.prototype.send;
  }
}

export function restoreXHR(): void {
  if (typeof window === 'undefined' || !window.XMLHttpRequest) return;
  if (originalOpen) {
    XMLHttpRequest.prototype.open = originalOpen;
    XMLHttpRequest.prototype.send = originalSend!;
    originalOpen = null;
    originalSend = null;
  }
}
