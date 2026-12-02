import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';

test.describe('CareNow 3-Page Demo Site, Panel, Receipt & Accessibility (Phase 6)', () => {
  const COLLECTOR_URL = 'http://127.0.0.1:4400';

  const PATIENT = {
    name: 'Ananya Rao',
    mobile: '+91 9876543210',
    email: 'ananya.rao.demo@example.com',
    dob: '15/08/1994',
    city: 'Bengaluru',
    symptoms: 'Persistent chest pain and shortness of breath',
    aadhaar: '234567890124',
  };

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
    await expect(page.getByRole('heading', { name: /book a consultation/i })).toBeVisible();

    // Fill Book consultation form
    await page.getByLabel(/full name/i).fill(PATIENT.name);
    await page.getByLabel(/mobile/i).fill(PATIENT.mobile);
    await page.getByLabel(/email/i).fill(PATIENT.email);
    await page.getByLabel(/date of birth/i).fill(PATIENT.dob);
    await page.getByLabel(/city/i).fill(PATIENT.city);
    await page.getByLabel(/symptoms/i).fill(PATIENT.symptoms);
    await page.getByLabel(/aadhaar/i).fill(PATIENT.aadhaar);

    // Proceed to Confirm
    await page.getByRole('button', { name: /continue to confirm/i }).click();
    await expect(page.getByRole('heading', { name: /confirm consultation/i })).toBeVisible();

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
    await expect(page.getByRole('heading', { name: /book a consultation/i })).toBeVisible();

    // Verify top-bar toggle shows ShadowGate: On
    const sgToggle = page.getByRole('button', { name: /shadowgate:\s*on/i });
    await expect(sgToggle).toBeVisible();

    // Accessibility check Page 1 (Book)
    const axeBook = await new AxeBuilder({ page }).analyze();
    const criticalBook = axeBook.violations.filter(
      (v) => v.impact === 'serious' || v.impact === 'critical',
    );
    expect(criticalBook).toEqual([]);

    // Fill form carefully so debounced 150ms value-taint observer captures every input
    await page.getByLabel(/full name/i).fill(PATIENT.name);
    await page.getByLabel(/mobile/i).fill(PATIENT.mobile);
    await page.getByLabel(/email/i).fill(PATIENT.email);
    await page.getByLabel(/date of birth/i).fill(PATIENT.dob);
    await page.getByLabel(/city/i).fill(PATIENT.city);
    await page.getByLabel(/symptoms/i).fill(PATIENT.symptoms);
    await page.getByLabel(/aadhaar/i).fill(PATIENT.aadhaar);
    await page.waitForTimeout(300);

    await page.screenshot({ path: path.join(screenshotDir, '1-book.png'), fullPage: true });

    // Page 2: Confirm
    await page.getByRole('button', { name: /continue to confirm/i }).click();
    await expect(page.getByRole('heading', { name: /confirm consultation/i })).toBeVisible();

    const axeConfirm = await new AxeBuilder({ page }).analyze();
    const criticalConfirm = axeConfirm.violations.filter(
      (v) => v.impact === 'serious' || v.impact === 'critical',
    );
    expect(criticalConfirm).toEqual([]);
    await page.screenshot({ path: path.join(screenshotDir, '2-confirm.png'), fullPage: true });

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
    await page.screenshot({ path: path.join(screenshotDir, '3-done.png'), fullPage: true });

    // Check zero uncaught errors
    expect(pageErrors).toEqual([]);
    expect(severeConsoleErrors).toEqual([]);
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
