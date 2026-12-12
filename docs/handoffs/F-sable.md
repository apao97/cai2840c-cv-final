## HANDOFF — Sable (ui-designer-apple-liquid-glass) — Wave F: style chips and swatches for 15 styles (revised for Wren's routed request)
Status: done (styles and spec match F-contract §4 and flows.md §2.4; not rendered in a browser)
Files changed: `src/styles.css`, `docs/design/visual-spec.md`, `docs/handoffs/F-sable.md`

What I did:
- **Chips** (`.chip-grid#style-picker` > `.chip`, §6b of `src/styles.css`). Every state works in light and dark:
  - default
  - hover: border only
  - pressed: scale 0.97
  - checked: 2 px `--text` border, a ✓ badge and a bold name (colour is never the only cue)
  - focus-visible: 3 px ring plus a halo
  - disabled: one radio, or the whole `fieldset[disabled]`
  
  The whole label is the target, at least 80 × 96 px.
- **Grid:**
  - Always 3 columns. It drops to **2 columns** when the panel's content box is under 268 px, about a 315 px phone (container query `style-controls` on `.controls`). Browsers without container queries keep 3 columns.
  - Rows are at least 96 px, so chips have the same height in every group.
- **Canvas stability:**
  - Desktop: the canvas has its own column, so it cannot move.
  - Stacked layout (≤ 860 px): the grid reserves the tallest group's rows (2 × 3, or 3 × 2 on narrow screens), and `#style-mode[hidden]` keeps its slot with `visibility: hidden`.
  - `#style-hint` is a fixed single line.
- **Hints:** `.chip__hint` (and a `.visually-hidden` utility) is screen-reader only. `#style-hint` is one visible line under the grid, in caption size and `--text-2`, cut with an ellipsis if too long. `.chip-grid__hint` is kept as an alias.
- **Mode toggle:** `#style-mode` uses the existing `.segmented` full-width rule (two options at 50 % each, checkmark plus bold).
- **Swatches:** 15 CSS-only previews, `.chip__swatch--pencil` … `--noir` (§6c). They use gradients only, keep fixed colours in both themes and set `forced-color-adjust: none`.
- **New tokens:** `--stage-bg-photo`, `--chip-edge-hover`, `--swatch-edge`, all with dark values.
- **Other CSS:**
  - `.stage--photo` gives colour photo output a neutral, opaque mat.
  - `#detail-label` and `#contrast-label` are styled.
  - The side pane is now 380 px wide (was 340).
- **Motion and forced colours:**
  - Reduced motion: no group-change fade, press scale or swatch lift.
  - Forced colours: chips get system-colour borders, and checked chips a Highlight border.
- **`visual-spec.md`:**
  - The app is now called **LensLab Studio**.
  - New sections or rows: tokens, chip contrast, components, chip states, sizing and canvas stability (§4.1), swatches (§4.2), the Wave F side-pane layout and fallbacks.

How I checked it:
- **Contrast** (worked out by hand with the WCAG 2 formula, over the worst-case glass):
  - Chip name: 9.1:1 in light, 7.3:1 in dark.
  - Hint text inside a chip: 5.9:1 and 4.7:1.
  - `#style-hint` on glass: 6.8:1 and 5.7:1.
  - Checked border: at least 7:1.
- **Hover background rejected:** a `--fill-strong` hover background measured 4.3:1 for `--text-2` in dark mode, so hover changes the border only.
- **Grid widths:**
  - 380 px pane → 332 px of content → 3 columns of about 105 px.
  - 3 × 84 + 16 = 268 px is the breakpoint for 2 columns.
  - A 320 px phone → 248 px of content → 2 columns of 120 px.
- **Code:** read the CSS through for selector and specificity errors. `#style-mode[hidden]` beats the global `[hidden] !important` because the selector is more specific.
- **Not rendered in a browser** (no shell or browser here).

Decisions made:
- **Checked state** uses three cues that are not colour (border, ✓ badge, bold name), matching the segmented control.
- **Hover** never changes the chip background, so hint contrast holds.
- **Space is reserved only in the stacked layout.** On desktop the canvas cannot move, so the Sketch group gets no blank second row.
- **No height animation** on group change (Wren allowed ≤ 180 ms). `height: auto` cannot transition without JS, and the reserved space makes it unnecessary.
- **Neutral stage for photos:** Y2K and Retro output sits on `.stage--photo`, so Polaroid's white border stays visible. It is still opaque, never glass.
- **Fixed swatch colours:** swatches preview image output, so their colours do not follow the theme.

Needs from:
- web-platform-engineer —
  1. Use the markup from contract §4 with each `input` directly before its `label` (the CSS relies on `input + label`).
  2. Put `<span class="chip__hint visually-hidden" id="hint-<id>">` inside each `.chip`, with `aria-describedby` on the radio.
  3. Add `<p id="style-hint" aria-hidden="true">` directly after `#style-picker`.
  4. Keep `#style-mode` toggled with the `hidden` attribute, not removed from the DOM, so the stacked layout keeps its slot. Put the mode helper line inside `#style-mode` or right after it, as a `.field__help`.
  5. Toggle `.stage--photo` on `#stage` for the `y2k` and `retro` groups.
  6. Do not use `title` hints.
  7. Delete `#ink-mode` and the `.segmented--large` class from the style picker.
- qa-test-engineer — screenshot all 15 swatches and every chip state in light and dark, forced colours and reduced motion. At 320, 390 and 1280 px wide, switch Sketch ↔ Y2K ↔ Retro and Ink ↔ Pencil while scrolled to the bottom, and confirm the canvas does not move. Slider helper lines that wrap differently between styles are the remaining risk, at about 16 px. Run axe on `#style-picker`.

Open questions for orchestrator:
- Is widening the side pane to 380 px acceptable? It is a CSS-only change.

---

## HANDOFF — Sable (ui-designer-apple-liquid-glass) — Wave F fix: BUG F-02 (page height changes with the mode toggle)
Status: done. The fix is in the CSS; I have not run the tests (no shell or browser here).
Files changed: `src/styles.css` (§6b, inside the `@media (max-width: 860px)` mode rule), `tests/e2e/wave-f.spec.mjs` (removed the `test.fail` for F-02, as QA allowed; one line covers both the 320 px and 390 px tests), `docs/handoffs/F-sable.md` (this entry)
What I did:
- In the stacked layout (860 px wide or less), `#style-mode-help[hidden]` now keeps its space the same way `#style-mode[hidden]` does: `display: block !important; visibility: hidden;`. This selector is more specific than the global `[hidden] { display: none !important }`, so it wins. Because the line is `visibility: hidden`, it is still out of the accessibility tree.
- In the same layout, `#style-mode-help` is fixed to one caption line: `height: 1.47em`, `margin: 0`, `white-space: nowrap`, and an ellipsis if the text is too long. Its height is now the same whether it is empty, hidden, showing "Clean outlines only" or showing "Adds an orange date in the corner". The full text is still read by screen readers through the fieldset's `aria-describedby`.
How I checked it:
- Worked out the space by hand. When the mode control is shown, the extra space is 44 px (toggle) + 12 px (gap) + about 19 px (helper line) = 75 px, which matches QA's measurement. Both elements now take that space in every state, so the page height does not change.
- Checked text widths at 320 px, where the content area is 248 px wide:
  - The longest mode helper line is about 210 px at 13 px, so it is not cut off.
  - The longest slider helper line (§4.3, 28 characters) is about 180 px, so it stays on one line. This makes the risk I mentioned earlier (helper lines wrapping and shifting the page by about 16 px) unlikely at 320 px and 390 px.
- Not run: `npx playwright test tests/e2e/wave-f.spec.mjs -g "page height|do not move"`. QA should run it.
Decisions made:
- Fixed the helper line to one line instead of reserving two. Every current helper line fits on one line at 320 px, and reserving two would leave an empty line under every style.
Needs from:
- qa-test-engineer — run the "page height" and "do not move" tests at 320 px and 390 px. If an ellipsis ever shows on a real device, tell me the width and string.
Open questions for orchestrator: none
