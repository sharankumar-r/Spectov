import { test, expect } from '@playwright/test';

test.describe('Egress Interception & Collector E2E Verification (Phase 2)', () => {
  const COLLECTOR_URL = 'http://127.0.0.1:4400';
  const DEMO_URL = 'http://127.0.0.1:3000';

  test.beforeEach(async ({ request }) => {
    // Reset mock collector records
    const res = await request.post(`${COLLECTOR_URL}/__reset`);
    expect(res.ok()).toBeTruthy();
  });

  test('all six channels send one request; monitor mode receives identical bytes; ledger has exactly six events', async ({
    page,
    request,
  }) => {
    // 1. Navigate to blank test page and ensure ShadowGate SDK is loaded
    await page.goto('/blank.html');
    await expect(page.locator('#test-container')).toBeVisible();

    await page.waitForFunction(() => typeof (window as any).ShadowGate !== 'undefined');

    // 2. Initialize ShadowGate in monitor mode
    await page.evaluate(({ demoUrl }) => {
      const sg = (window as any).ShadowGate;
      sg.init({
        mode: 'monitor',
        firstPartyOrigins: [demoUrl],
        policies: [
          {
            match: '*',
            defaultAction: 'allow',
          },
        ],
        onError: 'fail-open',
      });
    }, { demoUrl: DEMO_URL });

    const fetchPayload = 'fetch-exact-bytes-7788-alpha-beta';
    const xhrPayload = 'xhr-exact-bytes-1122-gamma-delta';
    const beaconPayload = 'beacon-exact-bytes-9900-epsilon-zeta';
    const wsPayload = 'websocket-exact-bytes-3344-eta-theta';
    const formPayload = 'form-exact-bytes-5566-iota-kappa';

    // 3. Execute egress actions across all six channels
    await page.evaluate(
      async ({ collectorUrl, fPayload, xPayload, bPayload, wPayload, foPayload }) => {
        // Channel 1: fetch
        await fetch(`${collectorUrl}/egress/fetch`, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain' },
          body: fPayload,
        });

        // Channel 2: XHR
        await new Promise<void>((resolve, reject) => {
          const xhr = new XMLHttpRequest();
          xhr.open('POST', `${collectorUrl}/egress/xhr`);
          xhr.onload = () => resolve();
          xhr.onerror = () => reject(new Error('XHR error'));
          xhr.send(xPayload);
        });

        // Channel 3: sendBeacon
        navigator.sendBeacon(`${collectorUrl}/egress/beacon`, bPayload);

        // Channel 4: Image GET
        await new Promise<void>((resolve) => {
          const img = new Image();
          img.onload = () => resolve();
          img.onerror = () => resolve();
          img.src = `${collectorUrl}/pixel.gif?track_id=img-px-98765`;
        });

        // Channel 5: WebSocket
        const wsUrl = collectorUrl.replace('http', 'ws') + '/ws';
        await new Promise<void>((resolve, reject) => {
          const ws = new WebSocket(wsUrl);
          ws.onopen = () => {
            ws.send(wPayload);
          };
          ws.onmessage = () => {
            ws.close();
            resolve();
          };
          ws.onerror = (e) => reject(e);
        });

        // Channel 6: Form Submission (target hidden iframe to prevent page unload)
        const iframe = document.createElement('iframe');
        iframe.name = 'hidden_form_target';
        iframe.style.display = 'none';
        document.body.appendChild(iframe);

        const form = document.createElement('form');
        form.action = `${collectorUrl}/egress/form`;
        form.method = 'POST';
        form.target = 'hidden_form_target';

        const input = document.createElement('input');
        input.name = 'form_field';
        input.value = foPayload;
        form.appendChild(input);

        document.body.appendChild(form);
        form.submit();
      },
      {
        collectorUrl: COLLECTOR_URL,
        fPayload: fetchPayload,
        xPayload: xhrPayload,
        bPayload: beaconPayload,
        wPayload: wsPayload,
        foPayload: formPayload,
      },
    );

    // Give a brief moment for asynchronous egress to reach collector
    await page.waitForTimeout(600);

    // 4. Verify collector received exact bytes across all six channels
    const recordsRes = await request.get(`${COLLECTOR_URL}/__records`);
    expect(recordsRes.ok()).toBeTruthy();

    const records: Array<{
      ts: number;
      method: string;
      path: string;
      rawBody: string;
      query: Record<string, any>;
    }> = await recordsRes.json();

    expect(records.length).toBeGreaterThanOrEqual(6);

    // 1. Fetch record
    const fetchRec = records.find((r) => r.path === '/egress/fetch');
    expect(fetchRec).toBeDefined();
    expect(fetchRec?.rawBody).toBe(fetchPayload);

    // 2. XHR record
    const xhrRec = records.find((r) => r.path === '/egress/xhr');
    expect(xhrRec).toBeDefined();
    expect(xhrRec?.rawBody).toBe(xhrPayload);

    // 3. Beacon record
    const beaconRec = records.find((r) => r.path === '/egress/beacon');
    expect(beaconRec).toBeDefined();
    expect(beaconRec?.rawBody).toBe(beaconPayload);

    // 4. Image record
    const imgRec = records.find((r) => r.path === '/pixel.gif');
    expect(imgRec).toBeDefined();
    expect(imgRec?.query.track_id).toBe('img-px-98765');

    // 5. WebSocket record
    const wsRec = records.find((r) => r.method === 'WS');
    expect(wsRec).toBeDefined();
    expect(wsRec?.rawBody).toBe(wsPayload);

    // 6. Form record
    const formRec = records.find((r) => r.path === '/egress/form');
    expect(formRec).toBeDefined();
    expect(formRec?.rawBody).toContain(formPayload);

    // 5. Verify ShadowGate ledger contains exactly six events with correct channel names
    const ledgerEvents: Array<{
      ts: number;
      channel: string;
      destination: string;
      action: string;
      reason: string;
      bytesBefore: number;
      bytesAfter: number;
    }> = await page.evaluate(() => {
      return (window as any).ShadowGate.ledger();
    });

    expect(ledgerEvents).toHaveLength(6);

    const channelsRecorded = ledgerEvents.map((e) => e.channel);
    expect(channelsRecorded).toContain('fetch');
    expect(channelsRecorded).toContain('xhr');
    expect(channelsRecorded).toContain('beacon');
    expect(channelsRecorded).toContain('image');
    expect(channelsRecorded).toContain('websocket');
    expect(channelsRecorded).toContain('form');

    // Verify byte counts and monitor mode properties
    for (const event of ledgerEvents) {
      expect(event.bytesBefore).toBe(event.bytesAfter); // Byte identical
      expect(event.action).toBe('log_only');
      expect(event.reason).toBe('monitor_mode');
      expect(event.destination).not.toContain('?'); // Query values stripped
    }
  });

  test('ordering proof: interception records event before/at transmission; first-party request is unchanged', async ({
    page,
  }) => {
    await page.goto('/blank.html');
    await page.waitForFunction(() => typeof (window as any).ShadowGate !== 'undefined');

    await page.evaluate(({ demoUrl }) => {
      (window as any).ShadowGate.destroy();
      (window as any).ShadowGate.init({
        mode: 'monitor',
        firstPartyOrigins: [demoUrl],
        policies: [{ match: '*', defaultAction: 'allow' }],
        onError: 'fail-open',
      });
    }, { demoUrl: DEMO_URL });

    // 1. Send first-party request and verify it is completely unchanged
    const fpResult = await page.evaluate(async ({ demoUrl }) => {
      const res = await fetch(`${demoUrl}/blank.html`);
      const text = await res.text();
      return { ok: res.ok, status: res.status, containsContainer: text.includes('test-container') };
    }, { demoUrl: DEMO_URL });

    expect(fpResult.ok).toBe(true);
    expect(fpResult.status).toBe(200);
    expect(fpResult.containsContainer).toBe(true);

    // 2. Ordering proof: Send an egress request and record client-side interception timestamp vs completion timestamp
    const timingProof = await page.evaluate(async ({ collectorUrl }) => {
      const clientBeforeTs = Date.now();
      await fetch(`${collectorUrl}/egress/fetch-ordering`, {
        method: 'POST',
        body: 'ordering-payload',
      });
      const clientAfterTs = Date.now();

      const events = (window as any).ShadowGate.ledger();
      const lastEvent = events[events.length - 1];

      return {
        clientBeforeTs,
        clientAfterTs,
        interceptionTs: lastEvent.ts,
        channel: lastEvent.channel,
        reason: lastEvent.reason,
      };
    }, { collectorUrl: COLLECTOR_URL });

    // Interception occurred at or before the network transaction completed
    expect(timingProof.interceptionTs).toBeGreaterThanOrEqual(timingProof.clientBeforeTs);
    expect(timingProof.interceptionTs).toBeLessThanOrEqual(timingProof.clientAfterTs);
    expect(timingProof.channel).toBe('fetch');

    // First party request event was logged with action: 'allow' and reason: 'first_party'
    const ledger = await page.evaluate(() => (window as any).ShadowGate.ledger());
    const fpEvent = ledger.find((e: any) => e.destination.includes(':3000'));
    expect(fpEvent).toBeDefined();
    expect(fpEvent?.action).toBe('allow');
    expect(fpEvent?.reason).toBe('first_party');
  });
});
