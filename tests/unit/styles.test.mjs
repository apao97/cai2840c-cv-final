// Unit tests for src/styles.js with a mock cv (qa-test-engineer).
// Proves: every style returns an RGBA ImageData of the right size, deletes every OpenCV object
// (also when a cv call throws), uses odd kernels / single-channel inputs, maps sliders
// monotonically in the "more of the label" direction, and is deterministic.
// Wave F: 15 styles (docs/handoffs/F-contract.md §1); Wave H adds the Draft group (H-contract §1a) → 19.
// The mock does simple real pixel maths,
// so direction checks here are about the JS colour work + call parameters, NOT real OpenCV looks.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createMockCv } from '../helpers/mock-cv.mjs';
import { installShims } from '../helpers/node-shims.mjs';

installShims();
globalThis.self = globalThis;
vm.runInThisContext(readFileSync(new URL('../../src/styles.js', import.meta.url), 'utf8'), { filename: 'styles.js' });
const { STYLES, STYLE_MAPPING } = globalThis;

const SKETCH = ['pencil', 'ink', 'charcoal'];
const Y2K = ['digicam', 'flash', 'webcam', 'glow', 'glitch', 'crossprocess'];
const RETRO = ['polaroid', 'sepia', 'vhs', 'pixel', 'halftone', 'noir'];
const DRAFT = ['blueprint', 'linework', 'crosshatch', 'stipple'];
const NEW = [...Y2K, ...RETRO];
const ALL = [...SKETCH, ...NEW, ...DRAFT, 'none'];   // Wave M: No filter

/** Small synthetic "photo": colour gradients + a hard-edged block + a checker band. */
function photo(w = 64, h = 48) {
  const d = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    let r = (x * 255) / (w - 1), g = (y * 255) / (h - 1), b = ((x + y) * 128) / (w + h) + 60;
    if (x > w * 0.3 && x < w * 0.6 && y > h * 0.3 && y < h * 0.7) { r = 230; g = 40; b = 50; }
    if (y > h * 0.8 && ((x >> 2) + (y >> 2)) % 2) { r *= 0.2; g *= 0.2; b *= 0.2; }
    d[i] = r; d[i + 1] = g; d[i + 2] = b; d[i + 3] = 255;
  }
  return new ImageData(d, w, h);
}
const defaultMode = (style) => (style === 'digicam' ? 'stamp' : style === 'ink' ? 'lines' : undefined);
const run = (style, params, img = photo(), opts) => {
  const { cv, alive } = createMockCv(opts);
  const out = STYLES[style](cv, img, params);
  assert.equal(alive.size, 0, `${style} ${JSON.stringify(params)} leaked ${alive.size}`);
  return out;
};
const polaroidSize = (w, h) => {
  const m = Math.min(w, h), side = Math.max(2, Math.round(0.06 * m)), bottom = Math.max(6, Math.round(0.24 * m));
  return { w: w + 2 * side, h: h + side + bottom, side, bottom };
};

// ---------- pixel metrics ----------
const luma = (d, i) => 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
function stats(img, { x0 = 0, y0 = 0, x1 = img.width, y1 = img.height } = {}) {
  const d = img.data; let n = 0, sum = 0, sq = 0, rb = 0, min = 255, hf = 0, flips = 0;
  const colours = new Set();
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const i = (y * img.width + x) * 4, L = luma(d, i);
    n++; sum += L; sq += L * L; rb += d[i] - d[i + 2]; min = Math.min(min, L);
    colours.add((d[i] << 16) | (d[i + 1] << 8) | d[i + 2]);
    if (x + 1 < x1) {
      const j = i + 4; const dl = Math.abs(L - luma(d, j));
      hf += dl;
      if (d[i] !== d[j] || d[i + 1] !== d[j + 1] || d[i + 2] !== d[j + 2]) flips++;
    }
  }
  const mean = sum / n;
  return { mean, std: Math.sqrt(Math.max(0, sq / n - mean * mean)), warm: rb / n, min, hf: hf / n, flips, colours: colours.size };
}
/** Mean absolute per-channel difference between two same-size images. */
function diff(a, b) {
  assert.equal(a.data.length, b.data.length);
  let s = 0; for (let i = 0; i < a.data.length; i += 4) s += Math.abs(a.data[i] - b.data[i]) + Math.abs(a.data[i + 1] - b.data[i + 1]) + Math.abs(a.data[i + 2] - b.data[i + 2]);
  return s / (a.data.length / 4);
}

// ---------- contract ----------
test('contract: self.STYLES has exactly the 19 catalog ids (F §1 + H §1a), all functions', () => {
  assert.deepEqual(Object.keys(STYLES).sort(), [...ALL].sort());
  for (const fn of Object.values(STYLES)) assert.equal(typeof fn, 'function');
});

test('contract: styles.js ids match src/style-catalog.js ids exactly', async () => {
  const cat = await import('../../src/style-catalog.js');
  assert.deepEqual(cat.STYLES.map((s) => s.id).sort(), Object.keys(STYLES).sort());
  assert.deepEqual(cat.GROUPS.map((g) => g.id), ['original', 'sketch', 'y2k', 'retro', 'draft']);
  assert.deepEqual(cat.stylesInGroup('original').map((s) => s.id), ['none']);
  assert.deepEqual(cat.stylesInGroup('draft').map((s) => s.id), DRAFT);
  for (const id of DRAFT) assert.equal(cat.getStyle(id).noun, 'drawing', id);
  assert.deepEqual(cat.stylesInGroup('sketch').map((s) => s.id), SKETCH);
  assert.deepEqual(cat.stylesInGroup('y2k').map((s) => s.id), Y2K);
  assert.deepEqual(cat.stylesInGroup('retro').map((s) => s.id), RETRO);
  assert.equal(cat.DEFAULT_STYLE, 'pencil');
  for (const s of cat.STYLES) {
    assert.equal(s.sliders.length, 2, s.id);
    assert.ok(s.hint && s.hint.split(/\s+/).length <= 4, `${s.id} hint ≤ 4 words`);
  }
  assert.equal(cat.displayName('vhs'), 'VHS photo');
  assert.equal(cat.displayName('pencil'), 'Pencil sketch');
  assert.equal(cat.displayName('nope'), 'Saved image');
  assert.equal(cat.nounOf('nope'), 'item');
});

// ---------- size + leaks ----------
const VALUES = [0, 1, 25, 50, 73, 99, 100];
test('every style × Detail × Contrast (× mode) returns correct-size RGBA and leaks nothing', () => {
  for (const style of ALL) {
    const modes = style === 'ink' ? ['lines', 'fill'] : style === 'digicam' ? ['stamp', 'clean', undefined] : [undefined];
    for (const mode of modes) for (const detail of VALUES) for (const contrast of VALUES) {
      const params = { detail, contrast, mode, stampText: "'26 12 05" };
      const out = run(style, params);
      assert.ok(out instanceof ImageData, `${style} returns ImageData`);
      const want = style === 'polaroid' ? polaroidSize(64, 48) : { w: 64, h: 48 };
      assert.equal(out.width, want.w, `${style} width`); assert.equal(out.height, want.h, `${style} height`);
      assert.equal(out.data.length, want.w * want.h * 4);
      for (let i = 3; i < out.data.length; i += 4) if (out.data[i] !== 255) assert.fail(`${style} alpha not 255 at ${i}`);
    }
  }
});

test('Polaroid output size follows (w + 2·side) × (h + side + bottom) for many shapes', () => {
  for (const [w, h] of [[64, 48], [48, 64], [100, 100], [7, 5], [3, 2], [320, 240], [801, 13]]) {
    const out = run('polaroid', {}, photo(w, h));
    const want = polaroidSize(w, h);
    assert.equal(out.width, want.w, `${w}x${h} width`);
    assert.equal(out.height, want.h, `${w}x${h} height`);
  }
  // Values from the opencv-js-expert hand-off (formula only; big images are not rendered here).
  assert.deepEqual([polaroidSize(800, 600).w, polaroidSize(800, 600).h], [872, 780]);
  assert.deepEqual([polaroidSize(2048, 1536).w, polaroidSize(2048, 1536).h], [2232, 1997]);
  assert.deepEqual([polaroidSize(2048, 2048).w, polaroidSize(2048, 2048).h], [2294, 2663]);
});

test('Polaroid border is off-white #F6F3EB (± paper noise) and the bottom is the thick side', () => {
  const out = run('polaroid', {}, photo(100, 80));
  const { side, bottom } = polaroidSize(100, 80);
  const px = (x, y) => Array.from(out.data.slice((y * out.width + x) * 4, (y * out.width + x) * 4 + 3));
  for (const [x, y] of [[0, 0], [out.width - 1, 0], [Math.floor(out.width / 2), out.height - 2], [1, out.height - bottom + 2]]) {
    const [r, g, b] = px(x, y);
    assert.ok(Math.abs(r - 246) <= 6 && Math.abs(g - 243) <= 6 && Math.abs(b - 235) <= 6, `border at ${x},${y} = ${r},${g},${b}`);
  }
  assert.ok(bottom > 3 * side);
});

test('other new styles never change the size, including odd and tiny inputs', () => {
  for (const style of NEW.filter((s) => s !== 'polaroid')) {
    for (const [w, h] of [[1, 1], [2, 3], [5, 7], [97, 31], [31, 97]]) {
      const out = run(style, { detail: 100, contrast: 100, stampText: "'26 12 05" }, photo(Math.max(2, w), Math.max(2, h)));
      assert.equal(out.width, Math.max(2, w), `${style} ${w}x${h}`); assert.equal(out.height, Math.max(2, h));
    }
  }
});

test('Mats are deleted even when an OpenCV call throws (cvtColor, GaussianBlur, resize, copyMakeBorder, matFromArray)', () => {
  const breakers = {
    cvtColor: (cv) => { const o = cv.cvtColor; cv.cvtColor = (s, d, c) => { if (c === cv.COLOR_GRAY2RGBA) throw new Error('boom'); return o(s, d, c); }; },
    GaussianBlur: (cv) => { cv.GaussianBlur = () => { throw new Error('boom'); }; },
    resize: (cv) => { cv.resize = () => { throw new Error('boom'); }; },
    copyMakeBorder: (cv) => { cv.copyMakeBorder = () => { throw new Error('boom'); }; },
    matFromArray: (cv) => { cv.matFromArray = () => { throw new Error('boom'); }; },
  };
  let threw = 0;
  for (const style of ALL) for (const [name, brk] of Object.entries(breakers)) {
    const { cv, alive } = createMockCv();
    brk(cv);
    try { STYLES[style](cv, photo(), { detail: 50, contrast: 50, stampText: "'26 12 05" }); } catch (e) { assert.match(e.message, /boom/); threw++; }
    assert.equal(alive.size, 0, `${style} leaked after ${name} threw`);
  }
  assert.ok(threw >= ALL.length, 'most styles hit at least one of the broken calls');
});

test('output pixels are copied out of the (mock) Wasm heap for every style', () => {
  for (const style of ALL) {
    const { cv, alive } = createMockCv();
    const heapViews = new Set();
    const orig = cv.Mat.prototype.delete;
    cv.Mat.prototype.delete = function () { heapViews.add(this.data.buffer); return orig.call(this); };
    const out = STYLES[style](cv, photo(), { stampText: "'26 12 05" });
    assert.equal(out.data.constructor, Uint8ClampedArray);
    assert.ok(!heapViews.has(out.data.buffer), `${style} returned a view of a deleted Mat`);
    assert.equal(alive.size, 0);
  }
});

test('missing or junk params fall back to 50/50 for every style', () => {
  for (const style of ALL) {
    const ref = run(style, { detail: 50, contrast: 50, mode: defaultMode(style) });
    // Note: contrast:null → Number(null) = 0, not 50 (observation in test-report; the app always sends numbers).
    for (const params of [undefined, {}, { detail: 'x', contrast: 'y' }, { detail: undefined, contrast: NaN }]) {
      const out = run(style, params);
      assert.equal(diff(out, ref), 0, `${style} ${JSON.stringify(params)} ≠ 50/50 default`);
    }
    run(style, { detail: -20, contrast: 400, mode: 'bogus', stampText: 42 });
    run(style, { detail: null, contrast: null });
  }
});

// ---------- determinism ----------
test('determinism: same input + params → byte-identical output, all 19 styles (no Math.random)', () => {
  const realRandom = Math.random;
  Math.random = () => { throw new Error('Math.random used'); };
  try {
    for (const style of ALL) for (const p of [{ detail: 0, contrast: 0 }, { detail: 50, contrast: 50 }, { detail: 100, contrast: 100 }]) {
      const params = { ...p, mode: defaultMode(style), stampText: "'26 12 05" };
      const a = run(style, params), b = run(style, params);
      assert.equal(diff(a, b), 0, `${style} ${JSON.stringify(p)} differs between runs`);
      assert.deepEqual(Buffer.from(a.data), Buffer.from(b.data));
    }
  } finally { Math.random = realRandom; }
});

test('source never calls Math.random or cv.randn', () => {
  const src = readFileSync(new URL('../../src/styles.js', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  assert.doesNotMatch(src, /Math\.random|cv\.randn|cv\.randu/);
});

test('noise pattern does not jump when only a slider moves (seed = style id + size only)', () => {
  // Grain-only styles: output at Grain 60 vs 61 should differ only a little, not reshuffle.
  for (const [style, key] of [['noir', 'detail'], ['sepia', 'detail'], ['digicam', 'detail'], ['vhs', 'detail']]) {
    const a = run(style, { [key]: 60, mode: 'clean' }), b = run(style, { [key]: 61, mode: 'clean' });
    assert.ok(diff(a, b) < 3, `${style}: 1 step of ${key} moved pixels by ${diff(a, b).toFixed(2)} on average`);
  }
});

// ---------- Digicam stamp (contract §3) ----------
test('digicam: stamp mode draws in the bottom-right only; clean / empty text / no putText leave it out', () => {
  const W = 200, H = 150, img = () => photo(W, H);
  const stamp = run('digicam', { mode: 'stamp', stampText: "'26 12 05" }, img());
  const clean = run('digicam', { mode: 'clean', stampText: "'26 12 05" }, img());
  const empty = run('digicam', { mode: 'stamp', stampText: '' }, img());
  const nonAscii = run('digicam', { mode: 'stamp', stampText: '日本' }, img());
  const noPut = run('digicam', { mode: 'stamp', stampText: "'26 12 05" }, img(), { putText: false });
  assert.ok(diff(stamp, clean) > 0, 'stamp changes pixels');
  assert.equal(diff(empty, clean), 0, 'empty stamp text = clean');
  assert.equal(diff(nonAscii, clean), 0, 'non-ASCII only text is dropped (Hershey fonts)');
  assert.equal(diff(noPut, clean), 0, 'no cv.putText → stamp skipped without throwing');
  // Where did it change? Every changed pixel is in the bottom-right quadrant, and orange-ish.
  let changed = 0, orange = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4;
    if (stamp.data[i] !== clean.data[i] || stamp.data[i + 1] !== clean.data[i + 1] || stamp.data[i + 2] !== clean.data[i + 2]) {
      changed++;
      assert.ok(x >= W / 2 && y >= H / 2, `stamp pixel outside bottom-right at ${x},${y}`);
      if (stamp.data[i] > stamp.data[i + 2] + 60) orange++;
    }
  }
  assert.ok(changed > 50 && orange > changed * 0.3, `changed ${changed}, orange ${orange}`);
});

test('digicam: default mode (no mode given) is "stamp"; stampText changes the stamp; putText throwing is survived', () => {
  const a = run('digicam', { stampText: "'26 12 05" }), b = run('digicam', { mode: 'stamp', stampText: "'26 12 05" });
  assert.equal(diff(a, b), 0);
  // The mock putText draws one box per character, so use a different length to prove the text is passed through.
  const big = (t) => run('digicam', { mode: 'stamp', stampText: t }, photo(320, 240));
  assert.ok(diff(big("'26 12 05"), big("'26 12 05 1")) > 0, 'different text → different stamp');
  const { cv, alive } = createMockCv();
  cv.putText = () => { throw new Error('font missing'); };
  const out = STYLES.digicam(cv, photo(), { mode: 'stamp', stampText: "'26 12 05" });
  assert.equal(out.width, 64);
  assert.equal(alive.size, 0);
});

test('digicam: putText receives the contract argument shapes (scalar array, int Point, Hershey + LINE_AA)', () => {
  const { cv, calls } = createMockCv();
  const seen = [];
  const orig = cv.putText;
  cv.putText = (...a) => { seen.push(a); return orig(...a); };
  STYLES.digicam(cv, photo(320, 240), { mode: 'stamp', stampText: "'26 12 05" });
  assert.ok(seen.length >= 1);
  for (const [img, text, org, font, scale, color, thick, lt] of seen) {
    assert.equal(img.channels(), 1);
    assert.equal(text, "'26 12 05");
    assert.ok(Number.isInteger(org.x) && Number.isInteger(org.y));
    assert.equal(font, cv.FONT_HERSHEY_SIMPLEX); assert.equal(lt, cv.LINE_AA);
    assert.equal(color.length, 4); assert.ok(scale > 0 && Number.isInteger(thick));
  }
  assert.ok(calls.some((c) => c.fn === 'zeros'));
});

// ---------- slider mapping (all 15) ----------
test('slider mapping: higher Detail = finer for sketch styles (unchanged)', () => {
  const p = (d, c = 50) => ({ detail: d, contrast: c });
  assert.ok(STYLE_MAPPING.pencil(p(100)).blurK < STYLE_MAPPING.pencil(p(0)).blurK);
  assert.equal(STYLE_MAPPING.pencil(p(100)).blurK, 5);
  assert.equal(STYLE_MAPPING.pencil(p(0)).blurK, 51);
  assert.ok(STYLE_MAPPING.ink(p(100)).t1 < STYLE_MAPPING.ink(p(0)).t1);
  assert.ok(STYLE_MAPPING.ink(p(100)).blockSize < STYLE_MAPPING.ink(p(0)).blockSize);
  assert.ok(STYLE_MAPPING.charcoal(p(100)).t1 < STYLE_MAPPING.charcoal(p(0)).t1);
  for (let d = 0; d <= 100; d++) {
    assert.equal(STYLE_MAPPING.pencil(p(d)).blurK % 2, 1);
    assert.equal(STYLE_MAPPING.ink(p(d)).blockSize % 2, 1);
  }
});

test('slider mapping: higher Contrast = darker lines for sketch styles (Ink Lines is stepped: accepted)', () => {
  const p = (c) => ({ detail: 50, contrast: c });
  assert.ok(STYLE_MAPPING.pencil(p(100)).alpha > STYLE_MAPPING.pencil(p(0)).alpha);
  assert.ok(STYLE_MAPPING.ink(p(100)).lineWidth >= STYLE_MAPPING.ink(p(0)).lineWidth);
  assert.ok(STYLE_MAPPING.charcoal(p(100)).beta > STYLE_MAPPING.charcoal(p(0)).beta);
  for (let c = 1; c <= 100; c++) assert.ok(STYLE_MAPPING.pencil(p(c)).alpha >= STYLE_MAPPING.pencil(p(c - 1)).alpha);
  // Orchestrator decision: Ink Lines contrast stays stepped (1 / 2 / 3 px).
  assert.deepEqual([0, 33, 34, 66, 67, 100].map((c) => STYLE_MAPPING.ink(p(c)).lineWidth), [1, 1, 2, 2, 3, 3]);
});

test('slider mapping: every new style has a mapping; every numeric value is monotonic in each slider and each slider moves something', () => {
  for (const style of NEW) {
    assert.equal(typeof STYLE_MAPPING[style], 'function', style);
    for (const key of ['detail', 'contrast']) {
      const other = key === 'detail' ? 'contrast' : 'detail';
      const series = [];
      for (let v = 0; v <= 100; v++) series.push(STYLE_MAPPING[style]({ [key]: v, [other]: 50 }));
      const fields = Object.keys(series[0]).filter((f) => typeof series[0][f] === 'number');
      let moved = 0;
      for (const f of fields) {
        const vals = series.map((s) => s[f]);
        const up = vals.every((x, i) => i === 0 || x >= vals[i - 1]);
        const down = vals.every((x, i) => i === 0 || x <= vals[i - 1]);
        assert.ok(up || down, `${style}.${f} is not monotonic in ${key}`);
        if (vals[0] !== vals[100]) moved++;
      }
      assert.ok(moved > 0, `${style}: ${key} changes no mapped value`);
    }
  }
});

test('slider mapping: 8-bit posterize levels 16 / 6 / 2 at 0 / 50 / 100', () => {
  assert.deepEqual([0, 50, 100].map((c) => STYLE_MAPPING.pixel({ detail: 50, contrast: c }).levels), [16, 6, 2]);
});

// ---------- slider direction on real (mock) pixels ----------
// Each check: render at slider 0 and 100 (other slider 50) and compare a metric that matches the
// slider's label ("higher = more of the label", F-contract §1). Image 320×240 (S = 0.4).
const BIG = photo(320, 240);
const r = (style, p) => run(style, { detail: 50, contrast: 50, mode: style === 'digicam' ? 'clean' : undefined, ...p }, BIG);
const lo = (style, key) => r(style, { [key]: 0 });
const hi = (style, key) => r(style, { [key]: 100 });
const centre = { x0: 120, y0: 90, x1: 200, y1: 150 }, corner = { x0: 0, y0: 0, x1: 30, y1: 30 };
const DIRECTION = {
  digicam: {
    detail: ['Grain: more pixel-to-pixel noise', (a, b) => stats(b).hf > stats(a).hf],
    contrast: ['Glow: brighter', (a, b) => stats(b).mean > stats(a).mean],
  },
  flash: {
    detail: ['Vignette: darker corners vs centre', (a, b) => (stats(b, centre).mean - stats(b, corner).mean) > (stats(a, centre).mean - stats(a, corner).mean)],
    contrast: ['Punch: more contrast', (a, b) => stats(b).std > stats(a).std],
  },
  webcam: {
    detail: ['Blockiness: fewer colour changes between neighbours', (a, b) => stats(b).flips < stats(a).flips],
    contrast: ['Wash-out: lifted blacks, less contrast', (a, b) => stats(b).min > stats(a).min && stats(b).std < stats(a).std],
  },
  glow: {
    detail: ['Softness: less fine detail', (a, b) => stats(b).hf < stats(a).hf],
    contrast: ['Glow: brighter', (a, b) => stats(b).mean > stats(a).mean],
  },
  glitch: {
    detail: ['Shift: further from the unshifted image', (a, b, base) => diff(b, base) > diff(a, base)],
    contrast: ['Scan lines: darker', (a, b) => stats(b).mean < stats(a).mean],
  },
  crossprocess: {
    detail: ['Shift: stronger colour cast', (a, b, base) => diff(b, base) > diff(a, base)],
    contrast: ['Contrast: more contrast', (a, b) => stats(b).std > stats(a).std],
  },
  polaroid: {
    detail: ['Fade: lifted blacks, less contrast', (a, b) => stats(b, { x0: 20, y0: 20, x1: 300, y1: 220 }).min > stats(a, { x0: 20, y0: 20, x1: 300, y1: 220 }).min],
    contrast: ['Warmth: more red than blue', (a, b) => stats(b).warm > stats(a).warm],
  },
  sepia: {
    detail: ['Age: more noise / damage', (a, b) => stats(b).hf > stats(a).hf],
    contrast: ['Tone: deeper brown (R − B up)', (a, b) => stats(b).warm > stats(a).warm],
  },
  vhs: {
    detail: ['Noise: more pixel-to-pixel noise', (a, b) => stats(b).hf > stats(a).hf],
    contrast: ['Bleed: further from a no-bleed render', (a, b, base) => diff(b, base) > diff(a, base)],
  },
  pixel: {
    detail: ['Pixel size: fewer colour changes', (a, b) => stats(b).flips < stats(a).flips],
    contrast: ['Posterize: fewer colours', (a, b) => stats(b).colours < stats(a).colours],
  },
  halftone: {
    detail: ['Dot size: fewer, bigger dots (fewer edges)', (a, b) => stats(b).hf < stats(a).hf],
    contrast: ['Ink: darker print', (a, b) => stats(b).mean < stats(a).mean],
  },
  noir: {
    detail: ['Grain: more pixel-to-pixel noise', (a, b) => stats(b).hf > stats(a).hf],
    contrast: ['Contrast: more contrast', (a, b) => stats(b).std > stats(a).std],
  },
};

for (const style of NEW) {
  for (const key of ['detail', 'contrast']) {
    const [label, check] = DIRECTION[style][key];
    test(`slider direction: ${style} ${key} — ${label}`, () => {
      const a = lo(style, key), b = hi(style, key);
      const base = r(style, { [key]: 0 });
      assert.ok(diff(a, b) > 0.5, `${style} ${key} 0→100 barely changes the image (${diff(a, b).toFixed(2)})`);
      assert.ok(check(a, b, base), `${style} ${key}: expected "${label}" from 0 → 100`);
      // and the default (50) sits between 0 and 100 in distance from 0
      const mid = r(style, { [key]: 50 });
      assert.ok(diff(mid, a) <= diff(b, a) + 1e-9, `${style} ${key}: 50 is further from 0 than 100 is`);
    });
  }
}

test('sketch styles: different sliders produce different OpenCV parameters (sliders change the result)', () => {
  const callsOf = (style, params) => { const { cv, calls } = createMockCv(); STYLES[style](cv, photo(), params); return JSON.stringify(calls); };
  for (const style of SKETCH) {
    assert.notEqual(callsOf(style, { detail: 10, contrast: 50 }), callsOf(style, { detail: 90, contrast: 50 }), `${style} Detail`);
    assert.notEqual(callsOf(style, { detail: 50, contrast: 10 }), callsOf(style, { detail: 50, contrast: 90 }), `${style} Contrast`);
  }
});

test('charcoal grain is deterministic (same params → same noise)', () => {
  const sums = [1, 2].map(() => {
    const { cv, calls } = createMockCv();
    STYLES.charcoal(cv, photo(), { detail: 40, contrast: 60 });
    return calls.find((c) => c.fn === 'matFromArray').sum;
  });
  assert.equal(sums[0], sums[1]);
});

test('resize gets an exact integer dsize and a known interpolation (mock throws otherwise)', () => {
  let resizes = 0;
  for (const style of ['digicam', 'webcam', 'glow', 'pixel']) for (const d of [0, 50, 100]) {
    const { cv, calls } = createMockCv();
    STYLES[style](cv, photo(320, 240), { detail: d, contrast: d, mode: 'clean' });
    resizes += calls.filter((c) => c.fn === 'resize').length;
  }
  assert.ok(resizes >= 8, `resize was exercised (${resizes} calls)`);
});
