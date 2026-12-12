import { test, expect } from '@playwright/test';
import { openApp, upload, waitForChange } from './util.mjs';

// Chromium only: CDP Storage.overrideQuotaForOrigin (what DevTools "Simulate custom storage quota" uses).
test('a tiny storage quota makes Save show a clear quota error', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'CDP is Chromium-only');
  await openApp(page);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Storage.overrideQuotaForOrigin', { origin: new URL(page.url()).origin, quotaSize: 4096 });
  await upload(page, 1600, 1200);
  await waitForChange(page, 0);
  await page.locator('#save').click();
  await expect(page.locator('.toast--error')).toContainText('Storage is full. Delete or export some items from your gallery.');
  await expect(page.locator('.toast--error button', { hasText: 'Open Repair' })).toBeVisible();
  await cdp.send('Storage.overrideQuotaForOrigin', { origin: new URL(page.url()).origin });
});
