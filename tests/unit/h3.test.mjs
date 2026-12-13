// Unit tests for Wave H3 pure modules: src/fx/palette.js (JS k-means path), src/ui/palette.js (Looks that
// match rules), src/recipe-link.js (share links, files, error copy). H-contract §3a, §3b; flows §7.10, §7.11.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const P = await import('../../src/ui/palette.js');
const RL = await import('../../src/recipe-link.js');
const S = await import('../../src/scene.js');

// ---------- worker palette (no cv.kmeans → JS fallback, like the test stub) ----------
const ctx = { console };
ctx.self = ctx;
vm.createContext(ctx);
vm.runInContext(readFileSync(new URL('../../src/fx/palette.js', import.meta.url), 'utf8'), ctx);
const fakeCv = {
  matFromImageData: (i) => ({ data: i.data, w: i.width, h: i.height, delete() {} }),
  Mat: function Mat() { this.data = new Uint8Array(0); this.delete = () => {}; },
  Size: function Size(w, h) { this.width = w; this.height = h; },
  INTER_AREA: 3,
  resize(src, dst, size) {   // nearest-neighbour stand-in
    const W = size.width, H = size.height, sw = src.cols || 0;
    dst.data = new Uint8Array(W * H * 4);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const sx = Math.floor((x * src.w) / W), sy = Math.floor((y * src.h) / H);
      dst.data.set(src.data.subarray((sy * src.w + sx) * 4, (sy * src.w + sx) * 4 + 4), (y * W + x) * 4);
    }
    void sw;
  },
};
const img = (w, h, fn) => {
  const d = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) d.set(fn(i % w, Math.floor(i / w)), i * 4);
  return { width: w, height: h, data: d };
};

test('palette.extract: two flat colours → two swatches with the right shares, sorted, deterministic', () => {
  const im = img(20, 10, (x) => (x < 14 ? [232, 163, 60, 255] : [20, 30, 200, 255]));
  const a = JSON.parse(JSON.stringify(ctx.FX.palette.extract(fakeCv, im, 5)));   // plain objects (vm realm)
  assert.deepEqual(a.map((c) => c.hex), ['#E8A33C', '#141EC8']);
  assert.equal(a[0].share, 0.7);
  assert.equal(a[1].share, 0.3);
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.FX.palette.extract(fakeCv, im, 5))), a);
});

test('palette.extract: ≤ k colours, shares sum to 1, transparent pixels ignored, empty image → []', () => {
  const im = img(16, 16, (x, y) => (y < 2 ? [0, 0, 0, 0] : [x * 16, y * 16, 128, 255]));
  const a = ctx.FX.palette.extract(fakeCv, im, 5);
  assert.ok(a.length <= 5 && a.length >= 2);
  assert.ok(Math.abs(a.reduce((s, c) => s + c.share, 0) - 1) < 0.01);
  for (let i = 1; i < a.length; i++) assert.ok(a[i - 1].share >= a[i].share);
  for (const c of a) assert.match(c.hex, /^#[0-9A-F]{6}$/);
  assert.deepEqual(Array.from(ctx.FX.palette.extract(fakeCv, img(4, 4, () => [9, 9, 9, 0]), 5)), []);
});

test('palette.extract: large images are downscaled to ≤ 64 px before clustering', () => {
  let asked = null;
  const cv = { ...fakeCv, resize(src, dst, size, fx, fy, interp) { asked = { size, interp }; fakeCv.resize({ ...src, w: 400, h: 200 }, dst, size); } };
  ctx.FX.palette.extract(cv, img(400, 200, () => [10, 200, 10, 255]), 5);
  assert.equal(Math.max(asked.size.width, asked.size.height), 64);
  assert.equal(asked.interp, 3);
});

// ---------- Looks that match ----------
const pal = (cs) => cs.map(([rgb, share]) => ({ rgb, share, hex: '#000000' }));
const CASES = {
  'golden-hour': pal([[[240, 180, 90], 0.5], [[250, 210, 140], 0.3], [[200, 120, 60], 0.2]]),
  midnight: pal([[[30, 30, 32], 0.6], [[70, 70, 75], 0.3], [[120, 118, 115], 0.1]]),
  'electric-blue': pal([[[20, 60, 220], 0.5], [[40, 120, 240], 0.3], [[10, 10, 40], 0.2]]),
  'pastel-day': pal([[[250, 200, 220], 0.4], [[200, 230, 250], 0.35], [[230, 250, 210], 0.25]]),
  'old-soul': pal([[[140, 100, 60], 0.45], [[110, 80, 50], 0.35], [[180, 150, 110], 0.2]]),
  'clean-paper': pal([[[250, 250, 248], 0.7], [[230, 230, 230], 0.2], [[40, 40, 40], 0.1]]),
};
test('six look rules: each test palette picks its look first, with the flows §7.10 filters', () => {
  const FILTERS = { 'golden-hour': ['digicam', 'glow'], midnight: ['noir'], 'electric-blue': ['vhs', 'glitch'],
    'pastel-day': ['polaroid'], 'old-soul': ['sepia'], 'clean-paper': ['linework'] };
  assert.equal(P.LOOKS.length, 6);
  for (const [id, p] of Object.entries(CASES)) {
    const m = P.matchLooks(p);
    assert.equal(m[0].id, id, `${id}: got ${m.map((l) => l.id)}`);
    assert.deepEqual(m[0].styles, FILTERS[id]);
    assert.ok(m.length <= 3);
  }
});
test('Clean paper uses Blueprint when the picture has blue; every look style exists in the catalogue', () => {
  const blueWhite = pal([[[250, 250, 252], 0.7], [[30, 80, 220], 0.3]]);
  const m = P.matchLooks(blueWhite);
  assert.deepEqual(m.find((l) => l.id === 'clean-paper').styles, ['blueprint']);
  for (const look of P.LOOKS) for (const id of look.layers(P.colourStats(blueWhite))) assert.ok(S.KNOWN_STYLES.includes(id), id);
});
test('matchLooks: empty palette → []; no rule matching still offers one look', () => {
  assert.deepEqual(P.matchLooks([]), []);
  const mid = pal([[[128, 110, 128], 0.5], [[100, 128, 100], 0.5]]);
  assert.equal(P.matchLooks(mid).length >= 1, true);
});

// ---------- recipe links / files ----------
const scene = () => {
  const sc = S.defaultScene();
  sc.layers = [{ style: 'vhs', params: { detail: 60, contrast: 40 }, strength: 80 }, { style: 'glow', params: { detail: 50, contrast: 50 }, strength: 70 }];
  sc.overlays = { on: true, kind: 'starburst', strength: 80 };
  sc.view = 'edges';
  return sc;
};
test('makeLink → readRecipe round trip (deflate); the link carries no view; under 2,000 chars', async () => {
  const l = await RL.makeLink(scene(), { name: 'VHS + Glow look', base: 'https://example.netlify.app/' });
  assert.ok(l.ok);
  assert.ok(l.url.startsWith('https://example.netlify.app/#r=z'));
  assert.ok(l.url.length < RL.MAX_LINK);
  const r = await RL.readRecipe({ payload: RL.payloadFromHash(new URL(l.url).hash) });
  assert.ok(r.ok);
  assert.equal(r.name, 'VHS + Glow look');
  assert.deepEqual(r.scene.layers.map((x) => [x.style, x.strength]), [['vhs', 80], ['glow', 70]]);
  assert.equal(r.scene.overlays.on, true);
  assert.equal('view' in r.scene, false);
});
test('plain base64url payload (no CompressionStream) also reads', async () => {
  const json = JSON.stringify({ app: 'lenslab', v: 1, layers: [{ style: 'noir', strength: 100 }], name: 'Noir' });
  const payload = 'j' + Buffer.from(json).toString('base64url');
  const r = await RL.readRecipe({ payload });
  assert.ok(r.ok);
  assert.equal(r.scene.layers[0].style, 'noir');
});
test('broken links, unknown styles, newer versions, big files: the flows §7.11 copy', async () => {
  assert.equal((await RL.readRecipe({ payload: 'zAAAA' })).code, 'incomplete');
  assert.equal((await RL.readRecipe({ payload: 'j%%%' })).code, 'incomplete');
  const unk = await RL.readRecipe({ text: JSON.stringify({ layers: [{ style: 'lava' }, { style: 'noir' }] }) });
  assert.equal(unk.code, 'unknownStyle');
  assert.equal(RL.recipeError(unk), "This recipe uses styles this version doesn't have: lava.");
  const newer = await RL.readRecipe({ text: JSON.stringify({ v: 2, layers: [{ style: 'noir' }] }) });
  assert.match(RL.recipeError(newer), /newer version of LensLab Studio/);
  assert.equal((await RL.readRecipe({ text: 'x'.repeat(RL.MAX_FILE_BYTES + 1) })).code, 'tooBig');
  assert.equal(RL.recipeError({ code: 'badJson' }), "That isn't a LensLab recipe.");
  assert.equal(RL.payloadFromHash('#x=1'), null);
});
test('a link over 2,000 characters is refused (tooLong)', async () => {
  const sc = scene();
  const long = await RL.makeLink(sc, { name: 'x'.repeat(120), base: 'https://example.netlify.app/' + 'p/'.repeat(900) });
  assert.equal(long.ok, false);
  assert.equal(long.code, 'tooLong');
});
test('recipeFileName: safe characters, .lenslab.json suffix', () => {
  assert.equal(RL.recipeFileName('My/look: #1'), 'My look 1.lenslab.json');
  assert.equal(RL.recipeFileName(''), 'LensLab recipe.lenslab.json');
});
test('recipes/*.json examples are valid recipes', async () => {
  const { readdirSync } = await import('node:fs');
  const dir = new URL('../../recipes/', import.meta.url);
  const files = readdirSync(dir).filter((f) => f.endsWith('.lenslab.json'));
  assert.ok(files.length >= 3);
  for (const f of files) {
    const r = S.validateRecipe(readFileSync(new URL(f, dir), 'utf8'));
    assert.ok(r.ok, `${f}: ${JSON.stringify(r)}`);
  }
});
