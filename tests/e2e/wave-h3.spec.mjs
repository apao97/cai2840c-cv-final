// Wave H3 "Colour & sharing" e2e: Colour palette (swatches, copy, Looks that match + Undo, saved with the
// photo, shown in the detail sheet), Recipes (save, list, download file, copy link, open a #r= link →
// S9 with Not Now focused, paste errors, delete + Undo, Save as Recipe from the detail sheet), and
// Boomerang & Speed in the video review sheet. H-contract §3a–3c, H-D5, H-D6; flows §7.10–7.12.
// OPENCV_STUB=1: wiring only (the stub has no cv.kmeans, so the JS k-means fallback runs).
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { upload, settle } from './util.mjs';
import { openApp, goLive, items, record } from './live-helpers.mjs';

test.use({ permissions: ['camera', 'microphone', 'clipboard-read', 'clipboard-write'] });

const ann = (page) => page.locator('#announcer');
const toastText = (page) => page.locator('#toasts .toast__text');
const stack = (page) => page.evaluate(() => globalThis.__sketchStudio.state.stack.map((l) => `${l.style}@${l.strength}`).join('|'));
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
async function openRecipes(page) {
  await openLab(page);
  const t = page.locator('#lab-recipes');
  if ((await t.getAttribute('aria-expanded')) !== 'true') await t.click();
  await expect(page.locator('#lab-recipes-body')).toBeVisible();
}

// ---------- Colour palette ----------
test('Colour palette: swatches with hex + share in the name, copy to clipboard, Looks that match apply with Undo', async ({ page }) => {
  await openApp(page);
  await upload(page);
  await settle(page);
  await openLab(page);
  await expect(page.locator('#lab-colour-heading')).toHaveText('Colour');
  const sw = page.locator('#lab-palette');
  await expect(sw).toHaveAccessibleName('Colour palette');
  await sw.check();
  const swatches = page.locator('#palette-swatches .palette__swatch');
  await expect(swatches.first()).toBeVisible({ timeout: 15_000 });
  const n = await swatches.count();
  expect(n).toBeGreaterThan(0);
  expect(n).toBeLessThanOrEqual(5);
  await expect(swatches.first()).toHaveAccessibleName(/^Copy #[0-9A-F]{6}, \d+ percent of the picture$/);
  const hex = await swatches.first().locator('.palette__hex').textContent();
  await swatches.first().click();
  await expect(toastText(page).last()).toHaveText(`Copied ${hex}`);
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(hex);

  // Colours from Result (the default stack is Pencil: greys)
  await page.locator('#palette-from-result').check();
  await settle(page);
  await expect.poll(async () => (await swatches.locator('.palette__hex').allTextContents()).every((t) => {
    const r = parseInt(t.slice(1, 3), 16), g = parseInt(t.slice(3, 5), 16), b = parseInt(t.slice(5, 7), 16);
    return Math.max(r, g, b) - Math.min(r, g, b) <= 2;
  }), { timeout: 10_000 }).toBe(true);

  // Looks that match
  const looks = page.locator('#palette-looks .look-card');
  await expect(looks.first()).toBeVisible();
  expect(await looks.count()).toBeLessThanOrEqual(3);
  await expect(looks.first()).toHaveAccessibleName(/^(Golden hour|Midnight|Electric blue|Pastel day|Old soul|Clean paper) .+ · /);
  await expect(looks.first()).toHaveAccessibleDescription('Replaces your filters.');
  const before = await stack(page);
  const labBefore = await page.evaluate(() => JSON.stringify(globalThis.__sketchStudio.state.lab));
  await looks.first().click();
  await expect(toastText(page).last()).toHaveText(/^Applied /);
  await expect(looks.first()).toBeFocused();                         // focus stays on the look
  const after = await stack(page);
  expect(after).not.toBe(before);
  expect(after.split('|').every((l) => l.endsWith('@100'))).toBe(true);
  expect(await page.evaluate(() => JSON.stringify(globalThis.__sketchStudio.state.lab))).toBe(labBefore);   // H-D5: filters only
  await page.locator('#toasts .toast').last().getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => stack(page)).toBe(before);
});

test('palette is saved with the photo and shown as copyable swatches in the detail sheet', async ({ page }) => {
  await openApp(page);
  await upload(page);
  await settle(page);
  await openLab(page);
  await page.locator('#lab-palette').check();
  await expect(page.locator('#palette-swatches .palette__swatch').first()).toBeVisible({ timeout: 15_000 });
  const hexes = await page.locator('#palette-swatches .palette__hex').allTextContents();
  await page.locator('#save').click();
  await expect.poll(async () => (await items(page)).length).toBe(1);
  const [item] = await items(page);
  expect(item.palette).toEqual(hexes);
  await page.locator('#nav-gallery').click();
  await page.locator('#gallery-grid .card').first().click();
  await expect(page.locator('#detail-palette')).toBeVisible();
  await expect(page.locator('#detail-palette .palette__swatch')).toHaveCount(hexes.length);
  await expect(page.locator('#detail-palette .palette__swatch').first()).toHaveAccessibleName(`Copy ${hexes[0]}`);
});

// ---------- Recipes ----------
test('Recipes: save the current look, list it, download the file, copy a link; delete with Undo', async ({ page }) => {
  await openApp(page);
  await upload(page);
  await settle(page);
  await openRecipes(page);
  await expect(page.locator('#recipe-empty')).toHaveText('No saved recipes yet.');
  await page.locator('#recipe-save-current').click();
  await expect(page.locator('#recipe-name')).toBeFocused();
  await expect(page.locator('#recipe-name')).toHaveValue('Pencil look');
  await page.locator('#recipe-name').fill('');
  await page.locator('#recipe-save-form button[type="submit"]').click();
  await expect(page.locator('#recipe-save-error')).toHaveText('Please enter a name.');
  await page.locator('#recipe-name').fill('My pencil');
  await page.keyboard.press('Enter');
  await expect(toastText(page).last()).toHaveText('Recipe saved');
  const row = page.locator('#recipe-list .recipe-row');
  await expect(row).toHaveCount(1);
  await expect(row.getByRole('button', { name: 'Use recipe My pencil' })).toBeVisible();
  const more = row.getByRole('button', { name: 'More for My pencil' });

  // Download File
  await more.click();
  await expect(more).toHaveAttribute('aria-expanded', 'true');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('menuitem', { name: 'Download File' }).click()]);
  expect(dl.suggestedFilename()).toBe('My pencil.lenslab.json');
  const json = JSON.parse(readFileSync(await dl.path(), 'utf8'));
  expect(json).toMatchObject({ app: 'lenslab', v: 1, name: 'My pencil' });
  expect(json.layers[0].style).toBe('pencil');
  expect('view' in json).toBe(false);

  // Copy Link
  await more.click();
  await page.getByRole('menuitem', { name: 'Copy Link' }).click();
  await expect(toastText(page).last()).toHaveText('Link copied. It shares your settings, not your photos.');
  const link = await page.evaluate(() => navigator.clipboard.readText());
  expect(link).toMatch(/#r=[zj][A-Za-z0-9_-]+$/);
  expect(link.length).toBeLessThanOrEqual(2000);

  // Esc closes the menu and returns focus to More
  await more.click();
  await page.keyboard.press('Escape');
  await expect(more).toBeFocused();
  await expect(more).toHaveAttribute('aria-expanded', 'false');

  // Delete + Undo
  await more.click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await expect(row).toHaveCount(0);
  await expect(toastText(page).last()).toHaveText('Recipe deleted');
  await page.locator('#toasts .toast').last().getByRole('button', { name: 'Undo' }).click();
  await expect(row).toHaveCount(1);
});

test('opening a #r= link: hash cleared at once, S9 summary with Not Now focused, Use Recipe applies, Undo restores', async ({ page }) => {
  await openApp(page);
  // build a link in the app itself
  const link = await page.evaluate(async () => {
    const m = await import('/src/recipe-link.js');
    const scene = { app: 'lenslab', v: 1, layers: [{ style: 'vhs', params: { detail: 50, contrast: 50 }, strength: 80 }, { style: 'glow', params: { detail: 50, contrast: 50 }, strength: 70 }],
      overlays: { on: true, kind: 'starburst', strength: 80 } };
    return (await m.makeLink(scene, { name: 'Party look', base: location.origin + '/?debug=1&classic=1' })).url;   // test hooks need ?debug=1
  });
  await page.goto(link);
  await expect.poll(() => page.evaluate(() => location.hash)).toBe('');
  const dlg = page.locator('#recipe-dialog');
  await expect(dlg).toBeVisible({ timeout: 20_000 });
  await expect(dlg.locator('#recipe-dialog-title')).toHaveText('Use this recipe?');
  await expect(dlg.locator('.recipe-confirm__name')).toHaveText('Party look');
  await expect(dlg).toContainText('Filters: VHS 80 %, Glow 70 %');
  await expect(dlg).toContainText('Effects: Face sparkle (Sparkles)');
  await expect(dlg).toContainText("This replaces your current filters and effects. Your photos aren't touched.");
  await expect(dlg).toContainText('Needs a one-time download of 0.2 MB.');
  await expect(page.locator('#recipe-dialog-cancel')).toBeFocused();
  await expect(dlg.getByRole('button', { name: /Use and Save/ })).toHaveCount(0);
  // Not Now keeps everything
  await page.keyboard.press('Escape');
  await expect(dlg).toBeHidden();
  expect(await stack(page)).toBe('pencil@100');
  // reload: no second ask (hash was cleared)
  await page.reload();
  await page.waitForTimeout(1500);
  await expect(dlg).toBeHidden();
  // open again and use it (no network for the finder: the effect switches itself off again)
  await page.route('**/vendor/models/**', (r) => r.abort('internetdisconnected'));
  await page.goto(link);
  await expect(dlg).toBeVisible({ timeout: 20_000 });
  await page.locator('#recipe-dialog-use').click();
  await expect(dlg).toBeHidden();
  await expect.poll(() => stack(page)).toBe('vhs@80|glow@70');
  await expect(page.locator('#toasts .toast__text', { hasText: 'Using Party look' })).toBeVisible();
  await page.locator('#toasts .toast', { hasText: 'Using Party look' }).getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => stack(page)).toBe('pencil@100');
});

test('broken links and bad pasted recipes show the flows §7.11 errors', async ({ page }) => {
  await page.goto('/?debug=1&classic=1#r=zAAAA');
  const dlg = page.locator('#recipe-dialog');
  await expect(dlg).toBeVisible({ timeout: 20_000 });
  await expect(dlg.locator('[role="alert"]')).toHaveText('This recipe link is incomplete. Ask for the link again, or use the recipe file.');
  await expect(page.locator('#recipe-dialog-use')).toBeHidden();
  await expect(page.locator('#recipe-dialog-cancel')).toHaveText('Close');
  await page.locator('#recipe-dialog-cancel').click();

  await openApp(page);
  await upload(page);
  await settle(page);
  await openRecipes(page);
  await page.locator('#recipe-paste').click();
  await page.locator('#recipe-paste-text').fill('{"layers":[{"style":"lava"},{"style":"noir"}]}');
  await page.locator('#recipe-paste-form button[type="submit"]').click();
  await expect(toastText(page).last()).toHaveText("This recipe uses styles this version doesn't have: lava.");
  await page.locator('#recipe-paste-text').fill('hello');
  await page.locator('#recipe-paste-form button[type="submit"]').click();
  await expect(toastText(page).last()).toHaveText("That isn't a LensLab recipe.");
  // a good paste → S9 → Use
  await page.locator('#recipe-paste-text').fill(JSON.stringify({ layers: [{ style: 'noir', strength: 90 }], name: 'Pasted' }));
  await page.locator('#recipe-paste-form button[type="submit"]').click();
  await expect(dlg).toBeVisible();
  await page.locator('#recipe-dialog-use').click();
  await expect.poll(() => stack(page)).toBe('noir@90');
  await expect(page.locator('#recipe-paste-form')).toBeHidden();
});

test('Open Recipe File applies after S9; Save as Recipe from the detail sheet adds "{title} look"', async ({ page }) => {
  await openApp(page);
  await upload(page);
  await settle(page);
  await openRecipes(page);
  const file = readFileSync(new URL('../../recipes/midnight-noir.lenslab.json', import.meta.url));
  await page.locator('#recipe-file').setInputFiles({ name: 'midnight-noir.lenslab.json', mimeType: 'application/json', buffer: file });
  await expect(page.locator('#recipe-dialog')).toBeVisible();
  await expect(page.locator('#recipe-dialog .recipe-confirm__name')).toHaveText('Midnight');
  await page.locator('#recipe-dialog-use').click();
  await expect.poll(() => stack(page)).toBe('noir@100');
  await settle(page);
  await page.locator('#save').click();
  await expect.poll(async () => (await items(page)).length).toBe(1);
  const [item] = await items(page);
  await page.locator('#nav-gallery').click();
  await page.locator('#gallery-grid .card').first().click();
  await page.locator('#detail-recipe').click();
  await expect(toastText(page).last()).toHaveText('Recipe saved');
  const recipes = await page.evaluate(() => globalThis.__sketchStudio.db.getRecipes());
  expect(recipes[0].name).toBe(`${item.title} look`);
  expect(recipes[0].scene.layers[0].style).toBe('noir');
});

// ---------- Boomerang & Speed ----------
test('Boomerang & Speed: Make Clip needs a choice; 2× makes a new clip ("Your new clip", No sound); Back to original; saving uses the new title', async ({ page }) => {
  test.setTimeout(120_000);
  await openApp(page);
  await goLive(page);
  await record(page, 2500);
  const sheet = page.locator('#review-dialog');
  await expect(sheet).toBeVisible({ timeout: 15_000 });
  const toggle = page.locator('#clipfx-toggle');
  await expect(toggle).toBeVisible();
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  const make = page.locator('#clipfx-make');
  await expect(make).toHaveAttribute('aria-disabled', 'true');
  await page.locator('#clipfx-speed-2').check();
  await expect(page.locator('#clipfx-speed-help')).toHaveText('Changing speed removes the sound.');
  await expect(make).toHaveAttribute('aria-disabled', 'false');
  await make.click();
  await expect(page.locator('#clipfx-progress')).toBeVisible();
  await expect(page.locator('#review-title')).toHaveText('Your new clip', { timeout: 60_000 });
  await expect(page.locator('#review-info')).toContainText('2×');
  await expect(page.locator('#review-info')).toContainText('No sound');
  await expect(ann(page)).toHaveText(/^New clip ready, /);
  await expect(page.locator('#clipfx-back')).toBeVisible();
  // Back to original, then make a boomerang and save it
  await page.locator('#clipfx-back').click();
  await expect(page.locator('#review-title')).toHaveText('Your video');
  await toggle.click();
  await page.locator('#clipfx-boomerang').check();
  await page.locator('#clipfx-make').click();
  await expect(page.locator('#review-title')).toHaveText('Your new clip', { timeout: 60_000 });
  await page.locator('#review-save').click();
  await expect.poll(async () => (await items(page)).length).toBe(1);
  const [item] = await items(page);
  expect(item.mediaType).toBe('video');
  expect(item.title).toMatch(/ boomerang, /);
});

// ---------- axe ----------
test.describe('axe', () => {
  test.use({ bypassCSP: true });
  for (const [w, h] of [[1280, 800], [390, 844]]) {
    test(`Colour + Share rows open, a recipe menu, S9 and the Boomerang group: 0 serious/critical (${w}×${h})`, async ({ page }) => {
      test.setTimeout(120_000);
      await page.setViewportSize({ width: w, height: h });
      await openApp(page);
      await upload(page);
      await settle(page);
      await page.addScriptTag({ path: new URL('../node_modules/axe-core/axe.min.js', import.meta.url).pathname });
      const run = (sel) => page.evaluate(async (s) => {
        const r = await globalThis.axe.run(document.querySelector(s), { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } });
        return r.violations.filter((v) => ['serious', 'critical'].includes(v.impact)).map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target.join(' ')).slice(0, 4) }));
      }, sel);
      const found = [];
      const where = await openLab(page);
      const scope = where === 'section' ? '#lab-section' : '#lab-sheet';
      await page.locator('#lab-palette').check();
      await expect(page.locator('#palette-looks .look-card').first()).toBeVisible({ timeout: 15_000 });
      await page.locator('#lab-recipes').click();
      await page.locator('#recipe-save-current').click();
      await page.locator('#recipe-name').press('Enter');
      await expect(page.locator('#recipe-list .recipe-row')).toHaveCount(1);
      await page.locator('#recipe-list .recipe-row__more').click();
      for (const theme of ['light', 'dark']) {
        await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
        found.push(...(await run(scope)).map((v) => ({ theme, ...v })));
      }
      await page.keyboard.press('Escape');
      await page.locator('#recipe-paste').click();
      await page.locator('#recipe-paste-text').fill(JSON.stringify({ layers: [{ style: 'noir' }], name: 'A' }));
      await page.locator('#recipe-paste-form button[type="submit"]').click();
      await expect(page.locator('#recipe-dialog')).toBeVisible();
      found.push(...(await run('#recipe-dialog')).map((v) => ({ where: 'S9', ...v })));
      await page.locator('#recipe-dialog-cancel').click();
      if (where === 'sheet') await page.keyboard.press('Escape');
      await page.locator('#studio-go-live').click();
      await expect(page.locator('#shutter')).toHaveAttribute('aria-disabled', 'false', { timeout: 20_000 });
      await record(page, 1500);
      await expect(page.locator('#review-dialog')).toBeVisible({ timeout: 15_000 });
      await page.locator('#clipfx-toggle').click();
      found.push(...(await run('#review-dialog')).map((v) => ({ where: 'review', ...v })));
      console.log(`axe H3 ${w}x${h}:`, JSON.stringify(found));
      expect(found).toEqual([]);
    });
  }
});
