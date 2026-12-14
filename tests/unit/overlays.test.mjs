// Unit tests for Wave J: src/fx/overlays.js (particles, fallback), src/fx/segment.js treatBg, and the
// Scene model's new overlay kinds and Person & background treatment.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const ctx = { console, Math, Date };
ctx.self = ctx;
vm.createContext(ctx);
for (const f of ['overlays.js', 'segment.js']) vm.runInContext(readFileSync(new URL(`../../src/fx/${f}`, import.meta.url), 'utf8'), ctx);
const O = ctx.FX.overlays, SEG = ctx.FX.segment;
const S = await import('../../src/scene.js');
const plain = (v) => JSON.parse(JSON.stringify(v));

test('eight procedural kinds; viewfinder and meters draw even with no face', () => {
  assert.deepEqual(plain(O.KINDS), ['wings', 'badges', 'viewfinder', 'streak', 'target', 'meters', 'scan', 'visor']);
  assert.deepEqual(plain(O.FRAME_KINDS), ['viewfinder', 'meters']);
});

test('draw: without OffscreenCanvas (old browsers, node) the frame comes back unchanged', () => {
  const img = { width: 4, height: 4, data: new Uint8ClampedArray(64) };
  assert.equal(O.draw(img, [{ cx: 2, cy: 2, eye: 2, angle: 0 }], { kind: 'target', strength: 1 }), img);
  assert.equal(O.draw(img, [], { kind: 'starburst', strength: 1, particles: [] }), img);   // nothing to draw
  assert.equal(O.draw(img, [], { kind: 'target', strength: 0 }), img);                     // strength 0
});

test('particles: spawn along motion in proportion to distance, none when still, fade out and stay capped', () => {
  const st = {};
  const g = (x) => [{ cx: x, cy: 100, eye: 40, angle: 0 }];
  assert.equal(O.stepParticles(st, g(100), 'target', 0).length, 0);       // first frame: history only
  assert.equal(O.stepParticles(st, g(100), 'target', 1).length, 0);       // no movement
  const after = O.stepParticles(st, g(130), 'target', 2).length;          // 30 px at eye 40 → 5 particles
  assert.equal(after, 5);
  const parts = O.stepParticles(st, g(160), 'target', 3);
  for (const q of parts) {
    assert.ok(q.x > 60 && q.x < 200, 'spawned near the path');
    assert.ok(['#5ff0ff', '#e6fbff'].includes(q.colour), 'colours follow the kind');
  }
  assert.equal(O.stepParticles(st, g(160), 'target', 40).length, 0);      // all past their life
  for (let f = 50; f < 90; f++) O.stepParticles(st, g(f % 2 ? 100 : 400), 'wings', f);
  assert.ok(st.overlayFx.parts.length <= 120);
});

test('treatBg: dim, mono, scan and none', () => {
  const px = [0, 0, 0];
  assert.deepEqual(plain(SEG.treatBg(px, 200, 100, 50, 'dim', 0, 0, 4, 32, 0)), [90, 45, 22.5]);
  const mono = plain(SEG.treatBg(px, 200, 100, 50, 'mono', 0, 0, 4, 32, 0));
  assert.ok(mono[0] === mono[1] && mono[1] === mono[2]);
  const onLine = plain(SEG.treatBg(px, 100, 100, 100, 'scan', 1, 4, 4, 32, 0));
  const offLine = plain(SEG.treatBg(px, 100, 100, 100, 'scan', 1, 5, 4, 32, 0));
  assert.ok(onLine[2] > offLine[2] + 100, 'scanline rows are bright cyan');
  assert.ok(offLine[0] < 100, 'background between lines is dimmed');
  assert.deepEqual(plain(SEG.treatBg(px, 1, 2, 3, 'none', 0, 0, 4, 32, 0)), [1, 2, 3]);
  assert.deepEqual(plain(SEG.BG_TREATMENTS), plain(S.BG_TREATMENTS));
});

test('Scene: the new kinds and background treatments survive cleaning, building and recipes', () => {
  assert.equal(S.OVERLAY_KINDS.length, 12);
  const sc = S.defaultScene();
  sc.overlays = { on: true, kind: 'visor', strength: 60 };
  sc.split = { on: true, feather: 40, bg: 'scan', subject: [{ style: 'pencil', strength: 100 }] };
  const m = S.migrateScene(sc);
  assert.equal(m.overlays.kind, 'visor');
  assert.equal(m.split.bg, 'scan');
  const bad = S.migrateScene({ ...sc, overlays: { on: true, kind: 'hologram' }, split: { ...sc.split, bg: 'blur' } });
  assert.equal(bad.overlays.kind, 'starburst');
  assert.equal(bad.split.bg, 'none');
  const r = S.validateRecipe(JSON.stringify({ layers: [{ style: 'noir' }], overlays: { on: true, kind: 'target' }, split: { on: true, bg: 'mono', subject: [{ style: 'pencil' }] } }));
  assert.ok(r.ok);
  assert.equal(r.scene.overlays.kind, 'target');
  assert.equal(r.scene.split.bg, 'mono');
  const look = S.readScene(m);
  assert.equal(look.lab.split.bg, 'scan');
});
