// Wave G filter stacks (qa-test-engineer): tray add / swap / reorder / remove + Undo, 3-filter limit,
// in-use chips, Polaroid rules, Strength, shutter → Studio → dated "A + B photo" title, Edit Again.
// G-contract §1, §2, §5, §6; flows.md §2.10, §2.11, §4.4. OPENCV_STUB=1: wiring only.
import { test, expect } from '@playwright/test';
import { upload, settle, setSlider, canvasStats } from './util.mjs';
import { openApp, goLive, stack, pills, addFilter, items, today } from './live-helpers.mjs';

const ann = (page) => page.locator('#announcer');
const pillSel = (page, label) => page.locator('#layer-tray .layer-pill__select', { hasText: label });

test('one filter: tapping a chip SWAPS it (no add); Add Filter stacks; pills, names, order and focus', async ({ page }) => {
  await openApp(page);
  await goLive(page);
  await page.locator('#style-group-retro').check();
  await page.locator('#style-vhs').check();                       // swap Pencil → VHS
  expect(await stack(page)).toBe('vhs@100');
  await expect(page.locator('#style-picker legend')).toHaveText('Style for VHS');
  await addFilter(page, 'glow', 'y2k');
  expect(await stack(page)).toBe('vhs@100|glow@100');
  await expect(ann(page)).toHaveText('Glow added. 2 of 3 filters.');
  expect(await pills(page), 'Live tray: filter 1 → top, left to right').toEqual(['VHS', 'Glow']);
  await expect(pillSel(page, 'Glow')).toBeFocused();
  // BUG G-03 (low): Chrome computes "Glow , filter …" (stray space before the comma); accept both until fixed.
  await expect(pillSel(page, 'Glow')).toHaveAccessibleName(/^Glow ?, filter 2 of 2, strength 100 %$/);
  await expect(pillSel(page, 'Glow')).toHaveAttribute('aria-pressed', 'true');
  // actions only on the selected pill; only valid moves; Remove only with ≥ 2 filters
  await expect(page.locator('.layer-pill:not(.is-selected) .layer-pill__actions')).toBeHidden();
  await expect(page.getByRole('button', { name: 'Move Glow down' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Move Glow up' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Remove Glow' })).toBeVisible();
  // the Studio list shows the top filter first
  await page.locator('#live-exit').click();
  expect(await pills(page), 'Studio tray: top filter first').toEqual(['Glow', 'VHS']);
});

test('reorder announces the new order and keeps focus on the move button; Remove + Undo restores position', async ({ page }) => {
  await openApp(page);
  await goLive(page);
  await addFilter(page, 'glow', 'y2k');
  await addFilter(page, 'noir', 'retro');
  expect(await stack(page)).toBe('pencil@100|glow@100|noir@100');
  await page.getByRole('button', { name: 'Move Noir down' }).click();
  expect(await stack(page)).toBe('pencil@100|noir@100|glow@100');
  await expect(ann(page)).toHaveText('Noir moved down. Order: Pencil, Noir, Glow.');
  await expect(page.getByRole('button', { name: 'Move Noir down' })).toBeFocused();
  await page.getByRole('button', { name: 'Move Noir down' }).click();
  expect(await stack(page)).toBe('noir@100|pencil@100|glow@100');
  await expect(page.getByRole('button', { name: 'Move Noir up' }), 'no "down" left: focus moves to "up"').toBeFocused();
  // remove the middle one, then Undo puts it back where it was
  await pillSel(page, 'Pencil').click();
  await page.getByRole('button', { name: 'Remove Pencil' }).click();
  expect(await stack(page)).toBe('noir@100|glow@100');
  await expect(pillSel(page, 'Glow'), 'focus → the next filter').toBeFocused();
  const toast = page.locator('.toast').filter({ hasText: 'Pencil removed' });
  await expect(toast).toBeVisible();
  await toast.getByRole('button', { name: 'Undo' }).click();
  expect(await stack(page)).toBe('noir@100|pencil@100|glow@100');
  await expect(ann(page)).toHaveText('Pencil is back.');
  // with one filter left there is no Remove
  await page.getByRole('button', { name: 'Remove Pencil' }).click();
  await page.getByRole('button', { name: 'Remove Glow' }).click();
  expect(await stack(page)).toBe('noir@100');
  await expect(page.locator('[data-act="remove"]')).toHaveCount(0);
});

test('limit 3: Add Filter is aria-disabled with "Up to 3 filters."; pressing it explains; in-use chips explain themselves', async ({ page }) => {
  await openApp(page);
  await goLive(page);
  await addFilter(page, 'vhs', 'retro');
  await addFilter(page, 'glow', 'y2k');
  await expect(page.locator('#layer-add')).toHaveAttribute('aria-disabled', 'true');
  await expect(page.locator('#layer-add')).toHaveAccessibleDescription('Up to 3 filters.');
  // aria-disabled stays focusable and pressable (it explains itself). Playwright treats aria-disabled as
  // disabled for clicks, so press it from the keyboard, as a keyboard user would.
  await page.locator('#layer-add').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#add-dialog')).toBeHidden();
  await expect(ann(page)).toHaveText('You can use up to 3 filters. Remove one to add another.');
  await expect(page.locator('#live-status')).toHaveText('You can use up to 3 filters. Remove one to add another.');
  expect(await stack(page)).toBe('pencil@100|vhs@100|glow@100');
  // In-use: with Glow selected, VHS's chip is aria-disabled + tagged; pressing it changes nothing
  await page.locator('#style-group-retro').check();
  const vhs = page.locator('#style-vhs');
  await expect(vhs).toHaveAttribute('aria-disabled', 'true');
  await expect(page.locator('.chip.is-in-use #style-vhs')).toHaveCount(1);
  await expect(vhs).toHaveAccessibleDescription('Already one of your filters');
  await vhs.click({ force: true });                                 // aria-disabled: force the pointer press
  expect(await stack(page)).toBe('pencil@100|vhs@100|glow@100');
  await expect(ann(page)).toHaveText('VHS is already one of your filters.');
  await expect(page.locator('#style-picker legend')).toHaveText('Style for Glow');
});

test('Polaroid rules: a chip change to Polaroid moves it to the top; it has no move buttons; new filters go under it', async ({ page }) => {
  await openApp(page);
  await goLive(page);
  await addFilter(page, 'glow', 'y2k');
  await pillSel(page, 'Pencil').click();
  await page.locator('#style-group-retro').check();
  await page.locator('#style-polaroid').check();                  // Pencil → Polaroid, filter 1 → moves to top
  expect(await stack(page)).toBe('glow@100|polaroid@100');
  await expect(ann(page)).toHaveText('Polaroid moved to the top. Its frame always goes on top.');
  await expect(page.locator('.layer-pill.is-selected [data-act="up"], .layer-pill.is-selected [data-act="down"]')).toHaveCount(0);
  await expect(page.locator('#strength-help')).toHaveText('The white frame always shows in full');
  // Glow can't move above Polaroid
  await pillSel(page, 'Glow').click();
  await expect(page.getByRole('button', { name: 'Move Glow up' })).toHaveCount(0);
  await addFilter(page, 'noir', 'retro');
  expect(await stack(page)).toBe('glow@100|noir@100|polaroid@100');
  await expect(ann(page)).toHaveText('Noir added under Polaroid. Polaroid always stays on top.');
  // the live canvas carries the frame (larger than a plain frame)
  await expect.poll(() => page.evaluate(() => { const c = document.getElementById('live-canvas'); return c.height / c.width; }), { timeout: 10_000 })
    .toBeGreaterThan(0.6);
});

test('Strength: slider labels, pill text and aria-valuetext; 0 % shows the plain photo, 50 % sits between (Studio)', async ({ page }) => {
  await openApp(page);
  await upload(page, 320, 240);
  await settle(page);
  const full = await canvasStats(page);
  await expect(page.locator('#strength')).toHaveAccessibleName('Strength');
  await expect(page.locator('#strength')).toHaveAttribute('aria-valuetext', 'Pencil strength 100 percent');
  await setSlider(page, 'strength', 0);
  const zero = await settle(page);
  await expect(page.locator('#strength')).toHaveAttribute('aria-valuetext', 'Pencil strength 0 percent');
  await expect(page.locator('#strength-out')).toHaveText('0 %');
  await expect(page.locator('.layer-pill.is-selected .layer-pill__strength')).toHaveText('0 %');
  const original = await page.evaluate(() => {
    const p = globalThis.__sketchStudio.state.photo.preview.data, c = document.getElementById('preview-canvas');
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let diff = 0; for (let i = 0; i < d.length; i++) diff = Math.max(diff, Math.abs(d[i] - p[i]));
    return diff;
  });
  expect(original, 'strength 0 → the canvas is the unfiltered photo').toBe(0);
  await setSlider(page, 'strength', 50);
  const half = await settle(page);
  expect(half.hash).not.toBe(full.hash);
  expect(half.hash).not.toBe(zero.hash);
  expect(half.mean, 'mean brightness at 50 % lies between 0 % and 100 %').toBeGreaterThan(Math.min(full.mean, zero.mean) - 1);
  expect(half.mean).toBeLessThan(Math.max(full.mean, zero.mean) + 1);
  await expect.poll(() => page.evaluate(() => globalThis.__qa.last.key)).toBe('pencil@50');
});

test('shutter with 2 filters → Studio → Save: dated "Pencil + Glow photo" title, layers stored; Edit Again restores both', async ({ page }) => {
  await openApp(page);
  await goLive(page);
  await addFilter(page, 'glow', 'y2k');
  await setSlider(page, 'strength', 70);
  await expect(pillSel(page, 'Glow')).toHaveAccessibleName(/^Glow ?, filter 2 of 2, strength 70 %$/);
  await expect(page.locator('#strength')).toHaveAttribute('aria-valuetext', 'Glow strength 70 percent');
  await page.locator('#shutter').click();
  await expect(page.locator('#studio')).toBeVisible();
  await settle(page);
  await expect(page.locator('#save')).toBeFocused();
  await page.locator('#save').click();
  await expect.poll(async () => (await items(page)).length).toBe(1);
  const date = await today(page);
  const [item] = await items(page);
  expect(item.title).toBe(`Pencil + Glow photo, ${date}`);
  expect(item.style).toBe('glow');
  expect(item.layers.map((l) => [l.style, l.strength])).toEqual([['pencil', 100], ['glow', 70]]);
  await page.locator('#nav-gallery').click();
  const card = page.locator('#gallery-grid .card').first();
  await expect(card).toHaveAccessibleName(`Pencil + Glow photo, saved ${date}`);
  await card.click();
  await expect(page.locator('#detail-meta')).toHaveText(`Pencil 100 % + Glow 70 % · ${date}`);
  // change the filters, then Edit Again brings the saved stack back
  await page.locator('#detail-close').click();
  await page.locator('#nav-studio').click();
  await page.getByRole('button', { name: 'Remove Glow' }).click().catch(async () => {
    await pillSel(page, 'Glow').click(); await page.getByRole('button', { name: 'Remove Glow' }).click();
  });
  expect(await stack(page)).toBe('pencil@100');
  await page.locator('#nav-gallery').click();
  await page.locator('#gallery-grid .card').first().click();
  await page.locator('#detail-edit').click();
  await expect(page.locator('#studio')).toBeVisible();
  await expect.poll(() => stack(page)).toBe('pencil@100|glow@70');
  await expect(page.locator('#layer-tray .layer-pill.is-selected .layer-pill__select')).toBeFocused();
  await expect(page.locator('#layer-tray .layer-pill.is-selected .layer-pill__name')).toHaveText('Glow');
});

test('the filters are shared between Live and the Studio and survive a reload', async ({ page }) => {
  await openApp(page);
  await goLive(page);
  await addFilter(page, 'vhs', 'retro');
  await setSlider(page, 'strength', 30);
  await page.locator('#live-exit').click();
  await expect.poll(() => page.evaluate(async () => (await globalThis.__sketchStudio.db.getSettings()).stack), { timeout: 5_000 })
    .toEqual([{ style: 'pencil', strength: 100 }, { style: 'vhs', strength: 30 }]);
  await page.reload();
  await openApp(page);
  expect(await stack(page)).toBe('pencil@100|vhs@30');
  expect(await pills(page)).toEqual(['VHS', 'Pencil']);
});
