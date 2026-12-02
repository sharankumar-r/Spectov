import { defineConfig, devices } from '@playwright/test';
import { existsSync } from 'node:fs';

// Use the shared D: browser cache only where it exists; otherwise Playwright's default location.
if (!process.env.PLAYWRIGHT_BROWSERS_PATH && existsSync('D:\\ms-playwright')) {
  process.env.PLAYWRIGHT_BROWSERS_PATH = 'D:\\ms-playwright';
}

export default defineConfig({
  testDir: './e2e',
  workers: 1,
  timeout: 30000,
  expect: {
    timeout: 5000,
  },
  globalSetup: './e2e/globalSetup.ts',
  globalTeardown: './e2e/globalTeardown.ts',
  use: {
    baseURL: 'http://127.0.0.1:3000',
    headless: true,
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
    ...(process.env.SG_FIREFOX === '1'
      ? [
          {
            name: 'firefox',
            use: { ...devices['Desktop Firefox'] },
          },
        ]
      : []),
  ],
});
