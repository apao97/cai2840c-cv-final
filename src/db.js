// src/db.js — the scan library in IndexedDB (owner: indexeddb-expert)
//
// Database `sketch-studio`, version 1 (skill indexeddb-schema-migrations):
//   sketches  keyPath 'id'                 indexes createdAt, style     (metadata only)
//   images    keyPath ['sketchId','kind']  index   sketchId              ({sketchId, kind, blob, type, bytes})
//   settings  keyPath 'key'                                              ({key, value})
//   history   autoIncrement                indexes sketchId, at         ({at, action, sketchId?, details?})
//
// Rules: Blobs are created by the caller BEFORE any transaction opens; nothing but IDB
// requests is awaited inside a transaction; one readwrite transaction per save/delete.
// Events: dbEvents dispatches 'blocked', 'unblocked', 'outdated' (another tab upgraded),
// 'version-error' (this tab is older than the stored DB).

export const DB_NAME = 'sketch-studio';
export const DB_VERSION = 1;
export const APP_VERSION = '1.0.0';
export const KINDS = ['original', 'sketch', 'thumb'];          // image items (unchanged)
export const VIDEO_KINDS = ['video', 'thumb'];                   // video items (Wave G §8)
export const ALL_KINDS = ['original', 'sketch', 'thumb', 'video']; // everything delete must remove

export const dbEvents = new EventTarget();
const emit = (type, detail) => dbEvents.dispatchEvent(new CustomEvent(type, { detail }));

export const MESSAGES = {
  quota: 'Storage is full. Delete or export some items from your gallery.',
  blocked: 'Close other LensLab Studio tabs to finish updating.',
  outdated: 'LensLab Studio was updated in another tab. Reload this tab to keep going.',
  versionError: 'A newer version of LensLab Studio is open in this browser. Reload to update.',
  unavailable: "This browser isn't letting LensLab Studio save anything (private window or storage turned off).",
};

let dbPromise = null;
let idb = globalThis.indexedDB;

/** Test hook: use another IDBFactory (e.g. fake-indexeddb). */
export function _setIndexedDB(factory) { idb = factory; dbPromise = null; }

function reqP(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function txDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(friendly(tx.error || new DOMException('Transaction aborted', 'AbortError')));
    tx.onerror = () => { /* onabort follows; keep the first error */ };
  });
}

/** Map DOMExceptions to user-safe errors while keeping .name for callers. */
function friendly(err) {
  if (!err) return err;
  const name = err.name || '';
  let message = err.message;
  if (name === 'QuotaExceededError') message = MESSAGES.quota;
  else if (name === 'VersionError') message = MESSAGES.versionError;
  const e = new Error(message);
  e.name = name || 'Error';
  e.cause = err;
  return e;
}

function upgrade(db, tx, oldVersion) {
  switch (oldVersion) {        // fall through on purpose: run every step in order
    case 0: {
      const sketches = db.createObjectStore('sketches', { keyPath: 'id' });
      sketches.createIndex('createdAt', 'createdAt');
      sketches.createIndex('style', 'style');
      const images = db.createObjectStore('images', { keyPath: ['sketchId', 'kind'] });
      images.createIndex('sketchId', 'sketchId');
      db.createObjectStore('settings', { keyPath: 'key' });
      const history = db.createObjectStore('history', { autoIncrement: true });
      history.createIndex('sketchId', 'sketchId');
      history.createIndex('at', 'at');
    }
    // case 1: future migration goes here (never edit case 0).
    // eslint-disable-next-line no-fallthrough
    default:
      break;
  }
}

/** Open (or reuse) the connection. Never hangs silently: blocked/version errors are emitted. */
export function openDB() {
  if (dbPromise) return dbPromise;
  if (!idb) return Promise.reject(Object.assign(new Error(MESSAGES.unavailable), { name: 'UnavailableError' }));
  dbPromise = new Promise((resolve, reject) => {
    let req;
    try { req = idb.open(DB_NAME, DB_VERSION); } catch (err) { reject(friendly(err)); return; }
    let wasBlocked = false;
    req.onupgradeneeded = (e) => upgrade(req.result, req.transaction, e.oldVersion);
    req.onblocked = () => { wasBlocked = true; emit('blocked', { message: MESSAGES.blocked }); };
    req.onerror = () => {
      const err = req.error;
      if (err && err.name === 'VersionError') emit('version-error', { message: MESSAGES.versionError });
      reject(friendly(err || new Error(MESSAGES.unavailable)));
    };
    req.onsuccess = () => {
      const db = req.result;
      if (wasBlocked) emit('unblocked', {});
      db.onversionchange = () => {           // another tab wants to upgrade or delete
        db.close();
        dbPromise = null;
        emit('outdated', { message: MESSAGES.outdated });
      };
      db.onclose = () => { dbPromise = null; };   // closed by the browser: reopen lazily
      resolve(db);
    };
  });
  dbPromise.catch(() => { dbPromise = null; });
  return dbPromise;
}

/** Close the connection (used before reset and by tests). */
export async function closeDB() {
  if (!dbPromise) return;
  try { (await dbPromise).close(); } catch (_) { /* ignore */ }
  dbPromise = null;
}

/** Run fn(tx) in one transaction; retry once if the browser aborted it (AbortError / closed DB). */
async function withTx(stores, mode, fn, retried = false) {
  const db = await openDB();
  let tx;
  try {
    tx = db.transaction(stores, mode);
  } catch (err) {
    if (!retried && (err.name === 'InvalidStateError')) { dbPromise = null; return withTx(stores, mode, fn, true); }
    throw friendly(err);
  }
  const done = txDone(tx);
  let result;
  try {
    result = fn(tx);                     // synchronous: only issues IDB requests
  } catch (err) {
    try { tx.abort(); } catch (_) { /* ignore */ }
    await done.catch(() => {});
    throw friendly(err);
  }
  try {
    await done;
  } catch (err) {
    if (!retried && err.name === 'AbortError' && !(err.cause && err.cause.name === 'QuotaExceededError')) {
      dbPromise = null;
      return withTx(stores, mode, fn, true);
    }
    throw err;
  }
  return typeof result === 'function' ? result() : result;
}

function uuid() {
  if (globalThis.crypto && crypto.randomUUID) return crypto.randomUUID();
  return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
}

export const DEFAULT_TITLE = 'Untitled';
export const MAX_TITLE_LENGTH = 120;

/** Trimmed, length-capped title; '' when the caller gave nothing usable. */
function cleanTitle(title) {
  return (typeof title === 'string' ? title : '').trim().slice(0, MAX_TITLE_LENGTH);
}

export const MAX_LAYERS = 3;

/**
 * Light validation of a filter stack (Wave G contract §6). Returns a clean copy
 * `[{style, params, strength}]`; throws a developer TypeError on bad input.
 * `strength` defaults to 100 when omitted; `params` defaults to {}.
 */
function cleanLayers(layers, where = 'saveSketch') {
  if (!Array.isArray(layers) || layers.length < 1 || layers.length > MAX_LAYERS) {
    throw new TypeError(`${where}: layers must be an array of 1–${MAX_LAYERS} layers`);
  }
  return layers.map((l, i) => {
    if (!l || typeof l !== 'object' || Array.isArray(l)) throw new TypeError(`${where}: layers[${i}] must be an object`);
    if (typeof l.style !== 'string' || !l.style) throw new TypeError(`${where}: layers[${i}].style must be a non-empty string`);
    const strength = l.strength === undefined ? 100 : l.strength;
    if (typeof strength !== 'number' || !Number.isFinite(strength) || strength < 0 || strength > 100) {
      throw new TypeError(`${where}: layers[${i}].strength must be a number from 0 to 100`);
    }
    if (l.params != null && (typeof l.params !== 'object' || Array.isArray(l.params))) {
      throw new TypeError(`${where}: layers[${i}].params must be an object`);
    }
    return { style: l.style, params: { ...(l.params || {}) }, strength };
  });
}

/**
 * The stack of a saved record. Old records (no `layers`) become one layer at 100 %.
 * Pure helper for UI code (Edit Again, detail view); does not touch the database.
 */
export function layersOf(meta) {
  if (meta && Array.isArray(meta.layers) && meta.layers.length) return meta.layers;
  return [{ style: meta ? meta.style : '', params: { ...((meta && meta.params) || {}) }, strength: 100 }];
}

export const MAX_PALETTE = 8;
export const MAX_RECIPES = 50;
const RECIPES_KEY = 'recipes';

function isPlainObject(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}

/**
 * Light validation of a Scene (Wave H, architecture §3). Full validation lives in src/scene.js.
 * Returns a structured-clone copy WITHOUT `view` (X-ray is never saved). Throws TypeError.
 */
function cleanScene(scene, where) {
  if (!isPlainObject(scene)) throw new TypeError(`${where}: scene must be a plain object`);
  let copy;
  try { copy = structuredClone(scene); } catch (_) { throw new TypeError(`${where}: scene must contain only plain data`); }
  delete copy.view;
  if (copy.layers !== undefined) cleanLayers(copy.layers, where);   // throws on bad layers
  return copy;
}

/** Up to 8 '#rrggbb' strings, or a TypeError. */
function cleanPalette(palette) {
  if (!Array.isArray(palette) || palette.length > MAX_PALETTE) {
    throw new TypeError(`saveSketch: palette must be an array of at most ${MAX_PALETTE} colours`);
  }
  palette.forEach((c, i) => {
    if (typeof c !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(c)) throw new TypeError(`saveSketch: palette[${i}] must be '#rrggbb'`);
  });
  return palette.slice();
}

/**
 * Save one sketch atomically: metadata + 3 image Blobs + history row, in ONE readwrite tx.
 * `style` is any style id string, stored as-is with no allow-list (the catalog lives in src/style-catalog.js, not here).
 * `title` is optional and comes from the caller (e.g. "VHS + Glow photo, 5 Dec 2026"); fallback "Untitled".
 * `layers` is optional (Wave G): the full filter stack, 1–3 `{style, params, strength}`, bottom to top.
 *   When given, the record's `style`/`params` are taken from the TOP layer (last item) so older code
 *   keeps working. Records saved without `layers` simply have no `layers` field (see layersOf()).
 * Wave H: optional `scene` (plain object, stored minus `view`; `layers` = scene.layers) and
 *   optional `palette` (≤ 8 '#rrggbb' strings). Boomerang/speed clips are ordinary video saves.
 * Videos (Wave G §8): pass `mediaType: 'video'`, a `video` Blob, a JPEG `thumb` Blob, `durationMs`
 *   and `mimeType` (defaults to video.type); `original`/`sketch` are not needed. Stored as images
 *   kinds 'video' + 'thumb'; the record gets mediaType/durationMs/mimeType. Absent mediaType = image.
 * @returns {Promise<string>} the new id
 */
export async function saveSketch({
  original, sketch, thumb, style, params, width, height, opencvVersion, title, layers,
  mediaType, video, durationMs, mimeType, scene, palette,
}) {
  if (mediaType !== undefined && mediaType !== null && mediaType !== 'image' && mediaType !== 'video') {
    throw new TypeError(`saveSketch: mediaType must be 'image' or 'video'`);
  }
  const isVideo = mediaType === 'video';
  const required = isVideo ? { video, thumb } : { original, sketch, thumb };
  for (const [k, b] of Object.entries(required)) {
    if (!(b instanceof Blob)) throw new TypeError(`saveSketch: ${k} must be a Blob created before saving`);
  }
  let videoType = null;
  if (isVideo) {
    if (typeof durationMs !== 'number' || !Number.isFinite(durationMs) || durationMs < 0) {
      throw new TypeError('saveSketch: durationMs must be a number ≥ 0 for a video');
    }
    videoType = (typeof mimeType === 'string' && mimeType) || video.type;
    if (!videoType || !/^video\//.test(videoType)) throw new TypeError('saveSketch: mimeType must be a video/* type for a video');
  }
  // All validation below throws a TypeError BEFORE any transaction opens.
  const savedScene = scene === undefined || scene === null ? null : cleanScene(scene, 'saveSketch');
  const savedPalette = palette === undefined || palette === null ? null : cleanPalette(palette);
  // `layers` is always the bottom (background) stack: scene.layers wins over a separate `layers` argument.
  const layerSource = savedScene && savedScene.layers !== undefined ? savedScene.layers : layers;
  const stack = layerSource === undefined || layerSource === null ? null : cleanLayers(layerSource);
  if (savedScene && savedScene.layers === undefined && stack) savedScene.layers = stack.map((l) => ({ ...l, params: { ...l.params } }));
  const top = stack ? stack[stack.length - 1] : null;
  const now = new Date();
  const id = uuid();
  const meta = {
    id,
    title: cleanTitle(title) || DEFAULT_TITLE,
    style: top ? top.style : String(style || ''),
    params: top ? { ...top.params } : { ...params },
    width, height,
    createdAt: now.getTime(),
    updatedAt: now.getTime(),
    opencvVersion: opencvVersion || null,
    appVersion: APP_VERSION,
  };
  if (stack) meta.layers = stack;
  if (savedScene) meta.scene = savedScene;
  if (savedPalette) meta.palette = savedPalette;
  if (isVideo) { meta.mediaType = 'video'; meta.durationMs = Math.round(durationMs); meta.mimeType = videoType; }
  // Image records keep their old shape (no mediaType field): absent = image.
  const blobs = isVideo ? { video, thumb } : { original, sketch, thumb };
  const kinds = isVideo ? VIDEO_KINDS : KINDS;
  await withTx(['sketches', 'images', 'history'], 'readwrite', (tx) => {
    tx.objectStore('sketches').add(meta);
    const images = tx.objectStore('images');
    for (const kind of kinds) {
      const blob = blobs[kind];
      const type = kind === 'video' ? videoType : blob.type;
      images.put({ sketchId: id, kind, blob, type, bytes: blob.size });
    }
    const details = { style: meta.style };
    if (stack) details.layers = stack.map((l) => l.style);
    if (isVideo) details.mediaType = 'video';
    tx.objectStore('history').add({ at: now.getTime(), action: 'create', sketchId: id, details });
  });
  return id;
}

/**
 * Newest first, with the thumb Blob. Page with `before` = createdAt of the last item shown.
 * @returns {Promise<Array<object>>}
 */
export async function listSketches({ limit = 24, before } = {}) {
  const metas = [];
  await withTx(['sketches'], 'readonly', (tx) => {
    const range = before != null ? IDBKeyRange.upperBound(before, true) : null;
    const req = tx.objectStore('sketches').index('createdAt').openCursor(range, 'prev');
    req.onsuccess = () => {
      const cur = req.result;
      if (!cur || metas.length >= limit) return;
      metas.push(cur.value);
      cur.continue();
    };
  });
  if (metas.length === 0) return [];
  const thumbs = new Map();
  await withTx(['images'], 'readonly', (tx) => {
    const store = tx.objectStore('images');
    for (const m of metas) {
      const r = store.get([m.id, 'thumb']);
      r.onsuccess = () => thumbs.set(m.id, r.result ? r.result.blob : null);
    }
  });
  return metas.map((m) => ({ ...m, thumb: thumbs.get(m.id) || null }));
}

/** Metadata for one sketch (no Blobs) or null. */
export async function getSketch(id) {
  let value = null;
  await withTx(['sketches'], 'readonly', (tx) => {
    const r = tx.objectStore('sketches').get(id);
    r.onsuccess = () => { value = r.result || null; };
  });
  return value;
}

/** One stored Blob: kind = 'original' | 'sketch' | 'thumb' | 'video'. Resolves null if missing. */
export async function getImage(id, kind) {
  let blob = null;
  await withTx(['images'], 'readonly', (tx) => {
    const r = tx.objectStore('images').get([id, kind]);
    r.onsuccess = () => { blob = r.result ? r.result.blob : null; };
  });
  return blob;
}

export async function countSketches() {
  let n = 0;
  await withTx(['sketches'], 'readonly', (tx) => {
    const r = tx.objectStore('sketches').count();
    r.onsuccess = () => { n = r.result; };
  });
  return n;
}

export async function renameSketch(id, title) {
  const clean = String(title || '').trim().slice(0, MAX_TITLE_LENGTH);
  if (!clean) throw new Error('Please enter a name.');
  let found = false;
  await withTx(['sketches', 'history'], 'readwrite', (tx) => {
    const store = tx.objectStore('sketches');
    const r = store.get(id);
    r.onsuccess = () => {
      if (!r.result) return;
      found = true;
      const now = Date.now();
      store.put({ ...r.result, title: clean, updatedAt: now });
      tx.objectStore('history').add({ at: now, action: 'rename', sketchId: id, details: { title: clean } });
    };
  });
  if (!found) throw Object.assign(new Error('This item is no longer in your gallery.'), { name: 'NotFoundError' });
}

/** Delete metadata + all images of one sketch in one transaction. */
export async function deleteSketch(id) {
  await withTx(['sketches', 'images', 'history'], 'readwrite', (tx) => {
    tx.objectStore('sketches').delete(id);
    const images = tx.objectStore('images');
    for (const kind of ALL_KINDS) images.delete([id, kind]);   // deleting a missing key is a no-op
    tx.objectStore('history').add({ at: Date.now(), action: 'delete', sketchId: id });
  });
}

/** Delete the n oldest sketches (quota recovery). Returns how many were deleted. */
export async function deleteOldest(n = 10) {
  const ids = [];
  await withTx(['sketches'], 'readonly', (tx) => {
    const req = tx.objectStore('sketches').index('createdAt').openKeyCursor(null, 'next');
    req.onsuccess = () => {
      const cur = req.result;
      if (!cur || ids.length >= n) return;
      ids.push(cur.primaryKey);
      cur.continue();
    };
  });
  for (const id of ids) await deleteSketch(id);
  return ids.length;
}

export async function getSettings() {
  let rows = [];
  await withTx(['settings'], 'readonly', (tx) => {
    const r = tx.objectStore('settings').getAll();
    r.onsuccess = () => { rows = r.result || []; };
  });
  return Object.fromEntries(rows.map((r) => [r.key, r.value]));
}

export async function setSetting(key, value) {
  await withTx(['settings'], 'readwrite', (tx) => { tx.objectStore('settings').put({ key, value }); });
}

/**
 * Async iterator over every sketch, oldest first: {meta, original, sketch}.
 * Each item is read in its own short readonly transaction, so the caller may await
 * anything between items without killing a transaction.
 */
export async function* exportAll() {
  const ids = [];
  await withTx(['sketches'], 'readonly', (tx) => {
    const req = tx.objectStore('sketches').index('createdAt').openKeyCursor(null, 'next');
    req.onsuccess = () => { const c = req.result; if (c) { ids.push(c.primaryKey); c.continue(); } };
  });
  for (const id of ids) {
    let meta = null; let original = null; let sketch = null; let video = null;
    await withTx(['sketches', 'images'], 'readonly', (tx) => {
      const m = tx.objectStore('sketches').get(id);
      m.onsuccess = () => { meta = m.result || null; };
      const o = tx.objectStore('images').get([id, 'original']);
      o.onsuccess = () => { original = o.result ? o.result.blob : null; };
      const s = tx.objectStore('images').get([id, 'sketch']);
      s.onsuccess = () => { sketch = s.result ? s.result.blob : null; };
      const v = tx.objectStore('images').get([id, 'video']);
      v.onsuccess = () => { video = v.result ? v.result.blob : null; };
    });
    if (!meta) continue;
    const item = { meta, original, sketch };
    if (video) { item.video = video; item.videoExt = videoExtension(meta.mimeType || video.type); }
    yield item;
  }
}

/**
 * The Scene of a saved record (Wave H). Records without `scene` become {layers: layersOf(meta)},
 * which is a valid Scene with every feature off. Pure helper; does not touch the database.
 */
export function sceneOf(meta) {
  if (meta && isPlainObject(meta.scene)) {
    return meta.scene.layers ? meta.scene : { ...meta.scene, layers: layersOf(meta) };
  }
  return { layers: layersOf(meta) };
}

// ---------- Recipes (Wave H §3b): settings key 'recipes', newest first, max 50 ----------

/** Saved recipes, newest first: [{id, name, created, scene}]. */
export async function getRecipes() {
  let list = [];
  await withTx(['settings'], 'readonly', (tx) => {
    const r = tx.objectStore('settings').get(RECIPES_KEY);
    r.onsuccess = () => { list = r.result && Array.isArray(r.result.value) ? r.result.value : []; };
  });
  return list;
}

/**
 * Add or replace (same id) a recipe and move it to the front. Keeps at most 50 (oldest dropped).
 * recipe = {name, scene, id?, created?}; `view` is removed from the scene. Returns the stored recipe.
 */
export async function saveRecipe(recipe) {
  if (!isPlainObject(recipe)) throw new TypeError('saveRecipe: recipe must be a plain object');
  const name = typeof recipe.name === 'string' ? recipe.name.trim().slice(0, MAX_TITLE_LENGTH) : '';
  if (!name) throw new TypeError('saveRecipe: name must be a non-empty string');
  if (recipe.id !== undefined && (typeof recipe.id !== 'string' || !recipe.id)) throw new TypeError('saveRecipe: id must be a non-empty string');
  if (recipe.created !== undefined && (typeof recipe.created !== 'string' || Number.isNaN(Date.parse(recipe.created)))) {
    throw new TypeError('saveRecipe: created must be an ISO date string');
  }
  const sceneCopy = cleanScene(recipe.scene, 'saveRecipe');
  if (!sceneCopy.layers) throw new TypeError('saveRecipe: scene.layers is required');
  const stored = { id: recipe.id || uuid(), name, created: recipe.created || new Date().toISOString(), scene: sceneCopy };
  await withTx(['settings'], 'readwrite', (tx) => {     // read-modify-write with IDB requests only
    const store = tx.objectStore('settings');
    const r = store.get(RECIPES_KEY);
    r.onsuccess = () => {
      const old = r.result && Array.isArray(r.result.value) ? r.result.value : [];
      const next = [stored, ...old.filter((x) => x && x.id !== stored.id)].slice(0, MAX_RECIPES);
      store.put({ key: RECIPES_KEY, value: next });
    };
  });
  return stored;
}

/** Remove a recipe by id. Resolves true if one was removed. */
export async function deleteRecipe(id) {
  if (typeof id !== 'string' || !id) throw new TypeError('deleteRecipe: id must be a non-empty string');
  let removed = false;
  await withTx(['settings'], 'readwrite', (tx) => {
    const store = tx.objectStore('settings');
    const r = store.get(RECIPES_KEY);
    r.onsuccess = () => {
      const old = r.result && Array.isArray(r.result.value) ? r.result.value : [];
      const next = old.filter((x) => x && x.id !== id);
      removed = next.length !== old.length;
      if (removed) store.put({ key: RECIPES_KEY, value: next });
    };
  });
  return removed;
}

/** 'image' or 'video' for a saved record (records without mediaType are images). */
export function mediaTypeOf(meta) {
  return meta && meta.mediaType === 'video' ? 'video' : 'image';
}

/** File extension for a video MIME type, without the dot: 'mp4' or 'webm' (default 'webm'). */
export function videoExtension(mimeType) {
  const t = String(mimeType || '').toLowerCase();
  if (t.startsWith('video/mp4') || t.startsWith('video/quicktime')) return 'mp4';
  return 'webm';
}

/** Record an app-level action (export, reset, persist) in history. Best effort. */
export async function logHistory(action, details) {
  try {
    await withTx(['history'], 'readwrite', (tx) => { tx.objectStore('history').add({ at: Date.now(), action, details }); });
  } catch (_) { /* history is informational only */ }
}

/** {usage, quota, persisted} in bytes; nulls when the Storage API is missing. */
export async function storageInfo() {
  const s = globalThis.navigator && navigator.storage;
  let usage = null; let quota = null; let persisted = null;
  try { if (s && s.estimate) ({ usage, quota } = await s.estimate()); } catch (_) { /* ignore */ }
  try { if (s && s.persisted) persisted = await s.persisted(); } catch (_) { /* ignore */ }
  return { usage, quota, persisted };
}

/**
 * Will `bytes` more probably fit? Call before saving a video (G-contract §8 "Quota").
 * Uses navigator.storage.estimate(), which is approximate, so it keeps a safety margin of
 * max(10 MB, 10 % of bytes). Returns {fits, known, available, needed}:
 *   known=false when the Storage API is missing or fails; then fits=true and the save itself
 *   still maps a real QuotaExceededError to MESSAGES.quota.
 */
export async function canFit(bytes) {
  const needed = Math.max(0, Number(bytes) || 0);
  const margin = Math.max(10 * 1024 * 1024, needed * 0.1);
  const s = globalThis.navigator && navigator.storage;
  try {
    if (s && s.estimate) {
      const { usage, quota } = await s.estimate();
      if (Number.isFinite(usage) && Number.isFinite(quota)) {
        const available = Math.max(0, quota - usage);
        return { fits: available >= needed + margin, known: true, available, needed };
      }
    }
  } catch (_) { /* fall through */ }
  return { fits: true, known: false, available: null, needed };
}

/** Ask for persistent storage; remembers the answer in settings. Returns true/false/null. */
export async function requestPersistence() {
  const s = globalThis.navigator && navigator.storage;
  if (!s || !s.persist) return null;
  let granted = false;
  try { granted = await s.persist(); } catch (_) { granted = false; }
  try { await setSetting('persistRequested', { at: Date.now(), granted }); } catch (_) { /* ignore */ }
  return granted;
}

/** Close our connection and delete the whole database. Emits 'blocked' if another tab holds it. */
export async function resetAll() {
  await closeDB();
  if (!idb) return;
  await new Promise((resolve, reject) => {
    const req = idb.deleteDatabase(DB_NAME);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(friendly(req.error));
    req.onblocked = () => emit('blocked', { message: MESSAGES.blocked });
  });
}
