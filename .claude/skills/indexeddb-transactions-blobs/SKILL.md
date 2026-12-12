---
name: indexeddb-transactions-blobs
description: Save, list and delete gallery items (images and Live video clips) in IndexedDB with atomic readwrite transactions and Blobs — create Blobs before the transaction, one transaction per save, optional title/layers/mediaType fields, cursor paging, QuotaExceededError, revoking object URLs. Use when writing db.js or any code that reads or writes the gallery.
---

# IndexedDB transactions & Blob storage (S12)

Owner: indexeddb-expert · Also used by: web-platform-engineer, qa-test-engineer

## The one rule that breaks apps
A transaction stays alive only while it has pending requests. Any `await` on non-IDB work (`canvas.toBlob`, `fetch`, `setTimeout`) inside it lets it auto-commit → `TransactionInactiveError`.
**Create all Blobs first, then open the transaction.**

## db.js API (contract for UI code)
```js
saveSketch({ original: Blob, sketch: Blob, thumb: Blob, style, params, width, height, opencvVersion,
             title?, layers?,                                    // Waves F, G
             mediaType?: 'image'|'video', video?: Blob, durationMs?, mimeType? }) → id   // Wave G §8
listSketches({ limit = 24, before }) → [{...meta, thumb: Blob}]   // newest first, cursor on createdAt 'prev'
getImage(id, kind) → Blob          // kind: 'original' | 'sketch' | 'thumb' | 'video'
renameSketch(id, title)
deleteSketch(id)
getSettings() → {key: value}; setSetting(key, value)
exportAll() → async iterator of {meta, original, sketch, video?, videoExt?}   // videoExt 'mp4' | 'webm'
// Wave G helpers (pure or read-only):
layersOf(meta) → [{style, params, strength}]   // old records → one layer at 100 %
mediaTypeOf(meta) → 'image' | 'video'
videoExtension(mimeType) → 'mp4' | 'webm'
canFit(bytes) → {fits, known, available, needed}   // call before saving a video
```
`src/db.js` is the source of truth for names; the contracts are `docs/handoffs/F-contract.md` §5 and `docs/handoffs/G-contract.md` §6 and §8.

## Item fields added in Waves F and G (no schema change, DB version stays 1)
- **Any style id** is accepted (15 styles); titles are no longer derived from a hard-coded 3-style map.
- **`title`** (optional) comes from the caller, e.g. "VHS + Glow photo, 5 Dec 2026"; fallback `"Untitled"`.
- **`layers`** (optional): the full filter stack `[{style, params, strength}]`. `style`/`params` still hold the **top** layer's values so older code keeps working. Edit Again restores the whole stack.
- **`mediaType: 'video'`** items (absent = `'image'`) also store `durationMs` and `mimeType`. Their images are kind **`'video'`** (the clip Blob) and **`'thumb'`** (JPEG first frame) only; **no `'original'` or `'sketch'`**. Code that reads the gallery must check `mediaType` before asking for `'original'`/`'sketch'`.
- Before saving a video, call `canFit(video.size)` (wraps `navigator.storage.estimate()` with a safety margin); if it won't fit, the UI offers Download instead (skill `storage-quota-persistence`).

## Save = one readwrite transaction over `sketches`, `images`, `history`
- `sketches.add(meta)`; `images.put` × 3 (original JPEG q0.9, sketch PNG, thumb JPEG ~320 px), or × 2 for a video (video clip, thumb); `history.add({action:'create'})`.
- The video Blob comes from `MediaRecorder` and is complete before `saveSketch` is called; never await recording inside the transaction.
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
