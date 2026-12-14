// Wave I "Fast mode" e2e: WebGL 2 filters in Live (VHS glitch, Sketch, Pointillist), the Fast shutter
// (saved straight to the gallery, Undo), Fast videos, the PNG face mask (file checks, default mask),
// settings that survive a reload, engine.detectFaces, and axe. OPENCV_STUB=1: the stub has no
// FaceDetectorYN, so the face finder's load is stubbed in the page where a test needs the mask on.
import { test, expect } from '@playwright/test';
import { makePng } from '../helpers/png.mjs';
import { upload, settle } from './util.mjs';
import { openApp, goLive, items, record } from './live-helpers.mjs';

const ann = (page) => page.locator('#announcer');
const fast = (page) => page.evaluate(() => JSON.parse(JSON.stringify(globalThis.__sketchStudio.state.fast)));
async function openLab(page, { live = false } = {}) {
  const section = page.locator('#lab-section');
  if (await section.isVisible()) {
    const t = page.locator('#lab-section-toggle');
    if ((await t.getAttribute('aria-expanded')) !== 'true') await t.click();
    await expect(page.locator('#lab-section-body')).toBeVisible();
    return 'section';
  }
  await page.locator(live ? '#live-lab' : '#studio-lab').click();
  await expect(page.locator('#lab-sheet')).toBeVisible();
  return 'sheet';
}
/** Hash of the Live canvas pixels (changes every frame with the VHS noise). */
const liveHash = (page) => page.evaluate(() => {
  const c = document.getElementById('live-canvas');
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  let h = 2166136261;
  for (let i = 0; i < d.length; i += 97) h = Math.imul(h ^ d[i], 16777619);
  return `${c.width}x${c.height}:${h >>> 0}`;
});

test('Fast mode row: first Lab group; "Works in Live." outside Live; kinds change the slider labels', async ({ page }) => {
  await openApp(page);
  await upload(page);
  await settle(page);
  await openLab(page);
  await expect(page.locator('.lab__group').first()).toHaveAttribute('aria-labelledby', 'lab-fast-heading');
  const sw = page.locator('#lab-fast');
  await expect(sw).toHaveAccessibleName('Fast GPU filters');
  await expect(sw).toBeEnabled();                                   // headless Chrome has WebGL 2
  await expect(page.locator('#lab-fast-note')).toHaveText('Works in Live.');
  await sw.check();
  await expect(ann(page)).toHaveText('Fast GPU filters on.');
  await expect(page.locator('#lab-fast-controls')).toBeVisible();
  await expect(page.locator('label[for="fast-a"]')).toHaveText('Glitch');
  await page.locator('#fast-kind-sketch').check();
  await expect(page.locator('label[for="fast-a"]')).toHaveText('Detail');
  await expect(page.locator('label[for="fast-b"]')).toHaveText('Darkness');
  await page.locator('#fast-kind-dots').check();
  await expect(page.locator('label[for="fast-a"]')).toHaveText('Dot detail');
  expect((await fast(page)).kind).toBe('dots');
  // the Studio preview is untouched by Fast mode
  expect(await page.evaluate(() => globalThis.__sketchStudio.state.stack.map((l) => l.style))).toEqual(['pencil']);
});

test('Live + Fast: GPU frames keep coming, Compare is hidden; shutter saves a Fast photo in place, Undo removes it', async ({ page }) => {
  const errors = await openApp(page);
  await goLive(page);
  await openLab(page, { live: true });
  await page.locator('#lab-fast').check();
  await expect(page.locator('#live')).toHaveClass(/is-fast/);
  await expect(page.locator('#live-compare')).toBeHidden();
  // frames keep changing (animated tape noise) at the camera's size
  const h1 = await liveHash(page);
  await expect.poll(() => liveHash(page), { timeout: 5000 }).not.toBe(h1);
  // Wave L: the GPU size follows the shown size and GPU speed (L.fastQuality), not the ~480 px worker frames
  await expect.poll(async () => {
    const vsize = await page.evaluate(() => {
      const v = document.getElementById('live-video');
      const edge = globalThis.__sketchStudio.state.live.fastQuality.edge;
      const s = Math.min(1, edge / Math.max(v.videoWidth, v.videoHeight));
      return `${Math.round(v.videoWidth * s)}x${Math.round(v.videoHeight * s)}`;
    });
    return (await liveHash(page)).startsWith(vsize + ':');
  }, { timeout: 5000 }).toBe(true);
  expect(await page.evaluate(() => globalThis.__sketchStudio.state.live.fastQuality.edge)).toBeGreaterThanOrEqual(720);
  // no worker renders in Fast mode
  await page.evaluate(() => {
    const e = globalThis.__sketchStudio.engine; globalThis.__workerRenders = 0;
    for (const n of ['render', 'renderStack', 'renderScene']) { const f = e[n].bind(e); e[n] = (...a) => { globalThis.__workerRenders++; return f(...a); }; }
  });
  await page.waitForTimeout(800);
  expect(await page.evaluate(() => globalThis.__workerRenders)).toBe(0);

  await page.locator('#capture-photo').check();
  await page.locator('#shutter').click();
  await expect.poll(async () => (await items(page)).length).toBe(1);
  const [item] = await items(page);
  expect(item.style).toBe('fast-vhs');
  expect(item.title).toMatch(/^VHS glitch \(Fast\) photo, /);
  expect(`${item.width}x${item.height}`).toBe(await page.evaluate(() => { const v = document.getElementById('live-video'); const s = Math.min(1, 2048 / Math.max(v.videoWidth, v.videoHeight)); return `${Math.round(v.videoWidth * s)}x${Math.round(v.videoHeight * s)}`; }));
  await expect(page.locator('#live')).toBeVisible();               // still in Live
  await page.locator('#toasts .toast', { hasText: 'Saved to Gallery' }).getByRole('button', { name: 'Undo' }).click();
  await expect.poll(async () => (await items(page)).length).toBe(0);
  // Fast off: back to the worker path, Compare comes back
  await page.locator('#lab-fast').uncheck();
  await expect(page.locator('#live-compare')).toBeVisible();
  await expect(page.locator('#live')).not.toHaveClass(/is-fast/);
  expect(errors.filter((e) => !/favicon/.test(e))).toEqual([]);
});

test('Fast video: recording the GPU canvas saves as "{filter} (Fast) video" with the Fast layer', async ({ page }) => {
  test.setTimeout(90_000);
  await openApp(page);
  await goLive(page);
  await openLab(page, { live: true });
  await page.locator('#lab-fast').check();
  await page.locator('#fast-kind-sketch').check();
  await record(page, 2000);
  await expect(page.locator('#review-dialog')).toBeVisible({ timeout: 15_000 });
  await page.locator('#review-save').click();
  await expect.poll(async () => (await items(page)).length).toBe(1);
  const [item] = await items(page);
  expect(item.mediaType).toBe('video');
  expect(item.title).toMatch(/^Sketch \(Fast\) video, /);
  expect(item.layers).toEqual([{ style: 'fast-sketch', params: { detail: 50, contrast: 50 }, strength: 100 }]);
});

test('Face mask: download state, PNG checks, your PNG and back to Heart Shades; detectFaces is null without the finder', async ({ page }) => {
  await openApp(page);
  expect(await page.evaluate(async () => {
    const c = document.createElement('canvas'); c.width = 64; c.height = 48;
    return globalThis.__sketchStudio.engine.detectFaces(c.getContext('2d').getImageData(0, 0, 64, 48));
  })).toBeNull();
  // the stub can't load YuNet: pretend the finder loaded so the mask controls show
  await page.evaluate(() => { globalThis.__sketchStudio.engine.loadModel = async () => ({ ok: true }); });
  await upload(page);
  await settle(page);
  await openLab(page);
  await page.locator('#lab-fast').check();
  const msw = page.locator('#lab-fast-mask');
  await expect(msw).toHaveAccessibleName('Face mask');
  await expect(page.locator('#lab-fast-mask-desc')).toContainText('0.2 MB download');
  await msw.check();
  await expect(page.locator('#lab-fast-mask-controls')).toBeVisible();
  await expect(page.locator('#fast-mask-current')).toHaveText('Mask: Heart Shades');
  const file = page.locator('#fast-mask-file');
  await file.setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hi') });
  await expect(page.locator('#lab-fast-mask-error')).toHaveText("That file isn't a PNG. Choose a .png image.");
  await file.setInputFiles({ name: 'huge.png', mimeType: 'image/png', buffer: Buffer.alloc(2 * 1024 * 1024 + 1) });
  await expect(page.locator('#lab-fast-mask-error')).toHaveText('That PNG is bigger than 2 MB. Choose a smaller one.');
  await file.setInputFiles({ name: 'broken.png', mimeType: 'image/png', buffer: Buffer.from('not a png') });
  await expect(page.locator('#lab-fast-mask-error')).toHaveText("That PNG couldn't be opened. Try another file.");
  await file.setInputFiles({ name: 'my-mask.png', mimeType: 'image/png', buffer: makePng(256, 160) });
  await expect(page.locator('#fast-mask-current')).toHaveText('Mask: my-mask.png');
  await expect(ann(page)).toHaveText('Mask set to my-mask.png.');
  await expect(page.locator('#fast-mask-choose')).toBeFocused();
  expect(await page.evaluate(async () => (await globalThis.__sketchStudio.db.getSettings()).fastMaskPng instanceof Blob)).toBe(true);
  await page.locator('#fast-mask-default').click();
  await expect(page.locator('#fast-mask-current')).toHaveText('Mask: Heart Shades');
  await expect(page.locator('#fast-mask-default')).toBeHidden();
  // the default mask is served from the site itself
  const res = await page.request.get('/assets/masks/heart-shades.png');
  expect(res.status()).toBe(200);
  expect(res.headers()['content-type']).toContain('image/png');
});

test('a finder that fails to load switches the mask off with a message', async ({ page }) => {
  await openApp(page);
  await page.route('**/vendor/models/**', (r) => r.abort('internetdisconnected'));
  await upload(page);
  await settle(page);
  await openLab(page);
  await page.locator('#lab-fast').check();
  await page.locator('#lab-fast-mask').click();          // click, not check(): the failed download may switch it back off at once
  await expect(page.locator('#lab-fast-mask-error')).toHaveText(/Couldn't download the face finder|couldn't start on this device/, { timeout: 15_000 });
  await expect(page.locator('#lab-fast-mask')).not.toBeChecked();
});

test('Fast settings survive a reload', async ({ page }) => {
  await openApp(page);
  await upload(page);
  await settle(page);
  await openLab(page);
  await page.locator('#lab-fast').check();
  await page.locator('#fast-kind-dots').check();
  await page.locator('#fast-strength').fill('70');
  await page.waitForTimeout(700);                                   // settings are written after 400 ms
  await openApp(page);
  expect(await fast(page)).toMatchObject({ on: true, kind: 'dots', strength: 70 });
});

test.describe('axe', () => {
  test.use({ bypassCSP: true });
  test('Fast mode rows open in Live: 0 serious/critical', async ({ page }) => {
    await openApp(page);
    await page.evaluate(() => { globalThis.__sketchStudio.engine.loadModel = async () => ({ ok: true }); });
    await goLive(page);
    await page.addScriptTag({ path: new URL('../node_modules/axe-core/axe.min.js', import.meta.url).pathname });
    const where = await openLab(page, { live: true });
    await page.locator('#lab-fast').check();
    await page.locator('#lab-fast-mask').check();
    await expect(page.locator('#lab-fast-mask-controls')).toBeVisible();
    const bad = await page.evaluate(async (s) => {
      const r = await globalThis.axe.run(document.querySelector(s), { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } });
      return r.violations.filter((v) => ['serious', 'critical'].includes(v.impact)).map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target.join(' ')).slice(0, 4) }));
    }, where === 'section' ? '#lab-section' : '#lab-sheet');
    console.log('axe I:', JSON.stringify(bad));
    expect(bad).toEqual([]);
  });
});
