// Unit tests for Wave N: hand gestures (src/hand-track.js), hand powers (src/hand-fx.js) and the
// face effects (src/mesh-fx.js) drawn against a recording fake 2D context, plus the Scene blocks.
import { test } from 'node:test';
import assert from 'node:assert/strict';

globalThis.performance = globalThis.performance || { now: () => Date.now() };
const HT = await import('../../src/hand-track.js');
const HF = await import('../../src/hand-fx.js');
const MF = await import('../../src/mesh-fx.js');
const S = await import('../../src/scene.js');

/** A fake CanvasRenderingContext2D that counts drawing calls. */
function fakeCtx() {
  const calls = {};
  const grad = { addColorStop() {} };
  return new Proxy({ calls }, {
    get(t, k) {
      if (k === 'calls') return calls;
      if (k in t) return t[k];
      if (k === 'createRadialGradient' || k === 'createLinearGradient') return () => grad;
      return (...a) => { calls[k] = (calls[k] || 0) + 1; return undefined; };
    },
    set(t, k, v) { t[k] = v; return true; },
  });
}
const drawn = (c) => (c.calls.fill || 0) + (c.calls.stroke || 0) + (c.calls.fillRect || 0) + (c.calls.drawImage || 0);

/** A synthetic hand (normalized): wrist at the bottom, palm 1 unit long, fingers 0.9; `curl` folds fingers. */
function hand({ cx = 0.5, cy = 0.6, s = 0.1, curl = [0, 0, 0, 0, 0], pinch = false } = {}) {
  const p = new Float32Array(42);
  const set = (i, x, y) => { p[2 * i] = cx + x * s; p[2 * i + 1] = cy + y * s; };
  set(0, 0, 1);                                                     // wrist
  const knuckle = [[-0.55, 0.55], [-0.35, 0], [0, -0.05], [0.33, 0], [0.62, 0.1]];
  knuckle.forEach(([x, y], f) => {
    const len = f === 0 ? 0.7 : 0.9, c = curl[f];
    for (let j = 1; j <= 4; j++) {
      const k = (j - 1) / 3;                                        // knuckle … tip
      // extended: straight up (thumb: out to the side); curled: the finger folds back towards the palm
      const ext = f === 0 ? [x - 0.5 * len * k, y - 0.5 * len * k] : [x, y - len * k];
      const fold = [x * (1 - 0.3 * k) + (f === 0 ? 0.3 * k : 0), y - 0.25 * Math.sin(k * Math.PI) + 0.45 * k];
      set(f * 4 + j, ext[0] * (1 - c) + fold[0] * c, ext[1] * (1 - c) + fold[1] * c);
    }
  });
  if (pinch) { p[8] = p[16]; p[9] = p[17]; }                        // thumb tip onto index tip
  return p;
}

test('gestures: open hand, pointing, pinching and fist', () => {
  const open = HT.gestures(hand(), 1);
  assert.ok(open.openPalm && !open.pointing && !open.fist, JSON.stringify(open));
  const point = HT.gestures(hand({ curl: [1, 0, 1, 1, 1] }), 1);
  assert.ok(point.pointing && !point.openPalm, JSON.stringify(point));
  const fist = HT.gestures(hand({ curl: [1, 1, 1, 1, 1] }), 1);
  assert.ok(fist.fist && !fist.pointing, JSON.stringify(fist));
  assert.ok(HT.gestures(hand({ pinch: true }), 1).pinching);
  assert.ok(open.open > fist.open);
});

test('handDetection + tracks: palm centre, size, stable id; gestures on smoothed points', () => {
  const lm = (p) => Array.from({ length: 21 }, (_, i) => ({ x: p[2 * i], y: p[2 * i + 1], z: 0 }));
  const d = HT.handDetection(lm(hand()), 1);
  assert.equal(d.points.length, 42);
  assert.ok(Math.abs(d.cx - 0.5) < 0.05 && d.eye > 0.05);
  const tr = HT.newHandTracks();
  const a = HT.withGestures(tr.update([d], 0), 1);
  const b = HT.withGestures(tr.update([HT.handDetection(lm(hand({ cx: 0.51 })), 1)], 0.033), 1);
  assert.equal(a[0].id, b[0].id);
  assert.ok(b[0].g.openPalm);
});

test('every hand power draws without errors; draw-in-air keeps strokes and an open palm clears them', () => {
  const g = (p) => ({ id: 1, points: p, g: HT.gestures(p, 1) });
  for (const k of HF.HAND_KINDS) {
    const fx = new HF.HandFx(), c = fakeCtx();
    const seq = [{ pinch: true }, {}, { curl: [1, 0, 1, 1, 1] }, { curl: [1, 0, 1, 1, 1] }, { curl: [1, 1, 1, 1, 1] }];   // pinch, open, point, point, fist
    seq.forEach((o, i) => fx.draw(c, [g(hand({ cx: 0.4 + i * 0.02, ...o })), { ...g(hand({ cx: 0.7 })), id: 2 }], { kinds: [k], w: 640, h: 480, t: i / 30 }));
    assert.ok(drawn(c) > 0, `${k} drew nothing`);
  }
  const fx = new HF.HandFx(), c = fakeCtx();
  for (let i = 0; i < 10; i++) fx.draw(c, [g(hand({ cx: 0.3 + i * 0.03, curl: [1, 0, 1, 1, 1] }))], { kinds: ['draw'], w: 640, h: 480, t: i / 30 });
  assert.equal(fx.strokes.length, 1);
  assert.ok(fx.strokes[0].pts.length >= 9);
  for (let i = 0; i < 25; i++) fx.draw(c, [g(hand())], { kinds: ['draw'], w: 640, h: 480, t: 1 + i / 30 });
  assert.equal(fx.strokes.length, 0, 'open palm held → cleared');
  // pinch then release shoots stars
  const st = new HF.HandFx();
  st.draw(c, [g(hand({ pinch: true }))], { kinds: ['stars'], w: 640, h: 480, t: 0 });
  st.draw(c, [g(hand())], { kinds: ['stars'], w: 640, h: 480, t: 0.03 });
  assert.ok(st.parts.length >= 10);
  // still mode leaves the Live particles alone
  const before = st.parts.length;
  st.draw(fakeCtx(), [g(hand())], { kinds: ['sparkles'], w: 640, h: 480, still: true });
  assert.equal(st.parts.length, before);
  assert.equal(new HF.HandFx().draw(c, [], { kinds: [], w: 10, h: 10 }), false);
});

/** A fake 478-point face mesh around (0.5, 0.4). */
function face({ mouth = 0.005, eye = 0.012 } = {}) {
  const pts = new Float32Array(478 * 2);
  for (let i = 0; i < 478; i++) { const a = i * 2.399; pts[2 * i] = 0.5 + Math.cos(a) * 0.08 * ((i % 7) / 7); pts[2 * i + 1] = 0.45 + Math.sin(a) * 0.1 * ((i % 7) / 7); }
  const set = (i, x, y) => { pts[2 * i] = x; pts[2 * i + 1] = y; };
  set(468, 0.45, 0.4); set(473, 0.55, 0.4); set(1, 0.5, 0.47); set(13, 0.5, 0.55 - mouth / 2); set(14, 0.5, 0.55 + mouth / 2);
  return { id: 1, points: pts, cx: 0.5, cy: 0.4, eye: 0.1, angle: 0.1, mouth: mouth / 0.08, blinkL: eye * 20, blinkR: eye * 20 };
}

test('every face effect draws on a face, several at once; mouth-driven ones react', () => {
  for (const k of MF.MESH_KINDS) {
    const c = fakeCtx();
    assert.ok(new MF.FaceFx().draw(c, [face({ mouth: 0.04 })], { kinds: [k], w: 640, h: 480, t: 1 }), k);
    assert.ok(drawn(c) > 0, `${k} drew nothing`);
  }
  const many = fakeCtx();
  new MF.FaceFx().draw(many, [face()], { kinds: ['bunny', 'blush', 'crown'], w: 640, h: 480 });
  const one = fakeCtx();
  new MF.FaceFx().draw(one, [face()], { kinds: ['bunny'], w: 640, h: 480 });
  assert.ok(drawn(many) > drawn(one));
  const closed = fakeCtx(), open = fakeCtx();
  new MF.FaceFx().draw(closed, [face({ mouth: 0.002 })], { kinds: ['rainbow'], w: 640, h: 480 });
  new MF.FaceFx().draw(open, [face({ mouth: 0.05 })], { kinds: ['rainbow'], w: 640, h: 480 });
  assert.ok((open.calls.lineTo || 0) > (closed.calls.lineTo || 0), 'open mouth pours the rainbow');
  assert.equal(new MF.FaceFx().draw(fakeCtx(), [face()], { kinds: [], w: 10, h: 10 }), false);
  assert.equal(MF.MESH_KINDS.length, 18);
  assert.equal(HF.HAND_KINDS.length, 12);
});

test('Scene: mesh kinds (several, old single kind migrated) and hands blocks; recipes keep them', () => {
  const m = S.migrateScene({ mesh: { on: true, kind: 'eyes' }, hands: { on: true, kinds: ['orbs', 'nope', 'orbs', 'draw'] } });
  assert.deepEqual(m.mesh, { on: true, kinds: ['eyes'], strength: 85 });
  assert.deepEqual(m.hands, { on: true, kinds: ['orbs', 'draw'], strength: 90 });
  assert.equal(S.migrateScene({ hands: { on: true, kinds: [] } }).hands.on, false, 'on needs a kind');
  assert.equal(S.countEffects({ ...S.defaultLab(), mesh: { on: true, kinds: ['hearts'] }, hands: { on: true, kinds: ['orbs'] } }), 2);
  const r = S.validateRecipe({ app: 'lenslab', v: 1, layers: [{ style: 'none' }], mesh: { on: true, kinds: ['bunny', 'blush'] }, hands: { on: true, kinds: ['lightning'] } });
  assert.ok(r.ok);
  assert.deepEqual(r.scene.mesh.kinds, ['bunny', 'blush']);
  assert.deepEqual(r.scene.hands.kinds, ['lightning']);
});
