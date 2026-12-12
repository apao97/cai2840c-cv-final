// Wave G video (qa-test-engineer): Photo/Video switch, Record/Stop, timer and locks, review sheet
// Save / Download / Discard (+ Undo), < 1 s discarded, no-space path, Sound, exit while recording,
// video cards and detail. G-contract §8, flows.md §2.12, §4.4. Chromium fake camera + mic; real
// MediaRecorder on the filtered canvas (stub OpenCV).
import { test, expect } from '@playwright/test';
import { openApp, goLive, record, liveTracks, items, count, today } from './live-helpers.mjs';

const review = (page) => page.locator('#review-dialog');

test('Photo/Video switch: Video turns the shutter into Record; Sound appears (off); Photo hides it again', async ({ page }) => {
  await openApp(page);
  await goLive(page);
  await expect(page.locator('#capture-photo')).toBeChecked();
  await expect(page.locator('#shutter')).toHaveAttribute('aria-label', 'Take photo');
  await expect(page.locator('#live-sound')).toBeHidden();
  await expect(page.locator('#capture-unsupported')).toBeHidden();
  await page.locator('#capture-video').check();
  await expect(page.locator('#shutter')).toHaveAttribute('aria-label', 'Start recording');
  await expect(page.locator('#shutter')).toHaveClass(/shutter--video/);
  await expect(page.locator('#live-sound')).toBeVisible();
  await expect(page.locator('#live-sound')).toHaveAttribute('aria-pressed', 'false');
  await page.locator('#capture-photo').check();
  await expect(page.locator('#live-sound')).toBeHidden();
});

test('record ≥ 1 s → timer + locks → Stop → review → Save: video item, card with duration, detail plays, no Edit Again', async ({ page }) => {
  await openApp(page);
  await goLive(page);
  await page.locator('#capture-video').check();
  await page.locator('#shutter').click();
  await expect(page.locator('#rec-timer')).toBeVisible();
  await expect(page.locator('#rec-timer')).toHaveAttribute('role', 'timer');
  await expect(page.locator('#announcer')).toHaveText('Recording started.');
  for (const sel of ['#capture-photo', '#capture-video', '#live-sound']) {
    await expect(page.locator(sel), `${sel} locked while recording`).toHaveAttribute('aria-disabled', 'true');
  }
  await expect(page.locator('#live-sound')).toHaveAccessibleDescription('Not available while recording');
  await expect(page.locator('#rec-time')).toHaveText('00:01', { timeout: 5_000 });
  await page.waitForTimeout(400);
  await page.locator('#shutter').click();                          // Stop
  await expect(review(page)).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('#review-title')).toBeFocused();
  await expect(page.locator('#announcer')).toHaveText(/^Recording stopped, [12] seconds?\.$/);
  await expect(page.locator('#review-info')).toHaveText(/^0:0[12] · About [\d.]+ MB · Pencil · No sound$/);
  await expect(page.locator('#rec-timer')).toBeHidden();
  await expect(page.locator('#capture-photo')).not.toHaveAttribute('aria-disabled', 'true');
  expect(await page.evaluate(() => document.getElementById('review-video').src.startsWith('blob:'))).toBe(true);
  await page.locator('#review-save').click();
  await expect(review(page)).toBeHidden();
  await expect(page.locator('#shutter')).toBeFocused();
  await expect.poll(() => count(page)).toBe(1);
  const [item] = await items(page);
  const date = await today(page);
  expect(item.mediaType).toBe('video');
  expect(item.mimeType).toMatch(/^video\/(webm|mp4)/);
  expect(item.durationMs).toBeGreaterThanOrEqual(1000);
  expect(item.title).toBe(`Pencil video, ${date}`);
  expect(item.layers.map((l) => l.style)).toEqual(['pencil']);
  const kinds = await page.evaluate(async (id) => {
    const { db } = globalThis.__sketchStudio;
    const out = {};
    for (const k of ['video', 'thumb', 'original', 'sketch']) { const b = await db.getImage(id, k); out[k] = b ? b.type : null; }
    return out;
  }, item.id);
  expect(kinds.video).toMatch(/^video\//);
  expect(kinds.thumb).toBe('image/jpeg');
  expect(kinds.original).toBeNull();
  // gallery card + detail
  await page.locator('#live-exit').click();
  await page.locator('#nav-gallery').click();
  const card = page.locator('#gallery-grid .card').first();
  await expect(card).toHaveClass(/card--video/);
  await expect(card.locator('.card__play')).toHaveCount(1);
  await expect(card.locator('.card__duration')).toHaveText(/^0:0[12]$/);
  await expect(card).toHaveAccessibleName(new RegExp(`^Pencil video, [12] seconds?, saved ${date}$`));
  await card.click();
  await expect(page.locator('#detail-video')).toBeVisible();
  await expect(page.locator('#detail-img')).toBeHidden();
  await expect(page.locator('#detail-edit')).toBeHidden();
  await expect(page.locator('#detail-compare')).toBeHidden();
  await expect(page.locator('#detail-meta')).toHaveText(new RegExp(`^Pencil 100 % · 0:0[12] · ${date}$`));
  await expect.poll(() => page.evaluate(() => document.getElementById('detail-video').src.startsWith('blob:'))).toBe(true);
  const dl = page.waitForEvent('download');
  await page.locator('#detail-download').click();
  expect((await dl).suggestedFilename()).toMatch(/^Pencil video, .+\.(webm|mp4)$/);
});

test('a clip under 1 s is discarded with a toast (no review, nothing saved)', async ({ page }) => {
  await openApp(page);
  await goLive(page);
  await record(page, 250);
  await expect(page.locator('.toast').filter({ hasText: 'That video was too short to keep. Try again.' })).toBeVisible();
  await page.waitForTimeout(500);
  await expect(review(page)).toBeHidden();
  expect(await count(page)).toBe(0);
});

test('review: Download gives the file and turns Discard into Close; Discard offers Undo, which reopens the clip', async ({ page }) => {
  await openApp(page);
  await goLive(page);
  await record(page, 1300);
  await expect(review(page)).toBeVisible({ timeout: 10_000 });
  const dl = page.waitForEvent('download');
  await page.locator('#review-download').click();
  expect((await dl).suggestedFilename()).toMatch(/^Pencil video, .+\.(webm|mp4)$/);
  await expect(page.locator('#review-discard')).toHaveText('Close');
  await page.locator('#review-discard').click();
  await expect(review(page)).toBeHidden();
  await expect(page.locator('.toast').filter({ hasText: 'Video discarded' })).toHaveCount(0);   // downloaded: plain close
  // second clip: Discard → Undo → the same clip is back
  await record(page, 1300);
  await expect(review(page)).toBeVisible({ timeout: 10_000 });
  const info = await page.locator('#review-info').textContent();
  await page.locator('#review-discard').click();
  const toast = page.locator('.toast').filter({ hasText: 'Video discarded' });
  await expect(toast).toBeVisible();
  await toast.getByRole('button', { name: 'Undo' }).click();
  await expect(review(page)).toBeVisible();
  await expect(page.locator('#review-info')).toHaveText(info);
  // Esc in the review = Discard (with Undo)
  await page.keyboard.press('Escape');
  await expect(review(page)).toBeHidden();
  await expect(page.locator('#live')).toBeVisible();                // Esc closed the sheet, not Live
  await expect(page.locator('.toast').filter({ hasText: 'Video discarded' }).first()).toBeVisible();
  expect(await count(page)).toBe(0);
});

test('not enough space (canFit false): Save goes aria-disabled, alert shows, Download becomes primary and focused', async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => {
    Object.defineProperty(StorageManager.prototype, 'estimate', { configurable: true, value: async () => ({ usage: 1_000_000, quota: 1_000_100 }) });
  });
  await goLive(page);
  await record(page, 1300);
  await expect(review(page)).toBeVisible({ timeout: 10_000 });
  await page.locator('#review-save').click();
  await expect(page.locator('#review-alert')).toBeVisible();
  await expect(page.locator('#review-alert')).toHaveText("There isn't enough space to save this video in your gallery. Download it to keep it.");
  await expect(page.locator('#review-alert')).toHaveAttribute('role', 'alert');
  await expect(page.locator('#review-save')).toHaveAttribute('aria-disabled', 'true');
  await expect(page.locator('#review-download')).toHaveClass(/btn--primary/);
  await expect(page.locator('#review-download')).toBeFocused();
  expect(await count(page)).toBe(0);
});

test('Sound on (fake mic): announced, mic track live, review says "Sound"; mic stops on Photo mode and on exit', async ({ page }) => {
  await openApp(page);
  await goLive(page);
  await page.locator('#capture-video').check();
  await page.locator('#live-sound').click();
  await expect(page.locator('#live-sound')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#announcer')).toHaveText('Sound on.');
  await expect.poll(() => liveTracks(page)).toEqual(['video', 'audio']);
  await record(page, 1300);
  await expect(review(page)).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('#review-info')).toHaveText(/ · Sound$/);
  await page.locator('#review-discard').click();
  await page.locator('#capture-photo').check();
  await expect.poll(() => liveTracks(page), 'Photo mode releases the mic').toEqual(['video']);
  await page.locator('#capture-video').check();
  await expect(page.locator('#live-sound'), 'Sound is off again').toHaveAttribute('aria-pressed', 'false');
  await page.locator('#live-sound').click();
  await expect.poll(() => liveTracks(page)).toEqual(['video', 'audio']);
  await page.locator('#live-exit').click();
  await expect.poll(() => liveTracks(page), 'exit releases camera and mic').toEqual([]);
});

test('Exit Live while recording stops and opens the review first; closing it then exits Live and stops the camera', async ({ page }) => {
  await openApp(page);
  await goLive(page);
  await page.locator('#capture-video').check();
  await page.locator('#shutter').click();
  await page.waitForTimeout(1300);
  await page.locator('#live-exit').click();
  await expect(review(page)).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('#live')).toBeVisible();
  await page.locator('#review-save').click();
  await expect(review(page)).toBeHidden();
  await expect(page.locator('#live')).toBeHidden();
  await expect(page.locator('#go-live')).toBeFocused();
  expect(await liveTracks(page)).toEqual([]);
  expect(await count(page)).toBe(1);
});

test('Undo after Discard still recovers the clip when the review was opened by Exit Live', async ({ page }) => {
  // flows.md §2.12: a clip is never thrown away silently; Discard offers Undo.
  // BUG G-01 (web-platform-engineer): Discard closes Live (pending exit) and the toast's Undo only reopens
  // the review `if (L.open)` (src/app.js ~1683), so Undo silently drops the clip. Remove test.fail when fixed.
  test.fail(true, 'BUG G-01: Undo after Discard does nothing once Live has closed');
  await openApp(page);
  await goLive(page);
  await page.locator('#capture-video').check();
  await page.locator('#shutter').click();
  await page.waitForTimeout(1300);
  await page.locator('#live-exit').click();
  await expect(review(page)).toBeVisible({ timeout: 10_000 });
  await page.locator('#review-discard').click();
  await expect(page.locator('#live')).toBeHidden();
  const toast = page.locator('.toast').filter({ hasText: 'Video discarded' });
  await expect(toast).toBeVisible();
  await toast.getByRole('button', { name: 'Undo' }).click();
  await expect(review(page), 'Undo should bring the clip back').toBeVisible({ timeout: 3_000 });
});

test('Export: the zip holds videos/<title>.<ext> and sketches.json lists files.video next to a photo item', async ({ page }) => {
  await openApp(page);
  await goLive(page);
  await record(page, 1300);
  await expect(review(page)).toBeVisible({ timeout: 10_000 });
  await page.locator('#review-save').click();
  await expect.poll(() => count(page)).toBe(1);
  await page.locator('#capture-photo').check();
  await page.locator('#shutter').click();
  await expect(page.locator('#save')).toBeFocused({ timeout: 20_000 });
  await page.locator('#save').click();
  await expect.poll(() => count(page)).toBe(2);
  await page.locator('#nav-gallery').click();
  await expect(page.locator('#export-all')).toBeEnabled();
  const dl = page.waitForEvent('download');
  await page.locator('#export-all').click();
  const d = await dl;
  expect(d.suggestedFilename()).toMatch(/^lenslab-studio-export-\d{4}-\d{2}-\d{2}\.zip$/);
  const { readFile } = await import('node:fs/promises');
  const buf = await readFile(await d.path());
  // store-only zip: local headers "PK\x03\x04", name length at +26, extra at +28, name at +30
  const names = [];
  for (let i = 0; i + 30 < buf.length; i++) {
    if (buf[i] === 0x50 && buf[i + 1] === 0x4b && buf[i + 2] === 3 && buf[i + 3] === 4) {
      const n = buf.readUInt16LE(i + 26), x = buf.readUInt16LE(i + 28), size = buf.readUInt32LE(i + 18);
      names.push({ name: buf.toString('utf8', i + 30, i + 30 + n), at: i + 30 + n + x, size });
    }
  }
  const video = names.find((e) => e.name.startsWith('videos/'));
  expect(video, JSON.stringify(names.map((e) => e.name))).toBeTruthy();
  expect(video.name).toMatch(/^videos\/Pencil video, .+\.(webm|mp4)$/);
  expect(video.size).toBeGreaterThan(1000);
  const json = names.find((e) => e.name.endsWith('.json'));
  const index = JSON.parse(buf.toString('utf8', json.at, json.at + json.size));
  const items = index.items || index.sketches || index;
  const v = items.find((it) => (it.mediaType || it.meta?.mediaType) === 'video');
  expect(v, 'video item listed in the JSON').toBeTruthy();
  expect(JSON.stringify(v)).toContain(video.name);
});
