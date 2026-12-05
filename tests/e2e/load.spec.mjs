import { test, expect } from '@playwright/test';
import { openApp } from './util.mjs';

test('OpenCV loads in the worker within 30 s and the start buttons enable', async ({ page }) => {
  const workerUrls = [];
  page.on('worker', (w) => workerUrls.push(w.url()));
  const errors = await openApp(page);
  expect(workerUrls.some((u) => u.includes('/src/sketch.worker.js'))).toBe(true);
  expect(await page.evaluate(() => typeof globalThis.cv)).toBe('undefined');   // no OpenCV on the main thread
  expect(errors).toEqual([]);
});

test('no request leaves the origin', async ({ page }) => {
  const foreign = [];
  page.on('request', (r) => { const u = new URL(r.url()); if (!['localhost', '127.0.0.1'].includes(u.hostname) && !u.protocol.startsWith('blob') && !u.protocol.startsWith('data')) foreign.push(r.url()); });
  await openApp(page);
  expect(foreign).toEqual([]);
});

test('blocked opencv.js shows the load-failure message (no endless spinner)', async ({ page }) => {
  test.setTimeout(60_000);
  await page.route('**/vendor/opencv-4.13.0/opencv.js', (r) => r.abort());
  await page.goto('/');
  await expect(page.locator('#engine-status')).toContainText("didn't load", { timeout: 40_000 });
  await expect(page.locator('#reload-page')).toBeVisible();
});
