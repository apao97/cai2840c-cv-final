import { test, expect } from '@playwright/test';
import { openApp, upload, waitForChange, canvasStats } from './util.mjs';

test('keyboard-only main flow: style radios, sliders, compare, save, dialogs', async ({ page }) => {
  await openApp(page);
  await page.keyboard.press('Tab');
  await expect(page.locator('.skip-link')).toBeFocused();
  await upload(page);
  let s = await waitForChange(page, 0);
  // focus lands on the style picker after loading a photo
  await expect(page.locator('#style-pencil')).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#style-ink')).toBeChecked();
  s = await waitForChange(page, s.hash);
  await page.locator('#detail').focus();
  await page.keyboard.press('PageUp');
  await expect(page.locator('#detail')).toHaveAttribute('aria-valuetext', 'Detail 60 of 100');
  s = await waitForChange(page, s.hash);
  // Compare (H-D2: split-wipe toggle replaces Hold to Compare): Enter opens it with focus on the handle,
  // arrows move the split, Esc closes and returns focus to the button.
  await page.locator('#compare').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#compare')).toHaveAttribute('aria-pressed', 'true');
  const handle = page.locator('#stage .wipe__handle');
  await expect(handle).toBeFocused();
  await expect(handle).toHaveAccessibleName('Compare: original on the left');
  await page.keyboard.press('ArrowRight');
  await expect(handle).toHaveAttribute('aria-valuetext', '52 percent original');
  await page.keyboard.press('Escape');
  await expect(page.locator('#compare')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#compare')).toBeFocused();
  await page.locator('#save').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#announcer')).toHaveText('Saved to Gallery');
  // Repair dialog: focus moves in, Escape closes, focus returns
  await page.locator('#open-repair').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#repair-restart')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('#open-repair')).toBeFocused();
});

test('controls have accessible names and 44 px targets', async ({ page }) => {
  await openApp(page);
  await upload(page);
  for (const sel of ['#detail', '#contrast', '#save', '#compare', '#new-photo', '#nav-studio', '#nav-gallery', '#open-repair']) {
    const box = await page.locator(sel).boundingBox();
    expect(box.height, `${sel} height`).toBeGreaterThanOrEqual(44);
  }
  await expect(page.locator('#detail')).toHaveAccessibleName('Detail');
  await expect(page.locator('#contrast')).toHaveAccessibleName('Contrast');
  await expect(page.getByRole('radio', { name: 'Charcoal' })).toBeVisible();
});
