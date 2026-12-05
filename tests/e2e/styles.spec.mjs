import { test, expect } from '@playwright/test';
import { openApp, upload, canvasStats, waitForChange, setSlider } from './util.mjs';

test('pencil, ink and charcoal render; Detail and Contrast change the result', async ({ page }) => {
  await openApp(page);
  await upload(page);
  let s = await waitForChange(page, 0);
  for (const style of ['ink', 'charcoal', 'pencil']) {
    await page.locator(`#style-${style}`).check();
    s = await waitForChange(page, s.hash);
    expect(s.std, `${style} is not blank`).toBeGreaterThan(5);
    expect(s.mean, `${style} looks like paper (light)`).toBeGreaterThan(90);
    await setSlider(page, 'detail', 90);
    s = await waitForChange(page, s.hash);
    await setSlider(page, 'contrast', 85);
    s = await waitForChange(page, s.hash);
    await page.locator('#reset-sliders').click();
    s = await waitForChange(page, s.hash);
  }
  await page.locator('#style-ink').check();
  s = await waitForChange(page, s.hash);
  await page.locator('#ink-fill').check();
  await waitForChange(page, s.hash);
});

test('12-MP photo is downscaled to 2048 px and renders without crashing', async ({ page }) => {
  test.setTimeout(120_000);
  await openApp(page);
  await upload(page, 4000, 3000);
  await expect(page.locator('#stage-info')).toHaveText('2048 × 1536 (resized from 4000 × 3000)');
  const s = await waitForChange(page, 0);
  expect(Math.max(s.w, s.h)).toBeLessThanOrEqual(800);
  await page.locator('#save').click();
  await expect(page.locator('.toast').filter({ hasText: 'Saved to Gallery' })).toBeVisible({ timeout: 60_000 });
});

test('rapid slider drags keep the UI responsive and end on the latest value', async ({ page }) => {
  await openApp(page);
  await upload(page);
  await waitForChange(page, 0);
  for (let v = 0; v <= 100; v += 5) {
    await page.locator('#detail').evaluate((el, x) => { el.value = String(x); el.dispatchEvent(new Event('input', { bubbles: true })); }, v);
  }
  await expect(page.locator('#detail-out')).toHaveText('100');
  await expect(page.locator('#detail')).toHaveAttribute('aria-valuetext', 'Detail 100 of 100');
  await expect(page.locator('#updating-chip')).toBeHidden({ timeout: 20_000 });
});
