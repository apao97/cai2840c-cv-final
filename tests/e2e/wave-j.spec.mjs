// Wave J e2e: twelve Face sparkle kinds in two labelled groups, the Ghost trails tip, Person &
// background's Background treatment, both saved in the scene and shown in recipe summaries, and axe.
// OPENCV_STUB=1: the finders can't run under the stub, so engine.loadModel is stubbed in the page to
// let the switches stay on; drawing itself is covered by tests/unit/overlays.test.mjs.
import { test, expect } from '@playwright/test';
import { upload, settle } from './util.mjs';
import { openApp } from './live-helpers.mjs';

const lab = (page) => page.evaluate(() => JSON.parse(JSON.stringify(globalThis.__sketchStudio.state.lab)));
async function openLab(page) {
  const section = page.locator('#lab-section');
  if (await section.isVisible()) {
    const t = page.locator('#lab-section-toggle');
    if ((await t.getAttribute('aria-expanded')) !== 'true') await t.click();
    await expect(page.locator('#lab-section-body')).toBeVisible();
    return 'section';
  }
  await page.locator('#studio-lab').click();
  await expect(page.locator('#lab-sheet')).toBeVisible();
  return 'sheet';
}
async function ready(page) {
  await openApp(page);
  await page.evaluate(() => { globalThis.__sketchStudio.engine.loadModel = async () => ({ ok: true }); });
  await upload(page);
  await settle(page);
  return openLab(page);
}

test('Face sparkle: 12 kinds in "Retro & Y2K" and "Sci-fi" groups; picking one updates the scene', async ({ page }) => {
  await ready(page);
  await page.locator('#lab-overlays').check();
  await expect(page.locator('#lab-overlays-controls')).toBeVisible();
  const chips = page.locator('#face-kind input[type="radio"]');
  await expect(chips).toHaveCount(12);
  await expect(page.locator('#face-kind .kind-chips__group')).toHaveText(['Retro & Y2K', 'Sci-fi']);
  for (const [id, name] of [['wings', 'Stars & wings'], ['badges', 'Badge stickers'], ['viewfinder', 'Viewfinder'], ['streak', 'Light streaks'],
    ['target', 'Target brackets'], ['meters', 'Status meters'], ['scan', 'Scan grid'], ['visor', 'Visor bar']]) {
    await expect(page.locator(`#face-kind-${id}`)).toHaveAccessibleName(name);
  }
  await expect(page.locator('#face-kind-target')).toHaveAccessibleDescription('Corner ticks, rings and crosshairs around faces');
  await page.locator('#face-kind-target').check();
  expect((await lab(page)).overlays.kind).toBe('target');
  // arrow keys move through all twelve, across both groups
  await page.locator('#face-kind-target').focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#face-kind-meters')).toBeChecked();
  await expect(page.locator('#face-trails-tip')).toHaveText('With Ghost trails on too, little sparks trail behind you in Live.');
  // the scene sent to the worker carries the kind
  const scene = await page.evaluate(() => new Promise((res) => {
    const e = globalThis.__sketchStudio.engine, f = e.renderScene.bind(e);
    e.renderScene = (sc, ...a) => { res(JSON.parse(JSON.stringify(sc))); e.renderScene = f; return f(sc, ...a); };
    globalThis.__sketchStudio.renderPreview();
  }));
  expect(scene.overlays).toMatchObject({ on: true, kind: 'meters' });
});

test('Person & background: Background treatment (Keep / Dim / Mono / Scan lines) is saved and restored', async ({ page }) => {
  await ready(page);
  await page.locator('#lab-split').check();
  await expect(page.locator('#lab-split-controls')).toBeVisible();
  const opts = page.locator('#split-bg input[type="radio"]');
  await expect(opts).toHaveCount(4);
  await expect(page.locator('#split-bg-none')).toBeChecked();
  await expect(page.locator('#split-bg-scan')).toHaveAccessibleName('Scan lines');
  await page.locator('#split-bg-scan').check();
  expect((await lab(page)).split.bg).toBe('scan');
  await page.waitForTimeout(800);                                 // prefs are written after 600 ms
  await page.evaluate(() => { globalThis.__sketchStudio.engine.loadModel = async () => ({ ok: true }); });
  await openApp(page);
  expect((await lab(page)).split.bg).toBe('scan');
});

test('recipe summary names the new kind and the background treatment', async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => { globalThis.__sketchStudio.engine.loadModel = async () => ({ ok: true }); });
  await upload(page);
  await settle(page);
  await openLab(page);
  await page.locator('#lab-recipes').click();
  await page.locator('#recipe-paste').click();
  await page.locator('#recipe-paste-text').fill(JSON.stringify({
    name: 'Sci-fi portrait', layers: [{ style: 'noir' }], overlays: { on: true, kind: 'visor', strength: 70 },
    split: { on: true, bg: 'mono', subject: [{ style: 'pencil' }] },
  }));
  await page.locator('#recipe-paste-form button[type="submit"]').click();
  const dlg = page.locator('#recipe-dialog');
  await expect(dlg).toBeVisible();
  await expect(dlg).toContainText('Person & background (mono background)');
  await expect(dlg).toContainText('Face sparkle (Visor bar)');
  await page.locator('#recipe-dialog-use').click();
  await expect.poll(async () => (await lab(page)).overlays.kind).toBe('visor');
  expect((await lab(page)).split.bg).toBe('mono');
});

test.describe('axe', () => {
  test.use({ bypassCSP: true });
  for (const [w, h] of [[1280, 800], [390, 844]]) {
    test(`Face sparkle chips and Background treatment: 0 serious/critical (${w}×${h})`, async ({ page }) => {
      await page.setViewportSize({ width: w, height: h });
      const where = await ready(page);
      await page.locator('#lab-overlays').check();
      await page.locator('#lab-split').check();
      await expect(page.locator('#split-bg')).toBeVisible();
      await page.addScriptTag({ path: new URL('../node_modules/axe-core/axe.min.js', import.meta.url).pathname });
      const found = [];
      for (const theme of ['light', 'dark']) {
        await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
        await page.waitForTimeout(400);                         // let colour transitions finish
        found.push(...await page.evaluate(async (s) => {
          const r = await globalThis.axe.run(document.querySelector(s), { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } });
          return r.violations.filter((v) => ['serious', 'critical'].includes(v.impact)).map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target.join(' ')).slice(0, 4) }));
        }, where === 'section' ? '#lab-section' : '#lab-sheet'));
      }
      console.log(`axe J ${w}x${h}:`, JSON.stringify(found));
      expect(found).toEqual([]);
    });
  }
});
