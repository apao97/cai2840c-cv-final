## HANDOFF — indexeddb-expert — Wave F: any style id, caller-supplied title (F-contract §5)
Status: done
Files changed: `src/db.js`
What I did:
- Removed `defaultTitle()` and its hard-coded `{pencil, ink, charcoal}` name map. `saveSketch` now stores `title` from the caller (trimmed, capped at 120 characters), or `"Untitled"` when it is missing or blank.
- Added the exports `DEFAULT_TITLE = 'Untitled'` and `MAX_TITLE_LENGTH = 120`. `renameSketch` now uses the same cap.
- `style` is stored as given (`String(style || '')`). There was never an allow-list in db.js, so no validation needed removing. The `style` index takes any string.
- No schema change: `DB_VERSION` stays 1 and `upgrade()` is untouched. `params` is still a shallow copy, so the extra `mode`/`stampText` fields are saved too.
- All other rules still hold: Blobs are checked as `Blob` before the transaction, there is one readwrite transaction over sketches + images + history per save, and `QuotaExceededError` still maps to `MESSAGES.quota`.

How I checked it:
- `node --check src/db.js`: OK.
- `cd tests && npm run -s test:unit`: 47 pass, 0 fail.
- An ad-hoc script outside the repo used fake-indexeddb from `tests/node_modules`. It saved a pre-Wave F style record (`charcoal`, old-style title), a `vhs` record with no title (got "Untitled") and a `digicam` record with `stampText` and a padded title (got trimmed). All three listed newest first with thumbs, and each had all 3 Blobs. Rename worked, `exportAll` returned 3 items, and delete left 0 sketches and 0 images.

Decisions made:
- db.js does not build titles any more. The style catalog (`src/style-catalog.js`) owns labels and nouns, so db.js no longer needs changing when styles are added.
- Blank or whitespace-only titles fall back to "Untitled" instead of being stored empty, so gallery cards never have an empty name.
- Existing records keep their stored titles. No migration was needed because `title` was always stored, not derived when read.

Needs from: web-platform-engineer — `src/app.js` (around line 401) calls `db.saveSketch` without `title`. Until it passes one, every new save is titled "Untitled". Please pass `title: \`${getStyle(style).label} ${getStyle(style).noun}, ${date}\`` (e.g. "VHS photo, 5 Dec 2026", "Pencil sketch, 5 Dec 2026"). The date should use `toLocaleDateString(undefined, {day:'numeric', month:'short', year:'numeric'})`, as before. Also replace the `STYLE_NAMES[item.style] || 'Sketch'` + " sketch" text in the card aria-label (~line 528) and the detail alt text (~line 612) with the catalog label + noun. Old records have ids that are all in the catalog, but fall back to "Sketch" for unknown ids.
Needs from: Wren — confirm the fallback title copy "Untitled" (or give replacement text) and the default title pattern "<Label> <noun>, <date>".
Needs from: qa-test-engineer — no existing test fails. Suggested additions to `tests/unit/db.test.mjs`: (1) save with no title gives `'Untitled'`, and a whitespace-only title also gives `'Untitled'`; (2) save with a new style id (e.g. `'vhs'`) and `params.stampText`, then list/getImage ×3/export/delete; (3) a title over 120 characters is truncated.

Open questions for orchestrator: none

### Follow-up — display name "LensLab Studio"
- `src/db.js` `MESSAGES.blocked`, `outdated`, `versionError`, `unavailable` now say "LensLab Studio" instead of "Sketch Studio". `quota` had no app name.
- Unchanged on purpose: `DB_NAME = 'sketch-studio'`, `DB_VERSION = 1`, store and setting keys. Renaming the database would open a new, empty database and the existing gallery would no longer show.
- Checked: `node --check src/db.js` OK. `npm run -s test:unit` 47 pass, 0 fail.
- Needs from: none. Other files that use the old name (for example `index.html`, the copy in `src/app.js`, `docs/design/flows.md`) belong to other owners.

### Follow-up 2 — message copy (routed from web-platform-engineer)
- `MESSAGES.quota` is now "Storage is full. Delete or export some items from your gallery." and `MESSAGES.unavailable` is now "This browser isn't letting LensLab Studio save anything (private window or storage turned off)." Nothing else changed.
- Checked: `node --check src/db.js` OK. `tests/unit/db.test.mjs` 8/8 pass. The full unit suite has 45 passing and 2 failing, both outside db.js. They come from the in-progress `src/styles.js` work: `contracts.test.mjs:48` (cv objects are not all tracked) and `styles.test.mjs:30` (the test expects exactly 3 styles; it needs QA to update it for the 15-style catalog).

### Follow-up 3 — BUG F-03 (neutral "not found" copy)
- `renameSketch` now throws "This item is no longer in your gallery." (`name` is still `NotFoundError`) instead of "That sketch no longer exists."
- Checked every other string in db.js. None of the user-facing ones (`MESSAGES.*`, "Please enter a name.") mention "sketch". I did not change these on purpose:
  - Stored identifiers (`DB_NAME 'sketch-studio'`, the `sketches` store, the `sketchId` keys and index, the image kind `'sketch'`): renaming them would cut off saved data.
  - The developer-only `TypeError` in `saveSketch`.
- Checked: `node --check src/db.js` OK. `tests/unit/db.test.mjs` 13/13 pass. Full unit suite 92/92 pass.
