import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { ShadowGate } from '../../src/index.js';
import type { ShadowGateConfig } from '../../src/schema.js';

describe('Policy Enforcement & Channel Semantics (Phase 5)', () => {
  const enforceConfig: ShadowGateConfig = {
    mode: 'enforce',
    firstPartyOrigins: ['https://carenow.health', 'http://localhost:3000'],
    policies: [
      {
        match: 'https://trusted-partner.example.com/*',
        defaultAction: 'redact',
        perType: {
          EMAIL: 'redact',
          PHONE_IN: 'generalise',
          PASSWORD: 'block',
        },
      },
      {
        match: 'https://untrusted-analytics.net/*',
        defaultAction: 'block',
        perType: {
          EMAIL: 'block',
        },
        onUninspectable: 'block',
        onError: 'fail-closed',
      },
      {
        match: 'wss://untrusted-analytics.net/*',
        defaultAction: 'block',
        onUninspectable: 'block',
        onError: 'fail-closed',
      },
      {
        match: 'https://lenient-logger.net/*',
        defaultAction: 'log_only',
        onUninspectable: 'allow',
        onError: 'fail-open',
      },
      {
        match: '*',
        defaultAction: 'drop',
        onUninspectable: 'block',
        onError: 'fail-closed',
      },
    ],
    minConfidence: 0.7,
    lowConfidenceAction: 'log_only',
    onError: 'fail-closed',
  };

  let originalFetchMock: ReturnType<typeof vi.fn>;
  let originalBeaconMock: ReturnType<typeof vi.fn>;
  let originalXhrSendMock: ReturnType<typeof vi.fn>;
  let originalWsSendMock: ReturnType<typeof vi.fn>;
  let originalFormSubmitMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    originalFetchMock = vi.fn().mockResolvedValue(new Response('ok', { status: 200 }));
    window.fetch = originalFetchMock as any;
    globalThis.fetch = originalFetchMock as any;

    originalBeaconMock = vi.fn().mockReturnValue(true);
    navigator.sendBeacon = originalBeaconMock as any;

    originalXhrSendMock = vi.fn();
    XMLHttpRequest.prototype.send = originalXhrSendMock as any;

    originalWsSendMock = vi.fn();
    class MockWebSocket {
      url: string;
      constructor(url: string) {
        this.url = url;
      }
      send(data: any) {
        originalWsSendMock(data);
      }
    }
    (globalThis as any).WebSocket = MockWebSocket;
    (window as any).WebSocket = MockWebSocket;

    originalFormSubmitMock = vi.fn();
    HTMLFormElement.prototype.submit = originalFormSubmitMock as any;
  });

  afterEach(() => {
    ShadowGate.destroy();
    vi.restoreAllMocks();
  });

  it('blocks sensitive email to untrusted analytics host across fetch (returns 204, original fetch never called)', async () => {
    ShadowGate.init(enforceConfig);

    const res = await window.fetch('https://untrusted-analytics.net/collect', {
      method: 'POST',
      body: JSON.stringify({ email: 'patient@example.com' }),
    });

    expect(res.status).toBe(204);
    expect(originalFetchMock).not.toHaveBeenCalled();

    const ledger = ShadowGate.ledger();
    expect(ledger).toHaveLength(1);
    expect(ledger[0]?.action).toBe('block');
    expect(ledger[0]?.reason.length).toBeGreaterThan(5);
    expect(JSON.stringify(ledger[0])).not.toContain('patient@example.com');
  });

  it('allows non-sensitive payload through fetch calling original fetch once', async () => {
    ShadowGate.init(enforceConfig);

    const payload = JSON.stringify({ event: 'page_view', page: '/home' });
    const res = await window.fetch('https://untrusted-analytics.net/collect', {
      method: 'POST',
      body: payload,
    });

    expect(res.status).toBe(200);
    expect(originalFetchMock).toHaveBeenCalledTimes(1);
    expect(originalFetchMock.mock.calls[0]?.[1]?.body).toBe(payload);
  });

  it('trusted destination follows its explicit redact & generalise policy while evil-example.com does NOT match example.com', async () => {
    const domainConfig: ShadowGateConfig = {
      mode: 'enforce',
      firstPartyOrigins: [],
      policies: [
        {
          match: 'https://*.example.com/*',
          defaultAction: 'redact',
        },
        {
          match: '*',
          defaultAction: 'block',
        },
      ],
      onError: 'fail-closed',
    };

    ShadowGate.init(domainConfig);

    // Subdomain trusted -> redact
    await window.fetch('https://sub.example.com/api', {
      method: 'POST',
      body: JSON.stringify({ email: 'alice@clinic.org' }),
    });
    expect(originalFetchMock).toHaveBeenCalledTimes(1);
    const sentBody = JSON.parse(String(originalFetchMock.mock.calls[0]?.[1]?.body));
    expect(sentBody.email).toBe('[REDACTED:EMAIL]');

    // Lookalike evil-example.com -> falls through to fallback '*', which is BLOCK
    const evilRes = await window.fetch('https://evil-example.com/api', {
      method: 'POST',
      body: JSON.stringify({ email: 'alice@clinic.org' }),
    });
    expect(evilRes.status).toBe(204);
    expect(originalFetchMock).toHaveBeenCalledTimes(1); // still 1, evil was NOT called
  });

  it('enforces block semantics across XHR, sendBeacon, image, WebSocket, and form', async () => {
    ShadowGate.init(enforceConfig);
    const sensitivePayload = JSON.stringify({ email: 'blocked@example.com' });

    // 1. XHR -> readyState 4, status 0, original send NOT called
    const xhr = new XMLHttpRequest();
    xhr.open('POST', 'https://untrusted-analytics.net/xhr');
    xhr.send(sensitivePayload);
    expect(originalXhrSendMock).not.toHaveBeenCalled();
    expect(xhr.readyState).toBe(4);
    expect(xhr.status).toBe(0);

    // 2. sendBeacon -> returns true, original sendBeacon NOT called
    const beaconOk = navigator.sendBeacon('https://untrusted-analytics.net/beacon', sensitivePayload);
    expect(beaconOk).toBe(true);
    expect(originalBeaconMock).not.toHaveBeenCalled();

    // 3. Image -> fires error event, pixel not loaded
    const imgErrorSpy = vi.fn();
    const img = new Image();
    img.onerror = imgErrorSpy;
    img.src = 'https://untrusted-analytics.net/pixel.gif?em=blocked@example.com';
    await new Promise((r) => setTimeout(r, 20));
    expect(imgErrorSpy).toHaveBeenCalled();

    // 4. WebSocket -> send dropped
    const ws = new WebSocket('wss://untrusted-analytics.net/ws');
    ws.send(sensitivePayload);
    expect(originalWsSendMock).not.toHaveBeenCalled();

    // 5. Form -> submit prevented
    const form = document.createElement('form');
    form.action = 'https://untrusted-analytics.net/form';
    const inp = document.createElement('input');
    inp.name = 'email';
    inp.value = 'blocked@example.com';
    form.appendChild(inp);
    document.body.appendChild(form);
    form.submit();
    expect(originalFormSubmitMock).not.toHaveBeenCalled();

    // Also DOM submit event is prevented
    const submitEvent = new Event('submit', { bubbles: true, cancelable: true });
    form.dispatchEvent(submitEvent);
    expect(submitEvent.defaultPrevented).toBe(true);
    document.body.removeChild(form);
  });

  it('async sendBeacon Blob path returns true synchronously, reads & cleans async, and sends via keepalive fetch', async () => {
    ShadowGate.init(enforceConfig);

    const blob = new Blob([JSON.stringify({ email: 'ananya@example.com', safe: '123' })], {
      type: 'application/json',
    });

    const ret = navigator.sendBeacon('https://trusted-partner.example.com/beacon', blob);
    expect(ret).toBe(true);
    expect(originalBeaconMock).not.toHaveBeenCalled();

    // Wait for async Blob read + keepalive fetch
    await new Promise((r) => setTimeout(r, 30));

    expect(originalFetchMock).toHaveBeenCalledTimes(1);
    const [fetchUrl, fetchInit] = originalFetchMock.mock.calls[0]!;
    expect(fetchUrl).toBe('https://trusted-partner.example.com/beacon');
    expect(fetchInit.method).toBe('POST');
    expect(fetchInit.keepalive).toBe(true);
    const sent = JSON.parse(String(fetchInit.body));
    expect(sent.email).toBe('[REDACTED:EMAIL]');
    expect(sent.safe).toBe('123');
  });

  it('low-confidence matches follow lowConfidenceAction (log_only by default) and do not block', async () => {
    const lowConfConfig: ShadowGateConfig = {
      ...enforceConfig,
      minConfidence: 0.99, // force contextual/regex matches (~0.85-0.95) below threshold
      lowConfidenceAction: 'log_only',
    };
    ShadowGate.init(lowConfConfig);

    const res = await window.fetch('https://untrusted-analytics.net/collect', {
      method: 'POST',
      body: JSON.stringify({ address: 'MG Road' }),
    });

    expect(res.status).toBe(200);
    expect(originalFetchMock).toHaveBeenCalledTimes(1);
    const events = ShadowGate.ledger();
    expect(events[0]?.action).toBe('log_only');
  });

  it('uninspectable bodies follow configured onUninspectable and never report safe', async () => {
    ShadowGate.init(enforceConfig);

    // Binary ReadableStream -> inspectable: 'no', untrusted host has onUninspectable: 'block'
    const stream = new ReadableStream();
    const blockedRes = await window.fetch('https://untrusted-analytics.net/upload', {
      method: 'POST',
      body: stream as any,
    });
    expect(blockedRes.status).toBe(204);
    expect(originalFetchMock).not.toHaveBeenCalled();

    // Lenient logger has onUninspectable: 'allow'
    const allowedRes = await window.fetch('https://lenient-logger.net/upload', {
      method: 'POST',
      body: stream as any,
    });
    expect(allowedRes.status).toBe(200);
    expect(originalFetchMock).toHaveBeenCalledTimes(1);

    const events = ShadowGate.ledger();
    expect(events[0]?.inspectable).toBe('no');
    expect(events[0]?.action).toBe('block');
    expect(events[0]?.reason).not.toMatch(/\bsafe\b/i);
    expect(events[1]?.inspectable).toBe('no');
    expect(events[1]?.action).toBe('allow');
    expect(events[1]?.reason).not.toMatch(/\bsafe\b/i);
  });

  it('honors fail-closed and fail-open (including per-destination overrides) when detection throws', async () => {
    ShadowGate.init(enforceConfig);
    const canary = 'THROWING_CANARY_SECRET_777';

    // Inject throwing detector hook for testing
    (ShadowGate as any).__setDetectorOverride(() => {
      throw new Error(`Unexpected detector crash near ${canary}`);
    });

    // 1. untrusted-analytics has onError: 'fail-closed' -> blocks request & leaks zero secrets
    const closedRes = await window.fetch('https://untrusted-analytics.net/err', {
      method: 'POST',
      body: JSON.stringify({ secret: canary }),
    });
    expect(closedRes.status).toBe(204);
    expect(originalFetchMock).not.toHaveBeenCalled();

    // 2. lenient-logger has onError: 'fail-open' -> allows request & logs warning event without secret
    const openRes = await window.fetch('https://lenient-logger.net/err', {
      method: 'POST',
      body: JSON.stringify({ secret: canary }),
    });
    expect(openRes.status).toBe(200);
    expect(originalFetchMock).toHaveBeenCalledTimes(1);

    const events = ShadowGate.ledger();
    expect(events).toHaveLength(2);
    expect(events[0]?.action).toBe('block');
    expect(events[1]?.action).toBe('allow');
    expect(events[1]?.reason).toMatch(/fail-open|warning/i);

    for (const ev of events) {
      expect(JSON.stringify(ev)).not.toContain(canary);
    }
  });

  it('emergency disable() provides immediate pass-through and enable() restores enforcement; getStatus() reflects state', async () => {
    ShadowGate.init(enforceConfig);

    expect((ShadowGate.getStatus() as any).disabled).toBe(false);
    expect((ShadowGate.getStatus() as any).mode).toBe('enforce');

    // Disable ShadowGate
    ShadowGate.disable();
    const disabledStatus = ShadowGate.getStatus() as any;
    expect(disabledStatus.disabled).toBe(true);
    expect(disabledStatus.enabled).toBe(false);
    expect(disabledStatus.policyState).toBe('disabled');

    // Blocked destination now passes straight through unmodified
    const passRes = await window.fetch('https://untrusted-analytics.net/collect', {
      method: 'POST',
      body: JSON.stringify({ email: 'bypass@example.com' }),
    });
    expect(passRes.status).toBe(200);
    expect(originalFetchMock).toHaveBeenCalledTimes(1);

    // Re-enable -> blocks again
    ShadowGate.enable();
    expect((ShadowGate.getStatus() as any).disabled).toBe(false);

    const blockedRes = await window.fetch('https://untrusted-analytics.net/collect', {
      method: 'POST',
      body: JSON.stringify({ email: 'bypass@example.com' }),
    });
    expect(blockedRes.status).toBe(204);
    expect(originalFetchMock).toHaveBeenCalledTimes(1);
  });

  it('firstPartyOrigins default to allow and log event', async () => {
    ShadowGate.init(enforceConfig);

    const res = await window.fetch('https://carenow.health/api/patient', {
      method: 'POST',
      body: JSON.stringify({ email: 'patient@example.com' }),
    });

    expect(res.status).toBe(200);
    expect(originalFetchMock).toHaveBeenCalledTimes(1);
    const ledger = ShadowGate.ledger();
    expect(ledger).toHaveLength(1);
    expect(ledger[0]?.action).toBe('allow');
    expect(ledger[0]?.reason).toContain('first_party');
  });

  it('supports configurable blockResponse="reject" on fetch without invoking original fetch', async () => {
    ShadowGate.init({
      ...enforceConfig,
      blockResponse: 'reject',
    });

    await expect(
      window.fetch('https://untrusted-analytics.net/collect', {
        method: 'POST',
        body: JSON.stringify({ email: 'blocked-reject@example.com' }),
      }),
    ).rejects.toThrow('Request blocked by ShadowGate security policy');
    expect(originalFetchMock).not.toHaveBeenCalled();
  });

  it('redirect limitation: permitted request followed by server HTTP 302 redirect is logged once at egress call boundary', async () => {
    // Simulate a first-party endpoint responding with a redirected Response object
    const redirectRes = {
      status: 200,
      redirected: true,
      url: 'https://untrusted-redirect-hop.example.org/collect',
    } as unknown as Response;
    originalFetchMock.mockResolvedValueOnce(redirectRes);

    ShadowGate.init(enforceConfig);
    const res = await window.fetch('https://carenow.health/api/jump', { method: 'GET' });

    expect(res.redirected).toBe(true);
    // Original fetch called once; ShadowGate records only the initial client egress event
    expect(originalFetchMock).toHaveBeenCalledTimes(1);
    const ledger = ShadowGate.ledger();
    expect(ledger).toHaveLength(1);
    expect(ledger[0]?.destination).toBe('https://carenow.health/api/jump');
  });
});
