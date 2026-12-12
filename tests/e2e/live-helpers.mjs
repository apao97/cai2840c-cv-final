// Shared helpers for the Wave G Live specs (qa-test-engineer). Chromium fake camera/mic flags are in
// playwright.config.mjs (--use-fake-device-for-media-stream, --use-fake-ui-for-media-stream).
import { expect } from '@playwright/test';
import { openApp as open0, trackRenders } from './util.mjs';

/** Record every getUserMedia stream so tests can prove all tracks were stopped. */
export async function hookMedia(page) {
  await page.addInitScript(() => {
    window.__streams = [];
    const md = navigator.mediaDevices;
    if (!md || !md.getUserMedia) return;
    const orig = md.getUserMedia.bind(md);
    md.getUserMedia = async (c) => { const s = await orig(c); window.__streams.push(s); return s; };
  });
}
export const liveTracks = (page) => page.evaluate(() => window.__streams.flatMap((s) => s.getTracks()).filter((t) => t.readyState === 'live').map((t) => t.kind));

export async function openApp(page, path) {
  await hookMedia(page);
  const errors = await open0(page, path);
  await trackRenders(page);
  return errors;
}
/** Go Live from Start (or the Studio) and wait for the first filtered frame (shutter enabled). */
export async function goLive(page, from = '#go-live') {
  await page.locator(from).click();
  await expect(page.locator('#live')).toBeVisible();
  await expect(page.locator('#shutter')).toHaveAttribute('aria-disabled', 'false', { timeout: 20_000 });
}
export const stack = (page) => page.evaluate(() => globalThis.__sketchStudio.state.stack.map((l) => `${l.style}@${l.strength}`).join('|'));
export const pills = (page) => page.locator('#layer-tray .layer-pill .layer-pill__name').allTextContents();
/** Add a filter from the "Add Filter" sheet (mouse click: a real click adds; arrow keys only move). */
export async function addFilter(page, id, group) {
  await page.locator('#layer-add').click();
  await expect(page.locator('#add-dialog')).toBeVisible();
  await page.locator(`#add-group-${group}`).check();
  await page.locator(`#add-style-${id}`).click();
  await expect(page.locator('#add-dialog')).toBeHidden();
}
export const items = (page) => page.evaluate(() => globalThis.__sketchStudio.db.listSketches());
export const count = (page) => page.evaluate(() => globalThis.__sketchStudio.db.countSketches());
export const today = (page) => page.evaluate(() => new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }));
/** Switch to Video, record for `ms`, then press Stop. */
export async function record(page, ms) {
  if (!(await page.locator('#capture-video').isChecked())) await page.locator('#capture-video').check();
  await expect(page.locator('#shutter')).toHaveAttribute('aria-label', 'Start recording');
  await expect(page.locator('#shutter')).toHaveAttribute('aria-disabled', 'false', { timeout: 10_000 });
  await page.locator('#shutter').click();
  await expect(page.locator('#shutter')).toHaveAttribute('aria-label', 'Stop recording');
  await page.waitForTimeout(ms);
  await page.locator('#shutter').click();
}
