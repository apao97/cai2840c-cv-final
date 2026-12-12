import { test, expect } from '@playwright/test';
import { openApp, upload, waitForChange, trackRenders, settle } from './util.mjs';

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
  await expect(page.locator('#engine-status')).toHaveText('Ready. Choose a photo or go live.');
});

test('live watchdog (4 s): a stuck live frame restarts the worker; dropped while loading; the next live frame works', async ({ page }) => {
  await openApp(page);
  await trackRenders(page);
  await upload(page);
  await settle(page);                                // no Studio render in flight, or the live frame is just dropped
  const r = await page.evaluate(async () => {
    const { engine, state } = globalThis.__sketchStudio;
    const img = () => new ImageData(new Uint8ClampedArray(state.photo.preview.data), state.photo.preview.width, state.photo.preview.height);
    const t0 = performance.now();
    let stuck = null;
    try { await engine.renderStack([{ style: '__hang', params: {}, strength: 100 }], img(), { live: true }); }
    catch (e) { stuck = { name: e.name, live: e.live, consecutive: e.consecutive, ms: Math.round(performance.now() - t0) }; }
    let early = null;
    try { await engine.renderStack([{ style: 'vhs', params: {}, strength: 100 }], img(), { live: true }); } catch (e) { early = { name: e.name, dropped: e.dropped }; }
    // like the UI loop: keep sending frames; they are dropped until the new worker is ready, then flow
    let ok = null, drops = 0;
    for (let i = 0; i < 100 && !ok; i++) {
      try { ok = await engine.renderStack([{ style: 'vhs', params: { detail: 50, contrast: 50 }, strength: 70 }], img(), { live: true }); }
      catch (e) { if (e.name !== 'StaleRenderError') throw e; drops++; await new Promise((res) => setTimeout(res, 50)); }
    }
    return { stuck, early, ok: !!ok && ok.width === state.photo.preview.width, timeouts: engine.stats.liveTimeouts, drops };
  });
  expect(r.stuck).toMatchObject({ name: 'EngineTimeoutError', live: true, consecutive: 1 });
  expect(r.stuck.ms).toBeGreaterThanOrEqual(3900);
  expect(r.stuck.ms).toBeLessThan(8000);
  expect(r.early).toEqual({ name: 'StaleRenderError', dropped: true });
  expect(r.ok).toBe(true);
  expect(r.timeouts).toBe(1);
});
