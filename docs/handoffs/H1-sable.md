## HANDOFF — Sable (ui-designer-apple-liquid-glass) — CP3: G-02 / O-G1 fixes and all Wave H CSS
Status: done. CSS is written for G-02, O-G1 and every part of visual-spec §5d (H.0–H.16, H-D8, H-D9). It has not been rendered or run (no browser or shell here). G-03 is not fixed in CSS; the reason and a markup fix are below.

Files changed:
- `src/styles.css`:
  - new Wave H tokens in all three token blocks (light, dark media query, and `[data-theme=dark]` / `#live`)
  - Live grid rewritten in §12c
  - new §12e "Wave H"
  - Wave H rules added to every §13 fallback block
- `tests/e2e/live-a11y.spec.mjs`: removed the `test.fail` from "Exit Live stays tappable…", as QA allowed. Nothing else changed.
- `docs/design/visual-spec.md`: new H.17 "CP3 implementation notes".
- `docs/handoffs/H1-sable.md`: this file.

What I did:
- **BUG G-02 (Adjust sheet covering Exit Live):**
  - The Live phone grid now gives the sheet its own `minmax(0, auto)` row, so it only gets the height that is really left over and scrolls inside.
  - With Adjust open, the sheet's limit is 100 % of that row, replacing the old 55dvh. It can no longer cover Exit Live or move above the viewport.
  - An empty status line now collapses to 0 px but stays in the accessibility tree.
  - Row gaps went from 8 to 6 px.
- **O-G1 (landscape sliders):** on wide screens and short landscape, the sheet is now a right-hand column running the full screen height (`contain: size`, scrolls). At 520 px tall or less:
  - each slider field is a single row;
  - helper lines are visually hidden but still read through `aria-describedby`;
  - chips are more compact.

  My estimate is that Strength, Detail and Contrast fit without scrolling at 844 × 390. A style with a mode toggle still scrolls about 50 px.
- **Wave H Live layout (H.13):**
  - Top bar: Exit · Compare · Sound · Flip.
  - Rows for status, timer and the Person/Background edit switch.
  - Bottom row: Adjust · Shutter · Lab. The shutter and the Photo/Video switch span the full width, so they stay centred.
  - It works with both the current markup (Adjust inside the sheet) and the H1 markup (`#live > .live__adjust`, `.lab-button`).
- **Wave H CSS (§12e):**
  - **H.0 tokens:** `--switch-on`, `--switch-on-glyph`, `--switch-off-edge`, `--region-edge`, `--danger-text`, `--badge-bg`, `--badge-text`, `--wipe-line`, `--sheet-half` (dvh where supported).
  - **H.1 Lab entry:**
    - `.lab-button` (the active state has a solid tile and border) and the original `.icon-flask`.
    - On phones, the half-height `dialog.lab-sheet` sits at the bottom with safe-area padding, a light backdrop with no blur, a grabber, and a scrolling body.
    - `.lab-section` for wide screens (H-D8), with a chevron toggle.
  - **H.2 Switch rows:** `.lab-row` and the native `.switch` checkbox. "On" moves the thumb and shows a glyph bar on `--switch-on` (H-D9). The switch also has pressed, focus and `aria-disabled` states.
  - **H.3 Downloads:** `.meter-progress` (determinate and indeterminate), plus the warning-style error box shared by `.lab-row__error`, `.field__error`, `.recipe-confirm__error` and `.vfx__error` (a "!" disc, so it isn't colour alone).
  - **H.4 Tags and badges:** the `.lab-tag` "Simplified" tag, and `.stage-badges` with the 2-badge backstop, the X-ray badge and its 44 px close button. Badges are placed for both the Studio stage and the Live stage.
  - **H.5 Compare:** `.compare-toggle` (icon-only below 360 px in Live) and `.icon-compare`. The `.wipe` split view has a line with dark outlines and a full-stage range input whose thumb is a 44 px white disc with a dark ring and grip bars. Focus shows as a halo and ring on the thumb. Corner tags hide at the edges. In Live, the wipe sits under the overlays, so Exit and the other buttons stay tappable.
  - **H.6 X-ray:** the `.is-xray` frame drawn with `::after`, so the canvas can't hide it.
  - **H.7 Draft:** swatches for blueprint, linework, crosshatch and stipple, and `.segmented--4` sized to fit 320 px.
  - **H.8 Person/Background:** `.edit-side` (keeps its space in the stacked Studio layout, as in F-02; a glass pill in Live), person and landscape icons, a solid edge for Person and a dashed edge for Background, and `.layer-pill__region`.
  - **H.9 Face sparkle:** `.kind-chips` with four original icons (star, 8-bit heart, chrome frame, spotlight) and the ✓ badge.
  - **H.10 Colour palette:** `.palette` rows with the hex, a copy icon and the share bar; the selectable-hex state; the inline detail variant; `.look-card` with 3-stripe previews.
  - **H.11 Recipes:** the recipe save form, list rows, `.icon-more`, an opaque `.menu[popover]` (Delete in `--danger-text` with `.icon-trash`), import and paste, and the S9 `.recipe-confirm` dialog (left-aligned, buttons 50/50 on phones).
  - **H.12 Boomerang & Speed:** the toggle, the `.vfx` group, Make Clip and its progress sharing one 44 px slot, the `.is-making` dimming, and a player capped at 40dvh while the group is open.
  - **H.15 fallbacks:** no-blur, reduced transparency (solid), reduced motion (no wipe, switch, sheet or menu motion; static progress) and forced colours (system-colour switch, line, edges and borders; previews keep their colours).

How I checked it:
- **G-02 height sums at 320 × 568:** padding 24, top bar 44, layer bar 118, mode 50, bottom row 76, gaps 8 × 6 = 48. That leaves about 208 px for the sheet. It scrolls inside, and it can't overlap the top bar because the top bar has its own row.
- **Specificity:**
  - The wide `#live .live__sheet` rule (1,1,0) beats the phone `.live__sheet:has(…)` rule.
  - In reduced motion, `.switch:checked::before !important` beats `.switch::before !important`, so a checked switch still sits on the right.
  - The global `[hidden]` rule is beaten by `.controls .edit-side[hidden]` only in the stacked layout.
- **Not run:** the Playwright suite and any browser rendering. Please run `npx playwright test tests/e2e/live-a11y.spec.mjs -g "Exit Live stays tappable"` at 320×568, 375×667 and 390×844.

Decisions made:
- **G-02 fix:** grid row sizing (`minmax(0, auto)`) instead of a smaller dvh cap. It holds at any viewport and any safe-area inset.
- **G-03:** not fixed in CSS. Any child of a grid container is block-level, and Chromium joins block children with a space when it builds the accessible name. Only a markup change fixes this reliably.
- **Live badges:** inside the stage at z 0, not a grid row. That avoids an extra row gap and keeps them under the overlays.
- **Wipe grip glyph:** two vertical bars instead of ◀▶ (noted in H.17).

Needs from:
- **web-platform-engineer:**
  1. G-03 markup fix: put `<span class="visually-hidden layer-pill__pos">` inside `.layer-pill__name`. The name becomes "Glow, filter 2 of 2, strength 70 %".
  2. Build H1 to the class list in visual-spec H.16, with the H.17 notes:
     - `.stage-badges` is not `aria-hidden`; each plain badge is;
     - set `--wipe-x` in px (`(w − 44)·v + 22`);
     - move `#live-adjust` to be a direct child of `#live`;
     - add `.lab-button` and `.compare-toggle` as direct children of `#live`;
     - keep `.edit-side` toggled with `hidden`.
- **qa-test-engineer:**
  - Run the G-02 tests.
  - Re-check O-G1 at 844 × 390.
  - Wave H screenshots, once the H1 markup lands: the wipe over white and black photos, the Lab sheet at 375 × 667, the 4-option switch at 320 px, the switch states in light and dark, and forced colours.
  - Accessible-name check for pills once G-03 is fixed.

Open questions for orchestrator: none.

---

## HANDOFF — Sable — CP3 follow-up: checked against the H1 DOM (`docs/handoffs/H1-web-platform-engineer.md`)
Status: done. I read the built DOM and `src/ui/wipe.js`, then made small CSS changes. Nothing was rendered.

Files changed: `src/styles.css` (new block "CP3 follow-up", just before the clip-review rules in §12e), `docs/handoffs/H1-sable.md`

What I did:
- **`#studio-lab` on phones.** The button is a direct child of `form#controls`, which is a grid, so it already stretched to the full width. I aligned its contents to the left with 12 px padding and a 16 px radius, so it looks like `.lab-section__toggle`: the Lab entry looks the same on phones and wide screens. Its active state (solid tile and border) is unchanged.
  - Nothing jumps in the stacked layout, because the button is always present on phones and only the wide-screen section is `hidden`.
- **`#detail-canvas` and `.wipe` in the detail sheet.**
  - `.sheet__media` is now `position: relative` in CSS, so `wipe.js` gets the positioned box it needs; the inline style is no longer required.
  - The canvas uses the same sizing as the image: `max-width: 100%`, `max-height: 56dvh` (56vh fallback), auto width and height. The CSSOM `max-height` that `app.js` sets is no longer needed, though it does no harm.
  - The wipe takes the media box's radius and clips to it.
  - **Alignment:** `wipe.js` measures the media box (`stage.clientWidth`) and maps it to canvas pixels (`split()`, which accounts for `contain`). So the line and the composite stay in step even when the canvas is letterboxed inside the media box. The same holds for the Studio `.stage` with its 16 px padding.
- **G-03 final markup.** `.layer-pill__said` uses `.visually-hidden`, which is `position: absolute`, so it never takes a grid cell. The visible `__name` and `__strength` keep their grid column 2, so **nothing changes visually**: same size, same layout. I added `grid-column: auto` on `__said` as a guard. `aria-hidden` on the visible spans has no visual effect.

How I checked it:
- Read the H1 DOM and the `place()`/`split()` code in `wipe.js`.
- Checked specificity:
  - `.controls > .lab-button` (0,2,0) beats `.btn` and `.lab-button`.
  - The global `[hidden] !important` still hides `#lab-section` on phones and `#studio-lab` on wide screens.
- Not run in a browser.

Decisions made:
- **Lab button on phones:** a full-width left-aligned row instead of a centred pill, so the Lab entry reads the same in both layouts.

Needs from:
- **qa-test-engineer:**
  - Screenshot the Studio at 375×667 with "Lab · 1".
  - Screenshot the detail sheet with Compare open on a portrait photo, which is letterboxed horizontally, and check that the line meets the seam in the composite.
  - Check that the pill size is unchanged with the G-03 markup (`getBoundingClientRect`).

Open questions for orchestrator: none.
