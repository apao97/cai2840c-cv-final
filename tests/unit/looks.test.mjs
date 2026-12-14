// Wave H1 "Looks" worker code (qa-test-engineer): Draft pack, Living grain (params.phase), X-ray views
// (src/fx/views.js) and the Scene pipeline (src/fx/scene.js self.renderScene). H-contract §1a, §1b, §1d.
// The mock cv does simple real pixel maths (tests/helpers/mock-cv.mjs); results are about wiring,
// determinism, leaks and slider direction — NOT real OpenCV looks.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createMockCv } from '../helpers/mock-cv.mjs';
import { installShims } from '../helpers/node-shims.mjs';

installShims();
globalThis.self = globalThis;
for (const f of ['src/styles.js', 'src/fx/views.js', 'src/fx/scene.js']) {
  vm.runInThisContext(readFileSync(new URL('../../' + f, import.meta.url), 'utf8'), { filename: f });
}
const { STYLES, STYLE_MAPPING, applyStack, renderScene, FX } = globalThis;
const DRAFT = ['blueprint', 'linework', 'crosshatch', 'stipple'];
// H-contract §1b list, minus Polaroid: opencv-js-expert decided its paper border does not animate.
const LIVING = ['digicam', 'sepia', 'vhs', 'noir', 'glitch', 'halftone', 'webcam', 'stipple'];

function photo(w = 160, h = 120) {
  const d = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    let r = (x * 255) / (w - 1), g = (y * 255) / (h - 1), b = 120;
    if (x > w * 0.3 && x < w * 0.6 && y > h * 0.25 && y < h * 0.7) { r = 30; g = 30; b = 40; }      // dark block
    if ((x - w * 0.75) ** 2 + (y - h * 0.4) ** 2 < (h * 0.15) ** 2) { r = 240; g = 230; b = 220; }  // bright disc
    if (y > h * 0.82 && ((x >> 2) + (y >> 2)) % 2) { r *= 0.3; g *= 0.3; b *= 0.3; }               // checker band
    d[i] = r; d[i + 1] = g; d[i + 2] = b; d[i + 3] = 255;
  }
  return new ImageData(d, w, h);
}
const IMG = photo();
const BIG = photo(480, 360);
const run = (style, params, img = IMG, opts) => {
  const { cv, alive } = createMockCv(opts);
  const out = STYLES[style](cv, img, params);
  assert.equal(alive.size, 0, `${style} ${JSON.stringify(params)} leaked ${alive.size}`);
  return out;
};
const diff = (a, b) => { let s = 0; for (let i = 0; i < a.data.length; i++) if (i % 4 !== 3) s += Math.abs(a.data[i] - b.data[i]); return s / (a.data.length / 4); };
const same = (a, b) => a.width === b.width && a.height === b.height && Buffer.compare(Buffer.from(a.data), Buffer.from(b.data)) === 0;
const luma = (d, i) => 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
function stats(img) {
  const d = img.data; let n = 0, sum = 0, sq = 0, dark = 0, light = 0, hf = 0;
  for (let i = 0; i < d.length; i += 4) {
    const L = luma(d, i); n++; sum += L; sq += L * L; if (L < 100) dark++; if (L > 200) light++;
    if ((i / 4) % img.width < img.width - 1) hf += Math.abs(L - luma(d, i + 4));
  }
  const mean = sum / n;
  return { mean, std: Math.sqrt(Math.max(0, sq / n - mean * mean)), dark: dark / n, light: light / n, hf: hf / n };
}

// ---------- Draft pack (§1a) ----------
test('Draft: 4 styles registered with a monotonic mapping per slider', () => {
  for (const id of DRAFT) {
    assert.equal(typeof STYLES[id], 'function', id);
    assert.equal(typeof STYLE_MAPPING[id], 'function', id);
    for (const key of ['detail', 'contrast']) {
      const other = key === 'detail' ? 'contrast' : 'detail';
      const series = Array.from({ length: 101 }, (_, v) => STYLE_MAPPING[id]({ [key]: v, [other]: 50 }));
      let moved = 0;
      for (const f of Object.keys(series[0]).filter((k) => typeof series[0][k] === 'number')) {
        const vals = series.map((s) => s[f]);
        const up = vals.every((x, i) => !i || x >= vals[i - 1]), down = vals.every((x, i) => !i || x <= vals[i - 1]);
        assert.ok(up || down, `${id}.${f} not monotonic in ${key}`);
        if (vals[0] !== vals[100]) moved++;
      }
      assert.ok(moved > 0, `${id}: ${key} moves nothing`);
    }
  }
});

test('Draft: size, alpha, 0 leaks and determinism over a slider grid (incl. odd and tiny sizes)', () => {
  for (const id of DRAFT) {
    for (const [w, h] of [[160, 120], [97, 31], [5, 7]]) {
      const img = photo(w, h);
      for (const d of [0, 1, 50, 99, 100]) for (const c of [0, 50, 100]) {
        const a = run(id, { detail: d, contrast: c }, img), b = run(id, { detail: d, contrast: c }, img);
        assert.deepEqual([a.width, a.height], [w, h], id);
        assert.ok(same(a, b), `${id} ${d}/${c} ${w}x${h} not deterministic`);
        for (let i = 3; i < a.data.length; i += 4) if (a.data[i] !== 255) assert.fail(`${id} alpha`);
      }
    }
  }
});

test('Draft: leak-free when cv calls throw (bilateralFilter, findContours, drawContours, adaptiveThreshold, Canny, resize)', () => {
  for (const fn of ['bilateralFilter', 'findContours', 'drawContours', 'adaptiveThreshold', 'Canny', 'resize', 'erode']) {
    for (const id of DRAFT) {
      const { cv, alive } = createMockCv();
      cv[fn] = () => { throw new Error('boom'); };
      try { STYLES[id](cv, IMG, {}); } catch (e) { assert.match(e.message, /boom/); }
      assert.equal(alive.size, 0, `${id} leaked after ${fn} threw`);
    }
  }
});

test('Linework: every MatVector.get() Mat is deleted and contours are drawn with the 6-arg drawContours', () => {
  const { cv, alive, calls } = createMockCv();
  STYLES.linework(cv, IMG, { detail: 100, contrast: 100 });
  assert.equal(alive.size, 0);
  const finds = calls.filter((c) => c.fn === 'findContours').map((c) => c.mode);
  assert.deepEqual(finds, [cv.RETR_LIST, cv.RETR_EXTERNAL], 'thin pass (RETR_LIST) then outer pass (RETR_EXTERNAL)');
  assert.ok(calls.some((c) => c.fn === 'drawContours'), 'draws some contours');
  assert.ok(calls.some((c) => c.fn === 'bilateralFilter'));
});

// Slider direction: metric matches the slider label (higher = more of it).
const DIR = {
  blueprint: { detail: ['Detail: more white linework', (a, b) => stats(b).light > stats(a).light],
               contrast: ['Grid: more grid lines', (a, b, z) => diff(b, z) > diff(a, z) && stats(b).hf > stats(a).hf] },
  linework: { detail: ['Detail: more ink', (a, b) => stats(b).dark > stats(a).dark],
              contrast: ['Weight: heavier lines', (a, b) => stats(b).dark > stats(a).dark] },
  crosshatch: { detail: ['Density: more hatching (darker)', (a, b) => stats(b).mean < stats(a).mean],
                contrast: ['Contrast: more contrast', (a, b) => stats(b).std > stats(a).std] },
  stipple: { detail: ['Dots: more, finer dots', (a, b) => stats(b).hf > stats(a).hf],
             contrast: ['Contrast: more contrast', (a, b) => stats(b).std > stats(a).std] },
};
for (const id of DRAFT) for (const key of ['detail', 'contrast']) {
  const [label, check] = DIR[id][key];
  test(`Draft direction: ${id} ${key} — ${label}`, () => {
    // Sizes are "per 800 px" (S = long edge / 800): at 160 px several weights round to 1 px, so use 480 px.
    const at = (v) => run(id, { detail: 50, contrast: 50, [key]: v }, BIG);
    const a = at(0), b = at(100);
    assert.ok(diff(a, b) > 0.5, `${id} ${key}: 0 → 100 barely changes the image`);
    assert.ok(check(a, b, at(0)), `${id} ${key}: expected "${label}" (0: ${JSON.stringify(stats(a))}, 100: ${JSON.stringify(stats(b))})`);
  });
}

// ---------- Living grain (§1b) ----------
// Note O-H2: a NEGATIVE phase is not mapped to 0 by every style (digicam reseeds on -3). The contract only
// defines integer frame indexes ≥ 0 and fx/scene.js never passes a negative one, so this is not filed as a bug.
test('Living grain: phase absent = 0 = "0" = junk → byte-identical output for all 19 styles', () => {
  for (const id of Object.keys(STYLES)) {
    const base = { detail: 50, contrast: 50, mode: id === 'digicam' ? 'stamp' : undefined, stampText: "'26 12 05" };
    const ref = run(id, base);
    for (const phase of [0, '0', 'junk', null, NaN]) assert.ok(same(run(id, { ...base, phase }), ref), `${id} phase ${String(phase)}`);
  }
});

test('Living grain: phase > 0 changes the listed styles, is deterministic per phase, and differs frame to frame', () => {
  for (const id of LIVING) {
    const p = (phase) => run(id, { detail: 70, contrast: 70, phase });
    const f0 = p(0), f3 = p(3), f3b = p(3), f4 = p(4);
    assert.ok(!same(f0, f3), `${id}: phase 3 = phase 0`);
    assert.ok(same(f3, f3b), `${id}: phase 3 not deterministic`);
    assert.ok(!same(f3, f4), `${id}: frames 3 and 4 identical`);
  }
});

test('Living grain: styles without animated grain ignore the phase (incl. Polaroid paper, Blueprint mottling)', () => {
  const still = Object.keys(STYLES).filter((id) => !LIVING.includes(id));
  assert.deepEqual(still.sort(), ['blueprint', 'charcoal', 'crossprocess', 'crosshatch', 'flash', 'glow', 'ink', 'linework', 'none', 'pencil', 'pixel', 'polaroid'].sort());
  for (const id of still) assert.ok(same(run(id, { phase: 0 }), run(id, { phase: 7 })), `${id} changed with phase`);
});

// ---------- X-ray views (§1d) ----------
const view = (img, v, opts) => {
  const { cv, alive, calls } = createMockCv(opts);
  const out = FX.views.apply(cv, img, v);
  assert.equal(alive.size, 0, `views ${v} leaked`);
  return { out, calls };
};
test('X-ray edges: pure cyan (0,255,255) on black, same size; final / unknown → a copy of the input', () => {
  const { out } = view(IMG, 'edges');
  assert.deepEqual([out.width, out.height], [IMG.width, IMG.height]);
  let cyan = 0;
  for (let i = 0; i < out.data.length; i += 4) {
    const [r, g, b, a] = out.data.slice(i, i + 4);
    assert.equal(a, 255);
    assert.equal(r, 0, 'no red: cyan or black only');
    assert.equal(g, b, 'g = b: cyan or black only');
    if (g > 0) cyan++;
  }
  assert.ok(cyan > 0 && cyan < out.data.length / 4, `some edges (${cyan})`);
  for (const v of ['final', 'nope', undefined]) {
    const { out: o } = view(IMG, v);
    assert.ok(same(o, IMG), `${v} = input`);
    assert.notEqual(o, IMG, `${v} returns a new object`);
  }
});

test('X-ray luma: LUT fallback without applyColorMap; applyColorMap path when present; falls back when it throws', () => {
  const plain = view(IMG, 'luma');
  assert.ok(!plain.calls.some((c) => c.fn === 'applyColorMap'));
  assert.equal(FX.views.hasColorMap(createMockCv().cv), false);
  const withMap = view(IMG, 'luma', { colorMap: true });
  assert.equal(FX.views.hasColorMap(createMockCv({ colorMap: true }).cv), true);
  assert.ok(withMap.calls.some((c) => c.fn === 'applyColorMap'), 'applyColorMap used when available');
  assert.ok(!same(plain.out, withMap.out));
  // a throwing applyColorMap falls back to the LUT, leak-free
  const { cv, alive } = createMockCv({ colorMap: true });
  cv.applyColorMap = () => { throw new Error('no colormap'); };
  const fb = FX.views.apply(cv, IMG, 'luma');
  assert.equal(alive.size, 0);
  assert.ok(same(fb, plain.out), 'fallback = LUT ramp output');
  // brighter input → different false colour; dark and bright pixels map to different hues
  const d = plain.out.data, w = IMG.width;
  const at = (x, y) => Array.from(d.slice((y * w + x) * 4, (y * w + x) * 4 + 3));
  assert.notDeepEqual(at(70, 60), at(120, 48), 'dark block vs bright disc get different colours');
});

// ---------- Scene pipeline (fx/scene.js) ----------
const L = (style, strength = 100, params = { detail: 50, contrast: 50 }) => ({ style, params, strength });
const scene = (extra = {}) => ({ layers: [L('vhs', 70), L('halftone')], ...extra });
const render = (sc, ctx = {}, opts) => {
  const { cv, alive } = createMockCv(opts);
  const r = renderScene(cv, IMG, sc, { state: {}, ...ctx });
  assert.equal(alive.size, 0, 'renderScene leaked');
  return r;
};
const stack = (layers) => { const { cv } = createMockCv(); return applyStack(cv, IMG, layers); };

test('renderScene: a plain scene = applyStack, no extras, never the input object, caller scene untouched', () => {
  const sc = scene();
  const before = JSON.stringify(sc);
  const r = render(sc, { frameIndex: 9 });
  assert.ok(same(r.imageData, stack(sc.layers)));
  assert.ok(!r.extras || Object.keys(r.extras).length === 0, 'no extras for a plain scene');
  assert.equal(JSON.stringify(sc), before, 'scene not mutated (no phase written into it)');
  assert.notEqual(render({ layers: [L('pencil', 0)] }).imageData, IMG);
  // living off with any frameIndex, or living on at frame 0, = applyStack
  assert.ok(same(render(scene({ grain: { living: false } }), { frameIndex: 42 }).imageData, stack(sc.layers)));
  assert.ok(same(render(scene({ grain: { living: true } }), { frameIndex: 0 }).imageData, stack(sc.layers)));
});

test('renderScene: living grain on → each layer gets phase = frameIndex; frames differ', () => {
  const sc = scene({ grain: { living: true } });
  const f5 = render(sc, { frameIndex: 5 }).imageData;
  const manual = stack(sc.layers.map((l) => ({ ...l, params: { ...l.params, phase: 5 } })));
  assert.ok(same(f5, manual), 'frame 5 = applyStack with phase 5');
  assert.ok(!same(f5, render(sc, { frameIndex: 6 }).imageData), 'frames 5 and 6 differ');
  assert.ok(same(f5, render(sc, { frameIndex: 5.9 }).imageData), 'frameIndex floored');
});

test('renderScene: X-ray view → imageData is the view, extras.final is the pre-view image (separate buffer)', () => {
  for (const v of ['edges', 'luma']) {
    const r = render(scene({ view: v }));
    const final = stack(scene().layers);
    assert.ok(r.extras && r.extras.final, `${v}: extras.final present (Live records final while showing X-ray)`);
    assert.ok(same(r.extras.final, final), `${v}: extras.final = the final image`);
    assert.notEqual(r.extras.final.data.buffer, r.imageData.data.buffer, 'separate buffers (both transferable)');
    const { cv } = createMockCv();
    assert.ok(same(r.imageData, FX.views.apply(cv, final, v)), `${v}: imageData = view of the final image`);
  }
  assert.ok(!render(scene({ view: 'final' })).extras?.final, 'no extras.final for view final');
});

test('renderScene: H2 blocks switched on are no-ops until their modules exist; a registered hook is called with ctx.state', () => {
  const plain = render(scene()).imageData;
  const on = scene({ split: { on: true, subject: [L('noir')] }, trails: { on: true, kind: 'ghost' }, overlays: { on: true, kind: 'starburst' } });
  assert.ok(same(render(on).imageData, plain), 'split/trails/overlays without H2 modules = plain stack');
  const seen = [];
  FX.temporal = { sceneStage: (cv, img, sc, ctx, extras) => { seen.push(ctx.frameIndex); ctx.state.temporal = { n: 1 }; extras.trail = 'x'; return img; } };
  try {
    const state = {};
    const r = render(on, { frameIndex: 3, state });
    assert.deepEqual(seen, [3]);
    assert.deepEqual(state.temporal, { n: 1 });
    assert.equal(r.extras.trail, 'x');
  } finally { delete FX.temporal; }
});
