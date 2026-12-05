import { test, expect } from '@playwright/test';
import { openApp, waitForChange } from './util.mjs';

// Chromium with a fake camera (see playwright.config.mjs launch args).
test('Take Photo → Capture → studio; tracks stop when the sheet closes', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'fake camera flags are Chromium-only');
  await openApp(page);
  await page.locator('#take-photo').click();
  await expect(page.locator('#camera-dialog')).toBeVisible();
  await expect(page.locator('#camera-capture')).toBeEnabled({ timeout: 15_000 });
  await page.locator('#camera-capture').click();
  await expect(page.locator('#camera-dialog')).toBeHidden();
  await expect(page.locator('#studio')).toBeVisible();
  await waitForChange(page, 0);
  const live = await page.evaluate(() => {
    const v = document.getElementById('camera-video');
    return v.srcObject ? v.srcObject.getTracks().filter((t) => t.readyState === 'live').length : 0;
  });
  expect(live).toBe(0);
});
