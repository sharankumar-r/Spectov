import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ShadowGate } from '../src/index.js';
import type { ShadowGateConfig } from '../src/schema.js';

describe('ShadowGate Lifecycle, Duplicate-Init & Complete Restoration', () => {
  const baseConfig: ShadowGateConfig = {
    mode: 'monitor',
    firstPartyOrigins: ['http://localhost:3000'],
    policies: [
      {
        match: '*',
        defaultAction: 'allow',
      },
    ],
    onError: 'fail-open',
  };

  let originalFetch: typeof window.fetch;
  let originalSendBeacon: typeof navigator.sendBeacon;
  let originalXhrOpen: typeof XMLHttpRequest.prototype.open;
  let originalXhrSend: typeof XMLHttpRequest.prototype.send;
  let originalXhrSetRequestHeader: typeof XMLHttpRequest.prototype.setRequestHeader;
  let originalImage: typeof window.Image;
  let originalSrcDescriptor: PropertyDescriptor | undefined;
  let originalSetAttribute: typeof HTMLImageElement.prototype.setAttribute;
  let originalWsSend: typeof WebSocket.prototype.send;
  let originalFormSubmit: typeof HTMLFormElement.prototype.submit;

  beforeEach(() => {
    if (!window.fetch) {
      window.fetch = vi.fn().mockResolvedValue(new Response()) as any;
    }
    if (!navigator.sendBeacon) {
      navigator.sendBeacon = vi.fn().mockReturnValue(true) as any;
    }
    if (typeof WebSocket === 'undefined') {
      class MockWebSocket {
        url = '';
        send(_data: any) {}
      }
      (globalThis as any).WebSocket = MockWebSocket;
      (window as any).WebSocket = MockWebSocket;
    }

    originalFetch = window.fetch;
    originalSendBeacon = navigator.sendBeacon;
    originalXhrOpen = XMLHttpRequest.prototype.open;
    originalXhrSend = XMLHttpRequest.prototype.send;
    originalXhrSetRequestHeader = XMLHttpRequest.prototype.setRequestHeader;
    originalImage = window.Image;
    originalSrcDescriptor = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
    originalSetAttribute = HTMLImageElement.prototype.setAttribute;
    originalWsSend = WebSocket.prototype.send;
    originalFormSubmit = HTMLFormElement.prototype.submit;
  });

  afterEach(() => {
    ShadowGate.destroy();
  });

  it('two init() calls do not double-wrap (wrapper count stays 1)', () => {
    ShadowGate.init(baseConfig);
    const wrappedFetch = window.fetch;
    const wrappedXhrOpen = XMLHttpRequest.prototype.open;
    const wrappedSendBeacon = navigator.sendBeacon;

    // Call init a second time
    ShadowGate.init(baseConfig);

    // References must remain the exact same wrapper instance, not re-wrapped
    expect(window.fetch).toBe(wrappedFetch);
    expect(XMLHttpRequest.prototype.open).toBe(wrappedXhrOpen);
    expect(navigator.sendBeacon).toBe(wrappedSendBeacon);
  });

  it('destroy(): restores every native function and prototype setter to strict reference equality', () => {
    ShadowGate.init(baseConfig);

    // Verify wrapped
    expect(window.fetch).not.toBe(originalFetch);
    expect(navigator.sendBeacon).not.toBe(originalSendBeacon);
    expect(XMLHttpRequest.prototype.open).not.toBe(originalXhrOpen);
    expect(XMLHttpRequest.prototype.send).not.toBe(originalXhrSend);
    expect(XMLHttpRequest.prototype.setRequestHeader).not.toBe(originalXhrSetRequestHeader);
    expect(window.Image).not.toBe(originalImage);
    expect(Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src')?.set).not.toBe(
      originalSrcDescriptor?.set,
    );
    expect(HTMLImageElement.prototype.setAttribute).not.toBe(originalSetAttribute);
    expect(WebSocket.prototype.send).not.toBe(originalWsSend);
    expect(HTMLFormElement.prototype.submit).not.toBe(originalFormSubmit);

    // Destroy
    ShadowGate.destroy();

    // Verify completely restored to === original
    expect(window.fetch).toBe(originalFetch);
    expect(navigator.sendBeacon).toBe(originalSendBeacon);
    expect(XMLHttpRequest.prototype.open).toBe(originalXhrOpen);
    expect(XMLHttpRequest.prototype.send).toBe(originalXhrSend);
    expect(XMLHttpRequest.prototype.setRequestHeader).toBe(originalXhrSetRequestHeader);
    expect(window.Image).toBe(originalImage);
    expect(Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src')?.set).toBe(
      originalSrcDescriptor?.set,
    );
    expect(HTMLImageElement.prototype.setAttribute).toBe(originalSetAttribute);
    expect(WebSocket.prototype.send).toBe(originalWsSend);
    expect(HTMLFormElement.prototype.submit).toBe(originalFormSubmit);
  });

  it('safe rollback: rolls back partially installed wrappers if init fails part-way', () => {
    // Cause an error during initialization by intentionally corrupting a wrapper or config
    const badConfig: any = {
      mode: 'monitor',
      firstPartyOrigins: ['http://localhost:3000'],
      policies: [], // Missing fallback policy -> validation throws
      onError: 'fail-open',
    };

    expect(() => ShadowGate.init(badConfig)).toThrow();

    // All native references must remain untouched and equal to originals
    expect(window.fetch).toBe(originalFetch);
    expect(navigator.sendBeacon).toBe(originalSendBeacon);
    expect(XMLHttpRequest.prototype.open).toBe(originalXhrOpen);
  });
});
