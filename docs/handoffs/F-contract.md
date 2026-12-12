# Wave F contract — Y2K and Retro filters (owner: orchestrator)

Allison asked for early-2000s (Y2K) filters and retro filters in addition to the three sketch styles. This contract lets every expert build in parallel. Do not change it without going through the orchestrator.

## 1. Catalog (15 styles in 3 groups)
`params` keeps the contract shape `{detail, contrast, mode?}` (0–100, default 50, **higher = more of the slider's label**). Each style gives the two sliders its own labels. `mode` is optional per style. Digicam may also get `params.stampText` (see §3).

| Group | id | Label | Slider 1 (`detail`) | Slider 2 (`contrast`) | `mode` options (first = default) | Saved noun | Look |
|---|---|---|---|---|---|---|---|
| sketch | `pencil` | Pencil | Detail | Contrast | — | sketch | existing |
| sketch | `ink` | Ink | Detail | Contrast | `lines` Lines · `fill` Fill | sketch | existing |
| sketch | `charcoal` | Charcoal | Detail | Contrast | — | sketch | existing |
| y2k | `digicam` | Digicam | Grain | Glow | `stamp` Date stamp · `clean` No stamp | photo | Early-2000s CCD camera: warm, slightly overexposed, soft highlight bloom, fine colour noise, orange date stamp bottom-right |
| y2k | `flash` | Flash | Vignette | Punch | — | photo | On-camera flash: bright centre, dark falloff, crushed shadows, punchy contrast/saturation |
| y2k | `webcam` | Webcam | Blockiness | Wash-out | — | photo | 2003 webcam: downscale then nearest-neighbour upscale, lowered saturation, lifted blacks, slight blur |
| y2k | `glow` | Glow | Softness | Glow | — | photo | Dreamy: blurred copy screen/blended over, pink-lavender tint |
| y2k | `glitch` | Glitch | Shift | Scan lines | — | photo | Red/blue channel offset horizontally, faint horizontal scan lines |
| y2k | `crossprocess` | Cross-process | Shift | Contrast | — | photo | Film cross-processing: green-cyan shadows, yellow highlights, boosted contrast via per-channel curves (LUT) |
| retro | `polaroid` | Polaroid | Fade | Warmth | — | photo | 70s instant photo: faded, lifted blacks, warm cast, **white border with thicker bottom** (output larger than input) |
| retro | `sepia` | Sepia | Age | Tone | — | photo | Old photograph: sepia tone, grain, faint seeded scratches/dust, soft vignette |
| retro | `vhs` | VHS | Noise | Bleed | — | photo | 80s/90s tape: horizontal chroma bleed, slight colour shift, noise, scan lines, a tracking-noise band |
| retro | `pixel` | 8-bit | Pixel size | Posterize | — | photo | Pixel art: downscale + nearest upscale, reduced colour levels per channel |
| retro | `halftone` | Comic dots | Dot size | Ink | — | photo | Pop-art halftone: grid of black dots sized by darkness on paper colour, optional bold edges |
| retro | `noir` | Noir | Grain | Contrast | — | photo | Film noir: high-contrast black & white, film grain, vignette |

Group labels: `sketch` "Sketch", `y2k` "Y2K", `retro` "Retro". Default style stays `pencil`.

## 2. styles.js (opencv-js-expert)
- `self.STYLES` gains the 12 new ids above, each `(cv, imageData, params) → ImageData` (RGBA, colour allowed).
- Same rules as before: runs in the worker, no DOM, every cv object through `track()` and deleted in `finally`, copy pixels out before delete.
- **Deterministic:** no `Math.random`/`cv.randn`; use a small seeded PRNG (e.g. mulberry32 seeded from width·height + style id). Same input + params = same output.
- Output may differ in size from input (Polaroid border). Callers size the canvas from the returned ImageData.
- Use only functions available in OpenCV.js 4.13.0 (check `opencv-js-api`), and list every `cv.*` function you use in your hand-off so QA can extend the fake OpenCV.
- Per-pixel JS loops over `mat.data` are fine (≤ 2048 px); keep each style ≤ ~1.5 s at 2048 px.

## 3. Digicam date stamp
- App passes `params.stampText` like `'26 12 05` (2-digit year with apostrophe, month, day, from the device clock when the image was loaded) when `mode === 'stamp'`.
- styles.js draws it bottom-right in orange (≈ #FF8A1F) with `cv.putText` (`cv.FONT_HERSHEY_SIMPLEX` or similar), size proportional to image width, slight glow. If `cv.putText` is missing, skip the stamp without throwing.

## 4. UI markup and classes (web-platform-engineer builds HTML/JS, Sable styles them)
- Group switch: `<fieldset class="segmented" id="style-group">` with radios `name="style-group"` values `sketch|y2k|retro`.
- Styles: `<fieldset class="chip-grid" id="style-picker">` holding one `.chip` per style **of the selected group**: `<div class="chip"><input type="radio" name="style" id="style-<id>" value="<id>"><label for="style-<id>"><span class="chip__swatch chip__swatch--<id>" aria-hidden="true"></span><span class="chip__name">Label</span></label></div>`. Rendered by app.js from the catalog.
- Mode: generic `<fieldset class="segmented" id="style-mode" hidden>` filled from the catalog (replaces `#ink-mode`).
- Slider labels: elements `#detail-label` and `#contrast-label` get the style's slider names; `aria-valuetext` uses them ("Grain 60 of 100").
- `.chip__swatch--<id>`: a small CSS-only preview (gradient/pattern) per style. No images.
- Gallery/detail text uses the label + noun: "VHS photo", "Pencil sketch".
- Catalog lives in `src/style-catalog.js` (ES module, owned by web-platform-engineer), exporting `GROUPS`, `STYLES` (array of `{id, group, label, noun, sliders:[l1,l2], modes?, hint}`), and `getStyle(id)`.

## 5. db.js (indexeddb-expert)
- Accept any style id string; stop deriving titles from the hard-coded 3-style map. `saveSketch` takes an optional `title` from the caller; fallback `"Untitled"`. Existing saved sketches keep working (no schema change, DB version stays 1).

## 6. Copy (Wren)
Hints shown under each chip / as `title`: one short line per style (e.g. Digicam "2003 point-and-shoot"). Wren finalises them in `docs/design/flows.md`; web-platform-engineer starts with the hints in §1 "Look" shortened to ≤ 4 words and swaps in Wren's copy when the orchestrator routes it.

## 7. Hand-offs
Save to `docs/handoffs/F-<agent>.md` with the standard HANDOFF block. Do not commit or push.
