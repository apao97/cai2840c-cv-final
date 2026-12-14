// Wave H2 "Motion & People" e2e: Ghost trails (Live only, captured trail on the shutter photo, locked
// in the Studio), Person & background (edit-side switch, person copy, download failure reverts the
// switch), Face sparkle (finder that can't start on this device), and axe with the new rows open.
// H-contract §2, H-D3, H-D7, H-D11. OPENCV_STUB=1: wiring only. The stub has no dnn or FaceDetectorYN,
// so the finders are tested through their failure paths; real models run in e2e/opencv-api.spec.mjs.
import { test, expect } from '@playwright/test';
import { upload, settle } from './util.mjs';
import { openApp, goLive, items } from './live-helpers.mjs';

const ann = (page) => page.locator('#announcer');
const sw = (page, id) => page.locator(`#lab-${id}`);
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
const lab = (page) => page.evaluate(() => JSON.parse(JSON.stringify(globalThis.__sketchStudio.state.lab)));

test('Lab lists the Motion and People groups with three switches', async ({ page }) => {
  await openApp(page);
  await upload(page);
  await settle(page);
  await openLab(page);
  await expect(page.locator('#lab-motion-heading')).toBeVisible();
  for (const [id, name] of [['trails', 'Ghost trails'], ['split', 'Person & background'], ['overlays', 'Face sparkle']]) {
    await expect(sw(page, id)).toHaveAttribute('role', 'switch');
    await expect(sw(page, id)).toHaveAccessibleName(name);
    await expect(sw(page, id)).not.toBeChecked();
  }
  await expect(page.locator('#lab-split-desc')).toContainText('6.2 MB download');
  await expect(page.locator('#lab-overlays-desc')).toContainText('0.2 MB download');
});

test('Ghost trails: off for an uploaded photo ("Works in Live."), on in Live with kind + sliders; the shutter photo keeps the trail and locks kind and length', async ({ page }) => {
  const errors = await openApp(page);
  await upload(page);
  await settle(page);
  await openLab(page);
  await expect(sw(page, 'trails')).toBeDisabled();
  await expect(page.locator('#lab-trails-note')).toHaveText('Works in Live.');

  await goLive(page, '#studio-go-live');
  await openLab(page, { live: true });
  await expect(sw(page, 'trails')).toBeEnabled();
  await sw(page, 'trails').check();
  await expect(ann(page)).toHaveText('Ghost trails on.');
  await expect(page.locator('#lab-trails-controls')).toBeVisible();
  await page.getByRole('radio', { name: 'Neon', exact: true }).check();
  expect((await lab(page)).trails).toMatchObject({ on: true, kind: 'neon' });
  // frames keep coming with trails on (the worker did not error)
  await page.evaluate(() => {
    const e = globalThis.__sketchStudio.engine, orig = e.renderScene.bind(e);
    globalThis.__liveOk = 0;
    e.renderScene = (sc, img, o) => { const p = orig(sc, img, o); if (o && o.live && sc.trails && sc.trails.on) p.then(() => { globalThis.__liveOk++; }, () => {}); return p; };
  });
  await expect.poll(() => page.evaluate(() => globalThis.__liveOk), { timeout: 10_000 }).toBeGreaterThan(3);

  await page.locator('#capture-photo').check();
  await page.locator('#shutter').click();
  await expect(page.locator('#studio')).toBeVisible();
  await settle(page);
  expect(await page.evaluate(() => !!globalThis.__sketchStudio.state.photo.trail)).toBe(true);   // H-D11: trail kept in memory
  await openLab(page);
  await expect(page.locator('#lab-trails-note')).toHaveText('Trail captured in Live.');
  await expect(page.getByRole('radio', { name: 'Neon', exact: true })).toBeDisabled();
  await expect(page.locator('#lab-trails-controls input[type="range"]').first()).toBeDisabled();
  await page.locator('#save').click();
  await expect.poll(async () => (await items(page)).length).toBe(1);
  const [item] = await items(page);
  expect(item.scene.trails).toMatchObject({ on: true, kind: 'neon' });
  expect(errors.filter((e) => !/favicon/.test(e))).toEqual([]);
});

test('Person & background: download failure reverts the switch with the H-D7 message; the edit-side switch appears while on', async ({ page }) => {
  let release; const gate = new Promise((res) => { release = res; });
  await page.route('**/vendor/models/**', async (r) => { await gate; await r.abort('internetdisconnected'); });
  await openApp(page);
  await upload(page);
  await settle(page);
  await openLab(page);
  await sw(page, 'split').check();
  // while it is on, the Person / Background switch shows and the person side starts as a copy
  await expect(page.locator('#edit-side')).toBeVisible();
  await page.locator('#edit-side-person').check();
  await expect(ann(page)).toHaveText('Editing person filters.');
  await expect(page.locator('#edit-side-person')).toBeChecked();
  release();                                             // now the download fails
  const err = page.locator('[data-feature="split"] .lab-row__error');
  await expect(err).toHaveText("Couldn't download the person finder. Check your connection, then turn it on again.", { timeout: 15_000 });
  await expect(sw(page, 'split')).not.toBeChecked();
  await expect(page.locator('#edit-side')).toBeHidden();
  expect((await lab(page)).split.on).toBe(false);
  expect(await page.evaluate(() => globalThis.__sketchStudio.state.editSide)).toBe('background');
});

test('Face sparkle: a finder that cannot start shows "couldn\'t start on this device" and switches off', async ({ page }) => {
  // serve a tiny fake model so the download succeeds; the stub has no FaceDetectorYN, so it fails to start
  await page.route('**/vendor/models/**', (r) => r.fulfill({ status: 200, contentType: 'application/octet-stream', body: Buffer.alloc(64) }));
  await openApp(page);
  await upload(page);
  await settle(page);
  await openLab(page);
  await sw(page, 'overlays').check();
  const err = page.locator('[data-feature="overlays"] .lab-row__error');
  await expect(err).toHaveText(/Face sparkle couldn't start on this device\.|Couldn't download the face finder/, { timeout: 15_000 });
  await expect(sw(page, 'overlays')).not.toBeChecked();
  await expect(page.locator('#lab-overlays-controls')).toBeHidden();
});

test.describe('axe', () => {
  test.use({ bypassCSP: true });
  test('axe with the Motion and People rows open (Live, trails on): 0 serious/critical', async ({ page }) => {
    await openApp(page);
    await goLive(page);
    await page.addScriptTag({ path: new URL('../node_modules/axe-core/axe.min.js', import.meta.url).pathname });
    const where = await openLab(page, { live: true });
    await sw(page, 'trails').check();
    await expect(page.locator('#lab-trails-controls')).toBeVisible();
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.waitForTimeout(400);                           // let colour transitions finish before axe measures
    const bad = await page.evaluate(async (s) => {
      const r = await globalThis.axe.run(document.querySelector(s), { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } });
      return r.violations.filter((v) => ['serious', 'critical'].includes(v.impact)).map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target.join(' ')).slice(0, 4) }));
    }, where === 'section' ? '#lab-section' : '#lab-sheet');
    console.log('axe H2:', JSON.stringify(bad));
    expect(bad).toEqual([]);
  });
});
