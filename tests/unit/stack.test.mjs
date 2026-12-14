// Unit tests for self.applyStack in src/styles.js (qa-test-engineer, Wave G; G-contract §1, §2, §4).
// Uses the pixel-doing mock cv (tests/helpers/mock-cv.mjs). Blend maths is checked against
// out = filtered·s + input·(1 − s) per channel (± 1 level of rounding).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createMockCv } from '../helpers/mock-cv.mjs';
import { installShims } from '../helpers/node-shims.mjs';

installShims();
globalThis.self = globalThis;
vm.runInThisContext(readFileSync(new URL('../../src/styles.js', import.meta.url), 'utf8'), { filename: 'styles.js' });
const { STYLES, applyStack } = globalThis;
const IDS = Object.keys(STYLES);

function photo(w = 48, h = 36) {
  const d = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    d[i] = (x * 255) / (w - 1); d[i + 1] = (y * 255) / (h - 1); d[i + 2] = ((x ^ y) * 7) % 256; d[i + 3] = 255;
  }
  return new ImageData(d, w, h);
}
const P = { detail: 50, contrast: 50 };
const layer = (style, strength, params = P) => ({ style, params: { ...params, ...(style === 'digicam' ? { mode: 'clean' } : {}) }, strength });
/** Run in a fresh mock; assert 0 leaks; return {out, calls}. */
function run(img, layers) {
  const { cv, alive, calls } = createMockCv();
  const out = applyStack(cv, img, layers);
  assert.equal(alive.size, 0, `leaked ${alive.size} for ${JSON.stringify(layers.map((l) => [l.style, l.strength]))}`);
  return { out, calls };
}
const single = (img, id, params = P) => { const { cv } = createMockCv(); return STYLES[id](cv, img, { ...params, ...(id === 'digicam' ? { mode: 'clean' } : {}) }); };
const maxDiff = (a, b) => { let m = 0; for (let i = 0; i < a.length; i++) m = Math.max(m, Math.abs(a[i] - b[i])); return m; };

test('applyStack is exported next to the 20 styles (Wave H adds Draft, Wave M adds No filter)', () => {
  assert.equal(typeof applyStack, 'function');
  assert.equal(IDS.length, 20);
});

test('one layer at 100 % (or with strength missing) is byte-identical to the plain style, all 19 styles', () => {
  const img = photo();
  for (const id of IDS) {
    const plain = single(img, id);
    for (const strength of [100, undefined]) {
      const { out } = run(img, [layer(id, strength)]);
      assert.equal(out.width, plain.width, id); assert.equal(out.height, plain.height, id);
      assert.equal(maxDiff(out.data, plain.data), 0, `${id} strength ${strength}`);
    }
  }
});

test('blend maths: at strength s each pixel = filtered·s + input·(1 − s) (± 1), for s = 25, 50, 70 %', () => {
  const img = photo();
  for (const id of IDS.filter((i) => i !== 'polaroid')) {
    const f = single(img, id);
    for (const pct of [25, 50, 70]) {
      const s = pct / 100;
      const { out, calls } = run(img, [layer(id, pct)]);
      assert.ok(calls.some((c) => c.fn === 'addWeighted' && Math.abs(c.alpha - s) < 1e-9 && Math.abs(c.beta - (1 - s)) < 1e-9 && c.gamma === 0),
        `${id} ${pct}%: addWeighted(filtered, s, input, 1 − s, 0)`);
      let worst = 0;
      for (let i = 0; i < out.data.length; i++) {
        if (i % 4 === 3) continue;
        worst = Math.max(worst, Math.abs(out.data[i] - (f.data[i] * s + img.data[i] * (1 - s))));
      }
      assert.ok(worst <= 1, `${id} ${pct}%: worst channel error ${worst}`);
    }
  }
});

test('strength 0: the layer does no work; the result equals the input but is a NEW ImageData', () => {
  const img = photo();
  for (const id of IDS) {
    const { out, calls } = run(img, [layer(id, 0)]);
    assert.notEqual(out, img, `${id}: must not return the input object (it gets transferred)`);
    assert.notEqual(out.data.buffer, img.data.buffer);
    assert.equal(maxDiff(out.data, img.data), 0, id);
    assert.deepEqual(calls, [], `${id}: no cv calls at strength 0`);
  }
  // a 0 % layer in the middle of a stack is skipped too
  const a = run(img, [layer('vhs', 100), layer('glow', 0), layer('noir', 100)]).out;
  const b = run(img, [layer('vhs', 100), layer('noir', 100)]).out;
  assert.equal(maxDiff(a.data, b.data), 0);
});

test('layers apply bottom → top (order matters, and each layer filters the previous result)', () => {
  const img = photo();
  const ab = run(img, [layer('sepia', 100), layer('glitch', 100)]).out;
  const manual = single(single(img, 'sepia'), 'glitch');
  assert.equal(maxDiff(ab.data, manual.data), 0, 'sepia then glitch');
  const ba = run(img, [layer('glitch', 100), layer('sepia', 100)]).out;
  assert.ok(maxDiff(ab.data, ba.data) > 0, 'swapping the order changes the result');
});

test('Polaroid: moved to the top; output size = framed input; frame identical at any strength > 0; photo area blends', () => {
  const img = photo(80, 60);   // side = round(0.06·60) = 4, bottom = round(0.24·60) = 14 → 88 × 78
  const top = run(img, [layer('vhs', 100), layer('polaroid', 100)]).out;
  const first = run(img, [layer('polaroid', 100), layer('vhs', 100)]).out;
  assert.deepEqual([top.width, top.height], [88, 78]);
  assert.equal(maxDiff(top.data, first.data), 0, 'a Polaroid given first is applied on top');
  const W = 88, inPhoto = (x, y) => x >= 4 && x < 84 && y >= 4 && y < 64;
  const framePx = (im) => { const o = []; for (let y = 0; y < 78; y++) for (let x = 0; x < W; x++) if (!inPhoto(x, y)) { const i = (y * W + x) * 4; o.push(im.data[i], im.data[i + 1], im.data[i + 2]); } return o; };
  const photoPx = (im) => { const o = []; for (let y = 4; y < 64; y++) for (let x = 4; x < 84; x++) { const i = (y * W + x) * 4; o.push(im.data[i], im.data[i + 1], im.data[i + 2]); } return o; };
  const p10 = run(img, [layer('polaroid', 10)]).out, p50 = run(img, [layer('polaroid', 50)]).out, p100 = run(img, [layer('polaroid', 100)]).out;
  for (const p of [p10, p50]) assert.deepEqual([p.width, p.height], [88, 78]);
  assert.deepEqual(framePx(p10), framePx(p100), 'frame at 10 % = frame at 100 %');
  assert.deepEqual(framePx(p50), framePx(p100), 'frame at 50 % = frame at 100 %');
  assert.ok(maxDiff(photoPx(p50), photoPx(p100)) > 0, 'the photo area does blend');
  // At 50 % the photo area lies between the input and the full-strength photo (± 2 for the blur)
  const inp = []; for (let y = 0; y < 60; y++) for (let x = 0; x < 80; x++) { const i = (y * 80 + x) * 4; inp.push(img.data[i], img.data[i + 1], img.data[i + 2]); }
  const full = photoPx(p100), half = photoPx(p50);
  let worst = 0; for (let i = 0; i < half.length; i++) worst = Math.max(worst, Math.abs(half[i] - (full[i] + inp[i]) / 2));
  assert.ok(worst <= 2, `photo area at 50 % ≈ mean of input and full Polaroid (worst ${worst})`);
  // strength 0: no frame at all
  const p0 = run(img, [layer('polaroid', 0)]).out;
  assert.deepEqual([p0.width, p0.height], [80, 60]);
});

test('Polaroid below a size-keeping layer is still framed last; two Polaroids → only the top one is used', () => {
  const img = photo(80, 60);
  const out = run(img, [layer('polaroid', 100), layer('noir', 100), layer('glow', 100)]).out;
  assert.deepEqual([out.width, out.height], [88, 78]);
  const two = run(img, [layer('polaroid', 30), layer('vhs', 100), layer('polaroid', 100)]).out;
  const one = run(img, [layer('vhs', 100), layer('polaroid', 100)]).out;
  assert.equal(maxDiff(two.data, one.data), 0);
});

test('errors: unknown style, > 3 layers, non-array; checked before any cv work', () => {
  const img = photo();
  for (const [layers, re] of [
    [[layer('vhs', 100), { style: 'lomo', strength: 100 }], /^Unknown style "lomo"$/],
    [[{ strength: 100 }], /^Unknown style "undefined"$/],
    [[layer('vhs', 100), layer('glow', 100), layer('noir', 100), layer('sepia', 100)], /At most 3 layers/],
    ['vhs', /Layers must be an array/],
    [{ style: 'vhs' }, /Layers must be an array/],
  ]) {
    const { cv, alive, calls } = createMockCv();
    assert.throws(() => applyStack(cv, img, layers), (e) => re.test(e.message));
    assert.equal(calls.length, 0, `no cv calls before rejecting ${JSON.stringify(layers)}`);
    assert.equal(alive.size, 0);
  }
  // zero layers → a copy of the input
  const { out } = run(img, []);
  assert.notEqual(out, img);
  assert.equal(maxDiff(out.data, img.data), 0);
});

test('duplicate styles in one stack: applyStack itself runs them (the worker rejects them; see worker.test)', () => {
  const img = photo();
  const { out } = run(img, [layer('vhs', 100), layer('vhs', 50)]);
  assert.equal(out.width, img.width);
});

test('deterministic and leak-free: 50 live-size (480 × 360) mixed stacks leave 0 objects', () => {
  const img = photo(480, 360);
  const { cv, alive } = createMockCv();
  const stacks = [
    [layer('vhs', 70), layer('glow', 100)],
    [layer('digicam', 100, { ...P, mode: 'stamp', stampText: "'26 12 05" }), layer('polaroid', 60)],
    [layer('pixel', 40), layer('halftone', 100), layer('noir', 20)],
    [layer('pencil', 100)],
    [layer('webcam', 0), layer('crossprocess', 90)],
  ];
  const first = stacks.map((s) => applyStack(cv, img, s));
  for (let i = 0; i < 45; i++) {
    const k = i % stacks.length;
    const again = applyStack(cv, img, stacks[k]);
    if (i < stacks.length) assert.equal(maxDiff(again.data, first[k].data), 0, `stack ${k} deterministic`);
  }
  assert.equal(alive.size, 0, `${alive.size} objects alive after 50 stacks`);
});

test('a throwing layer leaks nothing (addWeighted / copyMakeBorder / a style call failing mid-stack)', () => {
  const img = photo();
  for (const fn of ['addWeighted', 'copyMakeBorder', 'GaussianBlur']) {
    const { cv, alive } = createMockCv();
    cv[fn] = () => { throw new Error('boom ' + fn); };
    assert.throws(() => applyStack(cv, img, [layer('vhs', 60), layer('noir', 50), layer('polaroid', 70)]), /boom/);
    assert.equal(alive.size, 0, `leak after ${fn} threw`);
  }
});
