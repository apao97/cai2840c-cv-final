// Wave K e2e: Green screen (colour key through the real worker path, picture background sent with
// each render, controls, recipes), Fast mode green screen, the installable app (manifest, icons,
// service worker cache), the "Zoom & Discord" guide and the Output Window for OBS.
import { test, expect } from '@playwright/test';
import { makePng } from '../helpers/png.mjs';
import { upload, settle } from './util.mjs';
import { openApp, goLive } from './live-helpers.mjs';

const lab = (page) => page.evaluate(() => JSON.parse(JSON.stringify(globalThis.__sketchStudio.state.lab)));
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
/** Top-left pixel of the Studio preview canvas. */
const corner = (page) => page.evaluate(() => [...document.getElementById('preview-canvas').getContext('2d').getImageData(2, 2, 1, 1).data].slice(0, 3));
const photoCorner = (page) => page.evaluate(() => {
  const d = globalThis.__sketchStudio.state.photo.preview.data;
  return '#' + [d[0], d[1], d[2]].map((v) => v.toString(16).padStart(2, '0')).join('');
});

test('Green screen: colour key on the photo\'s own corner colour shows the new background colour there', async ({ page }) => {
  await openApp(page);
  await upload(page);
  await settle(page);
  await openLab(page);
  await expect(page.locator('#lab-gs-heading')).toHaveText('Background');
  const sw = page.locator('#lab-gs');
  await expect(sw).toHaveAccessibleName('Green screen');
  await sw.check();
  await expect(page.locator('#lab-gs-controls')).toBeVisible();
  // colour key + colour background; Blur is offered with Person cutout only
  await expect(page.locator('#gs-key-chroma')).toBeChecked();
  await expect(page.locator('#gs-bg-color')).toBeChecked();
  await expect(page.locator('#gs-bg-blur')).toBeHidden();
  await expect(page.locator('#gs-preset-00b140')).toBeChecked();
  // key the photo's own corner colour, unfiltered background, a pure red background
  const key = await photoCorner(page);
  await page.locator('#gs-color').evaluate((i, v) => { i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })); }, key);
  await page.locator('#gs-filter-bg').uncheck();
  await page.locator('#gs-bg-colour-input').evaluate((i) => { i.value = '#ff0000'; i.dispatchEvent(new Event('input', { bubbles: true })); });
  await settle(page);
  await expect.poll(() => corner(page), { timeout: 10_000 }).toEqual([255, 0, 0]);
  const g = (await lab(page)).greenscreen;
  expect(g).toMatchObject({ on: true, key: 'chroma', color: key, bg: 'color', bgColor: '#ff0000', filterBg: false });
  // switching it off brings the photo back
  await sw.uncheck();
  await settle(page);
  await expect.poll(async () => (await corner(page)).join(','), { timeout: 10_000 }).not.toBe('255,0,0');
});

test('Green screen: picture background — file checks, and the frame is sent with each render', async ({ page }) => {
  await openApp(page);
  await upload(page);
  await settle(page);
  await openLab(page);
  await page.locator('#lab-gs').check();
  await page.locator('#gs-bg-image').check();
  await expect(page.locator('#gs-media-note')).toHaveText('No picture chosen yet: the background colour shows until you choose one.');
  await page.locator('#gs-image-file').setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('x') });
  await expect(page.locator('#gs-error')).toHaveText('That file isn’t a picture. Choose a JPEG, PNG or WebP.');
  await page.evaluate(() => {
    const e = globalThis.__sketchStudio.engine, f = e.renderScene.bind(e);
    globalThis.__bgSeen = null;
    e.renderScene = (sc, img, o) => { if (o && o.background) globalThis.__bgSeen = [o.background.width, o.background.height, img.width, img.height]; return f(sc, img, o); };
  });
  await page.locator('#gs-image-file').setInputFiles({ name: 'beach.png', mimeType: 'image/png', buffer: makePng(300, 200) });
  await expect(page.locator('#gs-media-note')).toHaveText('Using beach.png');
  await expect(page.locator('#gs-choose-image')).toBeFocused();
  await settle(page);
  const seen = await page.evaluate(() => globalThis.__bgSeen);
  expect(seen[0]).toBe(seen[2]);                                 // background drawn at the frame's size
  expect(seen[1]).toBe(seen[3]);
  expect(await page.evaluate(async () => (await globalThis.__sketchStudio.db.getSettings()).gsImage instanceof Blob)).toBe(true);
  // video checks
  await page.locator('#gs-bg-video').check();
  await page.locator('#gs-video-file').setInputFiles({ name: 'clip.txt', mimeType: 'text/plain', buffer: Buffer.from('x') });
  await expect(page.locator('#gs-error')).toHaveText('That file isn’t a video this browser can play. Choose an MP4 or WebM.');
  // person cutout offers Blur; going back to the colour key moves Blur to Colour
  await page.evaluate(() => { globalThis.__sketchStudio.engine.loadModel = async () => ({ ok: true }); });
  await page.locator('#gs-key-person').check();
  await expect(page.locator('#gs-chroma')).toBeHidden();
  await page.locator('#gs-bg-blur').check();
  await page.locator('#gs-key-chroma').check();
  expect((await lab(page)).greenscreen.bg).toBe('color');
});

test('recipes carry green screen settings but never the picture; the summary says so', async ({ page }) => {
  await openApp(page);
  await upload(page);
  await settle(page);
  await openLab(page);
  await page.locator('#lab-recipes').click();
  await page.locator('#recipe-paste').click();
  await page.locator('#recipe-paste-text').fill(JSON.stringify({ name: 'Beach call', layers: [{ style: 'digicam' }],
    greenscreen: { on: true, key: 'chroma', color: '#0047bb', bg: 'image' } }));
  await page.locator('#recipe-paste-form button[type="submit"]').click();
  await expect(page.locator('#recipe-dialog')).toContainText('Green screen (colour key, your own picture, not included in the recipe)');
  await page.locator('#recipe-dialog-use').click();
  await expect.poll(async () => (await lab(page)).greenscreen).toMatchObject({ on: true, color: '#0047bb', bg: 'image' });
});

test('Fast mode: green screen keys on the GPU (note shown), and Live keeps drawing', async ({ page }) => {
  await openApp(page);
  await goLive(page);
  await openLab(page, { live: true });
  await page.locator('#lab-fast').check();
  await page.locator('#lab-gs').check();
  await expect(page.locator('#gs-fast-note')).toHaveText('In Fast mode the colour key is used, and the background stays unfiltered.');
  const h = () => page.evaluate(() => { const c = document.getElementById('live-canvas'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let x = 0; for (let i = 0; i < d.length; i += 101) x = (x * 31 + d[i]) | 0; return x; });
  const a = await h();
  await expect.poll(h, { timeout: 5000 }).not.toBe(a);
});

test('installable app: manifest with 192/512 icons, theme colour, and the service worker caches the page', async ({ page, request }) => {
  await page.goto('/');
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('href', '/manifest.webmanifest');
  const m = await (await request.get('/manifest.webmanifest')).json();
  expect(m).toMatchObject({ name: 'LensLab Studio', start_url: '/', display: 'standalone' });
  const sizes = m.icons.map((i) => i.sizes);
  expect(sizes).toEqual(expect.arrayContaining(['192x192', '512x512']));
  for (const i of m.icons) expect((await request.get(i.src)).headers()['content-type']).toContain('image/png');
  // the worker itself (registered here by hand: the app registers it on https only)
  const cached = await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.register('/sw.js');
    await navigator.serviceWorker.ready;
    for (let i = 0; i < 40 && !(await caches.keys()).includes('lenslab-v1'); i++) await new Promise((r) => setTimeout(r, 100));
    const c = await caches.open('lenslab-v1');
    const keys = (await c.keys()).map((r) => new URL(r.url).pathname);
    await reg.unregister();
    return keys;
  });
  expect(cached).toEqual(expect.arrayContaining(['/', '/src/app.js']));
});

test('"Zoom & Discord" guide: steps, install hint without a browser prompt, focus returns', async ({ page }) => {
  await openApp(page);
  await expect(page.locator('#install-app')).toBeHidden();         // no install prompt in tests
  await page.locator('#open-calls').click();
  const d = page.locator('#calls-dialog');
  await expect(d).toBeVisible();
  await expect(d.getByRole('heading', { name: 'Use LensLab in Zoom & Discord' })).toBeVisible();
  await expect(d.locator('.calls__steps > li')).toHaveCount(6);
  await expect(d).toContainText('OBS Virtual Camera');
  await expect(page.locator('#calls-install-state')).toContainText('Install LensLab');
  await page.keyboard.press('Escape');
  await expect(d).toBeHidden();
  await expect(page.locator('#open-calls')).toBeFocused();
});

test('Output Window: shows the Live picture as a stream, and says when Live is off', async ({ page, context }) => {
  await openApp(page);
  await goLive(page);
  const [popup] = await Promise.all([context.waitForEvent('page'), page.locator('#live-output').click()]);
  await popup.waitForLoadState();
  await expect(popup).toHaveTitle('LensLab Output');
  await expect.poll(() => popup.evaluate(() => { const v = document.getElementById('out'); return !!v.srcObject && v.srcObject.getVideoTracks().length; }), { timeout: 5000 }).toBe(1);
  await expect(popup.locator('#note')).toBeHidden();
  await expect.poll(() => popup.evaluate(() => document.getElementById('out').videoWidth), { timeout: 5000 }).toBeGreaterThan(0);
  await page.locator('#live-exit').click();
  await expect(popup.locator('#note-text')).toHaveText('LensLab Live is off. Go Live in LensLab to show the camera here.', { timeout: 5000 });
  await page.close();
  await expect(popup.locator('#note-text')).toHaveText('LensLab is closed. Open LensLab, go Live and press Output Window again.', { timeout: 5000 });
});

test.describe('axe', () => {
  test.use({ bypassCSP: true });
  test('Green screen controls and the guide: 0 serious/critical', async ({ page }) => {
    await openApp(page);
    await upload(page);
    await settle(page);
    const where = await openLab(page);
    await page.locator('#lab-gs').check();
    await page.addScriptTag({ path: new URL('../node_modules/axe-core/axe.min.js', import.meta.url).pathname });
    const run = (s) => page.evaluate(async (sel) => {
      const r = await globalThis.axe.run(document.querySelector(sel), { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } });
      return r.violations.filter((v) => ['serious', 'critical'].includes(v.impact)).map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target.join(' ')).slice(0, 4) }));
    }, s);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.waitForTimeout(300);
    const found = await run(where === 'section' ? '#lab-section' : '#lab-sheet');
    if (where === 'sheet') await page.keyboard.press('Escape');
    await page.locator('#open-calls').click();
    found.push(...await run('#calls-dialog'));
    console.log('axe K:', JSON.stringify(found));
    expect(found).toEqual([]);
  });
});
