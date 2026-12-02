import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const CONSOLE = 'http://127.0.0.1:3001';
const ROUTES: Array<[path: string, heading: RegExp]> = [
  ['overview', /command centre/i],
  ['egress', /live egress/i],
  ['taint', /taint explorer/i],
  ['destinations', /destinations/i],
  ['ledger', /privacy ledger/i],
  ['policies', /policy centre/i],
  ['detection', /detection/i],
  ['configuration', /configuration/i],
  ['bench', /shadowbench/i],
  ['scenarios', /test scenarios/i],
  ['reports', /reports/i],
  ['sdk', /sdk integration/i],
  ['docs', /documentation/i],
  ['settings', /settings/i],
];

test.describe('ShadowGate console', () => {
  for (const [route, heading] of ROUTES) {
    test(`#/${route} renders without errors`, async ({ page }) => {
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await page.goto(`${CONSOLE}/#/${route}`);
      await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
      await expect(page.locator('nav.nav')).toBeVisible();
      const axe = await new AxeBuilder({ page }).analyze();
      const serious = axe.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious');
      expect(serious.map((v) => `${v.id}: ${v.nodes.map((n) => `${n.target.join(' ')} (${(n.failureSummary ?? '').split('\n').pop()})`).join(' | ')}`)).toEqual([]);
      expect(errors).toEqual([]);
    });
  }

  test('unknown route shows a not-found state', async ({ page }) => {
    await page.goto(`${CONSOLE}/#/nope`);
    await expect(page.getByText(/not found/i).first()).toBeVisible();
  });

  test('events from a protected CareNow page reach the console ledger', async ({ page, context, request }) => {
    await request.post('http://127.0.0.1:4400/__ledger/reset');
    const carenow = await context.newPage();
    await carenow.goto('/?shadowgate=on');
    await expect(carenow.getByRole('heading', { name: /patient details/i })).toBeVisible();

    await page.goto(`${CONSOLE}/#/ledger`);
    // The page_view beacon from CareNow is forwarded by the console link (metadata only)
    await expect(page.getByRole('table').first()).toContainText(/analytics|127\.0\.0\.1:4400/i, { timeout: 10_000 });
  });
});
