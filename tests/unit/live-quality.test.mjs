// Unit tests for src/live-quality.js (Wave L): camera constraints, shown size, adaptation.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const Q = await import('../../src/live-quality.js');

test('camera steps: Full HD 30 fps first, then 720p, then 640×480; all "ideal" (never required)', () => {
  assert.deepEqual(Q.CAMERA_STEPS.map((s) => `${s.width}x${s.height}`), ['1920x1080', '1280x720', '640x480']);
  const c = Q.cameraConstraints(Q.CAMERA_STEPS[0], 'environment');
  assert.deepEqual(c, { video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } }, audio: false });
  const json = JSON.stringify(Q.CAMERA_STEPS.map((s) => Q.cameraConstraints(s)));
  assert.ok(!/exact|"min"|"max"/.test(json), 'no hard limits that could refuse a camera');
  assert.equal(Q.cameraConstraints(Q.CAMERA_STEPS[2]).video.frameRate, undefined);
});

test('retry smaller only for size-type errors, never for a blocked or missing camera', () => {
  for (const n of ['OverconstrainedError', 'NotReadableError', 'AbortError', 'TypeError']) assert.ok(Q.retryableCameraError({ name: n }), n);
  for (const n of ['NotAllowedError', 'SecurityError', 'NotFoundError']) assert.ok(!Q.retryableCameraError({ name: n }), n);
});

test('shownEdge: object-fit contain in CSS pixels × devicePixelRatio', () => {
  assert.equal(Q.shownEdge(1920, 1080, 1280, 800, 1), 1280);      // width-limited
  assert.equal(Q.shownEdge(1920, 1080, 1280, 800, 2), 2560);      // Retina
  assert.equal(Q.shownEdge(1920, 1080, 390, 844, 3), 1170);       // phone portrait, landscape video
  assert.equal(Q.shownEdge(1080, 1920, 390, 844, 3), 2080);       // portrait video, width-limited
  assert.equal(Q.shownEdge(0, 0, 100, 100, 1), 0);
});

test('capEdge: shown size, at least the floor (640), never more than the camera gives', () => {
  assert.equal(Q.capEdge(Q.LIVE_EDGES, { shown: 2560, videoEdge: 1920 }), 1280);
  assert.equal(Q.capEdge(Q.LIVE_EDGES, { shown: 700, videoEdge: 1920 }), 640);
  assert.equal(Q.capEdge(Q.LIVE_EDGES, { shown: 300, videoEdge: 1920 }), 640);    // floor
  assert.equal(Q.capEdge(Q.LIVE_EDGES, { shown: 300, videoEdge: 1920, floor: 480 }), 480);
  assert.equal(Q.capEdge(Q.LIVE_EDGES, { shown: 2560, videoEdge: 640 }), 640);    // VGA camera
  assert.equal(Q.capEdge(Q.FAST_EDGES, { shown: 2560, videoEdge: 1920, floor: 1280 }), 1920);
  assert.equal(Q.capEdge(Q.FAST_EDGES, { shown: 1170, videoEdge: 1920, floor: 1280 }), 1280);   // phones stay sharp
});

test('startEdge: sharp first (Wave M), from cores and memory, within the cap', () => {
  assert.equal(Q.startEdge(Q.LIVE_EDGES, { cores: 8, memory: 8, cap: 1280 }), 960);
  assert.equal(Q.startEdge(Q.LIVE_EDGES, { cores: 4, memory: 4, cap: 1280 }), 800);
  assert.equal(Q.startEdge(Q.LIVE_EDGES, { cores: 2, memory: 4, cap: 1280 }), 640);
  assert.equal(Q.startEdge(Q.LIVE_EDGES, { cores: 8, memory: 2, cap: 1280 }), 480);
  assert.equal(Q.startEdge(Q.LIVE_EDGES, { cores: 8, memory: 8, cap: 640 }), 640);
});

test('adapt: down after 3 slow checks and that size becomes a ceiling; up after 3 quick checks', () => {
  const L = Q.LIVE_EDGES, rules = Q.CPU_RULES;
  let s = Q.newAdaptState(800);
  s = Q.adapt(s, { fps: 8, ladder: L, cap: 1280, rules });
  s = Q.adapt(s, { fps: 8, ladder: L, cap: 1280, rules });
  assert.equal(s.edge, 800, 'two slow seconds are not enough');
  s = Q.adapt(s, { fps: 8, ladder: L, cap: 1280, rules });
  assert.equal(s.edge, 640); assert.ok(s.changed); assert.equal(s.ceiling, 800);
  for (let i = 0; i < 6; i++) s = Q.adapt(s, { fps: 60, ladder: L, cap: 1280, rules });
  assert.equal(s.edge, 640, 'no flapping back to the size that was too slow');
  s = { ...s, ceiling: Infinity };                     // filters changed
  for (let i = 0; i < 3; i++) s = Q.adapt(s, { fps: 30, ladder: L, cap: 1280, rules });
  assert.equal(s.edge, 800);
  s = Q.adapt(s, { fps: 60, ladder: L, cap: 480, rules });       // window made smaller
  assert.equal(s.edge, 480); assert.ok(s.changed);
  let m = Q.newAdaptState(360);
  for (let i = 0; i < 4; i++) m = Q.adapt(m, { fps: 3, ladder: L, rules });
  assert.equal(m.edge, 360, 'never below the smallest step');
  const z = Q.adapt(Q.newAdaptState(640), { fps: 0, ladder: L, cap: 1280, rules });
  assert.equal(z.edge, 640);
  // 12 fps capacity (~80 ms a frame) keeps the sharp size: sharpness first
  let k = Q.newAdaptState(960);
  for (let i = 0; i < 6; i++) k = Q.adapt(k, { fps: 12, ladder: L, cap: 1280, rules });
  assert.equal(k.edge, 960);
});

test('capacity / ema', () => {
  assert.equal(Q.capacity(25), 40);
  assert.equal(Q.capacity(0), 0);
  assert.equal(Q.ema(0, 30), 30);
  assert.equal(Q.ema(30, 40), 32);
});
