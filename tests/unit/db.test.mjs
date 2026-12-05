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
