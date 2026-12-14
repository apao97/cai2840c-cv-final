// Unit tests for Wave K: src/fx/greenscreen.js (colour key, spill removal, compositing), the GPU
// helpers in src/gpu/gl-filters.js, and the Scene model's greenscreen block.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

class FakeImageData { constructor(data, w, h) { this.data = data; this.width = w; this.height = h; } }
const ctx = { console, Math, ImageData: FakeImageData };
ctx.self = ctx;
vm.createContext(ctx);
vm.runInContext(readFileSync(new URL('../../src/fx/greenscreen.js', import.meta.url), 'utf8'), ctx);
const G = ctx.FX.greenscreen;
const S = await import('../../src/scene.js');
const GL = await import('../../src/gpu/gl-filters.js');

/** w×h picture: backdrop colour everywhere, `fg` colour in the middle third. */
function picture(w, h, backdrop, fg) {
  const d = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const c = x >= w / 3 && x < (2 * w) / 3 ? fg : backdrop;
    d.set([...c, 255], (y * w + x) * 4);
  }
  return d;
}
const gs = { on: true, key: 'chroma', color: '#00b140', tolerance: 40, softness: 30, spill: 50 };

test('colour key: green backdrop → 0, skin → 1, including a darker shade of the backdrop', () => {
  const w = 30, h = 6;
  const a = G.chromaAlpha(picture(w, h, [0, 177, 64], [220, 170, 150]), w, h, gs);
  assert.equal(a[3 * w + 2], 0);
  assert.equal(a[3 * w + 15], 1);
  const shade = G.chromaAlpha(picture(w, h, [0, 110, 40], [220, 170, 150]), w, h, gs);   // backdrop in shadow
  assert.ok(shade[3 * w + 2] < 0.05, `shadowed backdrop keyed (${shade[3 * w + 2]})`);
  const blue = G.chromaAlpha(picture(w, h, [0, 71, 187], [220, 170, 150]), w, h, { ...gs, color: '#0047bb' });
  assert.equal(blue[3 * w + 2], 0);
  assert.equal(blue[3 * w + 15], 1);
});

test('tolerance widens the key; the edge is smoothed but solid areas stay exact', () => {
  const w = 30, h = 6;
  const near = picture(w, h, [60, 160, 90], [220, 170, 150]);          // a greyish green
  const low = G.chromaAlpha(near, w, h, { ...gs, tolerance: 0, softness: 0 });
  const high = G.chromaAlpha(near, w, h, { ...gs, tolerance: 100, softness: 0 });
  assert.ok(low[3 * w + 2] > high[3 * w + 2]);
  const a = G.chromaAlpha(picture(w, h, [0, 177, 64], [220, 170, 150]), w, h, gs);
  assert.ok(a[3 * w + 10] > 0 && a[3 * w + 10] < 1, 'edge pixel is soft');
});

test('spill removal pulls the key channel down to the other two; 0 % leaves it', () => {
  const d = new Uint8ClampedArray([120, 200, 100, 255]);
  assert.deepEqual([...G.despill(d, { ...gs, spill: 100 })].slice(0, 3), [120, 120, 100]);
  assert.deepEqual([...G.despill(d, { ...gs, spill: 50 })].slice(0, 3), [120, 160, 100]);
  assert.deepEqual([...G.despill(d, { ...gs, spill: 0 })].slice(0, 3), [120, 200, 100]);
  const b = new Uint8ClampedArray([90, 100, 220, 255]);
  assert.deepEqual([...G.despill(b, { ...gs, color: '#0047bb', spill: 100 })].slice(0, 3), [90, 100, 100]);
});

test('composite: alpha 1 keeps the picture, 0 shows the background, 0.5 mixes', () => {
  const img = new FakeImageData(new Uint8ClampedArray([200, 0, 0, 255, 200, 0, 0, 255, 200, 0, 0, 255]), 3, 1);
  const bg = new FakeImageData(new Uint8ClampedArray([0, 0, 200, 255, 0, 0, 200, 255, 0, 0, 200, 255]), 3, 1);
  const out = G.composite(img, new Float32Array([1, 0, 0.5]), bg);
  assert.deepEqual([...out.data], [200, 0, 0, 255, 0, 0, 200, 255, 100, 0, 100, 255]);
});

test('colour background with a colour key needs no OpenCV; "blur" with a colour key uses the colour', () => {
  const w = 6, h = 2;
  const frame = new FakeImageData(picture(w, h, [0, 177, 64], [220, 170, 150]), w, h);
  for (const bg of ['color', 'blur']) {
    const r = G.prepare(null, frame, { ...gs, bg, bgColor: '#102030' }, {});
    assert.deepEqual([...r.bg.data.slice(0, 3)], [16, 32, 48]);
    assert.equal(r.alpha[0], 0);
  }
});

test('keyChroma matches the GPU keyCbCr (same colour maths on both paths)', () => {
  for (const hex of ['#00b140', '#0047bb', '#ff0000']) {
    const a = G.keyChroma(hex), b = GL.keyCbCr(hex);
    assert.ok(Math.abs(a.cb / 255 - b.cb) < 1e-6 && Math.abs(a.cr / 255 - b.cr) < 1e-6);
    assert.equal(a.dom, b.dom);
  }
});

test('coverFit: crops the longer side, centred', () => {
  assert.deepEqual(GL.coverFit(1000, 500, 400, 400), { scale: [0.5, 1], offset: [0.25, 0] });
  assert.deepEqual(GL.coverFit(400, 300, 800, 600), { scale: [1, 1], offset: [0, 0] });
});

test('Scene: green screen defaults off; values are cleaned; it counts as an effect and is not a plain scene', () => {
  const lab = S.defaultLab();
  assert.equal(lab.greenscreen.on, false);
  assert.equal(lab.greenscreen.bg, 'color');
  const m = S.migrateScene({ layers: [{ style: 'noir' }], greenscreen: { on: true, key: 'magic', color: 'green', bg: 'hologram', tolerance: -5, filterBg: 0 } });
  assert.deepEqual({ key: m.greenscreen.key, color: m.greenscreen.color, bg: m.greenscreen.bg, tol: m.greenscreen.tolerance, filterBg: m.greenscreen.filterBg },
    { key: 'chroma', color: '#00b140', bg: 'color', tol: 0, filterBg: true });
  assert.equal(S.countEffects({ ...lab, greenscreen: { on: true } }), 1);
  assert.equal(S.isPlainScene({ layers: [], greenscreen: { on: true } }), false);
  const r = S.validateRecipe(JSON.stringify({ layers: [{ style: 'vhs' }], greenscreen: { on: true, key: 'person', bg: 'image' } }));
  assert.ok(r.ok);
  assert.equal(r.scene.greenscreen.bg, 'image');
});

// ---- Wave M: edge refinement and light wrap ----
test('boxMean: running-sum box filter with replicated edges', () => {
  const a = new Float32Array([0, 0, 3, 0, 0]);
  assert.deepEqual([...G.boxMean(a, 5, 1, 1)], [0, 1, 1, 1, 0]);
  const flat = G.boxMean(new Float32Array(12).fill(2), 4, 3, 2);
  assert.ok(flat.every((v) => Math.abs(v - 2) < 1e-6));
});

test('person edge refinement: a blurry mask snaps to the real colour edge; sure areas are untouched', () => {
  const w = 200, h = 200, edge = 30;
  const d = new Uint8ClampedArray(w * h * 4);
  const alpha = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    d.set(x < edge ? [210, 160, 140, 255] : [40, 90, 200, 255], (y * w + x) * 4);
    alpha[y * w + x] = Math.min(1, Math.max(0, 1 - (x - 24) / 12));   // soft ramp 24..36
  }
  const out = G.refineAlpha(d, alpha, w, h);
  const row = (a, x) => a[100 * w + x];
  assert.equal(row(out, 2), row(alpha, 2));                    // sure person kept
  assert.equal(row(out, 150), row(alpha, 150));                // sure background kept
  assert.ok(row(out, 28) > row(alpha, 28) + 0.1, `person side gets more solid (${row(alpha, 28)} → ${row(out, 28)})`);
  assert.ok(row(out, 32) < row(alpha, 32) - 0.1, `background side gets clearer (${row(alpha, 32)} → ${row(out, 32)})`);
});

test('light wrap: weights only inside the person, near the outline; off at 0', () => {
  const w = 40, h = 10;
  const alpha = new Float32Array(w * h).map((_, p) => ((p % w) < 20 ? 1 : 0));
  const k = G.wrapWeights(alpha, w, h, 0.4);
  assert.ok(k[5 * w + 19] > 0.05, 'right at the edge');
  assert.equal(k[5 * w + 2], 0, 'deep inside: none');
  assert.equal(k[5 * w + 30], 0, 'background: none');
  assert.equal(G.wrapWeights(alpha, w, h, 0), null);
  const img = new FakeImageData(new Uint8ClampedArray(w * h * 4).fill(200), w, h);
  const bg = new FakeImageData(new Uint8ClampedArray(w * h * 4).fill(0), w, h);
  const out = G.composite(img, alpha, bg, { wrap: k, bgSoft: bg });
  assert.ok(out.data[(5 * w + 19) * 4] < 200, 'edge pixel takes some background light');
  assert.equal(out.data[(5 * w + 2) * 4], 200);
});
