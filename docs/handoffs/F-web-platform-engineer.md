## HANDOFF — web-platform-engineer — Wave F: Y2K + Retro catalog, picker UI, Wren/Sable final spec, LensLab Studio rename
Status: done. Not checked yet: real renders in a browser. OpenCV isn't vendored here, so the e2e suite and Firefox/Safari runs are still to do.
Files changed: `src/style-catalog.js` (new), `index.html`, `src/app.js`. `src/camera.js` and `src/image-input.js` are unchanged.

What I did:
- **Catalog** (`src/style-catalog.js`): exports `GROUPS`, `STYLES`, `getStyle(id)`, `DEFAULT_STYLE`, `stylesInGroup()`, `displayName()` and `nounOf()`. Copy is Wren's final text: all 15 hints (flows.md §4.2) and all 30 slider helper lines (§4.3). Ink and Digicam also carry mode legends ("Ink style", "Date stamp") and a helper line per mode. Unknown style ids display as "Saved image" (§2.7).
- **Picker markup** (index.html + app.js), built to flows.md §2.4 and Sable's visual-spec §4.1:
  - group switch `#style-group`
  - chip grid `#style-picker` with a visually hidden legend that follows the group
  - one hidden `.chip__hint visually-hidden` per chip, linked from the radio by `aria-describedby`
  - one visible `#style-hint` line with `aria-hidden="true"`
  - `#style-mode`, toggled with the `hidden` attribute and never removed, plus a `.field__help` line `#style-mode-help` right after it
  - no `title` tooltips, no `.segmented--large`, no `#ink-mode`
- **Per-style slider memory** (orchestrator decision): each style keeps `{detail, contrast, mode}`, saved in the settings `style` and `styleParams`. A style you haven't touched starts at 50 / 50 with its first mode. Reset (accessible name "Reset sliders") resets the current style only and leaves the mode alone. Edit Again writes the saved params into that style's slot, then selects it. Old settings `lastStyle`/`lastParams` are read once as a fallback.
- **Group change:** selects the last style used in that group (else the first) and re-renders. Focus stays on the group radio. The live region says "{Style} selected. Sliders: {A} and {B}." `aria-valuetext` is "{label} {v} of 100" and updates on input and on every style change. "Preview updated" is announced at most every 2 s and never within 1 s of a group-change line.
- **Digicam stamp** (orchestrator decision):
  - upload → `file.lastModified`
  - camera → capture time
  - Edit Again → reuses the saved `params.stampText`

  `stampText` is saved in params whenever Digicam is in stamp mode. Format: `'26 12 05`.
- **Stage:** `#stage` gets `.stage--photo` for y2k and retro styles and loses it for sketch. The canvas takes its size from the returned ImageData (Polaroid). Hold to Compare draws the original centred in the current canvas, so nothing jumps.
- **Save title** (indexeddb-expert's format, accepted by the orchestrator): `"{Label} {noun}, {D Mon YYYY}"`, for example "VHS photo, 5 Dec 2026". "Comic dots photo" is accepted.
- **Copy applied from flows.md §2 and §4:**
  - "image engine" wording; "Preview updated"
  - "Couldn't update the preview…"; "Couldn't save this {noun}…"; "{Noun} deleted" with Undo
  - hero title and subtitle, `<title>`, meta description
  - gallery empty text and note; the new `persist.no` line
  - detail strings: "Opening…", "This item is no longer in your gallery.", "Couldn't open this item."
  - the Repair confirms ("Delete the 10 oldest items?" / Delete; "Delete your whole gallery and settings?") and the "Image engine" row
- **Gallery and detail:**
  - Card name: "VHS photo, saved 5 Dec 2026: {title}". The ": {title}" part is dropped when the title is only the default (or "Untitled").
  - Detail subtitle: "Digicam photo · Grain 60 · Glow 40 · Date stamp · 5 Dec 2026".
  - Edit Again is hidden for unknown style ids.
  - After Delete, focus goes to the next card, else the previous one, else Go to Studio.
- **LensLab Studio rename** (Allison's request). Strings changed:
  - `<title>`: "LensLab Studio — sketches, Y2K and retro photo looks". This is Wren's §4.1 text, which replaces my earlier "…turn a photo into a sketch or a retro snapshot".
  - header brand "LensLab Studio"
  - Repair: "Deletes your whole gallery and every setting LensLab Studio stored in this browser." / "Close other LensLab Studio tabs, then reload this page."
  - app.js: export JSON `app: 'LensLab Studio'`; zip name `lenslab-studio-export-YYYY-MM-DD.zip`; reset body "This removes everything LensLab Studio stored in this browser. Export first if you want to keep your sketches and photos."; reset toast "Couldn't reset. Close other LensLab Studio tabs and try again."
  - The IndexedDB name `sketch-studio`, file names and the repo are unchanged. There are no og tags.
- **Database errors use Wren's copy from app.js** (`COPY.quota`, `COPY.unavailable`), not `db.MESSAGES.quota`/`.unavailable`, because those still say "sketches".

### Exact DOM (for QA and Sable)
```html
<span class="controls__label" id="style-label">Style</span>
<fieldset class="segmented" id="style-group" aria-labelledby="style-label">
  <legend>Style group</legend>
  <div class="segmented__option"><input type="radio" name="style-group" id="style-group-sketch" value="sketch" checked><label for="style-group-sketch">Sketch</label></div>
  <div class="segmented__option"><input type="radio" name="style-group" id="style-group-y2k" value="y2k"><label for="style-group-y2k">Y2K</label></div>
  <div class="segmented__option"><input type="radio" name="style-group" id="style-group-retro" value="retro"><label for="style-group-retro">Retro</label></div>
</fieldset>
<fieldset class="chip-grid" id="style-picker" data-group="y2k">
  <legend class="sr-only" id="style-picker-legend">Y2K styles</legend>      <!-- Sketch styles / Y2K styles / Retro styles -->
  <div class="chip">
    <input type="radio" name="style" id="style-digicam" value="digicam" aria-describedby="hint-digicam">
    <label for="style-digicam"><span class="chip__swatch chip__swatch--digicam" aria-hidden="true"></span><span class="chip__name">Digicam</span></label>
    <span class="chip__hint visually-hidden" id="hint-digicam">2003 point-and-shoot</span>
  </div>
  …one .chip per style of the group, catalog order…
</fieldset>
<p class="chip-grid__hint" id="style-hint" aria-hidden="true">2003 point-and-shoot</p>
<fieldset class="segmented" id="style-mode" aria-describedby="style-mode-help">   <!-- [hidden] when no modes -->
  <legend id="style-mode-legend">Date stamp</legend>                                   <!-- or "Ink style" -->
  <div class="segmented__option"><input type="radio" name="style-mode" id="digicam-stamp" value="stamp" checked><label for="digicam-stamp">Date stamp</label></div>
  <div class="segmented__option"><input type="radio" name="style-mode" id="digicam-clean" value="clean"><label for="digicam-clean">No stamp</label></div>
</fieldset>
<p class="field__help" id="style-mode-help">Adds an orange date in the corner</p>   <!-- [hidden] when no modes -->
<div class="stage stage--photo" id="stage">…</div>                                   <!-- no stage--photo for sketch styles -->
<label for="detail" id="detail-label">Grain</label> … <p class="field__help" id="detail-help">More colour speckle</p>
<label for="contrast" id="contrast-label">Glow</label> … <p class="field__help" id="contrast-help">Brighter, softer highlights</p>
<button type="button" class="btn btn--link" id="reset-sliders" aria-label="Reset sliders">Reset</button>
```
- Mode ids are `<styleId>-<value>` (`ink-lines`, `ink-fill`, `digicam-stamp`, `digicam-clean`), so the existing `#ink-fill` selector still works.
- Chip order is sketch: pencil, ink, charcoal · y2k: digicam, flash, webcam, glow, glitch, crossprocess · retro: polaroid, sepia, vhs, pixel, halftone, noir.
- Settings keys: `style` (id) and `styleParams` (`{ [id]: {detail, contrast, mode?} }`).

How I checked it:
- `node --check` passes on `src/app.js` and `src/style-catalog.js`.
- The 15 ids in `self.STYLES` from the new `src/styles.js` match the catalog exactly, and styles.js reads `params.stampText`.
- Headless Chrome DOM smoke test on `http://localhost` (`tests/serve.mjs`), no page errors:
  - Chip markup matches the block above, and `#style-hint` is `aria-hidden`.
  - Switching to Retro keeps focus on `style-group-retro`, announces "Polaroid selected. Sliders: Fade and Warmth.", adds `.stage--photo`, and shows Polaroid at 50 with "Fade 50 of 100".
  - Pencil keeps Detail 80 after a round trip through other styles.
  - Ink shows the legend "Ink style" and the Fill help line. Digicam shows `digicam-stamp*` and the "Date stamp" legend.
  - **After a reload,** Retro and VHS are restored with "Bleed 30 of 100", Ink's mode is still Fill, and Pencil's Detail is still 80.
  - Reset on VHS sets only VHS back to 50.
  - The mode toggle and its help line are hidden for Pencil.
  - `<title>` is correct.
- Unit suite: 45/47 pass. The 2 failures are QA tests that still expect only pencil, ink and charcoal in styles.js: `contracts.test.mjs:48` and `styles.test.mjs:30`. They are not caused by my files.
- **Not run:** the Playwright e2e suite, because `vendor/opencv-4.13.0/opencv.js` is missing (I didn't fetch it). Real renders, save → reload → gallery, Polaroid sizing and compare centring, and the stamp on output still need a browser run, plus Firefox and Safari. No commands were denied.

Decisions made:
- I followed Wren's flows.md over my first pass wherever they differed: hints, no tooltips, per-style memory, focus and announcements, and "image engine".
- The orchestrator's save title wins over flows.md §2.6 (`{Label} {noun}`). Card names drop the default title so it isn't read twice.
- Hidden hint class is `chip__hint visually-hidden`, as Sable specified (the final CSS defines `.visually-hidden`).
- An unknown style in an old record shows "Saved image" and hides Edit Again. Its noun in messages is "item".

Confirmations requested by Sable (all done): (1) the chip `input` comes immediately before its `label`. (2) `#style-picker` has a visually hidden `<legend>`. (3) `.stage--photo` is toggled on `#stage` for y2k/retro. (4) `.segmented--large` and `#ink-mode` are removed. (5) The hint uses `#style-hint.chip-grid__hint` with `aria-hidden`, plus per-chip `.chip__hint.visually-hidden` and `aria-describedby`, with no title tooltips. `#style-mode` is toggled with `hidden` and kept in the DOM, and its help line `#style-mode-help.field__help` comes right after it.

Needs from:
- qa-test-engineer — make these updates:
  - Fix `tests/e2e/db-upgrade.spec.mjs:34` to expect "Close other LensLab Studio tabs".
  - Update `unit/contracts.test.mjs:48` and `unit/styles.test.mjs:30` for 15 styles.
  - Add e2e for:
    - group switch: focus stays on the group radio, and the announcement text is right
    - per-style memory, persisted across a reload
    - Reset affects the current style only
    - `aria-valuetext` changes per style
    - Digicam saves `stampText`, and Edit Again keeps it
    - Polaroid canvas is larger than the preview, and compare is centred
    - save title "VHS photo, 5 Dec 2026" and the matching card name
    - delete focus order
  - Run the full suite once OpenCV is vendored.
- indexeddb-expert — update `db.MESSAGES.quota` to "Storage is full. Delete or export some items from your gallery." and `db.MESSAGES.unavailable` to "This browser isn't letting LensLab Studio save anything (private window or storage turned off)." (flows.md §2.6, §3). The UI already shows these from app.js, so this is only for consistency.
- webassembly-expert — `src/engine.js` still has "Could not render the sketch." and "The sketch engine is not available. Use Repair → Restart engine." The UI doesn't show either one directly, but they should say "image engine" / "preview" for consistency.

Open questions for orchestrator:
- none

## HANDOFF — web-platform-engineer — Wave F fix: BUG F-01 (+ F-02 markup part, F-03)
Status: done
Files changed: `src/app.js`; `tests/e2e/wave-f.spec.mjs` (only removed the F-01 `test.fail` and its comment, as QA allowed)

What I did:
- **BUG F-01 (delete focus).** `dialog.close()` fires its `close` event asynchronously, so the close handler ran after `scheduleDelete()` had focused the right card and then moved focus to `#nav-gallery`. The fix: Delete sets a one-shot `skipDetailRefocus` flag before `close()`, and the close handler skips its default refocus when the flag is set. Focus now follows flows.md §2.8 (next card, else previous card, else Go to Studio). Other ways of closing the sheet still return focus to the trigger as before.
- **BUG F-02, the part in my code.** Sable's CSS change (keeping `#style-mode-help[hidden]` in the layout) works: the help line now holds its 19 px. A 44 px jump was left, though. For styles without modes, `renderModes()` emptied `#style-mode` down to its legend, so the hidden toggle's reserved space was only 6 px instead of 50 px. It now keeps two inert placeholder options while hidden:
  - `name="style-mode-placeholder"`, `disabled`, `tabIndex=-1`, label `&nbsp;`
  - out of the accessibility tree because of `[hidden]` (desktop) and `visibility:hidden` (stacked layout)
  - ignored by the change handler

  Measured page height at 320 px: Pencil 1490 → **1534**, Ink 1534, Digicam 1534 (all equal now).
- **BUG F-03.** The rename error now shows only Wren's copy: `NotFoundError` → "This item is no longer in your gallery.", anything else → "Couldn't rename this item.". A raw `err.message` is never shown. (db.js already has noun-neutral text.)

How I checked it:
- `node --check src/app.js` passes.
- `PW_CHANNEL=chrome PW_PORT=8091 OPENCV_STUB=1 npx playwright test e2e/wave-f.spec.mjs --project=chromium` → **16/16 pass**. This includes "delete focus order" (no `test.fail` left) and both "stacked layout … page height" tests.
- Full Chromium suite (`--config playwright.config.mjs --project=chromium`, same env) → **34/34 pass**. Unit tests → **92/92 pass**.
- **Not run:** Firefox and WebKit. The command QA gave runs all three projects, and every Firefox and WebKit test fails in 1–2 ms because those browsers aren't installed in this sandbox. These are launch failures, not app failures. Real OpenCV (no stub) is not run either, because the vendor file is missing.

Decisions made:
- I fixed F-01 with a flag in the close handler, not by deferring focus with a timer, so focus never moves twice.
- I fixed the F-02 leftover in markup (placeholders), not CSS, because the CSS reserves the space correctly and it was my JS that emptied it.

Needs from:
- Sable — none needed. F-02 now passes with your CSS plus my placeholder change. FYI: the hidden `#style-mode` now always contains two `.segmented__option` placeholders.
- qa-test-engineer — please re-run Firefox and WebKit where those browsers are installed (`npx playwright install firefox webkit`, which I did not run).

Open questions for orchestrator: none
