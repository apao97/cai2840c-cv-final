// Wave F e2e (qa-test-engineer): grouped style picker, per-style slider memory, Digicam stamp,
// Polaroid size, save titles, delete focus, LensLab Studio name, screenshots, canvas stability.
// Updated for Wave G (G-D5, flows.md §2.4): the group switch only SHOWS a group's chips; a chip tap
// changes the selected filter. So pickGroup() = show the group + tap its first chip.
// Contract: docs/handoffs/F-contract.md; copy: docs/design/flows.md; DOM: docs/handoffs/F-web-platform-engineer.md.
// With OPENCV_STUB=1 these prove UI/worker/DB wiring only, not real OpenCV looks.
import { test, expect } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { openApp as open0, upload, canvasStats, setSlider, trackRenders, settle } from './util.mjs';

/** openApp + render tracking: every wait below is "engine idle and the latest render drawn". */
async function openApp(page, path) { const e = await open0(page, path); await trackRenders(page); return e; }
const waitForChange = (page) => settle(page);
import { makePng } from '../helpers/png.mjs';
import { STYLES, GROUPS, stylesInGroup } from '../../src/style-catalog.js';

const SHOTS = new URL('../screenshots/wave-f/', import.meta.url);
mkdirSync(SHOTS, { recursive: true });

const settings = (page) => page.evaluate(() => globalThis.__sketchStudio.db.getSettings());
const items = (page) => page.evaluate(() => globalThis.__sketchStudio.db.listSketches());
const groupOf = (id) => STYLES.find((x) => x.id === id).group;
/** Show a group's chips only (Wave G: changes no filter). */
const showGroup = (page, g) => page.locator(`#style-group-${g}`).check();
/** Tap a style's chip (showing its group first): changes the selected filter's style. */
async function pickStyle(page, id) {
  await showGroup(page, groupOf(id));
  await page.locator(`#style-${id}`).check();
}
/** Wave F "choose a group" = show the group and tap its first chip. */
const pickGroup = (page, g) => pickStyle(page, stylesInGroup(g)[0].id);
const selectedStyle = (page) => page.evaluate(() => { const s = globalThis.__sketchStudio.state; return s.stack[s.selected].style; });
async function save(page) {
  const before = await page.evaluate(() => globalThis.__sketchStudio.db.countSketches());
  await page.locator('#save').click();
  await expect.poll(() => page.evaluate(() => globalThis.__sketchStudio.db.countSketches()), { timeout: 30_000 }).toBe(before + 1);
}
/** Upload through a real File with a chosen lastModified (setInputFiles can't set it). */
async function uploadWithDate(page, lastModified, w = 320, h = 240) {
  const bytes = [...makePng(w, h)];
  await page.evaluate(({ bytes, lastModified }) => {
    const f = new File([new Uint8Array(bytes)], 'dated.png', { type: 'image/png', lastModified });
    const dt = new DataTransfer(); dt.items.add(f);
    const input = document.getElementById('file-input');
    input.files = dt.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }, { bytes, lastModified });
  await expect(page.locator('#studio')).toBeVisible();
}

test('<title>, brand and page copy say LensLab Studio (no "Sketch Studio" left on screen)', async ({ page }) => {
  await openApp(page);
  await expect(page).toHaveTitle(/LensLab Studio/);
  const text = await page.evaluate(() => document.body.innerText + ' ' + [...document.querySelectorAll('[aria-label],[title],[alt]')].map((e) => e.getAttribute('aria-label') + e.getAttribute('title') + e.getAttribute('alt')).join(' '));
  expect(text).toContain('LensLab Studio');
  expect(text).not.toMatch(/Sketch Studio|sketch engine|Sketch updated/);
});

test('chips per group: catalog order, legend, hint line, mode toggle only where the style has modes', async ({ page }) => {
  await openApp(page);
  await upload(page);
  await waitForChange(page, 0);
  const picker = page.locator('#style-picker');
  for (const g of [...GROUPS].reverse()) {
    // Showing a group changes nothing: the legend still names the selected filter (Pencil).
    await showGroup(page, g.id);
    await expect(picker).toHaveAttribute('data-group', g.id);
    await expect(picker.locator('legend')).toHaveText('Style for Pencil');
    expect(await selectedStyle(page)).toBe('pencil');
    expect(await picker.locator('input[name="style"]:checked').count()).toBe(g.id === 'sketch' ? 1 : 0);
  }
  for (const g of GROUPS) {
    await pickGroup(page, g.id);
    await expect(picker).toHaveAttribute('data-group', g.id);
    await expect(picker.locator('legend')).toHaveText(`Style for ${stylesInGroup(g.id)[0].label}`);
    const ids = await picker.locator('input[name="style"]').evaluateAll((els) => els.map((e) => e.value));
    expect(ids).toEqual(stylesInGroup(g.id).map((s) => s.id));
    for (const s of stylesInGroup(g.id)) {
      await expect(page.getByRole('radio', { name: s.label, exact: true })).toBeVisible();
      await expect(page.locator(`#style-${s.id}`)).toHaveAttribute('aria-describedby', `hint-${s.id}`);
      await expect(page.locator(`#hint-${s.id}`)).toHaveText(s.hint);
    }
    const first = stylesInGroup(g.id)[0];
    await expect(page.locator(`#style-${first.id}`)).toBeChecked();
    await expect(page.locator('#style-hint')).toHaveText(first.hint);
    await expect(page.locator('#style-hint')).toHaveAttribute('aria-hidden', 'true');
    await expect(page.locator('#stage')).toHaveClass(['sketch', 'draft'].includes(g.id) ? /^(?!.*stage--photo).*$/ : /stage--photo/);   // H: drawings keep paper
  }
  // modes: only ink and digicam
  for (const s of STYLES) {
    await pickStyle(page, s.id);
    if (s.modes) {
      await expect(page.locator('#style-mode')).toBeVisible();
      await expect(page.locator('#style-mode-legend')).toHaveText(s.modeLegend);
      await expect(page.locator(`#${s.id}-${s.modes[0].value}`)).toBeChecked();
    } else {
      await expect(page.locator('#style-mode')).toBeHidden();
      await expect(page.locator('#style-mode-help')).toBeHidden();
    }
  }
  expect(await page.locator('[title]').count(), 'no title tooltips (flows.md §2.4)').toBe(0);
});

test('group switch by keyboard: focus stays on the group radio, chips change, the filter does NOT (Wave G)', async ({ page }) => {
  await openApp(page);
  await upload(page);
  await waitForChange(page, 0);
  const done = () => page.evaluate(() => globalThis.__qa.done);
  const before = await done();
  await page.locator('#style-group-sketch').focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#style-group-y2k')).toBeChecked();
  await expect(page.locator('#style-picker')).toHaveAttribute('data-group', 'y2k');
  await expect(page.locator('#style-group-y2k')).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#style-group-retro')).toBeFocused();
  await expect(page.locator('#style-picker')).toHaveAttribute('data-group', 'retro');
  await page.waitForTimeout(400);
  expect(await selectedStyle(page), 'group switch keeps the filter').toBe('pencil');
  expect(await done(), 'group switch starts no render').toBe(before);
  await expect(page.locator('#announcer')).not.toContainText('selected');   // Wave F announcement retired (flows.md §2.4)
  await expect(page.locator('#style-picker legend')).toHaveText('Style for Pencil');
  await expect(page.locator('#announcer')).toHaveAttribute('aria-live', 'polite');
  // arrow keys inside the chip grid change the selected filter's style
  await page.locator('#style-sepia').focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#style-vhs')).toBeChecked();
  await expect(page.locator('#style-vhs')).toBeFocused();
  expect(await selectedStyle(page)).toBe('vhs');
  await expect(page.locator('#style-picker legend')).toHaveText('Style for VHS');
  await expect(page.locator('#layer-tray .layer-pill.is-selected .layer-pill__name')).toHaveText('VHS');
  await waitForChange(page);
});

test('each style labels its sliders: label text, accessible name, aria-valuetext', async ({ page }) => {
  await openApp(page);
  await upload(page);
  await waitForChange(page, 0);
  for (const s of STYLES) {
    await pickStyle(page, s.id);
    await expect(page.locator('#detail-label')).toHaveText(s.sliders[0]);
    await expect(page.locator('#contrast-label')).toHaveText(s.sliders[1]);
    await expect(page.locator('#detail')).toHaveAccessibleName(s.sliders[0]);
    await expect(page.locator('#contrast')).toHaveAccessibleName(s.sliders[1]);
    await expect(page.locator('#detail')).toHaveAttribute('aria-valuetext', `${s.sliders[0]} 50 of 100`);
    await expect(page.locator('#contrast')).toHaveAttribute('aria-valuetext', `${s.sliders[1]} 50 of 100`);
    await expect(page.locator('#detail-help')).toHaveText(s.help[0]);
  }
  await page.locator('#detail').focus();
  await page.keyboard.press('PageUp');
  await expect(page.locator('#detail')).toHaveAttribute('aria-valuetext', 'Dots 60 of 100');    // last style = Stipple (Draft, Wave H)
});

test('per-style slider memory survives switching and a full reload; Reset clears the current style only', async ({ page }) => {
  await openApp(page);
  await upload(page);
  await waitForChange(page);
  await setSlider(page, 'detail', 80);                        // pencil Detail 80
  await waitForChange(page);
  await pickStyle(page, 'ink');
  await page.locator('#ink-fill').check();                    // ink mode Fill
  await pickStyle(page, 'digicam');
  await page.locator('#digicam-clean').check();
  await setSlider(page, 'detail', 70);                        // digicam Grain 70, mode clean
  await pickStyle(page, 'vhs');
  await expect(page.locator('#contrast')).toHaveAttribute('aria-valuetext', 'Bleed 50 of 100');   // untouched → 50
  await setSlider(page, 'contrast', 30);                      // vhs Bleed 30
  // switching back shows each style's own values (Wave G: no "last used in group" — tap the chip)
  await pickStyle(page, 'ink');
  await expect(page.locator('#ink-fill')).toBeChecked();
  await pickStyle(page, 'pencil');
  await expect(page.locator('#detail')).toHaveValue('80');
  await pickStyle(page, 'vhs');
  await expect(page.locator('#contrast')).toHaveValue('30');
  // Wave H (H-D4): slider memory is per side → styleParams.background.<id>
  await expect.poll(async () => (await settings(page)).styleParams?.background?.vhs?.contrast, { timeout: 5_000 }).toBe(30);
  await expect.poll(async () => (await settings(page)).stack, { timeout: 5_000 }).toEqual([{ style: 'vhs', strength: 100 }]);

  await page.reload();
  await openApp(page);
  await upload(page);
  await waitForChange(page);
  await expect(page.locator('#style-group-retro')).toBeChecked();
  await expect(page.locator('#style-vhs')).toBeChecked();
  await expect(page.locator('#contrast')).toHaveAttribute('aria-valuetext', 'Bleed 30 of 100');
  await pickStyle(page, 'pencil');
  await expect(page.locator('#detail')).toHaveAttribute('aria-valuetext', 'Detail 80 of 100');
  await pickStyle(page, 'ink');
  await expect(page.locator('#ink-fill')).toBeChecked();

  // Reset scope (Wave G: Strength → 100 too): Digicam → 50/50 but stays "No stamp"; Pencil keeps 80; VHS keeps 30.
  await pickStyle(page, 'digicam');
  await expect(page.locator('#detail')).toHaveValue('70');
  await expect(page.locator('#digicam-clean')).toBeChecked();
  await setSlider(page, 'strength', 40);
  await expect(page.locator('#reset-sliders')).toHaveAccessibleName('Reset Digicam settings');
  await page.locator('#reset-sliders').click();
  await expect(page.locator('#detail')).toHaveValue('50');
  await expect(page.locator('#contrast')).toHaveValue('50');
  await expect(page.locator('#strength')).toHaveValue('100');
  await expect(page.locator('#detail')).toHaveAttribute('aria-valuetext', 'Grain 50 of 100');
  await expect(page.locator('#digicam-clean')).toBeChecked();
  await pickStyle(page, 'pencil');
  await expect(page.locator('#detail')).toHaveValue('80');
  await pickStyle(page, 'vhs');
  await expect(page.locator('#contrast')).toHaveValue('30');
});

test('Digicam date stamp: from file.lastModified, saved as params.stampText, kept by Edit Again; No stamp removes it', async ({ page }) => {
  await openApp(page);
  await uploadWithDate(page, new Date(2003, 6, 14, 12).getTime());   // 14 Jul 2003 → "'03 07 14"
  let s = await waitForChange(page, 0);
  await pickGroup(page, 'y2k');
  s = await settle(page);
  await expect(page.locator('#style-digicam')).toBeChecked();
  await expect(page.locator('#digicam-stamp')).toBeChecked();
  const corner = () => page.evaluate(() => {
    const c = document.getElementById('preview-canvas');
    const d = c.getContext('2d').getImageData(Math.floor(c.width * 0.6), Math.floor(c.height * 0.75), Math.ceil(c.width * 0.4), Math.ceil(c.height * 0.25)).data;
    let orange = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 200 && d[i + 1] > 100 && d[i + 1] < 175 && d[i + 2] < 90) orange++;
    return orange;
  });
  const withStamp = await corner();
  await page.locator('#digicam-clean').check();
  await waitForChange(page, s.hash);
  const without = await corner();
  expect(withStamp, 'orange stamp pixels bottom-right (stub putText)').toBeGreaterThan(without + 20);
  await page.locator('#digicam-stamp').check();
  await waitForChange(page, (await canvasStats(page)).hash);
  await save(page);
  let [item] = await items(page);
  expect(item.style).toBe('digicam');
  expect(item.params).toMatchObject({ mode: 'stamp', stampText: "'03 07 14", detail: 50, contrast: 50 });
  // Edit Again reuses the saved stamp even though the original Blob has no lastModified.
  await page.locator('#nav-gallery').click();
  await page.locator('#gallery-grid .card').first().click();
  await expect(page.locator('#detail-meta')).toContainText('Digicam photo · Grain 50 · Glow 50 · Date stamp');
  await page.locator('#detail-edit').click();
  await expect(page.locator('#studio')).toBeVisible();
  await expect(page.locator('#style-digicam')).toBeChecked();
  // Wave G (flows.md §2.8): Edit Again restores the whole stack and focuses the top filter's pill
  await expect(page.locator('#layer-tray .layer-pill.is-selected .layer-pill__select')).toBeFocused();
  await expect(page.locator('#layer-tray .layer-pill.is-selected .layer-pill__name')).toHaveText('Digicam');
  await waitForChange(page, 0);
  await save(page);
  [item] = await items(page);
  expect(item.params.stampText).toBe("'03 07 14");
  // Clean mode saves no stampText
  await page.locator('#digicam-clean').check();
  await waitForChange(page, (await canvasStats(page)).hash);
  await save(page);
  [item] = await items(page);
  expect(item.params.mode).toBe('clean');
  expect(item.params.stampText).toBeUndefined();
});

test('Polaroid: canvas and saved image are larger than the input (border); Compare keeps the canvas size', async ({ page }) => {
  await openApp(page);
  await upload(page, 640, 480);
  let s = await waitForChange(page, 0);
  expect([s.w, s.h]).toEqual([640, 480]);
  await pickGroup(page, 'retro');
  s = await settle(page);
  await expect(page.locator('#style-polaroid')).toBeChecked();
  // 640×480: side = round(0.06·480) = 29, bottom = round(0.24·480) = 115 → 698 × 624
  expect([s.w, s.h]).toEqual([698, 624]);
  // Compare (H-D2): open the split-wipe, move it to End (= all original): the original is drawn centred
  // in the larger Polaroid canvas, and the canvas keeps its size.
  await page.locator('#compare').click();
  const handle = page.locator('#stage .wipe__handle');
  await expect(handle).toBeFocused();
  await page.keyboard.press('End');
  await expect(handle).toHaveAttribute('aria-valuetext', 'All original');
  const during = await canvasStats(page);
  expect([during.w, during.h], 'Compare does not resize the canvas').toEqual([698, 624]);
  const centre = await page.evaluate(() => {
    const c = document.getElementById('preview-canvas'), ctx = c.getContext('2d');
    const { state } = globalThis.__sketchStudio;
    const a = ctx.getImageData(349, 312, 1, 1).data, o = state.photo.preview.data, i = (240 * 640 + 320) * 4;
    return { canvas: [...a].slice(0, 3), original: [o[i], o[i + 1], o[i + 2]] };
  });
  expect(centre.canvas, 'original drawn centred').toEqual(centre.original);
  await page.keyboard.press('Escape');
  await expect(page.locator('#compare')).toHaveAttribute('aria-pressed', 'false');
  const after = await canvasStats(page);
  expect(after.hash, 'closing Compare restores the result').toBe(s.hash);
  await save(page);
  const [item] = await items(page);
  expect([item.width, item.height]).toEqual([698, 624]);
});

test.describe('save titles in en-GB', () => {
  test.use({ locale: 'en-GB' });
  test('save title "VHS photo, <D Mon YYYY>", matching card name and detail line', async ({ page }) => {
    await openApp(page);
    await upload(page);
    await waitForChange(page, 0);
    await pickStyle(page, 'vhs');
    await waitForChange(page, (await canvasStats(page)).hash);
    await save(page);
    const date = await page.evaluate(() => new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }));
    expect(date).toMatch(/^\d{1,2} [A-Z][a-z]{2,3} \d{4}$/);
    const [item] = await items(page);
    expect(item.title).toBe(`VHS photo, ${date}`);
    await page.locator('#nav-gallery').click();
    const card = page.locator('#gallery-grid .card').first();
    await expect(card).toHaveAccessibleName(`VHS photo, saved ${date}`);         // default title not read twice
    await expect(card.locator('.card__title')).toHaveText(`VHS photo, ${date}`);
    await card.click();
    await expect(page.locator('#detail-title')).toHaveText(`VHS photo, ${date}`);
    await expect(page.locator('#detail-meta')).toHaveText(`VHS photo · Noise 50 · Bleed 50 · ${date}`);
    await page.locator('#detail-rename').click();
    await page.locator('#rename-input').fill('Beach day');
    await page.keyboard.press('Enter');
    await page.locator('#detail-close').click();
    await expect(page.locator('#gallery-grid .card').first()).toHaveAccessibleName(`VHS photo, saved ${date}: Beach day`);
    // a sketch style keeps the "sketch" noun
    await page.locator('#nav-studio').click();
    await pickGroup(page, 'sketch');
    await waitForChange(page, (await canvasStats(page)).hash);
    await save(page);
    expect((await items(page))[0].title).toBe(`Pencil sketch, ${date}`);
  });
});

test('delete focus order: next card, else previous card, else Go to Studio; toast uses the noun', async ({ page }) => {
  // BUG F-01 fixed in src/app.js (Delete sets skipDetailRefocus so the dialog's close handler keeps the target).
  await openApp(page);
  await upload(page);
  await waitForChange(page, 0);
  await save(page);                                  // oldest: Pencil sketch
  await pickGroup(page, 'retro');
  await waitForChange(page, (await canvasStats(page)).hash);
  await save(page);                                  // Polaroid photo
  await pickStyle(page, 'noir');
  await waitForChange(page, (await canvasStats(page)).hash);
  await save(page);                                  // newest: Noir photo
  await page.locator('#nav-gallery').click();
  const cards = page.locator('#gallery-grid li:not([hidden]) .card');
  await expect(cards).toHaveCount(3);
  const names = await cards.evaluateAll((els) => els.map((e) => e.getAttribute('aria-label').split(',')[0]));
  expect(names).toEqual(['Noir photo', 'Polaroid photo', 'Pencil sketch']);
  // middle → next (Pencil)
  await cards.nth(1).click();
  await page.locator('#detail-delete').click();
  await expect(page.locator('.toast').filter({ hasText: 'Photo deleted' })).toBeVisible();
  await page.waitForTimeout(300);                    // let the dialog's async close event run
  await expect.soft(page.locator(':focus'), 'middle deleted → next card').toHaveAttribute('aria-label', /^Pencil sketch/, { timeout: 2_000 });
  // last → previous (Noir)
  await page.locator('#gallery-grid li:not([hidden]) .card').nth(1).click();
  await page.locator('#detail-delete').click();
  await page.waitForTimeout(300);
  await expect.soft(page.locator(':focus'), 'last deleted → previous card').toHaveAttribute('aria-label', /^Noir photo/, { timeout: 2_000 });
  // only one → Go to Studio
  await page.locator('#gallery-grid li:not([hidden]) .card').first().click();
  await page.locator('#detail-delete').click();
  await page.waitForTimeout(300);
  await expect.soft(page.locator('#go-studio'), 'only card deleted → Go to Studio').toBeFocused({ timeout: 2_000 });
});

test('screenshots: picker for all three groups, light and dark', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openApp(page);
  await upload(page);
  await waitForChange(page, 0);
  for (const scheme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
    for (const g of GROUPS) {
      await pickGroup(page, g.id);
      await waitForChange(page, (await canvasStats(page)).hash).catch(() => {});
      await page.mouse.move(0, 0);
      await page.locator('#controls').screenshot({ path: new URL(`picker-${g.id}-${scheme}.png`, SHOTS).pathname, animations: 'disabled' });
    }
    await page.screenshot({ path: new URL(`full-retro-${scheme}.png`, SHOTS).pathname, animations: 'disabled' });
  }
  // focus ring + checked state on a chip (keyboard)
  await page.emulateMedia({ colorScheme: 'light' });
  await showGroup(page, 'retro');                              // the loop ended on Draft (Wave H)
  await page.locator('#style-noir').focus();
  await page.keyboard.press('ArrowLeft');
  await page.locator('#style-picker').screenshot({ path: new URL('chips-focus-light.png', SHOTS).pathname });
  await page.emulateMedia({ forcedColors: 'active' });
  await page.locator('#style-picker').screenshot({ path: new URL('chips-forced-colors.png', SHOTS).pathname });
});

const STEPS = [['g', 'y2k'], ['g', 'retro'], ['g', 'sketch'], ['s', 'ink'], ['s', 'pencil'], ['g', 'y2k'], ['s', 'digicam'], ['s', 'flash']];
/** Switch through STEPS while scrolled to the bottom; returns the reference and every measurement. */
async function measureSwitches(page, width) {
  await page.setViewportSize({ width, height: width < 800 ? 844 : 900 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openApp(page);
  await upload(page);
  await waitForChange(page, 0);
  const pos = () => page.evaluate(() => {
    const c = document.getElementById('preview-canvas').getBoundingClientRect();
    const st = document.getElementById('stage').getBoundingClientRect();
    return { stageTop: Math.round(st.top + scrollY), stageH: Math.round(st.height), canvasTop: Math.round(c.top + scrollY),
      canvasH: Math.round(c.height), vy: Math.round(c.top), docH: document.documentElement.scrollHeight,
      canvasPx: document.getElementById('preview-canvas').width + 'x' + document.getElementById('preview-canvas').height };
  });
  const bottom = () => page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
  await bottom();
  const ref = await pos();
  const seen = [];
  for (const step of STEPS) {
    const sel = step[0] === 'g' ? `#style-group-${step[1]}` : `#style-${step[1]}`;
    await page.locator(sel).evaluate((e) => { e.checked = true; e.dispatchEvent(new Event('change', { bubbles: true })); });
    await settle(page);
    const p = await pos();                         // NOT re-scrolled: shows what the user sees
    await bottom();
    seen.push({ step: step.join(':'), ...p });
  }
  test.info().annotations.push({ type: 'positions', description: JSON.stringify({ ref, seen }) });
  return { ref, seen };
}

for (const width of [320, 390, 1280]) {
  test(`stage and canvas do not move when switching groups / Ink↔Pencil at ${width} px`, async ({ page }) => {
    const { ref, seen } = await measureSwitches(page, width);
    for (const p of seen) {
      expect.soft(p.stageTop, `${width}px ${p.step}: stage top in document`).toBe(ref.stageTop);
      // Polaroid (retro default) is larger than its input by decision, so the canvas/stage may change
      // shape there; every other step must keep the canvas exactly where it was.
      if (p.step !== 'g:retro') {
        expect.soft(p.canvasTop, `${width}px ${p.step}: canvas top in document`).toBe(ref.canvasTop);
        expect.soft(p.stageH, `${width}px ${p.step}: stage height`).toBe(ref.stageH);
      }
    }
    await page.screenshot({ path: new URL(`stage-${width}.png`, SHOTS).pathname });
  });
}

for (const width of [320, 390]) {
  test(`stacked layout ${width} px: page height stays put across styles, so the canvas never jumps on screen when scrolled to the bottom`, async ({ page }) => {
    // BUG F-02 (fixed by Sable): #style-mode and #style-mode-help both keep their slots when hidden
    // in the stacked layout (styles.css, ≤ 860 px), so the page height no longer changes.
    const { ref, seen } = await measureSwitches(page, width);
    for (const p of seen) {
      if (p.step === 'g:retro') continue;          // Polaroid size change is accepted
      expect.soft(p.docH, `${width}px ${p.step}: page height`).toBe(ref.docH);
      expect.soft(p.vy, `${width}px ${p.step}: canvas top on screen`).toBe(ref.vy);
    }
  });
}

test.describe('axe (WCAG 2.1 A/AA) on the studio with each group', () => {
  test.use({ bypassCSP: true });                     // to inject axe-core (test-only; the app CSP is unchanged)
  test('no serious or critical axe violations in the picker, light and dark', async ({ page }) => {
    await openApp(page);
    await upload(page);
    await waitForChange(page, 0);
    await page.addScriptTag({ path: new URL('../node_modules/axe-core/axe.min.js', import.meta.url).pathname });
    const found = [];
    for (const scheme of ['light', 'dark']) {
      await page.emulateMedia({ colorScheme: scheme });
      for (const g of GROUPS) {
        await pickGroup(page, g.id);
        await expect(page.locator('#updating-chip')).toBeHidden({ timeout: 20_000 });
        const res = await page.evaluate(async () => {
          const r = await globalThis.axe.run(document.getElementById('view-studio'), { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } });
          return r.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.map((n) => n.target.join(' ')).slice(0, 5), summary: v.nodes[0]?.failureSummary }));
        });
        for (const v of res) found.push({ scheme, group: g.id, ...v });
      }
    }
    test.info().annotations.push({ type: 'axe', description: JSON.stringify(found) });
    console.log('axe violations:', JSON.stringify(found, null, 1));
    expect(found.filter((v) => v.impact === 'serious' || v.impact === 'critical')).toEqual([]);
  });
});
