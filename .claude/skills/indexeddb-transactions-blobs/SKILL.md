---
name: indexeddb-transactions-blobs
description: Save, list and delete sketches in IndexedDB with atomic readwrite transactions and image Blobs — create Blobs before the transaction, one transaction per save, cursor paging, QuotaExceededError, revoking object URLs. Use when writing db.js or any code that reads or writes the gallery.
---

# IndexedDB transactions & Blob storage (S12)

Owner: indexeddb-expert · Also used by: web-platform-engineer, qa-test-engineer

## The one rule that breaks apps
A transaction stays alive only while it has pending requests. Any `await` on non-IDB work (`canvas.toBlob`, `fetch`, `setTimeout`) inside it lets it auto-commit → `TransactionInactiveError`.
**Create all Blobs first, then open the transaction.**

## db.js API (contract for UI code)
```js
saveSketch({ original: Blob, sketch: Blob, thumb: Blob, style, params, width, height, opencvVersion }) → id
listSketches({ limit = 24, before }) → [{...meta, thumb: Blob}]   // newest first, cursor on createdAt 'prev'
getImage(id, kind) → Blob
renameSketch(id, title)
deleteSketch(id)
getSettings() → {key: value}; setSetting(key, value)
exportAll() → async iterator of {meta, original, sketch}
```

## Save = one readwrite transaction over `sketches`, `images`, `history`
- `sketches.add(meta)`; `images.put` × 3 (original JPEG q0.9, sketch PNG, thumb JPEG ~320 px); `history.add({action:'create'})`.
- Resolve on `tx.oncomplete`; reject on `onabort`/`onerror` with `tx.error`.
- All-or-nothing: an unhandled request error aborts the whole transaction.
- `add` → `ConstraintError` on duplicate key; `put` overwrites (use for settings).

## Errors
- `QuotaExceededError` (on `tx.error`) → message "Storage is full — delete some sketches or export them", link to Repair panel.
- `AbortError` from browser shutdown/permission loss → retry once after reopening.

## Display
`img.src = URL.createObjectURL(blob)` and **`URL.revokeObjectURL`** when the card is removed or re-rendered, or memory leaks grow with the gallery.

## Performance
- Gallery list reads metadata + thumbs only; full Blobs only when opened.
- Use cursors (lazy, can stop early) for paging; `getAll()` only for small stores like `settings`.
