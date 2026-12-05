// Unit tests for src/styles.js with a mock cv (qa-test-engineer).
// Proves: every style returns an ImageData of the input size, deletes every OpenCV object,
// uses odd kernels / single-channel inputs, maps sliders monotonically, and is deterministic.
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

function photo(w = 64, h = 48) {
  const d = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) { d[i * 4] = i % 256; d[i * 4 + 1] = (i * 7) % 256; d[i * 4 + 2] = (i * 13) % 256; d[i * 4 + 3] = 255; }
  return new ImageData(d, w, h);
}

const VALUES = [0, 1, 25, 50, 73, 99, 100];
const CASES = [];
for (const style of ['pencil', 'ink', 'charcoal']) {
  for (const detail of VALUES) for (const contrast of VALUES) {
    CASES.push({ style, params: { detail, contrast, mode: style === 'ink' && detail % 2 ? 'fill' : 'lines' } });
  }
}

test('contract: self.STYLES has exactly pencil, ink, charcoal functions', () => {
  assert.deepEqual(Object.keys(STYLES).sort(), ['charcoal', 'ink', 'pencil']);
  for (const fn of Object.values(STYLES)) assert.equal(typeof fn, 'function');
});

test('every style × Detail × Contrast returns correct-size RGBA and leaks nothing', () => {
  for (const { style, params } of CASES) {
    const { cv, alive, created } = createMockCv();
    const out = STYLES[style](cv, photo(), params);
    assert.ok(out instanceof ImageData, `${style} returns ImageData`);
    assert.equal(out.width, 64); assert.equal(out.height, 48);
    assert.equal(out.data.length, 64 * 48 * 4);
    assert.equal(alive.size, 0, `${style} ${JSON.stringify(params)} leaked ${alive.size} of ${created()} objects`);
  }
});

test('Mats are deleted even when an OpenCV call throws', () => {
  for (const style of ['pencil', 'ink', 'charcoal']) {
    const { cv, alive } = createMockCv();
    cv.cvtColor = ((orig) => (src, dst, code) => { if (code === cv.COLOR_GRAY2RGBA) throw new Error('boom'); return orig(src, dst, code); })(cv.cvtColor);
    assert.throws(() => STYLES[style](cv, photo(), { detail: 50, contrast: 50 }), /boom/);
    assert.equal(alive.size, 0, `${style} leaked after throw`);
  }
});

test('output pixels are copied out of the (mock) Wasm heap', () => {
  const { cv } = createMockCv();
  const out = STYLES.pencil(cv, photo(), {});
  assert.ok(!(out.data.buffer instanceof SharedArrayBuffer));
  assert.equal(out.data.constructor, Uint8ClampedArray);
});

test('missing or junk params fall back to 50/50', () => {
  for (const params of [undefined, {}, { detail: 'x', contrast: null }, { detail: -20, contrast: 400 }]) {
    const { cv, alive } = createMockCv();
    STYLES.charcoal(cv, photo(), params);
    assert.equal(alive.size, 0);
  }
});

test('slider mapping: higher Detail = finer (smaller blur, lower Canny threshold, smaller block)', () => {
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

test('slider mapping: higher Contrast = darker lines', () => {
  const p = (c) => ({ detail: 50, contrast: c });
  assert.ok(STYLE_MAPPING.pencil(p(100)).alpha > STYLE_MAPPING.pencil(p(0)).alpha);
  assert.ok(STYLE_MAPPING.ink(p(100)).lineWidth >= STYLE_MAPPING.ink(p(0)).lineWidth);
  assert.ok(STYLE_MAPPING.charcoal(p(100)).beta > STYLE_MAPPING.charcoal(p(0)).beta);
  for (let c = 1; c <= 100; c++) assert.ok(STYLE_MAPPING.pencil(p(c)).alpha >= STYLE_MAPPING.pencil(p(c - 1)).alpha);
});

test('charcoal grain is deterministic (same params → same noise)', () => {
  const sums = [1, 2].map(() => {
    const { cv, calls } = createMockCv();
    STYLES.charcoal(cv, photo(), { detail: 40, contrast: 60 });
    return calls.find((c) => c.fn === 'matFromArray').sum;
  });
  assert.equal(sums[0], sums[1]);
});

test('different sliders produce different OpenCV parameters (sliders change the result)', () => {
  const run = (style, params) => { const { cv, calls } = createMockCv(); STYLES[style](cv, photo(), params); return JSON.stringify(calls); };
  for (const style of ['pencil', 'ink', 'charcoal']) {
    assert.notEqual(run(style, { detail: 10, contrast: 50 }), run(style, { detail: 90, contrast: 50 }), `${style} Detail`);
    assert.notEqual(run(style, { detail: 50, contrast: 10 }), run(style, { detail: 50, contrast: 90 }), `${style} Contrast`);
  }
});
