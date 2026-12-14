// Unit tests for Wave M: src/face-track.js (One Euro, stable multi-face tracks, mesh numbers),
// the recorder bitrate and the Scene model's mesh block.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const F = await import('../../src/face-track.js');
const S = await import('../../src/scene.js');
const R = await import('../../src/recorder.js');

test('One Euro: steadies a jittery still face, follows a moving one with little lag', () => {
  const f = new F.OneEuro({ minCutoff: 1.2, beta: 0.25 });
  let maxDev = 0;
  for (let i = 0; i < 90; i++) {
    const v = f.filter(0.5 + (i % 2 ? 0.01 : -0.01), i / 30);       // ±1 % jitter at 30 fps
    if (i > 10) maxDev = Math.max(maxDev, Math.abs(v - 0.5));
  }
  assert.ok(maxDev < 0.004, `jitter cut to ${maxDev}`);
  const g = new F.OneEuro({ minCutoff: 1.2, beta: 0.25 });
  let v = 0;
  for (let i = 0; i <= 30; i++) v = g.filter(i / 30, i / 30);          // moving 1 unit/s
  assert.ok(1 - v < 0.12, `lag ${1 - v}`);
  assert.equal(new F.OneEuro().filter(3, 1), 3);
});

test('FaceTracks: stable ids for two faces that swap order; forgotten after 0.5 s', () => {
  const t = new F.FaceTracks({ maxFaces: 3 });
  const a = { cx: 0.2, cy: 0.5, eye: 0.05, angle: 0 }, b = { cx: 0.8, cy: 0.5, eye: 0.05, angle: 0 };
  const [x, y] = t.update([a, b], 0);
  const out = t.update([{ ...b, cx: 0.79 }, { ...a, cx: 0.21 }], 1 / 30);
  assert.equal(out[0].id, y.id);
  assert.equal(out[1].id, x.id);
  t.update([], 0.7);
  assert.equal(t.tracks.length, 0);
  const n = t.update([a], 0.8);
  assert.ok(n[0].id > y.id, 'a new id after forgetting');
});

test('FaceTracks: angle filtering never jumps across ±π', () => {
  const t = new F.FaceTracks();
  t.update([{ cx: 0.5, cy: 0.5, eye: 0.1, angle: Math.PI - 0.01 }], 0);
  const [o] = t.update([{ cx: 0.5, cy: 0.5, eye: 0.1, angle: -Math.PI + 0.01 }], 0.033);
  assert.ok(Math.abs(Math.cos(o.angle) + 1) < 0.01, `angle ${o.angle}`);
});

/** A fake 478-point mesh: eyes, nose and mouth at given spots (normalized). */
function fakeMesh({ mouthGap = 0.005, eyeGap = 0.012 } = {}) {
  const lm = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5, z: 0 }));
  const set = (i, x, y) => { lm[i] = { x, y, z: 0 }; };
  set(468, 0.45, 0.4); set(473, 0.55, 0.4); set(1, 0.5, 0.47);
  set(61, 0.46, 0.55); set(291, 0.54, 0.55); set(13, 0.5, 0.55 - mouthGap / 2); set(14, 0.5, 0.55 + mouthGap / 2);
  set(33, 0.42, 0.4); set(133, 0.48, 0.4); set(159, 0.45, 0.4 - eyeGap / 2); set(145, 0.45, 0.4 + eyeGap / 2);
  set(263, 0.58, 0.4); set(362, 0.52, 0.4); set(386, 0.55, 0.4 - eyeGap / 2); set(374, 0.55, 0.4 + eyeGap / 2);
  return lm;
}

test('meshDetection: geometry from the irises, mouth and eye openness', () => {
  const d = F.meshDetection(fakeMesh(), 1);
  assert.ok(Math.abs(d.cx - 0.5) < 1e-6 && Math.abs(d.cy - 0.4) < 1e-6);
  assert.ok(Math.abs(d.eye - 0.1) < 1e-6);
  assert.equal(d.angle, 0);
  assert.equal(d.points.length, 956);
  assert.ok(d.mouth < 0.1, 'closed mouth');
  assert.ok(F.meshDetection(fakeMesh({ mouthGap: 0.04 })).mouth > 0.4, 'open mouth');
  assert.ok(d.blinkR > 0.15 && d.blinkL > 0.15, 'eyes open');
  const shut = F.meshDetection(fakeMesh({ eyeGap: 0.002 }));
  assert.ok(shut.blinkR < 0.13 && shut.blinkL < 0.13, 'eyes shut');
  const px = F.toPixels(d, 1000, 500);
  assert.ok(Math.abs(px.cx - 500) < 1e-3 && Math.abs(px.cy - 200) < 1e-3 && Math.abs(px.eye - 100) < 1e-3);
});

test('recorder bitrate: scales with size, 2.5–10 Mbit/s', () => {
  assert.equal(R.videoBitrate(640, 480, 30), 2_500_000);
  assert.ok(R.videoBitrate(1280, 720, 30) > 3_000_000);
  assert.equal(R.videoBitrate(1920, 1080, 30), 7_464_960);
  assert.equal(R.videoBitrate(3840, 2160, 60), 10_000_000);
});

test('Scene: mesh block defaults off, is validated, counted and carried by build/read; no face data', () => {
  assert.deepEqual(S.defaultLab().mesh, { on: false, kinds: [], strength: 85 });
  const m = S.migrateScene({ layers: [{ style: 'none' }], mesh: { on: true, kind: 'eyes', strength: 300, points: [1, 2] } });
  assert.deepEqual(m.mesh, { on: true, kinds: ['eyes'], strength: 100 });
  assert.deepEqual(S.migrateScene({ mesh: { on: true, kind: 'laser' } }).mesh.kinds, []);
  assert.equal(S.countEffects({ ...S.defaultLab(), mesh: { on: true, kinds: ['eyes'] } }), 1);
  assert.equal(m.layers[0].style, 'none');
  const r = S.validateRecipe({ app: 'lenslab', v: 1, layers: [{ style: 'none', strength: 100 }], mesh: { on: true, kind: 'mouth' } });
  assert.ok(r.ok);
  assert.deepEqual(r.scene.mesh.kinds, ['mouth']);
});
