import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { ShadowGate } from '../../src/index.js';
import type { ShadowGateConfig } from '../../src/schema.js';

describe('Channel Interception Unit Tests (Phase 2)', () => {
  const config: ShadowGateConfig = {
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

  beforeEach(() => {
    // Provide baseline globals if missing in happy-dom
    const mockResponse = () => Promise.resolve(new Response('ok'));
    window.fetch = vi.fn().mockImplementation(mockResponse) as any;
    globalThis.fetch = window.fetch;
    if (!navigator.sendBeacon) {
      navigator.sendBeacon = vi.fn().mockReturnValue(true) as any;
    }
    // Prevent real network connections in unit tests
    class MockWebSocket {
      url: string;
      constructor(url: string) {
        this.url = url;
      }
      send(_data: any) {}
    }
    (globalThis as any).WebSocket = MockWebSocket;
    (window as any).WebSocket = MockWebSocket;

    // Mock XHR send to prevent real network calls
    XMLHttpRequest.prototype.send = vi.fn();
  });

  afterEach(() => {
    ShadowGate.destroy();
    vi.restoreAllMocks();
  });

  // 1. Fetch
  describe('Channel: fetch', () => {
    it('observes request and passes through byte-identical in monitor mode', async () => {
      const mockFetch = vi.fn().mockImplementation(async (_input: any, init?: any) => {
        const body = init?.body;
        return new Response(body ?? 'empty');
      });
      window.fetch = mockFetch;

      ShadowGate.init(config);

      const targetUrl = 'http://localhost:3000/api/test?param=val';
      const payload = JSON.stringify({ hello: 'world', count: 123 });
      const res = await window.fetch(targetUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: payload,
      });

      const responseText = await res.text();
      expect(responseText).toBe(payload);
      expect(mockFetch).toHaveBeenCalledTimes(1);

      const events = ShadowGate.ledger();
      expect(events).toHaveLength(1);
      expect(events[0].channel).toBe('fetch');
      expect(events[0].destination).toBe('http://localhost:3000/api/test');
      expect(events[0].bytesBefore).toBe(payload.length);
      expect(events[0].bytesAfter).toBe(payload.length);
      expect(events[0].inspectable).toBe('yes');
    });

    it('works when given a Request object with a body without consuming the original Request', async () => {
      let receivedBody = '';
      window.fetch = vi.fn().mockImplementation(async (input: any) => {
        if (input instanceof Request) {
          receivedBody = await input.text();
        }
        return new Response('ok');
      });

      ShadowGate.init(config);

      const payload = JSON.stringify({ requestObject: true, score: 99 });
      const req = new Request('http://localhost:3000/request-obj', {
        method: 'POST',
        body: payload,
        headers: { 'Content-Type': 'application/json' },
      });

      const res = await window.fetch(req);
      expect(res.status).toBe(200);
      expect(receivedBody).toBe(payload);

      const events = ShadowGate.ledger();
      expect(events).toHaveLength(1);
      expect(events[0].channel).toBe('fetch');
      expect(events[0].destination).toBe('http://localhost:3000/request-obj');
      expect(events[0].bytesBefore).toBe(payload.length);
    });

    it('preserves abort signal behavior and rejects with AbortError when aborted', async () => {
      window.fetch = vi.fn().mockImplementation(async (_input: any, init?: any) => {
        if (init?.signal?.aborted) {
          const err = new Error('The operation was aborted');
          err.name = 'AbortError';
          throw err;
        }
        return new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            const err = new Error('The operation was aborted');
            err.name = 'AbortError';
            reject(err);
          });
        });
      });

      ShadowGate.init(config);

      const controller = new AbortController();
      const promise = window.fetch('http://localhost:3000/slow', {
        signal: controller.signal,
      });
      controller.abort();

      await expect(promise).rejects.toThrow('aborted');
    });

    it('propagates thrown errors unchanged', async () => {
      const customError = new TypeError('Failed to fetch due to CORS network failure');
      window.fetch = vi.fn().mockRejectedValue(customError);

      ShadowGate.init(config);

      await expect(window.fetch('http://localhost:3000/fail')).rejects.toThrow(customError);
    });
  });

  // 2. XMLHttpRequest
  describe('Channel: xhr', () => {
    it('observes request and passes through byte-identical in monitor mode', async () => {
      ShadowGate.init(config);

      const xhr = new XMLHttpRequest();
      const sendSpy = vi.spyOn(xhr, 'send');

      xhr.open('POST', 'http://localhost:3000/xhr-endpoint?query=tracker');
      xhr.setRequestHeader('X-Custom-Header', 'custom-val');

      const payload = JSON.stringify({ xhrTest: true, item: 'sample' });
      xhr.send(payload);

      expect(sendSpy).toHaveBeenCalledTimes(1);

      const events = ShadowGate.ledger();
      expect(events).toHaveLength(1);
      expect(events[0].channel).toBe('xhr');
      expect(events[0].destination).toBe('http://localhost:3000/xhr-endpoint');
      expect(events[0].bytesBefore).toBe(payload.length);
      expect(events[0].bytesAfter).toBe(payload.length);
    });

    it('preserves responseType, events (load, readystatechange) and this binding', () => {
      ShadowGate.init(config);

      const xhr = new XMLHttpRequest();
      xhr.responseType = 'json';
      expect(xhr.responseType).toBe('json');

      let readyStateFired = false;
      xhr.onreadystatechange = function (this: XMLHttpRequest) {
        expect(this).toBe(xhr);
        readyStateFired = true;
      };

      xhr.open('GET', 'http://localhost:3000/xhr-get');
      xhr.send();

      // Trigger readystatechange
      xhr.dispatchEvent(new Event('readystatechange'));
      expect(readyStateFired).toBe(true);
    });

    it('propagates thrown errors from native open/send', () => {
      XMLHttpRequest.prototype.send = vi.fn().mockImplementation(() => {
        throw new Error('InvalidStateError: XHR send failed');
      });

      ShadowGate.init(config);

      const xhr = new XMLHttpRequest();
      expect(() => {
        xhr.send('premature body');
      }).toThrow('InvalidStateError: XHR send failed');
    });
  });

  // 3. navigator.sendBeacon
  describe('Channel: beacon', () => {
    it('observes sendBeacon and returns native boolean result', () => {
      let passedData: any = null;
      navigator.sendBeacon = vi.fn().mockImplementation((_url: any, data: any) => {
        passedData = data;
        return true;
      });

      ShadowGate.init(config);

      const payload = 'beacon-text-telemetry-data';
      const result = navigator.sendBeacon('http://localhost:3000/beacon-target?v=2', payload);

      expect(result).toBe(true);
      expect(passedData).toBe(payload);

      const events = ShadowGate.ledger();
      expect(events).toHaveLength(1);
      expect(events[0].channel).toBe('beacon');
      expect(events[0].destination).toBe('http://localhost:3000/beacon-target');
      expect(events[0].bytesBefore).toBe(payload.length);
      expect(events[0].inspectable).toBe('yes');
    });

    it('handles Blob passed to sendBeacon asynchronously for ledger while immediately calling native', async () => {
      let passedData: any = null;
      navigator.sendBeacon = vi.fn().mockImplementation((_url: any, data: any) => {
        passedData = data;
        return true;
      });

      ShadowGate.init(config);

      const blobContent = JSON.stringify({ beaconBlob: 'sensitive_payload' });
      const blob = new Blob([blobContent], { type: 'application/json' });

      const result = navigator.sendBeacon('http://localhost:3000/beacon-blob', blob);
      expect(result).toBe(true);
      expect(passedData).toBe(blob); // Native sendBeacon called with original Blob data

      // Allow async read to complete
      await new Promise((r) => setTimeout(r, 20));

      const events = ShadowGate.ledger();
      expect(events).toHaveLength(1);
      expect(events[0].channel).toBe('beacon');
      expect(events[0].bytesBefore).toBe(blob.size);
      expect(events[0].inspectable).toBe('yes');
    });
  });

  // 4. Image Pixel
  describe('Channel: image', () => {
    it('observes Image.prototype.src setter without query leakage', () => {
      ShadowGate.init(config);

      const img = document.createElement('img');
      img.onerror = () => {};
      img.src = 'http://localhost:3000/pixel.gif?uid=user123&token=secret';

      expect(img.src).toContain('pixel.gif');

      const events = ShadowGate.ledger();
      expect(events).toHaveLength(1);
      expect(events[0].channel).toBe('image');
      expect(events[0].destination).toBe('http://localhost:3000/pixel.gif');
      expect(events[0].destination).not.toContain('uid=user123');
      expect(events[0].inspectable).toBe('yes');
    });

    it('observes setAttribute("src", ...) on HTMLImageElement', () => {
      ShadowGate.init(config);

      const img = document.createElement('img');
      img.onerror = () => {};
      img.setAttribute('src', 'http://localhost:3000/track.png?event=click');

      const events = ShadowGate.ledger();
      expect(events).toHaveLength(1);
      expect(events[0].channel).toBe('image');
      expect(events[0].destination).toBe('http://localhost:3000/track.png');
    });

    it('observes new Image() constructor instances', () => {
      ShadowGate.init(config);

      const img = new Image();
      img.onerror = () => {};
      img.src = 'http://localhost:3000/pixel-new.gif?ref=home';

      const events = ShadowGate.ledger();
      expect(events).toHaveLength(1);
      expect(events[0].channel).toBe('image');
      expect(events[0].destination).toBe('http://localhost:3000/pixel-new.gif');
    });
  });

  // 5. WebSocket
  describe('Channel: websocket', () => {
    it('observes WebSocket.prototype.send text and passes through byte-identical', () => {
      let sentData: any = null;
      const originalSend = WebSocket.prototype.send;
      WebSocket.prototype.send = vi.fn().mockImplementation(function (this: any, data: any) {
        sentData = data;
        return originalSend?.call(this, data);
      });

      ShadowGate.init(config);

      const ws = new WebSocket('ws://localhost:3000/socket-egress?client=abc');
      const msg = JSON.stringify({ type: 'stream_update', count: 42 });
      ws.send(msg);

      expect(sentData).toBe(msg);

      const events = ShadowGate.ledger();
      expect(events).toHaveLength(1);
      expect(events[0].channel).toBe('websocket');
      expect(events[0].destination).toBe('ws://localhost:3000/socket-egress');
      expect(events[0].bytesBefore).toBe(msg.length);
      expect(events[0].inspectable).toBe('yes');
    });

    it('marks binary WebSocket send as inspectable: no', () => {
      ShadowGate.init(config);

      const ws = new WebSocket('ws://localhost:3000/socket-binary');
      const binaryData = new Uint8Array([1, 2, 3, 4, 5]);
      ws.send(binaryData);

      const events = ShadowGate.ledger();
      expect(events).toHaveLength(1);
      expect(events[0].channel).toBe('websocket');
      expect(events[0].inspectable).toBe('no');
    });
  });

  // 6. Form Submission
  describe('Channel: form', () => {
    it('observes HTMLFormElement.prototype.submit without changing form data', () => {
      ShadowGate.init(config);

      const form = document.createElement('form');
      form.action = 'http://localhost:3000/submit-form?ref=btn';
      form.method = 'POST';

      const input = document.createElement('input');
      input.name = 'email';
      input.value = 'user@domain.com';
      form.appendChild(input);

      document.body.appendChild(form);

      form.submit();

      const events = ShadowGate.ledger();
      expect(events).toHaveLength(1);
      expect(events[0].channel).toBe('form');
      expect(events[0].destination).toBe('http://localhost:3000/submit-form');
      expect(events[0].inspectable).toBe('yes');

      document.body.removeChild(form);
    });

    it('observes submit events dispatched on form element', () => {
      ShadowGate.init(config);

      const form = document.createElement('form');
      form.action = 'http://localhost:3000/event-form';
      const input = document.createElement('input');
      input.name = 'symptoms';
      input.value = 'headache';
      form.appendChild(input);
      document.body.appendChild(form);

      const event = new Event('submit', { bubbles: true, cancelable: true });
      form.dispatchEvent(event);

      const events = ShadowGate.ledger();
      expect(events).toHaveLength(1);
      expect(events[0].channel).toBe('form');
      expect(events[0].destination).toBe('http://localhost:3000/event-form');

      document.body.removeChild(form);
    });
  });
});
