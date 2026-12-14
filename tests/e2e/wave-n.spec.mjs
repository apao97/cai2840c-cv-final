// Wave N e2e: the real start (no ?classic): Start Camera, No filter, Photo Booth-style simple Live,
// the Effects grid (tabs, tiles, layering filters, cute stickers, hand powers, extras, Clear All),
// Controls, fresh start after a reload, cute stickers on a real face photo, and axe.
import { test, expect } from '@playwright/test';
import { readFileSync, existsSync } from 'node:fs';
import { openApp, goLive, hookMedia } from './live-helpers.mjs';
import { settle, canvasStats } from './util.mjs';

const REAL = '/?debug=1';                                        // the real start (Wave N)
const HAS_MESH = existsSync(new URL('../../vendor/mediapipe-face-mesh-0.4.1633559619/face_mesh.js', import.meta.url));
const HAS_HANDS = existsSync(new URL('../../vendor/mediapipe-hands-0.4.1675469240/hands.js', import.meta.url));
const FACE = new URL('../fixtures/face-astronaut.jpg', import.meta.url);
const st = (page, f) => page.evaluate(f);
const stack = (page) => st(page, () => globalThis.__sketchStudio.state.stack.map((l) => l.style).join('|'));

test.beforeEach(({ browserName }) => test.skip(browserName !== 'chromium', 'fake camera flags are Chromium-only'));

test('real start: one big Start Camera button; Live opens simple, with No filter', async ({ page }) => {
  const errors = await openApp(page, REAL);
  await expect(page.locator('#go-live')).toHaveAccessibleName('Start Camera');
  await expect(page.locator('#go-live')).toHaveClass(/btn--primary/);
  await expect(page.locator('#choose-photo')).toHaveAccessibleName('Choose a Photo');
  expect(await stack(page)).toBe('none');
  await goLive(page);
  await expect(page.locator('#live')).toHaveClass(/is-simple/);
  await expect(page.locator('#announcer')).toHaveText('Camera on. Filters: No filter.');
  await expect(page.locator('#live-effects')).toBeVisible();
  await expect(page.locator('#live-more')).toBeVisible();
  for (const id of ['#live-sheet', '#live-compare', '#layer-bar', '#live-lab']) await expect(page.locator(id)).toBeHidden();
  expect(errors).toEqual([]);
});

test('Effects grid: tabs, tap to add / remove filters (layers), Normal, stickers and powers toggle, count, Clear All', async ({ page }) => {
  await openApp(page, REAL);
  await goLive(page);
  await page.locator('#live-effects').click();
  await expect(page.locator('#effects-dialog')).toBeVisible();
  await expect(page.locator('#effects-tabs [role="tab"]')).toHaveCount(6);
  await expect(page.locator('#effects-tab-cute')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#effects-grid .fx-tile')).toHaveCount(14);
  // filters: Y2K & Retro
  await page.locator('#effects-tab-looks').click();
  await page.locator('#fx-style-vhs').click();
  expect(await stack(page)).toBe('vhs');
  await page.locator('#fx-style-glitch').click();
  expect(await stack(page)).toBe('vhs|glitch');
  await expect(page.locator('#fx-style-vhs')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#fx-style-vhs').click();
  expect(await stack(page)).toBe('glitch');
  await page.locator('#fx-style-none').click();
  expect(await stack(page)).toBe('none');
  await page.locator('#fx-style-sepia').click();
  // stickers and powers: several at once
  await page.locator('#effects-tab-cute').click();
  await page.locator('#fx-mesh-bunny').click();
  await page.locator('#fx-mesh-blush').click();
  await expect(page.locator('#fx-mesh-bunny')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#effects-tab-powers').click();
  await expect(page.locator('#effects-grid .fx-tile')).toHaveCount(12);
  await page.locator('#fx-hand-orbs').click();
  await page.locator('#fx-hand-draw').click();
  const lab = await st(page, () => { const l = globalThis.__sketchStudio.state.lab; return { m: l.mesh, h: l.hands }; });
  expect(lab.m).toMatchObject({ on: true, kinds: ['bunny', 'blush'] });
  expect(lab.h).toMatchObject({ on: true, kinds: ['orbs', 'draw'] });
  await page.locator('#effects-tab-extras').click();
  await page.locator('#fx-extra-grain').click();
  await page.locator('#effects-done').click();
  await expect(page.locator('#effects-dialog')).toBeHidden();
  await expect(page.locator('#live-effects')).toBeFocused();
  await expect(page.locator('#live-effects-count')).toHaveText('6');     // sepia, 2 stickers, 2 powers, grain
  await expect(page.locator('#live-effects')).toHaveAccessibleName('Effects, 6 on');
  await page.locator('#live-effects').click();
  await page.locator('#effects-clear').click();
  expect(await stack(page)).toBe('none');
  expect(await st(page, () => { const l = globalThis.__sketchStudio.state.lab; return [l.mesh.on, l.hands.on, l.grain.living]; })).toEqual([false, false, false]);
  await page.keyboard.press('Escape');                                 // closes the grid, not Live
  await expect(page.locator('#effects-dialog')).toBeHidden();
  await expect(page.locator('#live')).toBeVisible();
});

test('filter tiles show previews through the real filters; Controls shows everything and is remembered', async ({ page }) => {
  await openApp(page, REAL);
  await goLive(page);
  await page.locator('#live-effects').click();
  await page.locator('#effects-tab-sketch').click();
  await expect.poll(() => st(page, () => globalThis.__sketchStudio.state && document.querySelectorAll('#effects-grid canvas').length), { timeout: 5000 }).toBe(8);
  await page.locator('#effects-done').click();
  await page.locator('#live-more').click();
  await expect(page.locator('#live')).not.toHaveClass(/is-simple/);
  await expect(page.locator('#live-more')).toHaveAccessibleName('Simple view');
  await expect(page.locator('#live-effects')).toBeHidden();
  await expect(page.locator('#style-picker')).toBeVisible();
  await page.locator('#live-exit').click();
  await page.reload();
  await expect(page.locator('#engine-status')).toHaveText('Ready. Choose a photo or go live.', { timeout: 30_000 });
  await goLive(page);
  await expect(page.locator('#live')).not.toHaveClass(/is-simple/);      // remembered
  await page.locator('#live-more').click();
  await expect(page.locator('#live')).toHaveClass(/is-simple/);
});

test('every visit starts fresh: filters and effects from last time are off after a reload', async ({ page }) => {
  await openApp(page, REAL);
  await goLive(page);
  await page.locator('#live-effects').click();
  await page.locator('#effects-tab-looks').click();
  await page.locator('#fx-style-vhs').click();
  await page.locator('#effects-tab-cute').click();
  await page.locator('#fx-mesh-hearts').click();
  await page.locator('#effects-done').click();
  await page.waitForTimeout(700);                                        // settings are written after 400 ms
  await page.locator('#live-exit').click();
  await page.reload();
  await expect(page.locator('#engine-status')).toHaveText('Ready. Choose a photo or go live.', { timeout: 30_000 });
  expect(await stack(page)).toBe('none');
  expect(await st(page, () => globalThis.__sketchStudio.state.lab.mesh.on)).toBe(false);
});

test('cute stickers on a real face photo: each sticker changes the picture; several at once', async ({ page }) => {
  test.skip(!HAS_MESH, 'run sh scripts/fetch-mediapipe.sh first');
  test.setTimeout(150_000);
  await openApp(page, REAL);
  await page.locator('#file-input').setInputFiles({ name: 'astronaut.jpg', mimeType: 'image/jpeg', buffer: readFileSync(FACE) });
  await expect(page.locator('#studio')).toBeVisible();
  await settle(page);
  const plain = await canvasStats(page);
  await page.evaluate(() => { const l = globalThis.__sketchStudio.state.lab; l.mesh.kinds = ['bunny', 'blush', 'crown']; l.mesh.on = true; globalThis.__sketchStudio.renderPreview(); });
  await expect.poll(() => st(page, () => (globalThis.__sketchStudio.state.photo.meshFaces || []).length), { timeout: 90_000 }).toBe(1);
  await expect.poll(async () => (await canvasStats(page)).hash, { timeout: 20_000 }).not.toBe(plain.hash);
  await page.locator('#preview-canvas').screenshot({ path: 'test-results/wave-n-stickers.png' });
});

test('hand tracking loads from this site and runs on camera frames (no hands in the fake camera → no powers drawn)', async ({ page }) => {
  test.skip(!HAS_HANDS, 'run sh scripts/fetch-mediapipe.sh first');
  test.setTimeout(150_000);
  await openApp(page, REAL);
  await goLive(page);
  const ext = [];
  page.on('request', (r) => { if (!r.url().startsWith('http://localhost')) ext.push(r.url()); });
  await page.locator('#live-effects').click();
  await page.locator('#effects-tab-powers').click();
  await expect.poll(() => st(page, () => globalThis.__sketchStudio.handT.state), { timeout: 120_000 }).toBe('ready');
  await page.locator('#fx-hand-lightning').click();
  await page.locator('#effects-done').click();
  await page.waitForTimeout(1500);
  expect(await st(page, () => globalThis.__sketchStudio.state.live.hands.length)).toBe(0);
  await expect(page.locator('#live-message')).toBeHidden();
  expect(ext, 'no third-party requests').toEqual([]);
});

test.describe('axe', () => {
  test.use({ reducedMotion: 'reduce', bypassCSP: true });
  test('start screen, simple Live and the Effects grid: 0 serious/critical', async ({ page }) => {
    await openApp(page, REAL);
    await page.addScriptTag({ path: new URL('../node_modules/axe-core/axe.min.js', import.meta.url).pathname });
    const run = (sel) => page.evaluate(async (s) => {
      const r = await globalThis.axe.run(document.querySelector(s), { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } });
      return r.violations.filter((v) => ['serious', 'critical'].includes(v.impact)).map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target.join(' ')).slice(0, 4) }));
    }, sel);
    const found = await run('#start');
    await goLive(page);
    await page.waitForTimeout(300);
    found.push(...await run('#live'));
    await page.locator('#live-effects').click();
    await page.locator('#effects-tab-looks').click();
    await page.waitForTimeout(300);
    found.push(...await run('#effects-dialog'));
    console.log('axe N:', JSON.stringify(found));
    expect(found).toEqual([]);
  });
});
