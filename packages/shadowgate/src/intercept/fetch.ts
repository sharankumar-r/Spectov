/**
 * Fetch Interceptor Module
 */
let originalFetch: typeof window.fetch | null = null;

export function interceptFetch(): void {
  if (typeof window === 'undefined' || !window.fetch) return;
  if (!originalFetch) {
    originalFetch = window.fetch;
  }

  window.fetch = async function (...args: Parameters<typeof fetch>): Promise<Response> {
    // Interceptor wrapper
    return originalFetch!.apply(this, args);
  };
}

export function restoreFetch(): void {
  if (typeof window === 'undefined') return;
  if (originalFetch) {
    window.fetch = originalFetch;
    originalFetch = null;
  }
}
