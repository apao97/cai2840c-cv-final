## HANDOFF — Wren (ux-designer-apple-hig) — Wave F: grouped style picker, 15-style copy, LensLab Studio rename
Status: done
Files changed: `docs/design/flows.md` (only)

What I did:
- Specified the grouped picker in `docs/design/flows.md` §1.1 and §2.4: group switch (Sketch · Y2K · Retro), chip grid, hints, mode toggle (Ink Lines/Fill, Digicam Date stamp/No stamp), keyboard, screen reader and focus behaviour.
- Decided slider behaviour on style switch (§2.5): **each style remembers its own values; a style you haven't touched starts at 50 / 50**. Wrote the `aria-valuetext` pattern `{slider label} {value} of 100`.
- Wrote final copy (§4): 15 hints, 30 slider helper lines, hero title and subtitle, `<title>`, meta description, gallery and detail wording ("{Label} {noun}"), empty-gallery line, noun-aware toasts and errors.
- Applied the orchestrator's rename: every on-screen "Sketch Studio" is now **LensLab Studio**. I also renamed "sketch engine" to **"image engine"**, because the app now makes photos as well as sketches. The export filename is now `lenslab-studio-export-YYYY-MM-DD.zip`. The database name `sketch-studio` does not change.

How I checked it:
- Compared every style id, label, slider name and mode against `docs/handoffs/F-contract.md` §1 (15 rows) and checked that every hint is 4 words or fewer.
- Checked that every helper line follows "higher = more of the label" (for example, Posterize → "Fewer colours").
- Read through the keyboard path for S3 (group switch → chips → mode → sliders → Reset → Compare → Save). No step leaves focus on a removed element.
- Read the file back after the rename. No on-screen "Sketch Studio" or "sketch engine" is left.

Decisions made:
- **Each style remembers its own slider values (not "keep across styles", not "always reset").** The two sliders mean different things in each style, so carrying values over is meaningless. For example, Detail 80 would become Blockiness 80. Always resetting throws away the user's tuning when they flip between styles to compare. **Reset** clears only the current style. Suggested settings shape: `style` plus `styleParams[id] = {detail, contrast, mode}`.
- **Switching group also selects a style in that group** (the last one used there, otherwise the first) and re-renders the preview. This way the radiogroup always has a checked, visible chip, and the user sees the result straight away.
- **Focus stays on the group switch after a group change.** If focus jumped into the grid, the arrow keys would stop changing groups and start changing styles. A polite live-region message reports the change: "Digicam selected. Sliders: Grain and Glow."
- Chip grid uses plain native radio arrow-key order, not custom 2-D grid navigation.
- Hints are shown in a visible line under the grid, plus a hidden description on each radio (`aria-describedby`). **No `title` tooltips.**
- Live region text changes from "Sketch updated" to **"Preview updated"**. Toasts use the noun ("Photo deleted", "Couldn't save this photo.").
- Changed `persist.no` to "Your browser may clear **this gallery**…". The old wording, "old sketches", was inaccurate: the browser clears a site's storage all at once, not the oldest items first (`storage-quota-persistence`: eviction is all-or-nothing per origin).
- After Edit Again, focus goes to the checked chip. After Delete, focus goes to the next card, then the previous one, then Go to Studio.

Style hint copy table (paste into the `hint` field of `src/style-catalog.js`):

| id | hint |
|---|---|
| `pencil` | Soft graphite shading |
| `ink` | Clean pen outlines |
| `charcoal` | Smudgy, bold strokes |
| `digicam` | 2003 point-and-shoot |
| `flash` | On-camera party flash |
| `webcam` | Blocky early webcam |
| `glow` | Dreamy pink haze |
| `glitch` | Split-colour screen glitch |
| `crossprocess` | Wild film colours |
| `polaroid` | Faded instant print |
| `sepia` | Antique brown photo |
| `vhs` | Fuzzy home video |
| `pixel` | Retro game pixels |
| `halftone` | Pop-art comic print |
| `noir` | Moody black and white |

The slider helper lines are in `flows.md` §4.3. The full copy deck is in §4.1.

Contract changes I'd suggest (I did not edit `docs/handoffs/F-contract.md`):
1. §4/§6: drop `title` as the place hints appear. Instead, add `<span class="chip__hint visually-hidden" id="hint-<id>">` inside each `.chip`, put `aria-describedby="hint-<id>"` on the radio, and add one visible `#style-hint` line under the grid with `aria-hidden="true"`. Tooltips only work on hover, don't work on touch, and some screen readers read them twice.
2. §3: the date stamp uses the date the image was loaded. For an uploaded photo, `file.lastModified` would be closer to when it was taken. For the camera, use the capture time. Also, **save `stampText` in the saved params**, so Edit Again and re-renders give the same stamp (the determinism rule).
3. §4: add the hidden `<legend>` texts ("Style group", "Sketch styles", "Y2K styles", "Retro styles", "Ink style", "Date stamp") to the markup contract. Add `aria-valuetext` updates on style change, not only on `input` events.
4. §1: "Comic dots photo" reads awkwardly as a default title. Please consider an optional per-style `title` override in the catalog (for example "Comic-dot photo"), or accept it as is.
5. Ink in Lines mode: in `sketch-style-algorithms`, Contrast only maps to Fill mode. If `styles.js` also ignores it in Lines mode, a slider that does nothing breaks the feedback principle. I have not checked this against the current `src/styles.js`.

Needs from:
- web-platform-engineer — build the group switch, chip grid, hints, mode toggle, per-style slider memory, live-region lines and focus rules in `flows.md` §2.4, §2.5, §2.7, §2.8 and §5. Use the copy in §4, the hint table above, the default title `{Label} {noun}`, the LensLab Studio name in `index.html` `<title>`/meta/toolbar, and the export filename `lenslab-studio-export-YYYY-MM-DD.zip` (if the filename is set in `src/db.js`, route it to indexeddb-expert instead).
- Sable — style the chip (default, hover, pressed, checked with checkmark, focus-visible, disabled; at least 44 × 44 px), a 3-column grid that drops to 2 columns on narrow screens, the `#style-hint` line and the 2-option segmented mode control. The canvas must not move when the grid changes height. No group-change animation under reduced motion.
- opencv-js-expert — confirm that Ink's Contrast changes the output in Lines mode, or tell us it doesn't so I can spec a disabled state.
- qa-test-engineer — update any tests that match old strings: "Sketch Studio", "sketch engine", "Sketch updated", "Your sketches will appear here.", "Sketches are stored only in this browser.", the "old sketches" persistence line and `sketch-studio-export`. Add keyboard and screen-reader checks for the group switch and chip grid.

Open questions for orchestrator:
- Should the date stamp use `file.lastModified` or the time the image was loaded (suggestion 2)? This is the orchestrator's call, since it's in the contract.
- Do you accept the "sketch engine" → "image engine" rename? It goes beyond what the rename request literally said. If not, put back the four strings in `flows.md` §2.1, §2.9, §3 and §4.1.
