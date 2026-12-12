## HANDOFF — Sable (ui-designer-apple-liquid-glass) — Wave H: visual design for the Lab and creative features (design only)
Status: done for the design stage. The spec is written; **no CSS yet**. As the orchestrator instructed, `src/styles.css` was not touched because QA is running the Wave G pass. I will write the CSS in CP3.
Files changed: `docs/design/visual-spec.md` (new §5d "Wave H", H.0–H.16), `docs/handoffs/H-sable.md`

What I did:
- Specified everything in flows.md §7.19, with class names, tokens, states and phone/desktop layout. Each item below gives its section in `visual-spec.md` §5d:
  - **Lab button and panel (H.1):** the "Lab · n" button (`.lab-button`, with an `--active` state shown by its shape and the count text), the half-height Lab bottom sheet for phones (`dialog.lab-sheet`, safe-area aware, with an undimmed backdrop so the live preview stays visible), and the collapsible `.lab-section` for wide screens.
  - **Switch rows (H.2):** each row has a native switch drawn with `appearance: none`. The on state is shown by thumb position plus an on-glyph, not by colour. The controls for a feature appear under its row only while it is on.
  - **Download progress (H.3):** the progress row reserves its height while downloading; download errors use the existing warning colours.
  - **"Simplified" tag and preview badges (H.4):** the `.lab-tag` tag never makes a row taller. The preview shows at most 2 badges, with DOM order setting priority and a CSS backstop that hides any third. The X-ray badge has a close button with a 44 px hit area.
  - **Compare handle (H.5):** a native range input covers the whole preview. Its thumb is a 44 px white disc with a black ring, so it shows on any image. The curtain line is white with dark outlines. Focus shows as a halo plus a ring on the thumb only. "Original" and "Result" tags sit in the top corners and hide near the edges.
  - **X-ray (H.6):** the X-ray badge, the Edges/Brightness control and a decorative frame around the preview.
  - **Draft group (H.7):** four Draft swatches (blueprint, linework, crosshatch, stipple), and a 4-segment group switch (`.segmented--4`) checked to fit at 375 px and 320 px without scrolling.
  - **Person and background editing (H.8):** the Person/Background edit switch with original region icons. The tray edge is solid for Person and dashed for Background, so the sides differ by shape too. The region icon sits on the pill without resizing it.
  - **Face sparkle (H.9):** four sparkle-kind chips with original CSS icons, in a 4-column grid (2 on narrow screens).
  - **Colour palette (H.10):** palette rows with visible hex text, a copy icon and a share bar (filled in `--text`, not the swatch colour). A selectable-hex state for when copying fails, an inline palette for the detail sheet, and "Looks that match" cards with 3-stripe previews.
  - **Recipes (H.11):** the recipe list rows, an opaque More menu (destructive item in `--danger-text` plus a trash icon), the import and paste controls, and the S9 confirm dialog (left-aligned summary, Not Now focused, error state).
  - **Boomerang and Speed (H.12):** a disclosure, a switch, a speed segmented control, and a fixed-height slot that Make Clip and the progress bar share.
  - **Live layout (H.13):** grid areas for Wave H. The bottom row is Adjust · Shutter · Lab, Sound moves to the top bar, Compare is in the top bar, and badges get their own row. Width checks at 375 px and 320 px are included.
- New tokens (H.0): `--switch-on`, `--switch-on-glyph`, `--switch-off-edge`, `--region-edge`, `--danger-text`, `--badge-bg`, `--wipe-line`, `--sheet-half`.
- Fallbacks for no-blur browsers, reduced transparency, reduced motion and forced colours (H.15), plus the full class list for the engineer (H.16).

How I checked it:
- **Contrast**, worked out by hand with the WCAG 2 formula against the worst-case background (H.14). Two values were rejected:
  - `--accent` as the switch's "on" colour gave 2.9:1 (light) and 2.1:1 (dark). I replaced it with `--switch-on`: 4.3:1 and 3.4:1.
  - Red text on glass in menus is still not allowed. The menu is opaque instead, giving 6.2:1 (light) and 6.0:1 (dark).
- **Widths:**
  - The 4-segment switch at 375 px and 320 px.
  - The Live top bar: 316 px of 351 at 375 px; 252 px of 296 at 320 px once Compare drops its text.
  - Pills stay a fixed size with the region icon added.
- **Coverage:** checked against flows.md §7.1–7.19 and H-contract §0–3 and §6 (H-D1 to H-D7).
- **Not done:** nothing rendered, no CSS written.

Decisions made:
- **Overlays on the picture are always dark.** Preview badges, wipe tags and the wipe grip sit on the image rather than the page, so they use the same fixed dark/white treatment in both themes.
- **The Lab sheet's backdrop is not dimmed or blurred**, so the live preview stays readable (flows §7.3).
- **Menus are opaque.** They open over a glass sheet, and a third glass layer would break the two-layer rule.
- **Stacked Studio layout keeps space for the edit switch** even when Person & background is off, so turning it on doesn't move the canvas (same reason as F-02).
- **Compare tags hide near the edges** so they never label the wrong image.
- **A frame around the preview marks X-ray** (decorative), so screenshots don't look like the real result.
- **Wide Live:** the Lab section goes in the right-hand column. Flows didn't specify this; see the open questions.

Needs from:
- **web-platform-engineer** — build to visual-spec §5d (class list in H.16):
  1. Set `--wipe-x` in pixels, `(width − 44) · v + 22`, so the line lines up with the thumb.
  2. Move `#live-adjust` out of `.live__sheet` into the bottom-row grid area `adjust`, and add `.lab-button` in area `lab`.
  3. Put `.stage-badges` and `.wipe` inside `.stage` and `.live__stage`, with DOM order = badge priority. Render the X-ray badge outside the `aria-hidden` badge group.
  4. Set custom properties through CSSOM: `--c`, `--share`, `--c1`–`--c3`.
  5. Position the recipe menu with `[popover]` placed by script.
  6. Give `#style-group` the `.segmented--4` class.
- **Wren:**
  - H-D3 now puts Ghost trails into shutter photos. The copy "Trails show in Live and videos, not photos." (flows §7.7, `trails.notInPhotos`) and the Lab table cell "(preview + videos, not photos)" need updating.
  - Confirm where the Lab goes in wide Live (I put it in the right-hand column).
  - Confirm the Polaroid tag text "Background only" on the Person side.
- **qa-test-engineer** (after CP3):
  - Screenshots: Lab sheet at 375 × 667 and 320 × 568; the Compare grip over a white and a black image; 4-segment switch fit at 320 px; 2-badge limit; S9 error state; Boomerang making state.
  - Forced-colours and reduced-motion runs.
  - Check that turning Person & background on doesn't change Studio page height at ≤ 860 px.

Open questions for orchestrator:
- Should Live on wide screens show the Lab as a section in the right-hand column (my proposal), or keep a Lab button and sheet there too?
- Do you accept the new tokens, `--switch-on` in particular? It is a darker blue than `--accent` in light mode, so switches look slightly different from primary buttons.
