## HANDOFF — Sable (ui-designer-apple-liquid-glass) — Wave G: Live camera, filter layers, video recording
Status: done. Built to G-contract §5 and §8; Wren's Wave G flows were not available, so the copy and some behaviour are open. Not rendered in a browser.
Files changed: `src/styles.css` (dark-token hook for `#live`; new §12b Layers and §12c Live/video/review/gallery video; fallbacks in §13), `docs/design/visual-spec.md` (new §5b, plus additions to §6 and §7), `docs/handoffs/G-sable.md`

What I did:
- **Layer pills (§12b)**
  - Classes: `.layer-bar` > `ol.layer-tray` > `li.layer-pill` (`.is-selected`) with `.layer-pill__select` (holding `__name` + `__strength`) and `.layer-pill__actions`, then `.layer-add`.
  - States: default, hover (border only), pressed, selected, focus-visible, disabled action, and Add at "max reached" (`aria-disabled`).
  - Selected is shown by a solid tile, a 2 px `--text` border, an inverted number badge and a bold name, so it does not rely on colour.
  - New original CSS icons: `.icon-chevron--up/down/left/right`, `.icon-close`, `.icon-flip`, `.icon-sound`.
- **Pill sizes, so adding or removing a layer never shifts the layout**
  - Live: fixed 148 × 98 px pills in a start-aligned tray that scrolls sideways.
  - Studio: one 52 px row per pill in a vertical list above the sliders. In the stacked layout (≤ 860 px) it always reserves 3 rows, the same idea as the F-02 fix.
- **Live screen (§12c)**
  - `#live` is a fixed, full-bleed grid at z-index 40, padded for the safe areas, and always uses the dark tokens like a camera app.
  - The stage is opaque black with `object-fit: contain`, so the preview shows exactly the frame the shutter saves.
  - Glass overlays sit in their own grid areas, with the bottom ones anchored to the bottom edge. Changing the size of one overlay never moves the others or the canvas.
  - Overlays: Exit, status (hidden when empty), flip, `.live__sheet` (selected-layer controls), the layer bar, and a 76 px shutter.
  - Phone: the sheet sits above the tray. Desktop (≥ 861 px) and short landscape phones: the sheet becomes a right-hand column.
  - Page scroll is locked while Live is open (`html:has(#live:not([hidden]))`).
- **Video (§8)**
  - Shutter states:
    - Video ready (`.shutter--video`): a red disc inside a white ring.
    - Recording (`.is-recording`): the disc changes to a rounded stop square, so the state change is a shape change, not just colour.
  - Recording timer `.rec-timer`: a glass pill with a pulsing dot. It has its own grid row.
  - Photo/Video switch `.capture-mode`: the existing segmented control on a glass base. On phones it sits above the shutter; on wide screens it is on the left of the shutter row.
  - Sound toggle `.live__sound[aria-pressed]`: a 44 px round button. Off shows a speaker with a slash; on shows a solid tile with a border.
  - Review sheet `dialog.sheet.glass.clip-review`: video on black, and a footer that respects the bottom safe area.
  - Gallery video cards `.card--video`: a `.card__play` badge and a `.card__duration` pill on the thumbnail.
- **Fallbacks**
  - No backdrop-filter support: overlays use 0.92-alpha dark backgrounds.
  - Reduced transparency: overlays become solid `#1c1c1e`; badges become 85 % black.
  - Reduced motion: no Live or pill fade, a static record dot, no press scale (the shutter dims instead), and the stop square swaps instantly.
  - Forced colours: system-colour borders; the shutter is drawn in system colours, and record and stop still differ by shape.

How I checked it:
- **Contrast**, worked out by hand with the WCAG 2 formula on dark glass over a white frame (the worst case):

  | Element | Ratio |
  |---|---|
  | Text on Live glass | 8.8:1 |
  | Helper text | 5.7:1 |
  | Pill name | 7.3:1 |
  | Pill strength | 4.7:1 |
  | Add border | 5.7:1 |
  | Shutter disc and white ring | 9.6:1 |
  | Focus ring | 4.2:1 |
  | Card badges (white on 62 % black over white) | 6.2:1 |

- **Rejected options**
  - Red alone on the record button is 2.7:1, below the 3:1 minimum for controls, so I added the white ring.
  - A stronger pill background on hover is 4.3:1, so hover changes the border instead.
- **Widths**
  - At 320 px the bottom row is about 44 + 76 + 44 px, which fits.
  - Exit is set at 14 px and the status line is capped at 40 vw so they don't crowd each other. The capture switch has its own row on phones for the same reason.
  - The Live pill is 148 px: three 44 px buttons plus gaps and padding.
- **Specificity:** I checked the shutter rules (`.is-recording` overrides `--video`) and the fallback ordering.
- **Not rendered in a browser** (I have no shell or browser here). Unverified: the `:has()` hover rule, `cqw` placement of the duration badge, safe-area insets on a notched phone, and the shutter animation in Safari.

Decisions made:
- **Live is always dark**, whatever the page theme. A white shutter only works on dark glass, and camera apps are dark.
- **`object-fit: contain` instead of `cover`.** The preview shows the whole frame the shutter captures, and the video records the canvas as seen. Cover would crop the preview but not the saved photo.
- **Layer actions stay visible on every pill**, not only the selected one. This makes them easier to find and keeps every pill the same size. The cost is a taller Live tray (98 px pills).
- **Add sits outside the `<ol>`** (inside the proposed `.layer-bar`), so the list counts only the layers.
- **Layer number badge** uses `content: counter(layer) / ""`, so screen readers don't hear the number twice; the list already says "1 of 3".
- **No height animation for the tray or sheet.** Fixed sizes make it unnecessary.

Needs from:
- web-platform-engineer:
  1. Build the proposed additions (visual-spec §5b):
     - a `.layer-bar` wrapper around `ol.layer-tray` + `button.layer-add`
     - a `button.layer-pill__select[aria-pressed]` as the first child of each pill
     - a `.live__sheet` around the Strength field, the style sliders and the mode toggle
     - `.live__sound` as a `<button aria-pressed>` containing `<span class="icon-sound" aria-hidden="true">`
  2. Make `.capture-mode` a `fieldset.segmented.capture-mode` with `.segmented__option` radios.
  3. Hide `.rec-timer` and `.live__sound` with the `hidden` attribute when they're not in use.
  4. Use `.layer-add[aria-disabled="true"]` at 3 layers.
  5. Action icons: in Live use `.icon-chevron--right` for "Move up" and `--left` for "Move down"; in the Studio use `--up`/`--down`, with `.icon-close` for Remove.
  6. Mirror the front camera when drawing the input frame, before filtering. Do not mirror the output canvas with a CSS transform: that would reverse Digicam's date stamp in the preview.
  7. Keep `.live__stage video` hidden with the `hidden` attribute. Check that frames still draw on iOS Safari; if they don't, use an off-screen visible video, and I'll adjust the CSS.
  8. Use `.shutter`, `.shutter--video` and `.is-recording` together for the record states.
  9. Put `.card--video` on gallery cards for clips.
- Wren — check these against your Live flows:
  - labels and copy for Exit Live, Sound, Add filter and its max-reached text, and the status note
  - whether "up" means toward the top layer (left to right in Live)
  - whether the selected-layer sheet should be collapsible on phones (it covers up to 30 % of the screen height)
  - whether the Studio list should show the top layer first
- qa-test-engineer:
  - **Screenshots:** Live at 320, 390, 844 × 390 (landscape) and 1280 px, covering one and three layers, a selected pill, Add at max, and Video ready, recording and stopped. Also capture forced-colours, reduced-motion and reduced-transparency versions.
  - **No layout shift:** confirm the canvas and tray don't move when layers are added or removed, or when the mode toggle appears.
  - **Studio page height:** confirm it stays the same with one to three layers at ≤ 860 px.
  - **Accessibility:** run axe on `#live`.

Open questions for orchestrator:
- Should Live use the whole-frame (`contain`) preview, or a cropped full-screen (`cover`) one? I chose contain so the preview matches what is saved. Cover needs the shutter and the recorder to crop the same way.

---

## HANDOFF — Sable (ui-designer-apple-liquid-glass) — Wave G follow-up: styles for the built Live DOM
Status: done. The styles match the "Exact DOM" in `docs/handoffs/G-web-platform-engineer.md`. Nothing has been rendered in a browser.
Files changed:
- `src/styles.css`: new §12d; edits to §12b and §12c (Live pill, stage stacking, sheet height); additions to the §13 forced-colours rules
- `docs/design/visual-spec.md`: new §5c
- `docs/handoffs/G-sable.md`: this entry

What I did:
- **`.live__message`** (camera-state message):
  - A glass card up to 420 px wide. It sits under the Exit row instead of in the middle of the screen, so on short phones it stays clear of the bottom controls.
  - `.live__stage` no longer creates its own stacking layer. The message (z 2) can now sit above the overlays (z 1), while the canvas (z 0) stays below them.
  - On wide screens the message is centred in the area left of the sheet column.
  - The text is 17 px and the buttons are centred.
- **Adjust toggle and panel:**
  - `.live__adjust` is a full-width row with a chevron that points down when closed and up when open.
  - `.live__adjust-panel` is a simple grid.
  - The toggle is hidden by CSS on wide screens and short landscape screens, using the same media query as app.js.
- **Live chip strip** (`#live .chip-grid`):
  - One row that scrolls sideways (with scroll-snap). Compact chips: about 72 px tall, 32 px swatch, single-line names. This overrides the Studio rules that reserve 2–3 rows.
  - The "Style" label in the Live sheet is visually hidden but stays the group's accessible name.
- **In-use chips** (`.chip.is-in-use` or `input[aria-disabled="true"]`):
  - Dashed border, swatch at 40 % opacity, `not-allowed` cursor, and no hover or press effect.
  - The name stays at full opacity: 7.3:1 in dark, 9.1:1 in light.
  - The "In use" tag is opaque and sits on top of the swatch (≥ 15:1), so the chip height doesn't change.
- **`.capture-mode--note`:** a glass note in the `mode` slot, capped at 32 characters wide so it can't widen the grid column.
- **`.rec-timer--ending`:** amber text plus a thin amber inner edge (6.8:1). The "· Ends at 01:00" words in `.rec-timer__ends` carry the state as well, so it doesn't rely on colour alone.
- **`fieldset.layer-controls`:** the fieldset's default border and padding are removed. Its legend looks like the other section labels, with 12 px of space below it.
- **Pill height:**
  - Live pills are now explicitly **148 × 98 px**. When the actions are `[hidden]` on unselected pills, the select button fills the whole tile, so changing the selection never resizes anything.
  - Studio pills stay a fixed 52 px row.
  - When app.js sets `counter-set` inline (`[style*="counter-set"]`), the automatic `counter-increment` is turned off, so the number comes only from app.js.
- **Sheet height:**
  - Collapsed, the sheet needs **214 px**. `30dvh` gives only 200 px on a 667 px phone, so the limit is now `max(30dvh, 216px)`.
  - With Adjust open, the limit rises to `55dvh` and the panel scrolls inside it. The sheet grows upward, and everything below it is anchored to the bottom, so nothing moves.
  - On wide screens the sheet fills its column (`#live .live__sheet` beats the phone rule).
- **Forced colours:** the in-use chips (dashed GrayText), the tag and the ending timer get system-colour borders.

How I checked it:
- **Contrast**, worked out by hand with the WCAG 2 formula:

  | Text | Ratio |
  |---|---|
  | Amber on dark glass over white | 6.8:1 |
  | "In use" tag | ≥ 15:1 |
  | Chip name on an in-use chip (unchanged) | 7.3:1 dark / 9.1:1 light |
  | Message text on glass | 8.8:1 |

- **Height sums:**
  - Live pill: 2 + 2 + 2 + 2 + 44 + 2 + 44 = 98 px.
  - Live chip: about 66–72 px.
  - Collapsed sheet: 12 + 50 + 12 + 72 + 12 + 44 + 12 = 214 px.
  - 667 px phone with the collapsed sheet: about 91 px of the camera view is left with no overlay on it. The sheet is glass, so the camera still shows through it.
- **Specificity:**
  - `#live .chip-grid` beats the stacked-layout `.chip-grid` row rules, including the one inside the container query.
  - `#live .live__sheet` beats `.live__sheet:has(...)`.
- **Unverified (no browser here):**
  - a `fieldset` as a horizontal scroller in Safari
  - `[style*="counter-set"]` after a CSSOM write (it should serialise into the `style` attribute)
  - whether the message overlaps anything on 844 × 390 landscape

Decisions made:
- **Message placement:** top-aligned, plus a raised z-index, rather than centred. A centred card would cover the tray and shutter on short phones.
- **In-use chips:** dim only the swatch and keep the text at full contrast. Using `opacity` on the whole chip would drop the name below 4.5:1, which is the same bug axe caught when chips faded in.
- **Sheet height:** allow it to grow to 55dvh when Adjust is open on phones, instead of scrolling within 216 px, so the sliders can actually be used. Nothing else moves.
- **Superseded earlier decisions:**
  - Pill actions now show only on the selected pill (Wren, G-D5).
  - Mirroring is now a CSS transform (orchestrator). My earlier item 6 is withdrawn. The known side effect is that burned-in text such as the Digicam date stamp reads backwards in the front-camera preview only.

Needs from:
- **qa-test-engineer:**
  - Screenshot Live at 320 × 568, 375 × 667, 390 × 844, 844 × 390 and 1280 × 800, with Adjust closed and open, an in-use chip, the ending timer, the "unavailable" note and each camera-state message.
  - Check that selecting a pill doesn't move the tray (pill `getBoundingClientRect` unchanged).
  - Check that the collapsed sheet doesn't scroll at 375 × 667.
  - Run axe on an in-use chip in dark mode.
- **web-platform-engineer:** none required. Optional: give `#live-message` `aria-live="polite"` for the "paused" message, as your hand-off mentions; the CSS doesn't depend on it.

Open questions for orchestrator: none new.
