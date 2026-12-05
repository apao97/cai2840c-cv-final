---
name: indexeddb-schema-migrations
description: The sketch-studio IndexedDB schema (sketches, images, settings, history), integer versions, fall-through onupgradeneeded migrations, and onblocked / onversionchange / VersionError handling. Use when creating or changing stores or indexes, or debugging database open/upgrade problems.
---

# IndexedDB schema, versions & migrations (S11)

Owner: indexeddb-expert · Also used by: qa-test-engineer
Full research: `docs/03-indexeddb-storage.md`

## Schema v1 — database `sketch-studio`
| Store | Key | Indexes | Value |
|---|---|---|---|
| `sketches` | `keyPath: 'id'` (`crypto.randomUUID()`) | `createdAt`, `style` | `{id, title, style, params, width, height, createdAt, updatedAt, opencvVersion, appVersion}` (metadata only) |
| `images` | `keyPath: ['sketchId','kind']` | `sketchId` | `{sketchId, kind:'original'\|'sketch'\|'thumb', blob, type, bytes}` |
| `settings` | `keyPath: 'key'` | — | `{key, value}` |
| `history` | `autoIncrement` | `sketchId`, `at` | `{at, action, sketchId?, details?}` |

## Rules (MDN)
- Versions are **integers**; non-integers are rounded (1.1 → 1 does nothing).
- Schema changes happen **only** in `onupgradeneeded`; `onsuccess` fires after it completes.
- Changing a store's `keyPath`/options = delete + recreate = **data loss**: migrate data explicitly.
- Stored version > requested → `VersionError`.
- Another open connection on the old version → `blocked` on the new request; the upgrade waits.

## Migration template
```js
req.onupgradeneeded = (e) => {
  const db = req.result, tx = req.transaction;
  switch (e.oldVersion) {          // fall through: run every step in order
    case 0: /* create v1 stores + indexes */
    // case 1: tx.objectStore('sketches').createIndex('title', 'title');
  }
};
req.onblocked = () => dispatch('db-blocked');
req.onsuccess = () => {
  const db = req.result;
  db.onversionchange = () => { db.close(); dispatch('db-outdated'); };
  db.onclose = () => { dbPromise = null; };   // reopen lazily
};
```

## Change procedure
1. Bump `DB_VERSION` by 1; add a new `case` — never edit an old one.
2. Update the schema table here and in `docs/03-indexeddb-storage.md`.
3. Hand off to qa-test-engineer: upgrade test from previous version with data, and two-tab blocked test.
