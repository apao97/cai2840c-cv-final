// Wave H1 "Looks" e2e (qa-test-engineer): Draft group + "drawing" noun, Living grain switch, X-ray
// (badge + ✕, never saved or recorded), Compare split-wipe in Studio / Live / detail with the keyboard,
// the Lab section (wide) and Lab sheet (phones), scene saved without view + Edit Again, axe with the Lab
// open, Live layout at small sizes (G-02) and 844×390 (O-G1), pill names (G-03), and Sable's three checks.
// H-contract §1, H-D2, H-D4, H-D8; DOM: docs/handoffs/H1-web-platform-engineer.md. OPENCV_STUB=1: wiring only.
import { test, expect } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { upload, settle, setSlider, canvasStats } from './util.mjs';
import { openApp, goLive, addFilter, items, today, record, liveTracks, stack } from './live-helpers.mjs';
import { makePng } from '../helpers/png.mjs';

const SHOTS = new URL('../screenshots/wave-h1/', import.meta.url);
mkdirSync(SHOTS, { recursive: true });
const shot = (page, name) => page.screenshot({ path: new URL(`${name}.png`, SHOTS).pathname, animations: 'disabled' });
const ann = (page) => page.locator('#announcer');
const pickStyle = async (page, group, id) => { await page.locator(`#style-group-${group}`).check(); await page.locator(`#style-${id}`).check(); };

/** Open the Lab: the section on wide screens (expand it), the sheet on phones. */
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
const sw = (page, id) => page.locator(`#lab-${id}`);
/** Pixel census of the preview canvas: cyan-or-black share (X-ray edges look). */
const cyanShare = (page, sel = '#preview-canvas') => page.evaluate((s) => {
  const c = document.querySelector(s), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  let k = 0; for (let i = 0; i < d.length; i += 4) if (d[i] === 0 && d[i + 1] === d[i + 2]) k++;
  return k / (d.length / 4);
}, sel);

// ---------- Draft ----------
test('Draft group: 4th segment, 4 chips with hints; "drawing" noun in names, titles and stage; mixed stacks follow the noun rule', async ({ page }) => {
  await openApp(page);
  await upload(page);
  await settle(page);
  await expect(page.locator('#style-group')).toHaveClass(/segmented--4/);
  await expect(page.locator('label[for="style-group-draft"]')).toHaveText('Draft');
  await page.locator('#style-group-draft').check();
  const ids = await page.locator('#style-picker input[name="style"]').evaluateAll((els) => els.map((e) => e.value));
  expect(ids).toEqual(['blueprint', 'linework', 'crosshatch', 'stipple']);
  for (const [id, s1, s2] of [['blueprint', 'Detail', 'Grid'], ['linework', 'Detail', 'Weight'], ['crosshatch', 'Density', 'Contrast'], ['stipple', 'Dots', 'Contrast']]) {
    await page.locator(`#style-${id}`).check();
    await settle(page);
    await expect(page.locator('#detail-label')).toHaveText(s1);
    await expect(page.locator('#contrast-label')).toHaveText(s2);
    const hint = await page.locator(`#hint-${id}`).textContent();
    expect(hint.trim().split(/\s+/).length, `${id} hint ≤ 4 words`).toBeLessThanOrEqual(4);
  }
  await page.locator('#style-blueprint').check();
  const s = await settle(page);
  expect(s.std, 'Blueprint renders something').toBeGreaterThan(5);
  await expect(page.locator('#preview-canvas')).toHaveAttribute('aria-label', 'Blueprint drawing preview');
  // (stage class after a CHIP swap is wrong: BUG H1-01, pinned in its own test below)
  await page.locator('#save').click();
  await expect.poll(async () => (await items(page)).length).toBe(1);
  expect((await items(page))[0].title).toBe(`Blueprint drawing, ${await today(page)}`);
  // Pencil + Blueprint → drawing; Blueprint + VHS → photo
  await page.locator('#layer-add').click();
  await page.locator('#add-group-sketch').check();
  await page.locator('#add-style-pencil').click();
  await settle(page);
  await expect(page.locator('#preview-canvas')).toHaveAttribute('aria-label', 'Blueprint + Pencil drawing preview');
  await expect(page.locator('#stage'), 'Add Filter path: drawings keep the paper stage').not.toHaveClass(/stage--photo/);
  await page.locator('#style-group-retro').check();
  await page.locator('#style-vhs').check();                                         // swap Pencil → VHS
  await settle(page);
  await expect(page.locator('#preview-canvas')).toHaveAttribute('aria-label', 'Blueprint + VHS photo preview');
  await expect(page.locator('#stage')).toHaveClass(/stage--photo/);
});

// ---------- Living grain ----------
test('Living grain: switch in the Lab (wide), notes, "Lab · 1", renders through renderScene, saved in the scene; Live frames carry frameIndex', async ({ page }) => {
  await openApp(page);
  await upload(page);
  await settle(page);
  expect(await openLab(page)).toBe('section');
  const grain = sw(page, 'grain');
  await expect(grain).toHaveAttribute('role', 'switch');
  await expect(grain).toHaveAccessibleName('Living grain');
  await expect(grain).not.toBeChecked();
  await grain.check();
  await settle(page);
  await expect(page.locator('#lab-grain-note')).toBeVisible();
  await expect(page.locator('#lab-grain-note')).toContainText('No change on a still photo.');
  await expect(page.locator('#lab-section .lab-button__count')).toHaveText('· 1');
  expect(await page.evaluate(() => globalThis.__qa.last.key)).toBe('pencil@100#grain');
  await page.locator('#save').click();
  await expect.poll(async () => (await items(page)).length).toBe(1);
  const [item] = await items(page);
  expect(item.scene.grain.living).toBe(true);
  expect('view' in item.scene).toBe(false);
  // Live: frames go through renderScene with a rising frameIndex and a session id
  await page.evaluate(() => {
    const { engine } = globalThis.__sketchStudio; const orig = engine.renderScene.bind(engine);
    globalThis.__frames = [];
    engine.renderScene = (sc, img, o = {}) => { if (o.live) globalThis.__frames.push({ f: o.frameIndex, s: o.sessionId, g: sc.grain.living }); return orig(sc, img, o); };
  });
  await goLive(page, '#studio-go-live');
  await expect.poll(() => page.evaluate(() => globalThis.__frames.length), { timeout: 10_000 }).toBeGreaterThan(4);
  const frames = await page.evaluate(() => globalThis.__frames);
  expect(frames.every((x) => x.g === true && typeof x.s === 'string' && x.s.length > 0)).toBe(true);
  expect(frames.map((x) => x.f).every((f, i, a) => !i || f > a[i - 1]), 'frameIndex rises').toBe(true);
  expect(new Set(frames.map((x) => x.s)).size, 'one session per Live visit').toBe(1);
});

test('Living grain note with no grain styles: "None of your filters use grain right now." (Live)', async ({ page }) => {
  await openApp(page);
  await goLive(page);
  await openLab(page, { live: true });
  await sw(page, 'grain').check();
  await expect(page.locator('#lab-grain-note')).toContainText('None of your filters use grain right now.');
  await addFilter(page, 'vhs', 'retro');                       // a grain style joins the stack → the note goes away
  await expect(page.locator('#lab-grain-note')).toBeHidden();
});

test('chip swap refreshes the stage like every other filter change (paper stage for drawings, grain note, X-ray label)', async ({ page }) => {
  // BUG H1-01 (web-platform-engineer): setLayerStyle() (src/app.js ~758) toggles .stage--photo itself with
  // the Wave G rule `noun !== 'sketch'` and never calls syncStageState(): a Draft "drawing" gets the photo
  // stage, the Living-grain note goes stale, and the canvas name drops ", X-ray …". Remove test.fail when fixed.
  test.fail(true, 'BUG H1-01: chip swap skips syncStageState()');
  await openApp(page);
  await upload(page);
  await settle(page);
  await openLab(page);
  await sw(page, 'grain').check();
  await sw(page, 'xray').check();
  await pickStyle(page, 'draft', 'blueprint');
  await settle(page);
  await expect.soft(page.locator('#stage'), 'drawing keeps the paper stage').not.toHaveClass(/stage--photo/);
  await expect.soft(page.locator('#preview-canvas'), 'X-ray stays in the canvas name').toHaveAttribute('aria-label', 'Blueprint drawing preview, X-ray Edges');
  await goLive(page, '#studio-go-live');
  await openLab(page, { live: true });
  await page.locator('#style-group-sketch').check();
  await page.locator('#style-pencil').check();
  await expect.soft(page.locator('#lab-grain-note'), 'Pencil only → "None of your filters use grain right now."').toContainText('None of your filters use grain right now.');
});

// ---------- X-ray ----------
test('X-ray: badge + ✕, cyan edges / Brightness on screen, never in the saved image or scene; ✕ turns it off', async ({ page }) => {
  await openApp(page);
  await upload(page);
  const plain = await settle(page);
  await openLab(page);
  await sw(page, 'xray').check();
  await expect(page.locator('#xray-edges')).toBeChecked();
  await settle(page);
  await expect(page.locator('#stage')).toHaveClass(/is-xray/);
  const badge = page.locator('#stage-badges .stage-badge--xray');
  await expect(badge).toContainText('X-ray: Edges');
  await expect(page.locator('#preview-canvas')).toHaveAttribute('aria-label', 'Pencil sketch preview, X-ray Edges');
  expect(await cyanShare(page), 'edges view = cyan on black').toBe(1);
  await page.locator('#xray-luma').check();
  await settle(page);
  await expect(badge).toContainText('X-ray: Brightness');
  expect(await cyanShare(page)).toBeLessThan(0.5);
  // Save while X-ray is on: the saved PNG is the final picture
  await page.locator('#save').click();
  await expect.poll(async () => (await items(page)).length).toBe(1);
  const saved = await page.evaluate(async () => {
    const { db } = globalThis.__sketchStudio;
    const [it] = await db.listSketches();
    const bmp = await createImageBitmap(await db.getImage(it.id, 'sketch'));
    const c = new OffscreenCanvas(bmp.width, bmp.height), ctx = c.getContext('2d'); ctx.drawImage(bmp, 0, 0);
    const d = ctx.getImageData(0, 0, c.width, c.height).data;
    let grey = 0; for (let i = 0; i < d.length; i += 4) if (d[i] === d[i + 1] && d[i + 1] === d[i + 2]) grey++;
    return { scene: it.scene, grey: grey / (d.length / 4) };
  });
  expect('view' in saved.scene).toBe(false);
  expect(saved.grey, 'saved Pencil output is grey (no false colour)').toBeGreaterThan(0.99);
  // ✕ on the badge turns it off
  await expect(badge.getByRole('button', { name: 'Turn off X-ray' })).toBeVisible();
  await badge.getByRole('button', { name: 'Turn off X-ray' }).click();
  await expect(page.locator('#stage')).not.toHaveClass(/is-xray/);
  await expect(sw(page, 'xray')).not.toBeChecked();
  const back = await settle(page);
  expect(back.hash).toBe(plain.hash);
  // settings never store X-ray: reload → off
  await sw(page, 'xray').check();
  await page.waitForTimeout(800);
  await page.reload();
  await openApp(page);
  expect(await page.evaluate(() => globalThis.__sketchStudio.state.lab.view)).toBe('final');
});

test('X-ray in Live: shutter photo is saved without X-ray (announced); a recording is the final picture with "(not recorded)" on the badge', async ({ page }) => {
  await openApp(page);
  await goLive(page);
  await openLab(page, { live: true });
  await sw(page, 'xray').check();
  const badge = page.locator('#live-badges .stage-badge--xray');
  await expect(badge).toContainText('X-ray: Edges');
  await expect.poll(() => cyanShare(page, '#live-canvas'), { timeout: 10_000 }).toBe(1);
  // the off-screen result canvas (what recordings and thumbs use) holds the final picture, not X-ray
  await expect.poll(() => page.evaluate(() => {
    const c = globalThis.__sketchStudio.state.live.resultCanvas, d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let k = 0; for (let i = 0; i < d.length; i += 4) if (d[i] === 0 && d[i + 1] === d[i + 2]) k++;
    return k / (d.length / 4);
  }), { timeout: 10_000 }).toBeLessThan(0.5);
  // recording
  await page.locator('#capture-video').check();
  await page.locator('#shutter').click();
  await expect(badge).toContainText('(not recorded)');
  await page.waitForTimeout(1300);
  await page.locator('#shutter').click();
  await expect(page.locator('#review-dialog')).toBeVisible({ timeout: 10_000 });
  await page.locator('#review-save').click();
  await expect.poll(async () => (await items(page)).length).toBe(1);
  const thumb = await page.evaluate(async () => {
    const { db } = globalThis.__sketchStudio;
    const [it] = await db.listSketches();
    const bmp = await createImageBitmap(await db.getImage(it.id, 'thumb'));
    const c = new OffscreenCanvas(bmp.width, bmp.height), ctx = c.getContext('2d'); ctx.drawImage(bmp, 0, 0);
    const d = ctx.getImageData(0, 0, c.width, c.height).data;
    let k = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 20 && Math.abs(d[i + 1] - d[i + 2]) < 20 && d[i + 1] > 150) k++;
    return { cyan: k / (d.length / 4), scene: it.scene };
  });
  expect(thumb.cyan, 'video thumb (first recorded frame) is not X-ray cyan').toBeLessThan(0.02);
  expect('view' in thumb.scene).toBe(false);
  // photo
  await page.locator('#capture-photo').check();
  await page.locator('#shutter').click();
  await expect(ann(page)).toHaveText(/Photo taken without X-ray\.|Photo ready\. Save it to your gallery\./);
  await expect(page.locator('#studio')).toBeVisible();
  await settle(page);
  await page.locator('#save').click();
  await expect.poll(async () => (await items(page)).length).toBe(2);
  const photo = (await items(page))[0];
  expect('view' in photo.scene).toBe(false);
});

// ---------- Compare ----------
test('Compare in Studio: keyboard — arrows ±2, PageUp/Down ±10, Home = all result, End = all original, Esc closes; pixels follow', async ({ page }) => {
  await openApp(page);
  await upload(page);
  const res = await settle(page);
  await page.locator('#compare').click();
  await expect(page.locator('#compare')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#stage')).toHaveClass(/is-comparing/);
  const h = page.locator('#stage .wipe__handle');
  await expect(h).toBeFocused();
  await expect(h).toHaveAttribute('aria-valuetext', '50 percent original');
  for (const [key, text] of [['ArrowRight', '52 percent original'], ['ArrowLeft', '50 percent original'], ['ArrowUp', '52 percent original'], ['ArrowDown', '50 percent original'],
    ['PageUp', '60 percent original'], ['PageDown', '50 percent original'], ['Home', 'All result'], ['End', 'All original']]) {
    await page.keyboard.press(key);
    await expect(h, key).toHaveAttribute('aria-valuetext', text);
  }
  const allOriginal = await page.evaluate(() => {
    const c = document.getElementById('preview-canvas'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data, o = globalThis.__sketchStudio.state.photo.preview.data;
    let m = 0; for (let i = 0; i < d.length; i++) m = Math.max(m, Math.abs(d[i] - o[i])); return m;
  });
  expect(allOriginal, 'End = the original photo on the canvas').toBe(0);
  await page.keyboard.press('Home');
  expect((await canvasStats(page)).hash, 'Home = the result').toBe(res.hash);
  await page.keyboard.press('Escape');
  await expect(page.locator('#compare')).toBeFocused();
  await expect(page.locator('#stage .wipe')).toBeHidden();
  expect(await page.evaluate(() => globalThis.__qa.pending), 'no extra render for Compare').toBe(0);
});

test('Compare in Live: toggle, handle keys, Esc; recording while comparing notes "Videos record the result only."', async ({ page }) => {
  await openApp(page);
  await goLive(page);
  await page.locator('#live-compare').click();
  await expect(page.locator('#live-compare')).toHaveAttribute('aria-pressed', 'true');
  const h = page.locator('#live-stage .wipe__handle');
  await expect(h).toBeFocused();
  await page.keyboard.press('PageUp');
  await expect(h).toHaveAttribute('aria-valuetext', '60 percent original');
  await page.keyboard.press('Home');
  await expect(h).toHaveAttribute('aria-valuetext', 'All result');
  await page.locator('#capture-video').check();
  await page.locator('#shutter').click();
  await expect(page.locator('#live-badges')).toContainText('Videos record the result only.');
  await page.waitForTimeout(1200);
  await page.locator('#shutter').click();
  await expect(page.locator('#review-dialog')).toBeVisible({ timeout: 10_000 });
  await page.locator('#review-discard').click();
  // Chrome restores focus to the shutter natively, but the sheet's own async 'close' handler (app.js ~1843)
  // can run 300 ms+ later under the Live loop and focus the shutter again (O-H6). Wait for that handler.
  await expect.poll(() => page.evaluate(() => globalThis.__sketchStudio.state.review), { timeout: 5_000 }).toBeNull();
  await expect(page.locator('#shutter')).toBeFocused();
  await h.focus();
  await page.keyboard.press('Escape');
  await expect(page.locator('#live-compare')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#live-compare')).toBeFocused();
  await expect(page.locator('#live')).toBeVisible();                              // Esc on the handle closes Compare, not Live
});

test('Compare in the detail sheet on a portrait (letterboxed) photo: the line meets the original/result seam (Sable)', async ({ page }) => {
  await openApp(page);
  await page.locator('#file-input').setInputFiles({ name: 'portrait.png', mimeType: 'image/png', buffer: makePng(300, 600) });
  await expect(page.locator('#studio')).toBeVisible();
  await settle(page);
  await page.locator('#save').click();
  await expect.poll(async () => (await items(page)).length).toBe(1);
  await page.locator('#nav-gallery').click();
  await page.locator('#gallery-grid .card').first().click();
  await expect(page.locator('#detail-img')).toBeVisible();
  await page.locator('#detail-compare').click();
  await expect(page.locator('#detail-canvas')).toBeVisible();
  const h = page.locator('#detail-media .wipe__handle');
  await expect(h).toBeFocused();
  for (const v of [50, 20, 80]) {
    await h.evaluate((e, x) => { e.value = String(x); e.dispatchEvent(new Event('input', { bubbles: true })); }, v);
    await page.waitForTimeout(100);
    const m = await page.evaluate(async () => {
      const { db } = globalThis.__sketchStudio;
      const [it] = await db.listSketches();
      const c = document.getElementById('detail-canvas'), r = c.getBoundingClientRect();
      const line = document.querySelector('#detail-media .wipe__line').getBoundingClientRect();
      const ref = async (kind) => {
        const bmp = await createImageBitmap(await db.getImage(it.id, kind));
        const o = new OffscreenCanvas(c.width, c.height), x = o.getContext('2d');
        x.drawImage(bmp, Math.round((c.width - bmp.width) / 2), Math.round((c.height - bmp.height) / 2));
        return x.getImageData(0, 0, c.width, c.height).data;
      };
      const [orig, res] = [await ref('original'), await ref('sketch')];
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      // seam = first column (middle row) where the canvas matches the result better than the original
      const y = Math.floor(c.height / 2);
      const err = (a, x) => { const i = (y * c.width + x) * 4; return Math.abs(d[i] - a[i]) + Math.abs(d[i + 1] - a[i + 1]) + Math.abs(d[i + 2] - a[i + 2]); };
      let seam = -1;
      for (let x = 0; x < c.width - 2; x++) if ([0, 1, 2].every((k) => err(res, x + k) < err(orig, x + k))) { seam = x; break; }
      return { lineX: line.left + line.width / 2, seamX: r.left + (seam * r.width) / c.width, seam, cw: c.width, ch: c.height, rw: r.width, rl: r.left };
    });
    test.info().annotations.push({ type: `seam@${v}`, description: JSON.stringify(m) });
    console.log(`seam@${v}`, JSON.stringify(m));
    // Coherence: image columns left of the line show the original, right of it the result.
    const expectCol = Math.max(0, Math.min(m.cw, Math.round(((m.lineX - m.rl) * m.cw) / m.rw)));
    const got = m.seam < 0 ? m.cw : m.seam;
    expect(Math.abs(got - expectCol), `line and seam agree at ${v} % (${JSON.stringify(m)})`).toBeLessThanOrEqual(3);
  }
  await shot(page, 'detail-compare-portrait');
  await page.keyboard.press('Escape');
  await expect(page.locator('#detail-compare')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#detail-dialog')).toBeVisible();                     // Esc closed Compare, not the sheet
});

test('detail Compare on a portrait photo: the whole handle range maps onto the image, not the letterbox', async ({ page }) => {
  // BUG H1-02 (web-platform-engineer): the detail-sheet wipe spans the whole #detail-media box. On a
  // letterboxed portrait, 20 % puts the line LEFT of the image (all result shown, valuetext "20 percent
  // original") and 80 % puts it right of the image (all original). Only ~38–62 % changes the picture.
  test.fail(true, 'BUG H1-02: detail Compare range covers the letterbox');
  await openApp(page);
  await page.locator('#file-input').setInputFiles({ name: 'portrait.png', mimeType: 'image/png', buffer: makePng(300, 600) });
  await settle(page);
  await page.locator('#save').click();
  await expect.poll(async () => (await items(page)).length).toBe(1);
  await page.locator('#nav-gallery').click();
  await page.locator('#gallery-grid .card').first().click();
  await page.locator('#detail-compare').click();
  const h = page.locator('#detail-media .wipe__handle');
  for (const v of [20, 80]) {
    await h.evaluate((e, x) => { e.value = String(x); e.dispatchEvent(new Event('input', { bubbles: true })); }, v);
    await page.waitForTimeout(100);
    const r = await page.evaluate(() => {
      const c = document.getElementById('detail-canvas').getBoundingClientRect(), l = document.querySelector('#detail-media .wipe__line').getBoundingClientRect();
      return { lineX: l.left + l.width / 2, left: c.left, right: c.right };
    });
    expect.soft(r.lineX >= r.left && r.lineX <= r.right, `line over the image at ${v} % (${JSON.stringify(r)})`).toBe(true);
  }
});

// ---------- Lab on phones ----------
test('phone 390 px: Lab button + sheet — names "Lab, no effects on" → "Lab, 1 effect on", focus on the title, Esc/Done return focus; Adjust and Lab never both open (Live)', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openApp(page);
  await upload(page);
  await settle(page);
  await expect(page.locator('#lab-section')).toBeHidden();
  const btn = page.locator('#studio-lab');
  await expect(btn).toHaveAccessibleName('Lab, no effects on');
  await btn.click();
  await expect(page.locator('#lab-sheet')).toBeVisible();
  await expect(page.locator('#lab-sheet-title')).toBeFocused();
  await sw(page, 'grain').check();
  await page.keyboard.press('Escape');
  await expect(page.locator('#lab-sheet')).toBeHidden();
  await expect(btn).toBeFocused();
  await expect(btn).toHaveAccessibleName('Lab, 1 effect on');
  await expect(btn).toHaveAttribute('aria-expanded', 'false');
  await btn.click();
  await page.locator('#lab-sheet [data-act="lab-done"]').click();
  await expect(btn).toBeFocused();
  // Live: Lab sheet and Adjust panel exclude each other
  await page.locator('#studio-go-live').click();
  await expect(page.locator('#shutter')).toHaveAttribute('aria-disabled', 'false', { timeout: 20_000 });
  await page.locator('#live-adjust').click();
  await expect(page.locator('#live-adjust')).toHaveAttribute('aria-expanded', 'true');
  await page.locator('#live-lab').click();
  await expect(page.locator('#lab-sheet')).toBeVisible();
  await expect(page.locator('#live-adjust')).toHaveAttribute('aria-expanded', 'false');
  await page.keyboard.press('Escape');
  await expect(page.locator('#live-lab')).toBeFocused();
  await expect(page.locator('#live')).toBeVisible();
});

test('Sable: Studio at 375×667 with "Lab · 1" showing (screenshot) — button visible, count shown, inside the viewport', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await openApp(page);
  await upload(page);
  await settle(page);
  await page.locator('#studio-lab').click();
  await sw(page, 'grain').check();
  await page.keyboard.press('Escape');
  const count = page.locator('#studio-lab .lab-button__count');
  await expect(count).toHaveText('· 1');
  await expect(count).toBeVisible();
  await page.locator('#studio-lab').scrollIntoViewIfNeeded();
  const r = await page.locator('#studio-lab').boundingBox();
  expect(r.height).toBeGreaterThanOrEqual(44);
  expect(r.x).toBeGreaterThanOrEqual(0);
  expect(r.x + r.width).toBeLessThanOrEqual(375);
  await shot(page, 'studio-375x667-lab-1');
});

// ---------- scenes, Edit Again ----------
test('scene saved without view; Edit Again restores the filters, strengths and Living grain, with X-ray off', async ({ page }) => {
  await openApp(page);
  await upload(page);
  await settle(page);
  await pickStyle(page, 'draft', 'stipple');
  await page.locator('#layer-add').click();
  await page.locator('#add-group-retro').check();
  await page.locator('#add-style-vhs').click();
  await setSlider(page, 'strength', 60);
  await openLab(page);
  await sw(page, 'grain').check();
  await sw(page, 'xray').check();
  await settle(page);
  await page.locator('#save').click();
  await expect.poll(async () => (await items(page)).length).toBe(1);
  const [item] = await items(page);
  expect('view' in item.scene).toBe(false);
  expect(item.scene.layers.map((l) => [l.style, l.strength])).toEqual([['stipple', 100], ['vhs', 60]]);
  expect(item.layers.map((l) => l.style)).toEqual(['stipple', 'vhs']);
  expect(item.title).toBe(`Stipple + VHS photo, ${await today(page)}`);
  // change everything, then Edit Again
  await sw(page, 'grain').uncheck();
  await page.getByRole('button', { name: 'Remove VHS' }).click();
  await page.locator('#nav-gallery').click();
  const card = page.locator('#gallery-grid .card').first();
  await card.click();
  await expect(page.locator('#detail-meta')).toContainText('Living grain');
  await page.locator('#detail-edit').click();
  await expect(page.locator('#studio')).toBeVisible();
  await expect.poll(() => stack(page)).toBe('stipple@100|vhs@60');
  expect(await page.evaluate(() => globalThis.__sketchStudio.state.lab)).toMatchObject({ grain: { living: true }, view: 'final' });
  await expect(sw(page, 'grain')).toBeChecked();
  await expect(sw(page, 'xray')).not.toBeChecked();
  await expect(page.locator('#layer-tray .layer-pill.is-selected .layer-pill__select')).toBeFocused();
});

// ---------- G-03 + Sable pill size ----------
test('G-03: pill accessible name is exactly "Glow, filter 2 of 2, strength 70 %"; the hidden name span does not change pill size (Sable)', async ({ page }) => {
  await openApp(page);
  await goLive(page);
  await addFilter(page, 'glow', 'y2k');
  await setSlider(page, 'strength', 70);
  const pill = page.locator('#layer-tray .layer-pill__select', { hasText: 'Glow' });
  await expect(pill).toHaveAccessibleName('Glow, filter 2 of 2, strength 70 %');
  await expect(page.locator('#layer-tray .layer-pill__select').first()).toHaveAccessibleName('Pencil, filter 1 of 2, strength 100 %');
  const sizes = await page.evaluate(() => [...document.querySelectorAll('#layer-tray .layer-pill__select')].map((b) => {
    const r1 = b.getBoundingClientRect();
    const said = b.querySelector('.layer-pill__said');
    const rs = said.getBoundingClientRect();
    said.remove();                                           // without the G-03 span…
    const r2 = b.getBoundingClientRect();
    b.append(said);
    return { w: [r1.width, r2.width], h: [r1.height, r2.height], said: [rs.width, rs.height] };
  }));
  for (const s of sizes) {
    expect(s.w[0], 'width unchanged by the hidden name').toBeCloseTo(s.w[1], 1);
    expect(s.h[0], 'height unchanged by the hidden name').toBeCloseTo(s.h[1], 1);
    expect(s.said[0] * s.said[1], 'visually-hidden span is 1 px or less').toBeLessThanOrEqual(1);
    expect(s.h[0]).toBeGreaterThanOrEqual(44);
  }
  test.info().annotations.push({ type: 'pill sizes', description: JSON.stringify(sizes) });
});

// ---------- Live layout: G-02, O-G1 ----------
for (const [w, h] of [[320, 568], [375, 667], [390, 844]]) {
  test(`G-02 recheck ${w}×${h}: with Adjust open, Exit Live is tappable and the sheet stays on screen; same with the Lab sheet`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });
    await openApp(page);
    await goLive(page);
    await page.locator('#live-adjust').click();
    await expect(page.locator('#live-adjust')).toHaveAttribute('aria-expanded', 'true');
    const r = await page.evaluate(() => {
      const b = document.getElementById('live-exit'), x = b.getBoundingClientRect();
      const top = document.elementFromPoint(x.left + x.width / 2, x.top + x.height / 2);
      const sh = document.getElementById('live-sheet').getBoundingClientRect();
      return { exitHit: b.contains(top), sheetTop: Math.round(sh.top), sheetBottom: Math.round(sh.bottom), vh: innerHeight };
    });
    test.info().annotations.push({ type: 'layout', description: JSON.stringify(r) });
    expect(r.exitHit, 'Exit Live under its own centre').toBe(true);
    expect(r.sheetTop).toBeGreaterThanOrEqual(0);
    expect(r.sheetBottom).toBeLessThanOrEqual(r.vh);
    await page.locator('#live-exit').click();                     // a real tap works
    await expect(page.locator('#live')).toBeHidden();
    await shot(page, `g02-${w}x${h}-after-exit`);
  });
}

test('O-G1 recheck 844×390: Strength, Detail and Contrast reachable in the right column without scrolling the sheet (no-mode style)', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await openApp(page);
  await goLive(page);
  const r = await page.evaluate(() => {
    const sheet = document.getElementById('live-sheet'), sr = sheet.getBoundingClientRect();
    const out = { scrollTop: sheet.scrollTop, sheet: [Math.round(sr.top), Math.round(sr.bottom)], vh: innerHeight };
    for (const id of ['strength', 'detail', 'contrast']) {
      const e = document.getElementById(id), b = e.getBoundingClientRect();
      const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
      out[id] = { top: Math.round(b.top), bottom: Math.round(b.bottom), hit: hit === e };
    }
    return out;
  });
  test.info().annotations.push({ type: 'O-G1', description: JSON.stringify(r) });
  await shot(page, 'og1-844x390');
  for (const id of ['strength', 'detail', 'contrast']) {
    expect.soft(r[id].hit, `${id} is visible and hittable without scrolling (${JSON.stringify(r[id])})`).toBe(true);
  }
});

// ---------- axe with the Lab open ----------
test.describe('axe with the Lab open', () => {
  test.use({ bypassCSP: true });
  const AXE = new URL('../node_modules/axe-core/axe.min.js', import.meta.url).pathname;
  const run = (page, sel) => page.evaluate(async (s) => {
    const r = await globalThis.axe.run(document.querySelector(s), { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } });
    return r.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.map((n) => n.target.join(' ')).slice(0, 4) }));
  }, sel);
  for (const [w, h] of [[1280, 800], [390, 844]]) {
    test(`Studio + Live with the Lab open, X-ray and Living grain on, Compare open: 0 serious/critical (${w}×${h}, light + dark)`, async ({ page }) => {
      await page.setViewportSize({ width: w, height: h });
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await openApp(page);
      await upload(page);
      await settle(page);
      await page.addScriptTag({ path: AXE });
      const found = [];
      for (const scheme of ['light', 'dark']) {
        await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
        const where = await openLab(page);
        if (!(await sw(page, 'grain').isChecked())) await sw(page, 'grain').check();
        if (!(await sw(page, 'xray').isChecked())) await sw(page, 'xray').check();
        await settle(page);
        for (const v of await run(page, where === 'section' ? '#view-studio' : '#lab-sheet')) found.push({ scheme, where: `studio ${where}`, ...v });
        await shot(page, `axe-studio-lab-${w}x${h}-${scheme}`);
        if (where === 'sheet') await page.keyboard.press('Escape');
        await page.locator('#compare').click();
        for (const v of await run(page, '#stage')) found.push({ scheme, where: 'studio compare', ...v });
        await page.keyboard.press('Escape');
      }
      await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
      await page.locator('#studio-go-live').click();
      await expect(page.locator('#shutter')).toHaveAttribute('aria-disabled', 'false', { timeout: 20_000 });
      await openLab(page, { live: true });
      for (const v of await run(page, w < 800 ? '#lab-sheet' : '#live')) found.push({ scheme: 'light', where: 'live lab', ...v });
      await shot(page, `axe-live-lab-${w}x${h}`);
      test.info().annotations.push({ type: 'axe', description: JSON.stringify(found) });
      console.log(`axe Lab ${w}x${h}:`, JSON.stringify(found));
      expect(found.filter((v) => v.impact === 'serious' || v.impact === 'critical')).toEqual([]);
    });
  }
});
