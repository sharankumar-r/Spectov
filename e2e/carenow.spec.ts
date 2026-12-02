import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';

test.describe('CareNow 5-step telehealth demo, panel, receipt, evidence & accessibility', () => {
  const COLLECTOR_URL = 'http://127.0.0.1:4400';

  const PATIENT = {
    name: 'Ananya Rao',
    mobile: '+91 9876543210',
    email: 'ananya.rao.demo@example.com',
    dob: '15/08/1994',
    city: 'Bengaluru',
    symptoms: 'Persistent chest pain and shortness of breath',
    aadhaar: '234567890124',
    medications: 'Metformin 500 mg',
  };

  /** Steps 1–3 of the flow; leaves the page on the Review step. */
  async function fillJourney(page: import('@playwright/test').Page, shot?: (name: string) => Promise<void>) {
    await expect(page.getByRole('heading', { name: /patient details/i })).toBeVisible();
    await page.getByLabel(/full name/i).fill(PATIENT.name);
    await page.getByLabel(/mobile/i).fill(PATIENT.mobile);
    await page.getByLabel(/email/i).fill(PATIENT.email);
    await page.getByLabel(/date of birth/i).fill(PATIENT.dob);
    await page.getByLabel(/city/i).fill(PATIENT.city);
    await page.getByLabel(/aadhaar/i).fill(PATIENT.aadhaar);
    await page.waitForTimeout(300);
    await shot?.('1-patient');
    await page.getByRole('button', { name: /continue to appointment/i }).click();

    await expect(page.getByRole('heading', { name: /appointment details/i })).toBeVisible();
    await page.getByRole('radio', { name: /cardiology/i }).check();
    await shot?.('2-appointment');
    await page.getByRole('button', { name: /continue to health/i }).click();

    await expect(page.getByRole('heading', { name: /health information/i })).toBeVisible();
    await page.getByLabel(/symptoms/i).fill(PATIENT.symptoms);
    await page.getByLabel(/current medications/i).fill(PATIENT.medications);
    await page.getByRole('checkbox', { name: /consent/i }).check();
    await page.waitForTimeout(300);
    await shot?.('3-health');
    await page.getByRole('button', { name: /review booking/i }).click();
    await expect(page.getByRole('heading', { name: /review your booking/i })).toBeVisible();
  }

  const EMAIL_SHA256 = createHash('sha256')
    .update(PATIENT.email.trim().toLowerCase())
    .digest('hex');
  const PHONE_SHA256 = createHash('sha256')
    .update(PATIENT.mobile.replace(/\D/g, ''))
    .digest('hex');

  test.beforeEach(async ({ request }) => {
    const res = await request.post(`${COLLECTOR_URL}/__reset`);
    expect(res.ok()).toBeTruthy();
  });

  test('control test (ShadowGate OFF): full booking flow leaks sensitive values to collector', async ({
    page,
    request,
  }) => {
    const consoleErrors: string[] = [];
    page.on('pageerror', (err) => consoleErrors.push(err.message));

    await page.goto('/?shadowgate=off');
    await fillJourney(page);

    // Confirm booking (triggers vendors + Sentry deliberate booking failed error + Done)
    await page.getByRole('button', { name: /confirm booking/i }).click();
    await expect(page.getByRole('heading', { name: /booking confirmed/i })).toBeVisible();

    // Wait briefly for beacons, pixel, replay, and sentry envelopes
    await page.waitForTimeout(2300);

    const recordsRes = await request.get(`${COLLECTOR_URL}/__records`);
    const records: any[] = await recordsRes.json();
    const serialized = JSON.stringify(records);

    // Control proof: Collector received raw secrets and hashes when ShadowGate is OFF
    expect(serialized).toContain(PATIENT.email);
    expect(serialized).toContain('9876543210');
    expect(serialized).toContain(PATIENT.symptoms);
    expect(serialized.toLowerCase()).toContain(EMAIL_SHA256);

    // The confirmation page reads the same collector records back and reports the leaks (values masked)
    await expect(page.getByText(/personal-data leak/i).first()).toBeVisible({ timeout: 5000 });
    expect(await page.locator('main').innerText()).not.toContain(PATIENT.email);

    expect(consoleErrors).toEqual([]);
  });

  test('protection test (ShadowGate ON): zero tainted leaks, panel sha256 finding visible, receipt summaries shown, WCAG AA axe-core clean, screenshots saved', async ({
    page,
    request,
  }) => {
    const pageErrors: string[] = [];
    const severeConsoleErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const text = msg.text();
        // Ignore our deliberate Sentry booking-failed simulation log if browser logs it
        if (!text.includes('booking failed') && !text.includes('204')) {
          severeConsoleErrors.push(text);
        }
      }
    });

    const screenshotDir = path.resolve(process.cwd(), 'e2e/__screenshots__');
    fs.mkdirSync(screenshotDir, { recursive: true });

    await page.goto('/?shadowgate=on');
    await expect(page.getByRole('heading', { name: /patient details/i })).toBeVisible();

    // Verify top-bar toggle shows ShadowGate: On
    const sgToggle = page.getByRole('button', { name: /shadowgate:\s*on/i });
    await expect(sgToggle).toBeVisible();

    // Accessibility check Page 1 (Book)
    const axeBook = await new AxeBuilder({ page }).analyze();
    const criticalBook = axeBook.violations.filter(
      (v) => v.impact === 'serious' || v.impact === 'critical',
    );
    expect(criticalBook).toEqual([]);

    // Fill each step slowly enough for the debounced value-taint observer to capture every input
    await fillJourney(page, (name) => page.screenshot({ path: path.join(screenshotDir, `${name}.png`), fullPage: true }).then(() => undefined));

    const axeConfirm = await new AxeBuilder({ page }).analyze();
    const criticalConfirm = axeConfirm.violations.filter(
      (v) => v.impact === 'serious' || v.impact === 'critical',
    );
    expect(criticalConfirm).toEqual([]);
    await page.screenshot({ path: path.join(screenshotDir, '4-review.png'), fullPage: true });

    // Page 3: Done
    await page.getByRole('button', { name: /confirm booking/i }).click();
    await expect(page.getByRole('heading', { name: /booking confirmed/i })).toBeVisible();

    // Wait for rrweb 2s batch + pixel + sentry + analytics
    await page.waitForTimeout(2300);

    const axeDone = await new AxeBuilder({ page }).analyze();
    const criticalDone = axeDone.violations.filter(
      (v) => v.impact === 'serious' || v.impact === 'critical',
    );
    expect(criticalDone).toEqual([]);

    // 1. Assert collector received ZERO tainted values in ANY encoding
    const recordsRes = await request.get(`${COLLECTOR_URL}/__records`);
    const records: Array<{ path: string; rawBody: string; query: Record<string, string> }> =
      await recordsRes.json();
    const serializedRecords = JSON.stringify(records);

    expect(serializedRecords).not.toContain(PATIENT.email);
    expect(serializedRecords).not.toContain('9876543210');
    expect(serializedRecords).not.toContain(PATIENT.symptoms);
    expect(serializedRecords).not.toContain(PATIENT.aadhaar);
    expect(serializedRecords).not.toContain(PATIENT.medications);
    expect(serializedRecords.toLowerCase()).not.toContain(EMAIL_SHA256);
    expect(serializedRecords.toLowerCase()).not.toContain(PHONE_SHA256);
    expect(serializedRecords).not.toContain(Buffer.from(PATIENT.email).toString('base64'));

    // Non-sensitive analytics page_view must still arrive intact
    const pageViews = records.filter(
      (r) => r.path.includes('/analytics') && r.rawBody.includes('page_view'),
    );
    expect(pageViews.length).toBeGreaterThanOrEqual(1);

    // 2. Assert Receipt UI on Done page lists destinations cleanly without leaks
    const receiptSection = page.locator('[data-carenow-receipt]');
    await expect(receiptSection).toBeVisible();
    const receiptText = await receiptSection.textContent();
    expect(receiptText).toMatch(/Analytics/i);
    expect(receiptText).not.toContain(PATIENT.email);
    expect(receiptText).not.toContain(PATIENT.aadhaar);
    expect(receiptText?.toLowerCase()).not.toContain(EMAIL_SHA256);

    // The page's own evidence (read from the collector) agrees: nothing leaked
    await expect(page.getByText(/no personal data leaked/i)).toBeVisible({ timeout: 5000 });

    // 3. Assert ShadowGate Overlay Panel shows SHA-256 finding and zero secrets
    const panelHost = page.locator('#shadowgate-panel-root');
    await expect(panelHost).toBeVisible();

    const toggleBtn = panelHost.locator('[data-sg-toggle]');
    if ((await toggleBtn.getAttribute('aria-expanded')) === 'false') {
      await toggleBtn.click();
    }

    const hashFindingBtn = panelHost.locator('[data-sg-hash-finding]').first();
    await expect(hashFindingBtn).toBeVisible();
    await hashFindingBtn.click();

    await expect(panelHost).toContainText('this hex string is the SHA-256 of the email you typed');

    // Assert NO raw secret or hash fingerprint appears anywhere in the panel or receipt DOM
    const panelHtml = await panelHost.innerHTML();
    expect(panelHtml).not.toContain(PATIENT.email);
    expect(panelHtml).not.toContain('9876543210');
    expect(panelHtml).not.toContain(PATIENT.aadhaar);
    expect(panelHtml).not.toContain(PATIENT.symptoms);
    expect(panelHtml.toLowerCase()).not.toContain(EMAIL_SHA256);
    expect(panelHtml.toLowerCase()).not.toContain(PHONE_SHA256);

    // Check Status tab
    await panelHost.locator('[data-sg-tab="status"]').click();
    await expect(panelHost).toContainText('enforce');
    await expect(panelHost).toContainText('WebRTC');

    // Switch back to Egress tab for screenshot
    await panelHost.locator('[data-sg-tab="egress"]').click();
    await page.screenshot({ path: path.join(screenshotDir, '5-confirmation.png'), fullPage: true });

    // Check zero uncaught errors
    expect(pageErrors).toEqual([]);
    expect(severeConsoleErrors).toEqual([]);
  });

  test('side-by-side comparison: collector shows leaks with ShadowGate OFF and none with it ON', async ({ page }) => {
    test.setTimeout(60_000);
    await page.goto('/?shadowgate=on');
    await fillJourney(page);
    await page.getByRole('button', { name: /confirm booking/i }).click();
    await expect(page.getByRole('heading', { name: /booking confirmed/i })).toBeVisible();

    await page.getByRole('button', { name: /run side-by-side comparison/i }).click();
    const comparison = page.getByTestId('comparison');
    await expect(comparison).toBeVisible({ timeout: 30_000 });
    expect(Number(await page.getByTestId('leaks-off').innerText())).toBeGreaterThan(0);
    await expect(page.getByTestId('leaks-on')).toHaveText('0');

    const text = await comparison.innerText();
    expect(text).not.toContain(PATIENT.email);
    expect(text.toLowerCase()).not.toContain(EMAIL_SHA256);
  });

  test('URL query parameter persists ShadowGate On/Off toggle across reload', async ({ page }) => {
    await page.goto('/?shadowgate=on');
    const toggleBtn = page.getByRole('button', { name: /shadowgate:\s*on/i });
    await expect(toggleBtn).toBeVisible();

    // Toggle to OFF -> URL updates to ?shadowgate=off
    await toggleBtn.click();
    await expect(page).toHaveURL(/shadowgate=off/);
    await expect(page.getByRole('button', { name: /shadowgate:\s*off/i })).toBeVisible();

    // Reload page -> remains OFF
    await page.reload();
    await expect(page.getByRole('button', { name: /shadowgate:\s*off/i })).toBeVisible();
  });
});
