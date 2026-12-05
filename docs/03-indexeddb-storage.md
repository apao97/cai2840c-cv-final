# 03 · Storing sketches, settings, and history in IndexedDB

> Scope: the database design for the gallery that survives a refresh — original + sketch image Blobs, style settings, and an action history — with versions, transactions, and storage limits.

---

## 1. Why IndexedDB (and not localStorage)
- IndexedDB stores **significant amounts of structured data, including files and Blobs** — anything the structured clone algorithm supports — indexed by key. It is asynchronous, transactional, follows the same-origin policy, and is also available inside Web Workers (MDN *IndexedDB API*).
- `localStorage`/`sessionStorage` are capped at about 5 MiB each per origin (MDN storage quotas) and are synchronous strings — useless for images.

## 2. IndexedDB rules that shape the design (MDN *Using IndexedDB*)
| Rule | Consequence for us |
|---|---|
| `indexedDB.open(name, version)`; version is an **integer** (non-integers are rounded). | Use 1, 2, 3… Bumping 1.1 → 1.4 does nothing. |
| `onupgradeneeded` is the **only** place to create/delete stores and indexes. It runs on creation and when a higher version is requested. `onsuccess` fires only after it finishes cleanly. | All schema code lives in one migration function. |
| Changing a store's options (e.g. `keyPath`) means delete + recreate, **which deletes its data**. | Choose keys carefully in v1. |
| If the stored version is **higher** than requested → `VersionError`. | Handle it: "This tab is out of date — reload." |
| Another open connection to an older version **blocks** an upgrade → `blocked` fires on the new request. Old connections should handle `versionchange` and `close()`. | Must implement both (doc 05 explains the hang). |
| Modes: `readonly` (default), `readwrite`, `versionchange` (only via `open`). Only one `readwrite` transaction per store at a time; scope transactions to only the stores you need. | Save = one `readwrite` tx over the stores it touches. |
| A transaction stays alive **only while it has pending requests**. Returning to the event loop with nothing pending makes it inactive (`TransactionInactiveError`). | **Never `await` non-IDB work (e.g. `canvas.toBlob`, `fetch`) inside a transaction.** Prepare Blobs first, then open the tx. |
| An unhandled request error **aborts the whole transaction** (rollback). | Use one transaction for multi-step changes so a save is all-or-nothing. |
| `add` fails with `ConstraintError` on a duplicate key; `put` inserts or overwrites. | Use `put` for settings, `add` for new sketches. |
| `getAll()` builds all objects at once; cursors are lazy and can stop early. | Paginate the gallery with a cursor on the `createdAt` index. |
| Firefox: `complete` may fire before data is flushed to disk; rare crash can lose it. | Acceptable for a gallery; don't promise bank-grade durability. |
| Browser/disk/permission loss aborts transactions with `AbortError` and fires `IDBDatabase.onclose`. Don't start transactions in `unload`. | Handle `onclose` → reopen lazily. |

## 3. Schema (version 1)

Database name: `sketch-studio`

| Store | Key | Indexes | Value |
|---|---|---|---|
| `sketches` | `keyPath: 'id'` (string from `crypto.randomUUID()`) | `createdAt`, `style` | `{ id, title, style: 'pencil'\|'ink'\|'charcoal', params: {detail, contrast, …}, width, height, createdAt, updatedAt, opencvVersion, appVersion }` — **metadata only, small** |
| `images` | `keyPath: ['sketchId', 'kind']` (compound) | `sketchId` | `{ sketchId, kind: 'original'\|'sketch'\|'thumb', blob: Blob, type: 'image/png'\|'image/jpeg', bytes }` |
| `settings` | `keyPath: 'key'` | — | `{ key: 'lastStyle', value: 'ink' }`, `{ key: 'presets', value: [...] }`, `{ key: 'schemaNote', … }` |
| `history` | `autoIncrement: true` | `sketchId`, `at` | `{ at, action: 'create'\|'rename'\|'delete'\|'restyle'\|'clear', sketchId?, details? }` |

Why split `images` from `sketches`: the gallery list can load small metadata + `thumb` Blobs fast, and full-size Blobs are fetched only when a sketch is opened or downloaded. Note the auto-increment counter in `history` never decreases, even after `clear()` (MDN) — fine for an activity log.

Blob formats: store the **original as JPEG** (q≈0.9, already downscaled to ≤ 2048 px), the **sketch as PNG** (sharp lines, mostly flat → compresses well), and a **~320 px JPEG thumb**.

## 4. Code

### 4.1 Open + migrations
```js
// db.js
const DB_NAME = 'sketch-studio';
const DB_VERSION = 1;

export function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);

    req.onupgradeneeded = (e) => {
      const db = req.result;
      const tx = req.transaction;               // the versionchange transaction
      switch (e.oldVersion) {                   // fall through = run every step in order
        case 0: {
          const s = db.createObjectStore('sketches', { keyPath: 'id' });
          s.createIndex('createdAt', 'createdAt');
          s.createIndex('style', 'style');
          const i = db.createObjectStore('images', { keyPath: ['sketchId', 'kind'] });
          i.createIndex('sketchId', 'sketchId');
          db.createObjectStore('settings', { keyPath: 'key' });
          const h = db.createObjectStore('history', { autoIncrement: true });
          h.createIndex('sketchId', 'sketchId');
          h.createIndex('at', 'at');
        }
        // case 1: tx.objectStore('sketches').createIndex('title', 'title');   // future v2
      }
    };

    req.onblocked = () => {
      // Another tab still has the old version open. Tell the user; do not spin.
      window.dispatchEvent(new CustomEvent('db-blocked'));
    };

    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {               // a newer tab wants to upgrade
        db.close();
        window.dispatchEvent(new CustomEvent('db-outdated')); // show "Reload to update"
      };
      db.onclose = () => { dbPromise = null; };   // unexpected close → reopen next time
      resolve(db);
    };
    req.onerror = () => reject(req.error);       // includes VersionError
  });
}

let dbPromise = null;
export const getDB = () => (dbPromise ??= openDB());

// Small promise helper for a transaction
export function txDone(tx) {
  return new Promise((res, rej) => {
    tx.oncomplete = () => res();
    tx.onabort = () => rej(tx.error ?? new DOMException('Aborted', 'AbortError'));
    tx.onerror = () => rej(tx.error);
  });
}
const reqP = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
```

### 4.2 Save a finished sketch (atomic, Blobs prepared first)
```js
export async function saveSketch({ originalCanvas, sketchCanvas, thumbCanvas, style, params, opencvVersion }) {
  // 1) All async non-IDB work BEFORE the transaction.
  const toBlob = (c, type, q) => new Promise((r) => c.toBlob(r, type, q));
  const [original, sketch, thumb] = await Promise.all([
    toBlob(originalCanvas, 'image/jpeg', 0.9),
    toBlob(sketchCanvas, 'image/png'),
    toBlob(thumbCanvas, 'image/jpeg', 0.8),
  ]);
  const id = crypto.randomUUID();
  const now = Date.now();

  // 2) One readwrite transaction across the 3 stores → all-or-nothing.
  const db = await getDB();
  const tx = db.transaction(['sketches', 'images', 'history'], 'readwrite');
  tx.objectStore('sketches').add({
    id, title: `${style} sketch`, style, params, createdAt: now, updatedAt: now,
    width: sketchCanvas.width, height: sketchCanvas.height, opencvVersion, appVersion: '1.0.0',
  });
  const imgs = tx.objectStore('images');
  imgs.put({ sketchId: id, kind: 'original', blob: original, type: original.type, bytes: original.size });
  imgs.put({ sketchId: id, kind: 'sketch',   blob: sketch,   type: sketch.type,   bytes: sketch.size });
  imgs.put({ sketchId: id, kind: 'thumb',    blob: thumb,    type: thumb.type,    bytes: thumb.size });
  tx.objectStore('history').add({ at: now, action: 'create', sketchId: id, details: { style, params } });

  try { await txDone(tx); }
  catch (err) {
    if (err?.name === 'QuotaExceededError') throw new Error('Storage is full — delete some sketches.');
    throw err;
  }
  return id;
}
```

### 4.3 Gallery (newest first, paged) and delete
```js
export async function listSketches({ limit = 24, before = Infinity } = {}) {
  const db = await getDB();
  const tx = db.transaction(['sketches', 'images']);
  const out = [];
  const range = before === Infinity ? null : IDBKeyRange.upperBound(before, true);
  await new Promise((res, rej) => {
    const c = tx.objectStore('sketches').index('createdAt').openCursor(range, 'prev');
    c.onerror = () => rej(c.error);
    c.onsuccess = () => {
      const cur = c.result;
      if (!cur || out.length >= limit) return res();
      out.push(cur.value); cur.continue();
    };
  });
  const thumbs = await Promise.all(out.map((s) => reqP(tx.objectStore('images').get([s.id, 'thumb']))));
  return out.map((s, i) => ({ ...s, thumb: thumbs[i]?.blob }));
}

export async function deleteSketch(id) {
  const db = await getDB();
  const tx = db.transaction(['sketches', 'images', 'history'], 'readwrite');
  tx.objectStore('sketches').delete(id);
  const imgs = tx.objectStore('images');
  ['original', 'sketch', 'thumb'].forEach((k) => imgs.delete([id, k]));
  tx.objectStore('history').add({ at: Date.now(), action: 'delete', sketchId: id });
  return txDone(tx);
}
```
Displaying Blobs: `img.src = URL.createObjectURL(blob)` and **`URL.revokeObjectURL()`** when the card is removed/re-rendered, or the page leaks memory with a large gallery.

Settings: `put({key:'lastStyle', value})` on change; read all settings once at startup with `getAll()`.

## 5. Storage limits, persistence, eviction (MDN *Storage quotas and eviction criteria*)
| | Detail |
|---|---|
| Modes | **Best-effort** (default): kept while under quota and not under storage pressure; can be evicted silently. **Persistent**: requested with `navigator.storage.persist()`; evicted only if the user deletes it. |
| Grant | Firefox shows a prompt; Chrome/Edge/Safari decide automatically from the user's engagement with the site (no prompt). |
| Chrome quota | Up to **60% of total disk** per origin (best-effort and persistent). |
| Firefox quota | Best-effort: smaller of 10% disk or 10 GiB (per site group); persistent up to 50% disk (max 8 TiB). |
| Safari (macOS 14 / iOS 17+) | ≈60% of disk for browser apps (≈15% in embedded WebViews). **With tracking prevention on, Safari deletes script-written data for origins without user interaction in the last 7 days of browser use.** |
| Quotas use total disk | Computed from total disk size, not free space, so you may hit a real disk-full before the quota. |
| Measure | `navigator.storage.estimate()` → `{usage, quota}` (an estimate, padded). |
| Errors | Writes beyond quota fail with `QuotaExceededError` (catch on every save). |
| Eviction | Under storage pressure, least-recently-used best-effort origins are deleted first; eviction is **all-or-nothing per origin** (IndexedDB, Cache, etc. together). |

App behaviour to implement:
1. After the first save, call `navigator.storage.persist()` (silently; show a small "Gallery is protected from automatic cleanup" badge if granted).
2. Show `usage / quota` in a Settings panel, plus a "Delete oldest N" action.
3. Treat the gallery as user data that *can* disappear (Safari, private browsing — MDN notes private modes keep data only for the session) and offer **Export (ZIP or individual downloads)**.

## Sources
- MDN IndexedDB API: https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API
- MDN Using IndexedDB: https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API/Using_IndexedDB
- MDN `blocked` event: https://developer.mozilla.org/en-US/docs/Web/API/IDBOpenDBRequest/blocked_event
- MDN Storage quotas and eviction criteria: https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria
