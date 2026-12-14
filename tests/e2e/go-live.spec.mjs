// Go Live (replaces the Wave D camera.spec: G-D1 retired the Take Photo sheet). Chromium fake camera.
import { test, expect } from '@playwright/test';
import { settle } from './util.mjs';
import { openApp, goLive, liveTracks, items, today } from './live-helpers.mjs';

test('Go Live → filtered preview → shutter → Studio with the photo; every camera track stopped', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'fake camera flags are Chromium-only');
  await openApp(page);
  await expect(page.locator('#take-photo')).toHaveCount(0);                 // retired (G-D1)
  await expect(page.locator('#go-live')).toHaveAccessibleName('Start Camera');   // Wave N
  await goLive(page);
  await expect(page.locator('#live-heading')).toBeFocused();
  await expect(page.locator('#announcer')).toHaveText('Camera on. Filters: Pencil.');
  const c = await page.evaluate(() => { const el = document.getElementById('live-canvas'); return { w: el.width, h: el.height, t: el.style.transform }; });
  expect(Math.max(c.w, c.h), 'live frames sized for the screen (Wave L), never above 1280 px').toBeLessThanOrEqual(1280);
  expect(Math.max(c.w, c.h)).toBeGreaterThan(100);
  expect(c.t, 'front camera preview mirrored by CSS only').toBe('scaleX(-1)');
  expect(await page.evaluate(() => document.querySelector('main').inert), '<main> is inert while Live is open').toBe(true);
  expect(await liveTracks(page)).toEqual(['video']);
  await page.locator('#shutter').click();
  await expect(page.locator('#live')).toBeHidden();
  await expect(page.locator('#studio')).toBeVisible();
  await settle(page);
  await expect(page.locator('#save')).toBeFocused();
  await expect(page.locator('#announcer')).toHaveText('Photo ready. Save it to your gallery.');
  expect(await page.evaluate(() => document.getElementById('live-video').srcObject)).toBeNull();
  expect(await liveTracks(page), 'no live camera track after the shutter').toEqual([]);
  // the saved original is the unmirrored full-resolution frame
  const photo = await page.evaluate(() => { const p = globalThis.__sketchStudio.state.photo; return { w: p.width, h: p.height }; });
  expect(photo.w).toBeGreaterThan(c.w);
  await page.locator('#save').click();
  await expect.poll(async () => (await items(page)).length).toBe(1);
  expect((await items(page))[0].title).toBe(`Pencil sketch, ${await today(page)}`);
});

test('Exit Live stops the camera, removes inert and returns focus to the Go Live that opened it', async ({ page }) => {
  await openApp(page);
  await goLive(page);
  await page.locator('#live-exit').click();
  await expect(page.locator('#live')).toBeHidden();
  await expect(page.locator('#go-live')).toBeFocused();
  await expect(page.locator('#announcer')).toHaveText('Camera off.');
  expect(await liveTracks(page)).toEqual([]);
  expect(await page.evaluate(() => document.querySelector('main').inert)).toBe(false);
});

test('Esc order: closes the Add sheet first, then exits Live', async ({ page }) => {
  await openApp(page);
  await goLive(page);
  await page.locator('#layer-add').click();
  await expect(page.locator('#add-dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#add-dialog')).toBeHidden();
  await expect(page.locator('#live')).toBeVisible();
  await expect(page.locator('#layer-add')).toBeFocused();
  expect(await liveTracks(page)).toEqual(['video']);
  await page.keyboard.press('Escape');
  await expect(page.locator('#live')).toBeHidden();
  await expect(page.locator('#go-live')).toBeFocused();
  expect(await liveTracks(page)).toEqual([]);
});

test('Go Live from the Studio keeps the photo; Exit returns focus to the Studio Go Live', async ({ page }) => {
  await openApp(page);
  const { upload } = await import('./util.mjs');
  await upload(page);
  await settle(page);
  await goLive(page, '#studio-go-live');
  await page.locator('#live-exit').click();
  await expect(page.locator('#studio-go-live')).toBeFocused();
  await expect(page.locator('#studio')).toBeVisible();
});
