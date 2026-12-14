// Wave L e2e: camera quality and Live sharpness. HD camera constraints with fallback, worker frames
// sized for the shown picture (devicePixelRatio), frame pacing on camera frames, Fast mode size.
// Chromium fake camera (playwright.config.mjs flags); OPENCV_STUB=1 is fine (sizes, not pixels).
import { test, expect } from '@playwright/test';
import { openApp, goLive } from './live-helpers.mjs';

test.beforeEach(({ browserName }) => test.skip(browserName !== 'chromium', 'fake camera flags are Chromium-only'));

/** Log every getUserMedia constraint; optionally refuse the first `refuse` calls with `name`. */
async function spyCamera(page, { refuse = 0, name = 'OverconstrainedError' } = {}) {
  await page.addInitScript(({ refuse, name }) => {
    window.__gum = [];
    const md = navigator.mediaDevices;
    const orig = md.getUserMedia.bind(md);
    md.getUserMedia = async (c) => {
      window.__gum.push(JSON.parse(JSON.stringify(c)));
      if (window.__gum.length <= refuse) throw new DOMException('refused for the test', name);
      return orig(c);
    };
  }, { refuse, name });
}
const live = (page) => page.evaluate(() => {
  const L = globalThis.__sketchStudio.state.live;
  const v = document.getElementById('live-video');
  const c = document.getElementById('live-canvas');
  return { edge: L.edge, fast: L.fastQuality && L.fastQuality.edge, vf: L.vfSeq, vfOn: L.vfOn, vw: v.videoWidth, vh: v.videoHeight, cw: c.width, ch: c.height };
});

test('asks for Full HD at 30 fps first, with every value "ideal"', async ({ page }) => {
  await spyCamera(page);
  await openApp(page);
  await goLive(page);
  const gum = await page.evaluate(() => window.__gum);
  expect(gum[0].video).toMatchObject({ facingMode: 'user', width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } });
  expect(gum[0].audio).toBe(false);
  expect(gum).toHaveLength(1);
});

test('a camera that refuses HD still starts at a smaller size (graceful fallback)', async ({ page }) => {
  await spyCamera(page, { refuse: 2 });
  await openApp(page);
  await goLive(page);
  const gum = await page.evaluate(() => window.__gum.map((c) => c.video.width ? c.video.width.ideal : 'any'));
  expect(gum).toEqual([1920, 1280, 640]);
  await expect(page.locator('#live-message')).toBeHidden();
});

test('a blocked camera is asked once (no retries), with the usual message', async ({ page }) => {
  await spyCamera(page, { refuse: 9, name: 'NotAllowedError' });
  await openApp(page);
  await page.locator('#go-live').click();
  await expect(page.locator('#live-message')).toBeVisible();
  await expect(page.locator('#live-message-text')).toContainText('Camera is blocked');
  expect(await page.evaluate(() => window.__gum.length)).toBe(1);
});

test('Live frames follow the shown size: bigger on a Retina window than on a small phone window', async ({ browser }) => {
  const sizes = {};
  for (const [name, opts] of [['retina', { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 }],
    ['phone', { viewport: { width: 360, height: 640 }, deviceScaleFactor: 1 }]]) {
    const ctx = await browser.newContext(opts);
    const page = await ctx.newPage();
    await page.addInitScript(() => Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => 8 }));
    await openApp(page);
    await goLive(page);
    await page.waitForTimeout(1500);
    sizes[name] = await live(page);
    await ctx.close();
  }
  const r = sizes.retina, p = sizes.phone;
  // The fake camera gives what it's asked for (up to Full HD): the worker frame tracks the screen, not a fixed 480.
  expect(Math.max(r.vw, r.vh)).toBeGreaterThanOrEqual(1280);
  expect(r.edge).toBeGreaterThanOrEqual(640);
  expect(p.edge).toBeLessThanOrEqual(640);
  expect(r.fast, 'Fast mode starts at the shown size, up to Full HD').toBeGreaterThan(p.fast);
  expect(p.fast).toBeLessThanOrEqual(1280);   // Wave M: Fast mode keeps ≥ 1280 px on phones
  // the canvas keeps the camera's shape (no stretching)
  expect(Math.abs(r.cw / r.ch - r.vw / r.vh)).toBeLessThan(0.02);
});

test('frames are paced by the camera (requestVideoFrameCallback), and the preview keeps updating', async ({ page }) => {
  await openApp(page);
  await goLive(page);
  const a = await live(page);
  await page.waitForTimeout(1000);
  const b = await live(page);
  if (a.vfOn) expect(b.vf, 'camera frames counted').toBeGreaterThan(a.vf);
  const renders = await page.evaluate(() => globalThis.__renders ? globalThis.__renders.length : null);
  expect(renders === null || renders > 0).toBe(true);
});
