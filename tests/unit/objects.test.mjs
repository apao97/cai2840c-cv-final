// Unit tests for Wave O "Things": NanoDet-Plus decoding and NMS (src/fx/objects.js, worker script),
// the object effects (src/object-fx.js) against a recording fake 2D context, the Scene block and the
// model registry entry. The real model was checked separately with opencv.js under Node (see test report).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

globalThis.performance = globalThis.performance || { now: () => Date.now() };
const ctx = { console, Math, Float32Array, Uint8Array, Array, Object, JSON, Number, String, Set, Map, Infinity };
ctx.self = ctx;
vm.createContext(ctx);
vm.runInContext(readFileSync(new URL('../../src/fx/models.js', import.meta.url), 'utf8'), ctx);
vm.runInContext(readFileSync(new URL('../../src/fx/objects.js', import.meta.url), 'utf8'), ctx);
const OB = ctx.FX.objects;
const OF = await import('../../src/object-fx.js');
const S = await import('../../src/scene.js');

/** Synthetic NanoDet outputs: all cells empty except the ones given. */
function outputs(cells) {
  const outs = [];
  for (const [s, n] of [[8, 52], [16, 26], [32, 13]]) {
    const cls = new Float32Array(n * n * 80), reg = new Float32Array(n * n * 32).fill(-10);
    for (let i = 0; i < n * n; i++) for (let side = 0; side < 4; side++) reg[i * 32 + side * 8] = 10;  // distance 0
    for (const c of cells.filter((c) => c.stride === s)) {
      const i = c.row * n + c.col;
      cls[i * 80 + c.cls] = c.score;
      for (let side = 0; side < 4; side++) { reg[i * 32 + side * 8] = -10; reg[i * 32 + side * 8 + c.bin] = 10; }  // all sides = bin * stride
    }
    outs.push({ rows: n * n, cols: 32, data: reg }, { rows: n * n, cols: 80, data: cls });
  }
  return outs.reverse();                                   // order must not matter
}

test('objects: decode turns cell scores and bin distributions into boxes', () => {
  const dets = OB.decode(outputs([{ stride: 16, row: 10, col: 12, cls: 41, score: 0.8, bin: 3 }]), { threshold: 0.35 });
  assert.equal(dets.length, 1);
  const d = dets[0];
  assert.equal(d.label, 'cup');
  assert.ok(Math.abs(d.score - 0.8) < 1e-6);
  const cx = 12 * 16 + 7.5, cy = 10 * 16 + 7.5, r = 3 * 16;
  assert.ok(Math.abs(d.x - (cx - r)) < 0.01 && Math.abs(d.y - (cy - r)) < 0.01, JSON.stringify(d));
  assert.ok(Math.abs(d.w - 2 * r) < 0.02 && Math.abs(d.h - 2 * r) < 0.02);
});

test('objects: low scores are dropped and boxes are clipped to the input', () => {
  const dets = OB.decode(outputs([
    { stride: 8, row: 0, col: 0, cls: 15, score: 0.9, bin: 5 },   // near the corner → clipped
    { stride: 32, row: 6, col: 6, cls: 16, score: 0.2, bin: 2 },  // below threshold
  ]), { threshold: 0.35 });
  assert.equal(dets.length, 1);
  assert.equal(dets[0].label, 'cat');
  assert.ok(dets[0].x >= 0 && dets[0].y >= 0);
});

test('objects: NMS keeps the best box per class and keeps different classes', () => {
  const a = { cls: 15, score: 0.9, x: 10, y: 10, w: 100, h: 100 };
  const b = { cls: 15, score: 0.6, x: 15, y: 12, w: 100, h: 100 };   // same cat, lower score
  const c = { cls: 41, score: 0.5, x: 15, y: 12, w: 100, h: 100 };   // a cup in the same place
  const d = { cls: 15, score: 0.7, x: 300, y: 300, w: 50, h: 50 };    // a second cat
  const kept = OB.nms([b, c, a, d], 0.6);
  assert.deepEqual([...kept].map((k) => k.score), [0.9, 0.7, 0.5]);
  assert.ok(OB.iou(a, a) > 0.999 && OB.iou(a, d) === 0);
});

test('objects: 80 COCO labels and the nanodet model entry (Apache-2.0, own origin)', () => {
  assert.equal(OB.LABELS.length, 80);
  assert.equal(OB.LABELS[0], 'person');
  assert.equal(OB.LABELS[79], 'toothbrush');
  const src = readFileSync(new URL('../../src/fx/models.js', import.meta.url), 'utf8');
  assert.match(src, /nanodet:\s*\{ file: 'object_detection_nanodet_2022nov\.onnx', bytes: 3800954, licence: 'Apache-2\.0' \}/);
  const fetch = readFileSync(new URL('../../scripts/fetch-models.sh', import.meta.url), 'utf8');
  assert.match(fetch, /4b82da9944b88577175ee23a459dce2e26e6e4be573def65b1055dc2d9720186/);
});

/** A fake CanvasRenderingContext2D that counts drawing calls. */
function fakeCtx(w = 640, h = 480) {
  const calls = {};
  const grad = { addColorStop() {} };
  return new Proxy({ calls, canvas: { width: w, height: h } }, {
    get(t, k) {
      if (k in t) return t[k];
      if (k === 'createRadialGradient' || k === 'createLinearGradient') return () => grad;
      if (k === 'measureText') return (s) => ({ width: String(s).length * 8 });
      return (...a) => { calls[k] = (calls[k] || 0) + 1; return undefined; };
    },
    set(t, k, v) { t[k] = v; return true; },
  });
}
const drawn = (c) => (c.calls.fill || 0) + (c.calls.stroke || 0) + (c.calls.fillRect || 0) + (c.calls.fillText || 0);
const thing = (label, x = 0.3, y = 0.3, w = 0.3, h = 0.4) => OF.objectDetection({ label, score: 0.6, x, y, w, h });

test('object effects: every kind draws on the objects it is for', () => {
  const objs = [thing('cup'), thing('cat', 0.6, 0.2), thing('laptop', 0.1, 0.6, 0.3, 0.3)];
  for (const k of OF.OBJECT_KINDS) {
    const c = fakeCtx(), fx = new OF.ObjectFx();
    assert.equal(fx.draw(c, objs, { kinds: [k], strength: 1, w: 640, h: 480, t: 1, still: true }), true, k);
    assert.ok(drawn(c) > 0, k);
    assert.ok(OF.OBJECT_LABELS[k] && OF.OBJECT_HINTS[k], k);
  }
});

test('object effects: people are left alone; kinds pick their objects', () => {
  const people = [thing('person')];
  assert.equal(new OF.ObjectFx().draw(fakeCtx(), people, { kinds: ['labels'], strength: 1, w: 640, h: 480, still: true }), false);
  assert.deepEqual(OF.objectsFor('pets', [thing('cat'), thing('cup')]).map((o) => o.label), ['cat']);
  assert.deepEqual(OF.objectsFor('food', [thing('cat'), thing('donut')]).map((o) => o.label), ['donut']);
  assert.deepEqual(OF.objectsFor('tech', [thing('cell phone'), thing('cup')]).map((o) => o.label), ['cell phone']);
  assert.equal(new OF.ObjectFx().draw(fakeCtx(), [thing('cup')], { kinds: ['labels'], strength: 0, w: 640, h: 480 }), false);
});

test('object effects: tracker keeps ids steady and smooths boxes', () => {
  const tr = OF.newObjectTracks();
  const a = tr.update([thing('cup', 0.3, 0.3)], 0);
  const b = tr.update([thing('cup', 0.31, 0.3)], 0.1);
  assert.equal(a[0].id, b[0].id);
  assert.equal(b[0].label, 'cup');
  assert.ok(b[0].cx > a[0].cx && b[0].cx < 0.31 + 0.3 / 2 + 1e-9);
  assert.ok(Number.isFinite(b[0].angle));
});

test('scene: objects block is cleaned, counted and kept in buildScene', () => {
  const s = S.migrateScene({ objects: { on: true, kinds: ['labels', 'bogus', 'food', 'labels'], strength: 140 } });
  assert.deepEqual(s.objects.kinds, ['labels', 'food']);
  assert.equal(s.objects.on, true);
  assert.equal(s.objects.strength, 100);
  assert.equal(S.migrateScene({ objects: { on: true, kinds: [] } }).objects.on, false);
  assert.equal(S.countEffects(s), 1);
  const lab = S.defaultLab();
  lab.objects = { on: true, kinds: ['pets'], strength: 70 };
  assert.deepEqual(S.buildScene({ stack: [{ style: 'none', strength: 100 }], lab }).objects, { on: true, kinds: ['pets'], strength: 70 });
});
