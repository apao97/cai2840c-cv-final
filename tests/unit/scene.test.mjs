// Unit tests for src/scene.js (page-side Scene model; owner web-platform-engineer) — qa-test-engineer, Wave H1.
// H-contract §0, §3b, H-D4 (per-side styleParams), H-D10 (no Polaroid on the person side), flows §7.6 (no view stored).
import { test } from 'node:test';
import assert from 'node:assert/strict';
const S = await import('../../src/scene.js');

const L = (style, strength = 100, params) => (params ? { style, strength, params } : { style, strength });

test('defaults: every feature off, view final, pencil 50/50 at 100 %; fresh copies each call', () => {
  const sc = S.defaultScene();
  assert.equal(sc.app, 'lenslab');
  assert.equal(sc.v, 1);
  assert.deepEqual(sc.layers, [{ style: 'pencil', params: { detail: 50, contrast: 50 }, strength: 100 }]);
  assert.equal(sc.split.on, false); assert.equal(sc.trails.on, false); assert.equal(sc.overlays.on, false);
  assert.equal(sc.grain.living, false); assert.equal(sc.view, 'final');
  assert.ok(S.isPlainScene(sc));
  assert.equal(S.countEffects(sc), 0);
  const a = S.defaultLab(); a.trails.on = true;
  assert.equal(S.defaultLab().trails.on, false, 'defaultLab returns a fresh object');
  assert.deepEqual(S.VIEWS, ['final', 'edges', 'luma']);
  assert.ok(S.KNOWN_STYLES.includes('stipple') && S.KNOWN_STYLES.length === 20);
});

test('cleanParams: clamps 0–100, rounds, defaults 50; mode only for styles with modes; stampText only for digicam', () => {
  assert.deepEqual(S.cleanParams('vhs', { detail: 140, contrast: -3, mode: 'x', stampText: "'26" }), { detail: 100, contrast: 0 });
  assert.deepEqual(S.cleanParams('ink', { detail: 'x', mode: 'nope' }), { detail: 50, contrast: 50, mode: 'lines' });
  assert.deepEqual(S.cleanParams('ink', { mode: 'fill' }).mode, 'fill');
  assert.deepEqual(S.cleanParams('digicam', { detail: 33.6, stampText: "'26 12 05" }), { detail: 34, contrast: 50, mode: 'stamp', stampText: "'26 12 05" });
  assert.equal(S.cleanParams('digicam', { stampText: 'x'.repeat(17) }).stampText, undefined, 'stamp text over 16 chars dropped');
});

test('migrateStyleParams: Wave F/G flat shape → background side; per-side shape kept; unknown styles dropped (H-D4)', () => {
  assert.deepEqual(S.migrateStyleParams({ vhs: { detail: 20, contrast: 80 }, lomo: { detail: 1 } }),
    { background: { vhs: { detail: 20, contrast: 80 } }, person: {} });
  assert.deepEqual(S.migrateStyleParams({ background: { vhs: { detail: 20 } }, person: { noir: { contrast: 90 }, nope: {} } }),
    { background: { vhs: { detail: 20, contrast: 50 } }, person: { noir: { detail: 50, contrast: 90 } } });
  assert.deepEqual(S.migrateStyleParams(null), { background: {}, person: {} });
  assert.deepEqual(S.migrateStyleParams([1, 2]), { background: {}, person: {} });
});

test('normalizeLayers: unique, ≤ 3 (keeps the top 3), Polaroid on top; person side drops Polaroid and may be empty', () => {
  assert.deepEqual(S.normalizeLayers([L('polaroid'), L('vhs', 70), L('vhs', 10), L('lomo')]),
    [{ style: 'vhs', strength: 70 }, { style: 'polaroid', strength: 100 }]);
  assert.deepEqual(S.normalizeLayers([L('a'), L('noir'), L('glow'), L('sepia'), L('pixel')]).map((l) => l.style), ['glow', 'sepia', 'pixel']);
  assert.deepEqual(S.normalizeLayers([]), [{ style: 'pencil', strength: 100 }], 'background never empty');
  assert.deepEqual(S.normalizeLayers([L('polaroid')], { side: 'person' }), [], 'H-D10: no Polaroid on the person side');
  assert.deepEqual(S.normalizeLayers([L('vhs', 150), L('noir', 'x')]), [{ style: 'vhs', strength: 100 }, { style: 'noir', strength: 100 }]);
  assert.deepEqual(S.normalizeLayers([{ style: 'ink', strength: 40, params: { mode: 'fill', detail: 7 } }]),
    [{ style: 'ink', strength: 40, params: { detail: 7, contrast: 50, mode: 'fill' } }]);
});

test('migrateScene: Scene, {layers}, gallery record (old {style,params}, {layers}, {scene}), Wave G {stack}; never throws', () => {
  const g = S.migrateScene({ stack: [L('polaroid'), L('glow', 70)] }, { styleParams: { glow: { detail: 10, contrast: 90 } } });
  assert.deepEqual(g.layers, [{ style: 'glow', params: { detail: 10, contrast: 90 }, strength: 70 },
    { style: 'polaroid', params: { detail: 50, contrast: 50 }, strength: 100 }], 'Wave G settings + flat styleParams');
  assert.ok(S.isPlainScene(g));
  const old = S.migrateScene({ style: 'charcoal', params: { detail: 61, contrast: 39 } });
  assert.deepEqual(old.layers, [{ style: 'charcoal', params: { detail: 61, contrast: 39 }, strength: 100 }], 'pre-Wave-G record');
  const rec = S.migrateScene({ scene: { layers: [L('vhs', 50, { detail: 1, contrast: 2 })], grain: { living: true }, view: 'edges' } });
  assert.equal(rec.grain.living, true);
  assert.equal(rec.view, 'edges');
  for (const junk of [null, undefined, 42, 'x', [], { layers: 'x' }, { layers: [{ style: 'lomo' }] }]) {
    const sc = S.migrateScene(junk);
    assert.equal(sc.layers[0].style, 'pencil', `${JSON.stringify(junk)} → default pencil`);
  }
  const bad = S.migrateScene({ layers: [L('vhs')], trails: { on: 'yes', kind: 'laser', decay: 400 }, overlays: { on: true, kind: 'pixel', strength: -1 }, view: 'thermal' });
  assert.deepEqual(bad.trails, { on: false, kind: 'neon', decay: 100, strength: 70 }, 'only literal true turns a feature on; bad kind → default');
  assert.deepEqual(bad.overlays, { on: true, kind: 'pixel', strength: 0 });
  assert.equal(bad.view, 'final');
  const split = S.migrateScene({ layers: [L('vhs')], split: { on: true, subject: [] } });
  assert.equal(split.split.on, false, 'split with no subject layers is off');
});

test('withoutView: removes view, deep copy (caller untouched)', () => {
  const sc = S.migrateScene({ layers: [L('vhs')], view: 'luma' });
  const out = S.withoutView(sc);
  assert.equal('view' in out, false);
  assert.equal(sc.view, 'luma');
  out.layers[0].strength = 1;
  assert.equal(sc.layers[0].strength, 100);
});

test('buildScene / readScene round trip with per-side params (H-D4) and the Digicam stamp', () => {
  const look = {
    stack: [L('digicam', 80), L('vhs', 60)],
    person: [L('noir', 100)],
    styleParams: { background: { vhs: { detail: 20, contrast: 30 }, digicam: { mode: 'stamp' } }, person: { noir: { contrast: 90 }, vhs: { detail: 99 } } },
    lab: { ...S.defaultLab(), split: { on: true, feather: 40 }, grain: { living: true }, view: 'edges' },
  };
  const sc = S.buildScene(look, { stamp: "'26 12 05" });
  assert.deepEqual(sc.layers[0], { style: 'digicam', params: { detail: 50, contrast: 50, mode: 'stamp', stampText: "'26 12 05" }, strength: 80 });
  assert.deepEqual(sc.layers[1].params, { detail: 20, contrast: 30 }, 'background vhs params');
  assert.deepEqual(sc.split, { on: true, subject: [{ style: 'noir', params: { detail: 50, contrast: 90 }, strength: 100 }], feather: 40, bg: 'none' });   // Wave J: bg defaults to 'none'
  assert.equal(sc.view, 'edges');
  assert.equal(S.countEffects(sc), 3, 'split + living grain + X-ray');
  assert.equal(S.isPlainScene(sc), false);
  const noStamp = S.buildScene({ ...look, styleParams: { background: { digicam: { mode: 'clean' } } } }, { stamp: "'26 12 05" });
  assert.equal(noStamp.layers[0].params.stampText, undefined, 'clean mode → no stamp text');
  const back = S.readScene(sc);
  assert.deepEqual(back.stack, [{ style: 'digicam', strength: 80 }, { style: 'vhs', strength: 60 }]);
  assert.deepEqual(back.person, [{ style: 'noir', strength: 100 }]);
  assert.deepEqual(back.styleParams.background.vhs, { detail: 20, contrast: 30 });
  assert.deepEqual(back.styleParams.person.noir, { detail: 50, contrast: 90 });
  assert.equal(back.styleParams.person.vhs, undefined, 'person memory is separate from background');
  assert.equal(back.stampText, "'26 12 05");
  assert.equal(back.lab.view, 'edges');
  // a flat (Wave G) styleParams object passed in is migrated, not mixed
  const r2 = S.readScene({ layers: [L('glow', 100, { detail: 5, contrast: 6 })] }, { vhs: { detail: 1 } });
  assert.deepEqual(r2.styleParams.background, { vhs: { detail: 1, contrast: 50 }, glow: { detail: 5, contrast: 6 } });
});

test('validateRecipe: ok path drops unknown fields and view, keeps name; error codes badJson / newer / unknownStyle / badValues', () => {
  const ok = S.validateRecipe(JSON.stringify({ app: 'lenslab', v: 1, name: '  Beach  ', created: '2026-12-05T10:00:00Z', layers: [L('vhs', 70, { detail: 20, contrast: 30 })],
    grain: { living: true }, view: 'edges', evil: '<script>', split: { on: false, subject: [], feather: 50, extra: 1 } }));
  assert.equal(ok.ok, true);
  assert.equal(ok.name, 'Beach');
  assert.equal('view' in ok.scene, false);
  assert.equal('evil' in ok.scene, false);
  assert.equal('extra' in ok.scene.split, false);
  assert.equal(ok.scene.grain.living, true);
  assert.deepEqual(ok.scene.layers, [{ style: 'vhs', params: { detail: 20, contrast: 30 }, strength: 70 }]);
  const cases = [
    ['{not json', 'badJson'], ['[1,2]', 'badJson'], [42, 'badJson'],
    [{ v: 2, layers: [L('vhs')] }, 'newer'],
    [{ v: 1.5, layers: [L('vhs')] }, 'badValues'], [{ app: 'other', layers: [L('vhs')] }, 'badValues'],
    [{ layers: [] }, 'badValues'], [{ layers: [L('vhs'), L('glow'), L('noir'), L('sepia')] }, 'badValues'],
    [{ layers: [L('vhs'), L('vhs')] }, 'badValues'], [{ layers: [L('vhs', 101)] }, 'badValues'], [{ layers: [L('vhs', '50')] }, 'badValues'],
    [{ layers: [{ style: 'vhs', params: [1] }] }, 'badValues'], [{ layers: [{ style: 7 }] }, 'badValues'],
    [{ layers: [L('vhs')], split: { subject: [L('noir'), L('noir')] } }, 'badValues'],
  ];
  for (const [input, code] of cases) assert.equal(S.validateRecipe(input).code, code, JSON.stringify(input));
  const unk = S.validateRecipe({ layers: [L('lomo'), L('vhs')], split: { subject: [L('kodachrome')] } });
  assert.equal(unk.code, 'unknownStyle');
  assert.deepEqual(unk.styles.sort(), ['kodachrome', 'lomo']);
});

test('serializeRecipe: Scene minus view plus name/created; validates back to the same scene', () => {
  const sc = S.migrateScene({ layers: [L('blueprint', 80, { detail: 70, contrast: 10 })], grain: { living: true }, view: 'luma' });
  const text = S.serializeRecipe(sc, { name: 'Plans', created: '2026-12-12T00:00:00.000Z' });
  const obj = JSON.parse(text);
  assert.equal(obj.name, 'Plans'); assert.equal(obj.created, '2026-12-12T00:00:00.000Z');
  assert.equal('view' in obj, false);
  const back = S.validateRecipe(text);
  assert.equal(back.ok, true);
  assert.deepEqual(back.scene, S.withoutView(sc));
});
