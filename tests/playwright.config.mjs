// Playwright config (qa-test-engineer). Run from tests/: npx playwright test --config playwright.config.mjs
// Needs vendor/opencv-4.13.0/opencv.js (run `sh scripts/fetch-opencv.sh` from the repo root first).
import { defineConfig, devices } from '@playwright/test';

// OPENCV_STUB=1 → wiring tests against tests/fixtures/opencv-stub.js (no real OpenCV).
// PW_CHANNEL=chrome → use the system Google Chrome instead of a downloaded Chromium.
const STUB = process.env.OPENCV_STUB === '1';
const CHANNEL = process.env.PW_CHANNEL || undefined;

export default defineConfig({
  testDir: './e2e',
  timeout: 90_000,
  expect: { timeout: 30_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]],
  outputDir: 'test-results',
  globalSetup: STUB ? undefined : './e2e/global-setup.mjs',
  use: { baseURL: 'http://localhost:8080', trace: 'retain-on-failure' },
  webServer: { command: 'node serve.mjs 8080', url: 'http://localhost:8080/', reuseExistingServer: false, env: { OPENCV_STUB: STUB ? '1' : '0' } },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        channel: CHANNEL,
        permissions: ['camera'],
        launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] },
      },
    },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] }, testIgnore: [/quota/, /camera/, /leak/] },
    { name: 'webkit', use: { ...devices['Desktop Safari'] }, testIgnore: [/quota/, /camera/, /leak/] },
  ],
});
