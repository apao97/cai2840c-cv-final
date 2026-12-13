// Unit tests for src/db.js on fake-indexeddb (qa-test-engineer).
import 'fake-indexeddb/auto';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { IDBFactory } from 'fake-indexeddb';

const db = await import('../../src/db.js');
const blob = (s, type) => new Blob([s], { type });
const blobs = () => ({ original: blob('orig', 'image/jpeg'), sketch: blob('sketchpng', 'image/png'), thumb: blob('th', 'image/jpeg') });
const events = [];
for (const t of ['blocked', 'unblocked', 'outdated', 'version-error']) db.dbEvents.addEventListener(t, () => events.push(t));

beforeEach(async () => {
  await db.closeDB();
  globalThis.indexedDB = new IDBFactory();
  db._setIndexedDB(globalThis.indexedDB);
  events.length = 0;
});

async function rawOpen(version) {
  return new Promise((res, rej) => {
    const r = indexedDB.open(db.DB_NAME, version);
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}

test('schema v1: four stores with the agreed keys and indexes', async () => {
  const conn = await db.openDB();
  assert.equal(conn.name, 'sketch-studio');
  assert.equal(conn.version, 1);
  assert.deepEqual([...conn.objectStoreNames].sort(), ['history', 'images', 'settings', 'sketches']);
  const tx = conn.transaction(['sketches', 'images', 'settings', 'history']);
  assert.equal(tx.objectStore('sketches').keyPath, 'id');
  assert.deepEqual([...tx.objectStore('sketches').indexNames].sort(), ['createdAt', 'style']);
  assert.deepEqual(tx.objectStore('images').keyPath, ['sketchId', 'kind']);
  assert.deepEqual([...tx.objectStore('images').indexNames], ['sketchId']);
  assert.equal(tx.objectStore('settings').keyPath, 'key');
  assert.equal(tx.objectStore('history').autoIncrement, true);
  assert.deepEqual([...tx.objectStore('history').indexNames].sort(), ['at', 'sketchId']);
});

test('saveSketch writes metadata + 3 Blobs + history; list/get/rename/delete work', async () => {
  const id = await db.saveSketch({ ...blobs(), style: 'pencil', params: { detail: 60, contrast: 40 }, width: 800, height: 600, opencvVersion: '4.13.0' });
  assert.equal(typeof id, 'string');
  const list = await db.listSketches();
  assert.equal(list.length, 1);
  assert.equal(list[0].style, 'pencil');
  assert.deepEqual(list[0].params, { detail: 60, contrast: 40 });
  assert.equal(list[0].opencvVersion, '4.13.0');
  assert.ok(list[0].thumb instanceof Blob);
  assert.equal(await (await db.getImage(id, 'sketch')).text(), 'sketchpng');
  assert.equal((await db.getImage(id, 'original')).type, 'image/jpeg');
  await db.renameSketch(id, '  My cat  ');
  assert.equal((await db.getSketch(id)).title, 'My cat');
  await assert.rejects(db.renameSketch(id, '   '), /enter a name/);
  await assert.rejects(db.renameSketch('missing', 'x'), { name: 'NotFoundError' });
  await db.deleteSketch(id);
  assert.equal((await db.listSketches()).length, 0);
  for (const k of db.KINDS) assert.equal(await db.getImage(id, k), null);
});

test('saveSketch refuses non-Blob input before opening a transaction (nothing written)', async () => {
  await assert.rejects(db.saveSketch({ ...blobs(), sketch: 'not a blob', style: 'ink', params: {}, width: 1, height: 1 }), TypeError);
  assert.equal(await db.countSketches(), 0);
});

test('save is atomic: a QuotaExceededError aborts everything and keeps the error name', async () => {
  const conn = await db.openDB();
  const proto = Object.getPrototypeOf(conn.transaction(['images']).objectStore('images'));
  const orig = proto.put;
  proto.put = function (v) {
    if (v && v.kind === 'thumb') throw new DOMException('quota', 'QuotaExceededError');
    return orig.apply(this, arguments);
  };
  try {
    await assert.rejects(
      db.saveSketch({ ...blobs(), style: 'ink', params: {}, width: 1, height: 1 }),
      (err) => err.name === 'QuotaExceededError' && err.message === db.MESSAGES.quota,
    );
  } finally { proto.put = orig; }
  assert.equal(await db.countSketches(), 0, 'metadata rolled back');
  const c2 = await db.openDB();
  const n = await new Promise((r) => { const q = c2.transaction('images').objectStore('images').count(); q.onsuccess = () => r(q.result); });
  assert.equal(n, 0, 'image rows rolled back');
});

test('listSketches pages newest first with `before`', async () => {
  for (let i = 0; i < 5; i++) {
    await db.saveSketch({ ...blobs(), style: 'charcoal', params: {}, width: 1, height: 1, title: 'n' + i });
    await new Promise((r) => setTimeout(r, 3));
  }
  const p1 = await db.listSketches({ limit: 2 });
  assert.deepEqual(p1.map((s) => s.title), ['n4', 'n3']);
  const p2 = await db.listSketches({ limit: 2, before: p1[1].createdAt });
  assert.deepEqual(p2.map((s) => s.title), ['n2', 'n1']);
  assert.equal(await db.deleteOldest(2), 2);
  assert.deepEqual((await db.listSketches()).map((s) => s.title), ['n4', 'n3', 'n2']);
});

test('settings and exportAll', async () => {
  await db.setSetting('lastStyle', 'ink');
  await db.setSetting('lastParams', { detail: 1, contrast: 2 });
  assert.deepEqual(await db.getSettings(), { lastStyle: 'ink', lastParams: { detail: 1, contrast: 2 } });
  await db.saveSketch({ ...blobs(), style: 'ink', params: {}, width: 1, height: 1, title: 'a' });
  await db.saveSketch({ ...blobs(), style: 'ink', params: {}, width: 1, height: 1, title: 'b' });
  const out = [];
  for await (const item of db.exportAll()) {
    await new Promise((r) => setTimeout(r, 1));   // awaiting between items must be safe
    out.push(item);
  }
  assert.equal(out.length, 2);
  assert.ok(out[0].original instanceof Blob && out[0].sketch instanceof Blob);
});

test('another tab upgrading: our connection closes on versionchange and emits "outdated"', async () => {
  await db.openDB();
  const v2 = await rawOpen(2);                  // would be blocked forever if we did not close
  assert.equal(v2.version, 2);
  assert.ok(events.includes('outdated'));
  v2.close();
  // This (old) tab now opens v1 against a v2 database → VersionError banner.
  await assert.rejects(db.openDB(), { name: 'VersionError' });
  assert.ok(events.includes('version-error'));
});

test('resetAll emits "blocked" while another connection refuses to close, then finishes', async () => {
  const other = await rawOpen(1);
  other.onversionchange = () => { /* misbehaving tab: does not close */ };
  const p = db.resetAll();
  await new Promise((r) => setTimeout(r, 20));
  assert.ok(events.includes('blocked'));
  other.close();
  await p;
  const names = (await indexedDB.databases()).map((d) => d.name);
  assert.ok(!names.includes('sketch-studio'));
});

// ---------- Wave F (F-contract §5): any style id, caller title, fallback "Untitled" ----------
test('Wave F: no title or a blank title → "Untitled"', async () => {
  assert.equal(db.DEFAULT_TITLE, 'Untitled');
  const a = await db.saveSketch({ ...blobs(), style: 'vhs', params: { detail: 50, contrast: 50 }, width: 8, height: 8 });
  const b = await db.saveSketch({ ...blobs(), style: 'vhs', params: {}, width: 8, height: 8, title: '   \t ' });
  const c = await db.saveSketch({ ...blobs(), style: 'vhs', params: {}, width: 8, height: 8, title: 42 });
  for (const id of [a, b, c]) assert.equal((await db.getSketch(id)).title, 'Untitled');
});

test('Wave F: caller title is trimmed and capped at 120 characters (save and rename)', async () => {
  assert.equal(db.MAX_TITLE_LENGTH, 120);
  const id = await db.saveSketch({ ...blobs(), style: 'noir', params: {}, width: 8, height: 8, title: '  VHS photo, 5 Dec 2026  ' });
  assert.equal((await db.getSketch(id)).title, 'VHS photo, 5 Dec 2026');
  const long = 'x'.repeat(200);
  const id2 = await db.saveSketch({ ...blobs(), style: 'noir', params: {}, width: 8, height: 8, title: long });
  assert.equal((await db.getSketch(id2)).title, 'x'.repeat(120));
  await db.renameSketch(id2, 'y'.repeat(130));
  assert.equal((await db.getSketch(id2)).title.length, 120);
});

test('Wave F: new style id with mode + stampText round-trips through save, list, getImage ×3, export, delete', async () => {
  const params = { detail: 60, contrast: 40, mode: 'stamp', stampText: "'26 12 05" };
  const id = await db.saveSketch({ ...blobs(), style: 'digicam', params, width: 872, height: 780, opencvVersion: '4.13.0', title: 'Digicam photo, 5 Dec 2026' });
  params.detail = 1;                                            // caller mutation must not leak into the record
  const [item] = await db.listSketches();
  assert.equal(item.id, id);
  assert.equal(item.style, 'digicam');
  assert.deepEqual(item.params, { detail: 60, contrast: 40, mode: 'stamp', stampText: "'26 12 05" });
  assert.equal(item.title, 'Digicam photo, 5 Dec 2026');
  assert.equal(item.width, 872);                                // Polaroid-style larger output is stored as given
  assert.ok(item.thumb instanceof Blob);
  for (const k of db.KINDS) assert.ok((await db.getImage(id, k)) instanceof Blob, k);
  const exported = [];
  for await (const e of db.exportAll()) exported.push(e);
  assert.equal(exported.length, 1);
  assert.equal(exported[0].meta.params.stampText, "'26 12 05");
  await db.deleteSketch(id);
  assert.equal(await db.countSketches(), 0);
  for (const k of db.KINDS) assert.equal(await db.getImage(id, k), null);
});

test('Wave F: unknown / future style ids are stored as-is; old pre-Wave-F records still list', async () => {
  const old = await db.saveSketch({ ...blobs(), style: 'charcoal', params: { detail: 50, contrast: 50 }, width: 8, height: 8, title: 'Charcoal sketch, 1 Dec 2026' });
  const future = await db.saveSketch({ ...blobs(), style: 'lomo-2030', params: {}, width: 8, height: 8 });
  const list = await db.listSketches();
  assert.deepEqual(list.map((x) => x.id).sort(), [old, future].sort());
  assert.equal((await db.getSketch(future)).style, 'lomo-2030');
  assert.equal((await db.getSketch(old)).title, 'Charcoal sketch, 1 Dec 2026');
});

test('Wave F: user-facing db messages use the new name and noun-neutral quota copy', () => {
  assert.equal(db.MESSAGES.quota, 'Storage is full. Delete or export some items from your gallery.');
  for (const [k, v] of Object.entries(db.MESSAGES)) assert.doesNotMatch(String(v), /Sketch Studio/, k);
});

// ---------- Wave G (G-contract §6, §8): layers, video items, canFit ----------
const L = (style, strength, params = { detail: 50, contrast: 50 }) => (strength === undefined ? { style, params } : { style, params, strength });
const count = () => db.countSketches();

test('Wave G: save with layers → style/params come from the TOP layer; strength defaults to 100; list + export return layers', async () => {
  const layers = [L('vhs', 70, { detail: 20, contrast: 80 }), L('glow', undefined, { detail: 61, contrast: 39 })];
  const id = await db.saveSketch({ ...blobs(), layers, style: 'pencil', params: { detail: 1, contrast: 1 }, width: 8, height: 8, title: 'VHS + Glow photo, 5 Dec 2026' });
  const [item] = await db.listSketches();
  assert.equal(item.id, id);
  assert.equal(item.style, 'glow', 'caller style ignored when layers are given');
  assert.deepEqual(item.params, { detail: 61, contrast: 39 });
  assert.deepEqual(item.layers, [
    { style: 'vhs', params: { detail: 20, contrast: 80 }, strength: 70 },
    { style: 'glow', params: { detail: 61, contrast: 39 }, strength: 100 },
  ]);
  assert.equal(item.title, 'VHS + Glow photo, 5 Dec 2026');
  layers[0].strength = 5;
  assert.equal((await db.getSketch(id)).layers[0].strength, 70, 'stored copy, not the caller object');
  const out = [];
  for await (const e of db.exportAll()) out.push(e);
  assert.deepEqual(out[0].meta.layers, item.layers);
  // a 0 % layer and 3 layers are allowed
  await db.saveSketch({ ...blobs(), layers: [L('noir', 0), L('vhs', 100), L('polaroid', 40)], width: 8, height: 8 });
  assert.equal(await count(), 2);
});

test('Wave G: bad layers → TypeError and nothing written', async () => {
  const bad = [[], [L('a', 1), L('b', 1), L('c', 1), L('d', 1)], 'vhs', [null], [L('', 50)], [L('vhs', 101)], [L('vhs', -1)],
    [L('vhs', '50')], [L('vhs', NaN)], [{ style: 'vhs', params: [1, 2], strength: 50 }]];
  for (const layers of bad) {
    await assert.rejects(db.saveSketch({ ...blobs(), layers, width: 8, height: 8 }), { name: 'TypeError' }, JSON.stringify(layers));
  }
  assert.equal(await count(), 0);
});

test('Wave G: older items have no layers; layersOf gives one layer at 100 %; mediaTypeOf → "image"; photo records have no mediaType field', async () => {
  const id = await db.saveSketch({ ...blobs(), style: 'pencil', params: { detail: 50, contrast: 50 }, width: 8, height: 8 });
  const meta = await db.getSketch(id);
  assert.equal('layers' in meta, false);
  assert.equal('mediaType' in meta, false);
  assert.deepEqual(db.layersOf(meta), [{ style: 'pencil', params: { detail: 50, contrast: 50 }, strength: 100 }]);
  assert.equal(db.mediaTypeOf(meta), 'image');
  assert.equal(db.mediaTypeOf({}), 'image');
  assert.equal(db.mediaTypeOf({ mediaType: 'video' }), 'video');
  const withLayers = { style: 'glow', layers: [L('vhs', 70), L('glow', 100)] };
  assert.deepEqual(db.layersOf(withLayers), withLayers.layers);
});

test('Wave G: video save → list → getImage("video") → export videoExt → delete; no original/sketch kinds', async () => {
  const video = new Blob(['webm-bytes'], { type: 'video/webm;codecs=vp9' });
  const thumb = blob('jpg', 'image/jpeg');
  const id = await db.saveSketch({ mediaType: 'video', video, thumb, durationMs: 2345.6, mimeType: 'video/webm;codecs=vp9',
    layers: [L('vhs', 100), L('glow', 70)], width: 480, height: 270, title: 'VHS + Glow video, 5 Dec 2026' });
  const mp4 = await db.saveSketch({ mediaType: 'video', video: new Blob(['mp4'], { type: 'video/mp4' }), thumb, durationMs: 1000,
    layers: [L('noir', 100)], width: 480, height: 270 });
  const list = await db.listSketches();
  const item = list.find((x) => x.id === id);
  assert.equal(item.mediaType, 'video');
  assert.equal(item.durationMs, 2346);
  assert.equal(item.mimeType, 'video/webm;codecs=vp9');
  assert.equal(item.style, 'glow');
  assert.ok(item.thumb instanceof Blob);
  assert.equal(await (await db.getImage(id, 'video')).text(), 'webm-bytes');
  assert.equal(await db.getImage(id, 'original'), null);
  assert.equal(await db.getImage(id, 'sketch'), null);
  assert.equal((await db.getSketch(mp4)).mimeType, 'video/mp4', 'mimeType defaults to the Blob type');
  const exp = {};
  for await (const e of db.exportAll()) exp[e.meta.id] = e;
  assert.equal(exp[id].videoExt, 'webm');
  assert.equal(exp[mp4].videoExt, 'mp4');
  assert.ok(exp[id].video instanceof Blob);
  await db.deleteSketch(id);
  for (const k of db.ALL_KINDS) assert.equal(await db.getImage(id, k), null, k);
  assert.equal(await count(), 1);
});

test('Wave G: bad video inputs → TypeError, nothing written; unknown mediaType → TypeError', async () => {
  const thumb = blob('jpg', 'image/jpeg'), video = new Blob(['v'], { type: 'video/webm' });
  const bad = [
    { mediaType: 'video', thumb, durationMs: 1000 },                                   // no video
    { mediaType: 'video', video: 'x', thumb, durationMs: 1000 },                       // not a Blob
    { mediaType: 'video', video, durationMs: 1000 },                                   // no thumb
    { mediaType: 'video', video, thumb, durationMs: -5 },                              // negative duration
    { mediaType: 'video', video, thumb, durationMs: 'long' },
    { mediaType: 'video', video, thumb, durationMs: 1000, mimeType: 'image/png' },     // not video/*
    { mediaType: 'gif', ...blobs() },
  ];
  for (const b of bad) await assert.rejects(db.saveSketch({ ...b, width: 8, height: 8 }), { name: 'TypeError' }, JSON.stringify(Object.keys(b)));
  assert.equal(await count(), 0);
});

test('Wave G: videoExtension maps mp4 → "mp4", everything else → "webm"', () => {
  assert.equal(db.videoExtension('video/mp4;codecs=avc1'), 'mp4');
  assert.equal(db.videoExtension('video/mp4'), 'mp4');
  assert.equal(db.videoExtension('video/webm;codecs=vp8'), 'webm');
  assert.equal(db.videoExtension(''), 'webm');
});

test('Wave G: canFit with a stubbed navigator.storage.estimate — fits, does not fit (10 MB margin), API missing/failing', async () => {
  const had = Object.getOwnPropertyDescriptor(globalThis.navigator, 'storage');
  const set = (v) => Object.defineProperty(globalThis.navigator, 'storage', { value: v, configurable: true });
  const MB = 1024 * 1024;
  try {
    set({ estimate: async () => ({ usage: 0, quota: 100 * MB }) });
    assert.deepEqual(await db.canFit(5 * MB), { fits: true, known: true, available: 100 * MB, needed: 5 * MB });
    set({ estimate: async () => ({ usage: 95 * MB, quota: 100 * MB }) });
    const r = await db.canFit(1 * MB);                       // 5 MB free < 1 MB + 10 MB margin
    assert.equal(r.fits, false); assert.equal(r.known, true);
    set({ estimate: async () => ({ usage: 0, quota: 1000 * MB }) });
    assert.equal((await db.canFit(900 * MB)).fits, true);   // margin 90 MB: 990 ≤ 1000
    assert.equal((await db.canFit(950 * MB)).fits, false);  // 950 + 95 > 1000
    set({ estimate: async () => { throw new Error('nope'); } });
    assert.deepEqual(await db.canFit(MB), { fits: true, known: false, available: null, needed: MB });
    set(undefined);
    assert.equal((await db.canFit(MB)).known, false);
  } finally {
    if (had) Object.defineProperty(globalThis.navigator, 'storage', had); else delete globalThis.navigator.storage;
  }
});

// ---------- Wave H (H-contract §3b, §4): scene, palette, recipes ----------
const SC = (extra = {}) => ({ app: 'lenslab', v: 1, layers: [L('vhs', 70, { detail: 20, contrast: 30 }), L('glow', 100, { detail: 61, contrast: 39 })],
  split: { on: false, subject: [], feather: 50 }, grain: { living: true }, view: 'edges', ...extra });

test('Wave H: scene saved WITHOUT view (caller untouched); layers = scene.layers; style/params from its top; palette round-trips', async () => {
  const scene = SC();
  const id = await db.saveSketch({ ...blobs(), scene, palette: ['#112233', '#aabbcc'], width: 8, height: 8, title: 'VHS + Glow photo, 12 Dec 2026' });
  assert.equal(scene.view, 'edges', 'caller object not changed');
  const meta = await db.getSketch(id);
  assert.equal('view' in meta.scene, false, 'X-ray is never stored');
  assert.equal(meta.scene.grain.living, true);
  assert.deepEqual(meta.layers.map((l) => [l.style, l.strength]), [['vhs', 70], ['glow', 100]]);
  assert.equal(meta.style, 'glow');
  assert.deepEqual(meta.params, { detail: 61, contrast: 39 });
  assert.deepEqual(meta.palette, ['#112233', '#aabbcc']);
  const [listed] = await db.listSketches();
  assert.deepEqual(listed.scene, meta.scene);
  const out = []; for await (const e of db.exportAll()) out.push(e);
  assert.deepEqual(out[0].meta.palette, ['#112233', '#aabbcc']);
  assert.equal('view' in out[0].meta.scene, false);
  // scene.layers wins over a separate layers argument; a scene without layers takes them from `layers`
  const id2 = await db.saveSketch({ ...blobs(), scene: SC(), layers: [L('noir', 10)], width: 8, height: 8 });
  assert.equal((await db.getSketch(id2)).layers[0].style, 'vhs');
  const id3 = await db.saveSketch({ ...blobs(), scene: { grain: { living: true } }, layers: [L('noir', 10)], width: 8, height: 8 });
  assert.deepEqual((await db.getSketch(id3)).scene.layers.map((l) => l.style), ['noir']);
  // video items take a scene too
  const vid = await db.saveSketch({ mediaType: 'video', video: new Blob(['v'], { type: 'video/webm' }), thumb: blob('t', 'image/jpeg'), durationMs: 1200, scene: SC(), width: 8, height: 8 });
  assert.equal('view' in (await db.getSketch(vid)).scene, false);
});

test('Wave H: sceneOf — stored scene, or {layers: layersOf} for older items (every feature off)', async () => {
  const id = await db.saveSketch({ ...blobs(), style: 'charcoal', params: { detail: 61, contrast: 39 }, width: 8, height: 8 });
  const meta = await db.getSketch(id);
  assert.equal('scene' in meta, false);
  assert.deepEqual(db.sceneOf(meta), { layers: [{ style: 'charcoal', params: { detail: 61, contrast: 39 }, strength: 100 }] });
  const id2 = await db.saveSketch({ ...blobs(), scene: SC(), width: 8, height: 8 });
  const m2 = await db.getSketch(id2);
  assert.deepEqual(db.sceneOf(m2), m2.scene);
});

test('Wave H: bad scene / palette → TypeError, nothing written', async () => {
  const bad = [{ scene: [1] }, { scene: 'x' }, { scene: { layers: [] } }, { scene: { layers: [L('a', 1), L('b', 1), L('c', 1), L('d', 1)] } },
    { scene: { layers: [L('vhs', 100)], fn: () => 1 } }, { palette: 'red' }, { palette: ['red'] }, { palette: ['#12345'] },
    { palette: Array.from({ length: 9 }, () => '#000000') }];
  for (const b of bad) await assert.rejects(db.saveSketch({ ...blobs(), width: 8, height: 8, ...b }), { name: 'TypeError' }, JSON.stringify(Object.keys(b)));
  assert.equal(await db.countSketches(), 0);
  assert.equal(db.MAX_PALETTE, 8);
  await db.saveSketch({ ...blobs(), width: 8, height: 8, palette: [] });
  assert.equal(await db.countSketches(), 1, 'an empty palette is fine');
});

test('Wave H: recipes — newest first, view stripped, name trimmed/capped, replace by id moves to front, cap 50, delete, bad input', async () => {
  assert.deepEqual(await db.getRecipes(), []);
  assert.equal(db.MAX_RECIPES, 50);
  const a = await db.saveRecipe({ name: '  Beach  ', scene: SC() });
  assert.equal(a.name, 'Beach');
  assert.equal(typeof a.id, 'string');
  assert.ok(!Number.isNaN(Date.parse(a.created)));
  assert.equal('view' in a.scene, false);
  const b = await db.saveRecipe({ name: 'x'.repeat(200), scene: SC(), created: '2026-12-01T00:00:00Z' });
  assert.equal(b.name.length, 120);
  assert.deepEqual((await db.getRecipes()).map((r) => r.id), [b.id, a.id], 'newest first');
  await db.saveRecipe({ id: a.id, name: 'Beach 2', scene: SC() });
  const list = await db.getRecipes();
  assert.deepEqual(list.map((r) => r.id), [a.id, b.id], 'replace by id moves it to the front');
  assert.equal(list[0].name, 'Beach 2');
  assert.equal(list.length, 2);
  for (let i = 0; i < 55; i++) await db.saveRecipe({ name: 'r' + i, scene: SC() });
  const capped = await db.getRecipes();
  assert.equal(capped.length, 50, 'capped at 50');
  assert.equal(capped[0].name, 'r54');
  assert.equal(capped.some((r) => r.id === b.id), false, 'oldest dropped');
  assert.equal(await db.deleteRecipe(capped[0].id), true);
  assert.equal(await db.deleteRecipe('missing'), false);
  assert.equal((await db.getRecipes()).length, 49);
  const before = (await db.getRecipes()).length;
  for (const bad of [{ name: '', scene: SC() }, { name: 'x', scene: 'nope' }, { name: 'x', scene: { grain: {} } }, { name: 'x' },
    { name: 'x', scene: SC(), id: '' }, { name: 'x', scene: SC(), created: 'yesterday' }, { name: 'x', scene: { layers: [], view: 'edges' } }]) {
    await assert.rejects(db.saveRecipe(bad), { name: 'TypeError' }, JSON.stringify(bad).slice(0, 60));
  }
  assert.equal((await db.getRecipes()).length, before, 'bad input changes nothing');
  assert.ok(Array.isArray((await db.getSettings()).recipes), 'stored in the settings store under "recipes"');
});
