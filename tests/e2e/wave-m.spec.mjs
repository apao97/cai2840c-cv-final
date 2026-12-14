// Wave M e2e: No filter, quick effects bar, face mesh (MediaPipe, self-hosted) on a real face photo,
// mesh effects, Fast person cutout on the GPU, and axe. OPENCV_STUB=1 is fine: Face Mesh does not
// use OpenCV. The face photo is skimage's "astronaut" (NASA, public domain): tests/fixtures.
import { test, expect } from '@playwright/test';
import { readFileSync, existsSync } from 'node:fs';
import { upload, canvasStats, waitForChange, settle } from './util.mjs';
import { openApp, goLive } from './live-helpers.mjs';

const FACE = new URL('../fixtures/face-astronaut.jpg', import.meta.url);
const HAS_MESH = existsSync(new URL('../../vendor/mediapipe-face-mesh-0.4.1633559619/face_mesh.js', import.meta.url));
const stack = (page) => page.evaluate(() => globalThis.__sketchStudio.state.stack.map((l) => l.style).join('|'));
async function uploadFace(page) {
  await page.locator('#file-input').setInputFiles({ name: 'astronaut.jpg', mimeType: 'image/jpeg', buffer: readFileSync(FACE) });
  await expect(page.locator('#studio')).toBeVisible();
}

test('No filter: quick bar turns every filter off (real picture, no sliders) and back on', async ({ page }) => {
  const errors = await openApp(page);
  await upload(page);
  await expect(page.locator('#qb-none')).toHaveAttribute('aria-pressed', 'false');
  await page.locator('#qb-none').click();
  await expect(page.locator('#qb-none')).toHaveAttribute('aria-pressed', 'true');
  expect(await stack(page)).toBe('none');
  await expect(page.locator('#style-group-original')).toBeChecked();
  await expect(page.locator('#style-none')).toBeChecked();
  await expect(page.locator('#detail')).toBeHidden();
  await expect(page.locator('#strength')).toBeHidden();
  await settle(page);
  // the preview is the photo itself
  const same = await page.evaluate(() => {
    const s = globalThis.__sketchStudio.state;
    const a = s.photo.preview.data, b = s.sketchPreview.data;
    let d = 0; for (let i = 0; i < a.length; i += 4) d += Math.abs(a[i] - b[i]);
    return d / (a.length / 4);
  });
  expect(same).toBeLessThan(1);
  await page.locator('#qb-none').click();
  await expect(page.locator('#qb-none')).toHaveAttribute('aria-pressed', 'false');
  expect(await stack(page)).toBe('pencil');
  await expect(page.locator('#detail')).toBeVisible();
  expect(errors).toEqual([]);
});

test('quick bar: Green screen and Face effects switch the Lab features; All effects opens the Lab', async ({ page }) => {
  await openApp(page);
  await upload(page);
  await page.locator('#qb-gs').click();
  await expect(page.locator('#qb-gs')).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate(() => globalThis.__sketchStudio.state.lab.greenscreen.on)).toBe(true);
  await page.locator('#qb-gs').click();
  expect(await page.evaluate(() => globalThis.__sketchStudio.state.lab.greenscreen.on)).toBe(false);
  await page.locator('#qb-face').click();
  await expect(page.locator('#qb-face')).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate(() => globalThis.__sketchStudio.state.lab.mesh.on)).toBe(true);
  await page.locator('#qb-face').click();
  await page.locator('#qb-more').click();
  await expect(page.locator('#lab-mesh')).toBeVisible();
  await expect(page.locator('#lab-facemesh')).toBeVisible();
  await expect(page.locator('#gs-wrap')).toHaveCount(1);
  await expect(page.locator('#qb-fast')).toBeHidden();             // Fast mode is a Live feature
});

test('Face mesh: finds the face in a photo (478 points), draws Neon face paint, and saves it', async ({ page }) => {
  test.skip(!HAS_MESH, 'run sh scripts/fetch-facemesh.sh first');
  test.setTimeout(120_000);
  const errors = await openApp(page);
  await uploadFace(page);
  await page.locator('#qb-none').click();                             // keep the photo as it is
  await settle(page);
  const plain = await canvasStats(page);
  await page.locator('#qb-face').click();
  await expect.poll(() => page.evaluate(() => globalThis.__sketchStudio.meshT.state), { timeout: 60_000 }).toBe('ready');
  await expect.poll(() => page.evaluate(() => (globalThis.__sketchStudio.state.photo.meshFaces || []).length), { timeout: 60_000 }).toBe(1);
  const f = await page.evaluate(() => { const m = globalThis.__sketchStudio.state.photo.meshFaces[0]; return { n: m.points.length / 2, cx: m.cx, cy: m.cy, mouth: m.mouth, eye: m.eye }; });
  expect(f.n).toBe(478);
  expect(f.cx).toBeGreaterThan(0.3); expect(f.cx).toBeLessThan(0.6);   // the astronaut's face, upper middle
  expect(f.cy).toBeGreaterThan(0.1); expect(f.cy).toBeLessThan(0.35);
  expect(f.mouth).toBeLessThan(0.28);                                  // closed-mouth smile
  await waitForChange(page, plain.hash);                               // paint drawn on the preview
  // nothing about the face is stored: settings and the saved scene carry only the effect settings
  await page.locator('#save').click();
  await expect(page.locator('#announcer')).toContainText('Saved');
  const saved = await page.evaluate(async () => {
    const [item] = await globalThis.__sketchStudio.db.listSketches();
    return JSON.stringify(item.scene || {});
  });
  expect(saved).toContain('"mesh":{"on":true,"kinds":["hearts"]');
  expect(saved).not.toMatch(/points|trackedFaces|meshFaces|landmark/);
  expect(errors).toEqual([]);
});

test('Live with detailed tracking: tracker runs on camera frames; no faces in the fake camera → nothing drawn', async ({ page, browserName }) => {
  test.skip(!HAS_MESH || browserName !== 'chromium', 'needs the vendored face mesh and the fake camera');
  test.setTimeout(120_000);
  await openApp(page);
  await goLive(page);
  await page.locator('#qb-face').click();
  await expect.poll(() => page.evaluate(() => globalThis.__sketchStudio.meshT.state), { timeout: 60_000 }).toBe('ready');
  await page.waitForTimeout(1500);
  expect(await page.evaluate(() => globalThis.__sketchStudio.liveMeshFaces().length)).toBe(0);
  await expect(page.locator('#live-message')).toBeHidden();
  await page.locator('#live-exit').click();
  expect(await page.evaluate(() => globalThis.__sketchStudio.state.live.meshFaces.length)).toBe(0);   // cleared on exit
});

test('Fast person cutout on the GPU: a person mask keys the background colour in, keeps the person', async ({ page }) => {
  await openApp(page);
  await goLive(page);
  const res = await page.evaluate(async () => {
    const S = globalThis.__sketchStudio;
    const gpu = S.fastGpu.gpu || null;
    const { GpuFilters } = await import('/src/gpu/gl-filters.js');
    const g = gpu || new GpuFilters();
    if (!g.ok) return { skip: true };
    const src = document.createElement('canvas'); src.width = 64; src.height = 64;
    const c = src.getContext('2d'); c.fillStyle = '#808080'; c.fillRect(0, 0, 64, 64);
    const size = 16, mask = new Uint8Array(size * size);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) mask[y * size + x] = x < size / 2 ? 255 : 0;   // person on the left
    g.setPersonMask(mask, size);
    g.render(src, 64, 64, { kind: 'none', strength: 1, gs: { key: 'person', color: '#00b140', tolerance: 0.4, softness: 0.3, spill: 0.5, wrap: 0, bg: 'color', bgColor: '#ff0000' } });
    const out = document.createElement('canvas'); out.width = 64; out.height = 64;
    const o = out.getContext('2d'); o.drawImage(g.canvas, 0, 0);
    const px = (x, y) => [...o.getImageData(x, y, 1, 1).data].slice(0, 3);
    return { left: px(8, 32), right: px(56, 32) };
  });
  test.skip(!!res.skip, 'no WebGL 2 here');
  expect(res.left[0]).toBeLessThan(160); expect(Math.abs(res.left[0] - res.left[1])).toBeLessThan(20);   // grey person kept
  expect(res.right[0]).toBeGreaterThan(200); expect(res.right[1]).toBeLessThan(60);                         // red background
});

test.describe('axe', () => {
  test.use({ reducedMotion: 'reduce', bypassCSP: true });
  test('quick bar and Face tracking rows: 0 serious/critical', async ({ page }) => {
    await openApp(page);
    await upload(page);
    await page.locator('#qb-gs').click();
    await page.locator('#qb-more').click();
    await page.locator('#lab-mesh').check();
    await page.waitForTimeout(400);
    await page.addScriptTag({ path: new URL('../node_modules/axe-core/axe.min.js', import.meta.url).pathname });
    const run = (sel) => page.evaluate(async (s) => {
      const r = await globalThis.axe.run(document.querySelector(s), { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } });
      return r.violations.filter((v) => ['serious', 'critical'].includes(v.impact)).map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target.join(' ')).slice(0, 4) }));
    }, sel);
    const sheet = await page.locator('#lab-sheet').isVisible();
    const found = await run(sheet ? '#lab-sheet' : '#lab-section');
    if (sheet) await page.keyboard.press('Escape');
    found.push(...await run('#quickbar'));
    console.log('axe M:', JSON.stringify(found));
    expect(found).toEqual([]);
  });
});
