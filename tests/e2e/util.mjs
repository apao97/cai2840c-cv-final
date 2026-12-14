// Shared helpers for the e2e specs (qa-test-engineer).
import { expect } from '@playwright/test';
import { makePng } from '../helpers/png.mjs';

export async function openApp(page, path = '/?debug=1&classic=1') {   // classic: Wave M start + full Live controls (Wave N tests use the real start)
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(path);
  await expect(page.locator('#engine-status')).toHaveText('Ready. Choose a photo or go live.', { timeout: 30_000 });
  await expect(page.locator('#choose-photo')).toHaveAttribute('aria-disabled', 'false');
  return errors;
}

export async function upload(page, width = 640, height = 480) {
  await page.locator('#file-input').setInputFiles({ name: `fixture-${width}x${height}.png`, mimeType: 'image/png', buffer: makePng(width, height) });
  await expect(page.locator('#studio')).toBeVisible();
}

/** Simple stats of the preview canvas: hash, mean and stddev of luminance. */
export function canvasStats(page) {
  return page.evaluate(() => {
    const c = document.getElementById('preview-canvas');
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let h = 2166136261, sum = 0, sq = 0; const n = d.length / 4;
    for (let i = 0; i < d.length; i += 4) {
      const y = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      sum += y; sq += y * y; h = Math.imul(h ^ d[i], 16777619);
    }
    const mean = sum / n;
    return { hash: h >>> 0, mean, std: Math.sqrt(Math.max(0, sq / n - mean * mean)), w: c.width, h: c.height };
  });
}

export async function waitForChange(page, prevHash) {
  await expect.poll(async () => (await canvasStats(page)).hash, { timeout: 20_000 }).not.toBe(prevHash);
  await expect(page.locator('#updating-chip')).toBeHidden();
  return canvasStats(page);
}

export async function setSlider(page, id, value) {
  await page.locator('#' + id).evaluate((el, v) => {
    el.value = String(v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }, value);
}

/** Wrap engine.render / renderStack / renderScene (non-live) in the page so tests can wait until no render is
 * in flight. Key = "style@strength|…" bottom → top, plus "#edges"/"#luma" (X-ray) and "#grain" (Living grain). */
export async function trackRenders(page) {
  await page.evaluate(() => {
    const { engine } = globalThis.__sketchStudio;
    if (engine.__qaWrapped) return;
    globalThis.__qa = { pending: 0, done: 0, last: null };
    const wrap = (name, keyOf) => {
      const orig = engine[name].bind(engine);
      engine[name] = (a, b, c, d) => {
        const opts = name === 'render' ? d : c;                 // render(style, params, img, opts); others (x, img, opts)
        if (opts && opts.live) return orig(a, b, c, d);        // live frames are not tracked
        const q = globalThis.__qa; q.pending++;
        const p = orig(a, b, c, d);
        p.then((res) => { const out = res && res.imageData ? res.imageData : res; q.last = { key: keyOf(a, b), w: out.width, h: out.height, extras: !!(res && res.extras) }; }, () => {})
          .finally(() => { q.pending--; q.done++; });
        return p;
      };
    };
    // key = "style@strength|style@strength…" bottom → top, same shape as the app's state.stack
    wrap('render', (style) => `${style}@100`);
    const stackKey = (layers) => layers.map((l) => `${l.style}@${l.strength ?? 100}`).join('|');
    wrap('renderStack', stackKey);
    if (typeof engine.renderScene === 'function') {
      wrap('renderScene', (sc) => stackKey(sc.layers) + (sc.view && sc.view !== 'final' ? `#${sc.view}` : '') + (sc.grain && sc.grain.living ? '#grain' : ''));
    }
    engine.__qaWrapped = true;
  });
}
/** Wait until every requested render has settled, the latest matches the current filters, the chip is hidden and a frame painted. */
export async function settle(page) {
  await expect.poll(() => page.evaluate(() => {
    const q = globalThis.__qa, s = globalThis.__sketchStudio.state;
    const lab = s.lab || {};
    const key = (s.stack || []).map((l) => `${l.style}@${l.strength}`).join('|')
      + (lab.view && lab.view !== 'final' ? `#${lab.view}` : '') + (lab.grain && lab.grain.living ? '#grain' : '');
    return q.pending === 0 && q.last != null && (!s.photo || q.last.key === key);
  }), { timeout: 20_000 }).toBe(true);
  await expect(page.locator('#updating-chip')).toBeHidden();
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  return canvasStats(page);
}
