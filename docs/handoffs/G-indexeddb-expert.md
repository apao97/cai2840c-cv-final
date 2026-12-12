## HANDOFF — indexeddb-expert — Wave G: save the filter stack (G-contract §6)
Status: done
Files changed: `src/db.js`
What I did:
- `saveSketch({ ..., layers })` takes an optional `layers` array of 1–3 `{style, params, strength}` items, bottom to top. It is stored on the `sketches` record as `layers`, as a clean copy holding only `style`, `params` and `strength`.
- When `layers` is given, the record's `style`/`params` come from the **top** layer (the last item), so older code still works. Any `style`/`params` the caller also passes are ignored in that case. When `layers` is not given, saving works exactly as before and the record has no `layers` field.
- Light validation runs before any transaction opens. Bad input throws a developer `TypeError` and nothing is written. The input must be an array of 1–3 plain objects. Each `style` must be a non-empty string. Each `strength` must be a finite number from 0 to 100; it defaults to 100 if left out. `params` must be an object if present.
- New exports: `MAX_LAYERS = 3` and `layersOf(meta)`. `layersOf(meta)` is a pure helper. It returns `meta.layers`, or for older items `[{style, params, strength: 100}]`, so Edit Again can restore any item the same way.
- `listSketches`, `getSketch` and `exportAll` already return the whole record, so they return `layers` with no code change. The history row now also notes the layer styles. No DB version change: `DB_VERSION` is still 1 and no stores or indexes changed.

How I checked it:
- `node --check src/db.js`: OK.
- `node --test unit/db.test.mjs`: 13/13 pass. Full `npm run -s test:unit`: 92/92 pass.
- An ad-hoc script using fake-indexeddb (`/tmp/f-idb/check-g.mjs`, outside the repo) checked that:
  - An older pencil item has no `layers`, and `layersOf` turns it into one layer at 100 %.
  - A VHS(70) + Glow(no strength) save lists with `style` 'glow', the top layer's params, and the strength filled in as 100. `exportAll` returns the same layers.
  - 10 bad inputs all reject with `TypeError` and write nothing. Those inputs are: an empty array, 4 layers, a string, a null layer, an empty style, strength 101, strength -1, strength '50', strength NaN and params as an array.
  - A 3-layer stack with a 0 % layer saves.
  - Deleting an item removes all 3 images.

Decisions made:
- The top layer is the source of truth for `style`/`params`. This prevents a mismatch between the two fields and matches contract §6.
- The order of layers is not checked, including the rule that Polaroid must be on top. db.js stores what it is given. The UI and the worker enforce the order (contract §2).
- Style ids are not checked against the catalog, as in Wave F.
- Titles are still provided by the caller, with "Untitled" as the fallback.

Needs from: web-platform-engineer — In `src/app.js`, pass `layers` (the stack as rendered) to `db.saveSketch`. Also pass the title from contract §6, for example "VHS + Glow photo, 5 Dec 2026". For Edit Again, use `db.layersOf(meta)` so items saved before Wave G open as a stack of 1 at 100 %.
Needs from: qa-test-engineer — No existing tests fail. Suggested additions to `tests/unit/db.test.mjs`:
  1. Save with `layers`, then list/export: `style`/`params` come from the top layer and `strength` defaults to 100.
  2. Bad `layers` inputs reject with `TypeError` and the count does not change.
  3. An older item has no `layers`, and `layersOf` gives one layer at 100 %.

Open questions for orchestrator: none. No commands were denied, and I did not commit.

---

## HANDOFF — indexeddb-expert — Wave G addendum: video items + canFit (G-contract §8)
Status: done
Files changed: `src/db.js`
What I did:
- `saveSketch` takes `mediaType: 'video'` with `video` (Blob), `thumb` (JPEG Blob), `durationMs` (number ≥ 0, rounded) and `mimeType` (defaults to `video.type`; must be `video/*`). `original` and `sketch` are not needed for videos. The clip is stored as images kind `'video'`, plus `'thumb'`, in the same single readwrite transaction. The record gets `mediaType: 'video'`, `durationMs` and `mimeType`. `layers` and `title` work as for photos.
- Image saves are unchanged: same required Blobs and same record shape, with **no** `mediaType` field (absent = image). A `mediaType` other than `'image'` or `'video'` throws a `TypeError`.
- `deleteSketch` now removes all of `ALL_KINDS` (`original`, `sketch`, `thumb`, `video`). Deleting a kind that isn't there is harmless. `getImage(id, 'video')` returns the clip. `listSketches` returns the video's metadata and thumb.
- For video items, `exportAll` adds `video` (Blob) and `videoExt` (`'mp4'` or `'webm'`, from `mimeType`). Image items yield `{meta, original, sketch}` exactly as before.
- New exports:
  - `VIDEO_KINDS` and `ALL_KINDS`. `KINDS` is still the 3 image kinds.
  - `mediaTypeOf(meta)` returns `'image'` or `'video'`.
  - `videoExtension(mimeType)`: `mp4` for `video/mp4`, otherwise `webm`.
  - `canFit(bytes)` → `{fits, known, available, needed}`. It uses `navigator.storage.estimate()` and keeps a safety margin of max(10 MB, 10 % of bytes). If the Storage API is missing or fails, it returns `known: false, fits: true`, and the save still maps a real `QuotaExceededError` to `MESSAGES.quota`.
- No DB version change: still 1, with no store or index changes.

How I checked it:
- `node --check src/db.js`: OK.
- `npm run -s test:unit`: 92/92 pass (db.test 13/13).
- Ad-hoc fake-indexeddb script `/tmp/f-idb/check-video.mjs` (outside the repo). It checked that:
  - An mp4 and a webm video plus a photo all save and list.
  - `getImage(id, 'video')` returns the clip. A video has no original, and a photo has no video.
  - Export gives `videoExt` `mp4` and `webm`, and photo exports are unchanged.
  - 8 bad video inputs throw `TypeError` and write nothing.
  - Deleting a video or a photo leaves no blobs for any kind.
  - `canFit` gives fits / doesn't fit / unknown for the stubbed estimates.
- The earlier Wave F and Wave G scripts still pass.

Decisions made:
- Photo records don't get `mediaType: 'image'` written. That keeps photo behaviour and the stored shape exactly as before. UI code should read the type with `mediaTypeOf()`.
- `canFit` returns an object instead of a plain boolean, so the UI can say why. The 10 MB / 10 % margin is my assumption, because `estimate()` is only approximate ([MDN: StorageManager.estimate](https://developer.mozilla.org/en-US/docs/Web/API/StorageManager/estimate)). It needs no change to the contract.
- A clip whose Blob has an empty `type` is accepted when `mimeType` is passed. The stored image row's `type` uses `mimeType`.

Needs from: web-platform-engineer
1. Before saving a video, call `const r = await db.canFit(videoBlob.size + thumb.size)`. If `!r.fits`, offer Download instead (§8 Quota).
2. Save with `{mediaType:'video', video, thumb, durationMs, mimeType: recorder.mimeType, layers, width, height, title: '<Labels> video, <date>'}`.
3. In `exportGallery` (`src/app.js` ~line 1021), also destructure `video, videoExt`. Add `videos/${base}.${videoExt}` to the zip, and add `files.video` to the JSON index. At the moment, video items would appear in the JSON with no files.
4. Use `db.mediaTypeOf(meta)` for the card play badge, the detail-view `<video>` (`db.getImage(id,'video')`), and to hide Edit Again and Compare/original for videos. Calling `getImage(id,'original')` on a video returns null.

Needs from: qa-test-engineer — No existing tests fail. Suggested additions:
1. A video save → list → `getImage('video')` → export `videoExt` → delete round trip.
2. Bad video inputs reject with `TypeError` and the count does not change.
3. `canFit` with a stubbed `navigator.storage.estimate`: fits, does not fit, and API missing.
4. A photo record has no `mediaType` field, and `mediaTypeOf` returns `'image'`.

Open questions for orchestrator: none. No commands were denied, and I did not commit.
