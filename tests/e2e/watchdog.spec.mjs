import { test, expect } from '@playwright/test';
import { openApp, upload, waitForChange } from './util.mjs';

test('a stuck job is terminated, the engine restarts, and the next render works', async ({ page }) => {
  await openApp(page);
  await upload(page);
  await waitForChange(page, 0);
  const result = await page.evaluate(async () => {
    const { engine, state } = globalThis.__sketchStudio;
    let name = null;
    try { await engine.render('__hang', {}, state.photo.preview, { timeoutMs: 2000, supersede: false }); }
    catch (e) { name = e.name; }
    await engine.ready;
    const out = await engine.render('pencil', { detail: 50, contrast: 50 }, state.photo.preview, { supersede: false });
    return { name, ok: out.width === state.photo.preview.width };
  });
  expect(result).toEqual({ name: 'EngineTimeoutError', ok: true });
  await expect(page.locator('#engine-status')).toHaveText('Ready. Choose a photo to start.');
});
