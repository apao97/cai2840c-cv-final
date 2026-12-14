// Unit tests for src/gpu/gl-filters.js pure helpers: mask placement from YuNet eye landmarks.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const G = await import('../../src/gpu/gl-filters.js');
const close = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} ≉ ${b}`);

test('faceGeometry: eye midpoint, eye distance and eye-line angle (YuNet re = right eye, image left)', () => {
  const g = G.faceGeometry({ re: { x: 100, y: 100 }, le: { x: 160, y: 100 } });
  assert.deepEqual(g, { cx: 130, cy: 100, eye: 60, angle: 0 });
  const t = G.faceGeometry({ re: { x: 0, y: 0 }, le: { x: 30, y: 30 } });
  close(t.angle, Math.PI / 4);
  close(t.eye, Math.hypot(30, 30));
});

test('maskQuad: the PNG eyes (35 % / 65 % across, 40 % down) land on the face eyes', () => {
  const face = { cx: 200, cy: 150, eye: 60, angle: 0 };
  const q = G.maskQuad(face, 512, 320);
  const W = 60 / 0.30, H = W * 320 / 512;
  close(q[0][0], 200 - W / 2); close(q[0][1], 150 - 0.4 * H);
  close(q[2][0], 200 + W / 2); close(q[2][1], 150 + 0.6 * H);
  // map the PNG's eye points through the quad: they hit the eyes (130±30, 150)
  const at = (u, v) => [q[0][0] + (q[1][0] - q[0][0]) * u + (q[3][0] - q[0][0]) * v, q[0][1] + (q[1][1] - q[0][1]) * u + (q[3][1] - q[0][1]) * v];
  const [lx, ly] = at(0.35, 0.4), [rx, ry] = at(0.65, 0.4);
  close(lx, 170); close(ly, 150); close(rx, 230); close(ry, 150);
});

test('maskQuad: rotation follows the eye line and keeps the anchor fixed', () => {
  const face = { cx: 50, cy: 80, eye: 40, angle: Math.PI / 2 };
  const q = G.maskQuad(face, 100, 100);
  const at = (u, v) => [q[0][0] + (q[1][0] - q[0][0]) * u + (q[3][0] - q[0][0]) * v, q[0][1] + (q[1][1] - q[0][1]) * u + (q[3][1] - q[0][1]) * v];
  const [ax, ay] = at(0.5, 0.4);
  close(ax, 50); close(ay, 80);
  const [lx, ly] = at(0.35, 0.4), [rx, ry] = at(0.65, 0.4);
  close(rx - lx, 0); close(ry - ly, 40);                     // eye line now points down the image
});

test('easeFaces: moves part of the way, wraps angles, and starts new faces in place', () => {
  const prev = [{ cx: 0, cy: 0, eye: 50, angle: 3.0 }];
  const next = [{ cx: 10, cy: 0, eye: 60, angle: -3.0 }];
  const [g] = G.easeFaces(prev, next, 0.5);
  close(g.cx, 5); close(g.eye, 55);
  assert.ok(g.angle > 3.0, 'eases across ±π the short way');
  const far = G.easeFaces(prev, [{ cx: 500, cy: 0, eye: 50, angle: 0 }], 0.5);
  assert.equal(far[0].cx, 500);
  assert.deepEqual(G.easeFaces([], next, 0.5), next);
});

test('three Fast filters (+ No filter, Wave M) with two slider labels each; no WebGL in node', () => {
  assert.deepEqual(G.FAST_FILTERS.map((f) => f.id), ['vhs', 'sketch', 'dots', 'none']);
  for (const f of G.FAST_FILTERS) assert.equal(f.sliders.length, 2);
  assert.equal(G.gpuSupported(), false);
  assert.equal(G.MASK_MAX_BYTES, 2 * 1024 * 1024);
});
