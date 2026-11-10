import { test, expect } from '@playwright/test';

test.describe('Egress Collector E2E Verification', () => {
  const COLLECTOR_URL = 'http://127.0.0.1:4400';

  test.beforeEach(async ({ request }) => {
    // Reset mock collector records
    const res = await request.post(`${COLLECTOR_URL}/__reset`);
    expect(res.ok()).toBeTruthy();
  });

  test('records fetch POST, sendBeacon, and image GET with exact body bytes from a blank page', async ({
    page,
    request,
  }) => {
    // Navigate to blank test page
    await page.goto('/blank.html');
    await expect(page.locator('#test-container')).toBeVisible();

    const fetchPayload = 'fetch-exact-bytes-7788-alpha-beta';
    const beaconPayload = 'beacon-exact-bytes-9900-gamma-delta';

    // Execute egress actions from browser page
    await page.evaluate(
      async ({ collectorUrl, fPayload, bPayload }) => {
        // 1. fetch POST
        await fetch(`${collectorUrl}/egress/fetch`, {
          method: 'POST',
          headers: {
            'Content-Type': 'text/plain',
          },
          body: fPayload,
        });

        // 2. navigator.sendBeacon
        navigator.sendBeacon(`${collectorUrl}/egress/beacon`, bPayload);

        // 3. Image GET pixel
        await new Promise<void>((resolve) => {
          const img = new Image();
          img.onload = () => resolve();
          img.onerror = () => resolve();
          img.src = `${collectorUrl}/pixel.gif?pixel_id=px-98765`;
        });
      },
      {
        collectorUrl: COLLECTOR_URL,
        fPayload: fetchPayload,
        bPayload: beaconPayload,
      },
    );

    // Give a brief moment for beacon and image to register
    await page.waitForTimeout(500);

    // Verify collector records
    const recordsRes = await request.get(`${COLLECTOR_URL}/__records`);
    expect(recordsRes.ok()).toBeTruthy();

    const records: Array<{
      method: string;
      path: string;
      rawBody: string;
      query: Record<string, any>;
    }> = await recordsRes.json();

    expect(records.length).toBeGreaterThanOrEqual(3);

    // 1. Verify fetch POST record
    const fetchRecord = records.find((r) => r.method === 'POST' && r.path === '/egress/fetch');
    expect(fetchRecord).toBeDefined();
    expect(fetchRecord?.rawBody).toBe(fetchPayload);

    // 2. Verify sendBeacon record
    const beaconRecord = records.find((r) => r.method === 'POST' && r.path === '/egress/beacon');
    expect(beaconRecord).toBeDefined();
    expect(beaconRecord?.rawBody).toBe(beaconPayload);

    // 3. Verify image GET record
    const imageRecord = records.find((r) => r.method === 'GET' && r.path === '/pixel.gif');
    expect(imageRecord).toBeDefined();
    expect(imageRecord?.query.pixel_id).toBe('px-98765');
  });
});
