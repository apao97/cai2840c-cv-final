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
export const KINDS = ['original', 'sketch', 'thumb'];

export const dbEvents = new EventTarget();
const emit = (type, detail) => dbEvents.dispatchEvent(new CustomEvent(type, { detail }));

export const MESSAGES = {
  quota: 'Storage is full. Delete or export some sketches.',
  blocked: 'Close other Sketch Studio tabs to finish updating.',
  outdated: 'Sketch Studio was updated in another tab. Reload this tab to keep going.',
  versionError: 'A newer version of Sketch Studio is open in this browser. Reload to update.',
  unavailable: 'This browser is not letting Sketch Studio store sketches (private window or storage disabled).',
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

function defaultTitle(style, date) {
  const name = { pencil: 'Pencil', ink: 'Ink', charcoal: 'Charcoal' }[style] || 'Sketch';
  return `${name} sketch, ${date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}`;
}

/**
 * Save one sketch atomically: metadata + 3 image Blobs + history row, in ONE readwrite tx.
 * @returns {Promise<string>} the new id
 */
export async function saveSketch({ original, sketch, thumb, style, params, width, height, opencvVersion, title }) {
  for (const [k, b] of Object.entries({ original, sketch, thumb })) {
    if (!(b instanceof Blob)) throw new TypeError(`saveSketch: ${k} must be a Blob created before saving`);
  }
  const now = new Date();
  const id = uuid();
  const meta = {
    id,
    title: title || defaultTitle(style, now),
    style,
    params: { ...params },
    width, height,
    createdAt: now.getTime(),
    updatedAt: now.getTime(),
    opencvVersion: opencvVersion || null,
    appVersion: APP_VERSION,
  };
  const blobs = { original, sketch, thumb };
  await withTx(['sketches', 'images', 'history'], 'readwrite', (tx) => {
    tx.objectStore('sketches').add(meta);
    const images = tx.objectStore('images');
    for (const kind of KINDS) {
      const blob = blobs[kind];
      images.put({ sketchId: id, kind, blob, type: blob.type, bytes: blob.size });
    }
    tx.objectStore('history').add({ at: now.getTime(), action: 'create', sketchId: id, details: { style } });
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

/** One image Blob: kind = 'original' | 'sketch' | 'thumb'. Resolves null if missing. */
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
  const clean = String(title || '').trim().slice(0, 120);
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
  if (!found) throw Object.assign(new Error('That sketch no longer exists.'), { name: 'NotFoundError' });
}

/** Delete metadata + all images of one sketch in one transaction. */
export async function deleteSketch(id) {
  await withTx(['sketches', 'images', 'history'], 'readwrite', (tx) => {
    tx.objectStore('sketches').delete(id);
    const images = tx.objectStore('images');
    for (const kind of KINDS) images.delete([id, kind]);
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
    let meta = null; let original = null; let sketch = null;
    await withTx(['sketches', 'images'], 'readonly', (tx) => {
      const m = tx.objectStore('sketches').get(id);
      m.onsuccess = () => { meta = m.result || null; };
      const o = tx.objectStore('images').get([id, 'original']);
      o.onsuccess = () => { original = o.result ? o.result.blob : null; };
      const s = tx.objectStore('images').get([id, 'sketch']);
      s.onsuccess = () => { sketch = s.result ? s.result.blob : null; };
    });
    if (meta) yield { meta, original, sketch };
  }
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
