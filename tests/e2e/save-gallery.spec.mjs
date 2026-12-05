import { test, expect } from '@playwright/test';
import { openApp, upload, waitForChange } from './util.mjs';

test('save → reload → the sketch is still in the gallery with original + sketch + thumb Blobs', async ({ page }) => {
  await openApp(page);
  await upload(page);
  await waitForChange(page, 0);
  await page.locator('#style-charcoal').check();
  await page.locator('#save').click();
  await expect(page.locator('.toast').filter({ hasText: 'Saved to Gallery' })).toBeVisible();
  await page.reload();
  await openApp(page);
  await page.locator('#nav-gallery').click();
  const cards = page.locator('#gallery-grid .card');
  await expect(cards).toHaveCount(1);
  await expect(cards.first()).toHaveAccessibleName(/^Charcoal sketch, saved /);
  const kinds = await page.evaluate(async () => {
    const { db } = globalThis.__sketchStudio;
    const [item] = await db.listSketches();
    const out = {};
    for (const k of ['original', 'sketch', 'thumb']) { const b = await db.getImage(item.id, k); out[k] = b && b.type; }
    return { out, style: item.style, params: item.params };
  });
  expect(kinds.out).toEqual({ original: 'image/jpeg', sketch: 'image/png', thumb: 'image/jpeg' });
  expect(kinds.style).toBe('charcoal');
  expect(kinds.params).toEqual({ detail: 50, contrast: 50 });
});

test('detail sheet: rename, delete with Undo, delete for real', async ({ page }) => {
  await openApp(page);
  await upload(page);
  await waitForChange(page, 0);
  await page.locator('#save').click();
  await expect(page.locator('.toast').filter({ hasText: 'Saved to Gallery' })).toBeVisible();
  await page.locator('#nav-gallery').click();
  await page.locator('#gallery-grid .card').first().click();
  await expect(page.locator('#detail-dialog')).toBeVisible();
  await page.locator('#detail-rename').click();
  await page.locator('#rename-input').fill('Test name');
  await page.keyboard.press('Enter');
  await expect(page.locator('#detail-title')).toHaveText('Test name');
  await page.locator('#detail-delete').click();
  await expect(page.locator('#gallery-grid li:not([hidden])')).toHaveCount(0);
  await page.locator('.toast button', { hasText: 'Undo' }).click();
  await expect(page.locator('#gallery-grid li:not([hidden])')).toHaveCount(1);
  await page.locator('#gallery-grid .card').first().click();
  await page.locator('#detail-delete').click();
  await expect.poll(() => page.evaluate(() => globalThis.__sketchStudio.db.countSketches()), { timeout: 10_000 }).toBe(0);
});
