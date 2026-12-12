---
name: sketch-style-algorithms
description: The 15 image styles in OpenCV.js — pencil, ink and charcoal sketch recipes plus the 12 Y2K/Retro photo filters — how the two sliders map to each style's parameters, and layer stacks with per-layer strength (self.applyStack). Use when implementing, tuning, reviewing or designing around any style or filter stack.
---

# Sketch-style algorithms (S5)

Owner: opencv-js-expert · Also used by: Sable, Wren, qa-test-engineer
Input: RGBA `CV_8UC4` from `cv.matFromImageData`. Output: RGBA `ImageData` (sketch styles are gray converted to RGBA; Y2K/Retro styles may be colour).
These are standard non-photorealistic recipes; tune constants with the sliders.

## Style catalog (15 styles, 3 groups)
The source of truth is **`docs/handoffs/F-contract.md` §1** (ids, labels, slider labels, modes, nouns, looks) and `src/style-catalog.js` (web-platform-engineer). Do not copy the table here; read the contract.
- **Sketch:** `pencil`, `ink`, `charcoal` (recipes below, unchanged).
- **Y2K:** `digicam`, `flash`, `webcam`, `glow`, `glitch`, `crossprocess`.
- **Retro:** `polaroid`, `sepia`, `vhs`, `pixel`, `halftone`, `noir`.
- Each recipe and its slider mapping is documented in a comment block in `src/styles.js` and in `self.STYLE_MAPPING.<id>(params)`. Per-style `cv.*` usage is listed in `docs/handoffs/F-opencv-js-expert.md`.
- Special cases: Digicam takes `params.stampText` when `mode === 'stamp'` (F-contract §3; skip the stamp, never throw, if `cv.putText` is missing). **Polaroid is the only style whose output is larger than its input** (white border, thicker bottom), so callers size the canvas from the returned ImageData.
- Rules for every style: runs in the worker, no DOM, every cv object through `track()` and deleted in `finally`, **deterministic** (seeded PRNG, no `Math.random`/`cv.randn`), ≤ ~1.5 s at 2048 px.

## Slider contract (shared with UX/UI)
`params` keeps the shape `{detail, contrast, mode?}` for every style. The **values** are shared; the **labels** are per style (F-contract §1: e.g. Digicam "Grain"/"Glow", VHS "Noise"/"Bleed"). Rule for all styles: **higher = more of the slider's label.**

| Param | Range | Default | Sketch-style label and meaning |
|---|---|---|---|
| `detail` (slider 1) | 0–100 | 50 | Detail: higher = finer, more lines |
| `contrast` (slider 2) | 0–100 | 50 | Contrast: higher = darker lines, whiter paper |

## Layer stacks (`self.applyStack`)
Contract: **`docs/handoffs/G-contract.md` §1, §2, §4**. Summary only:
- `self.applyStack(cv, imageData, layers) → ImageData`; a layer is `{style, params, strength}` (0–100, default 100); 1–3 layers applied bottom (index 0) to top.
- Blend per layer: `addWeighted(filtered, s, input, 1 − s, 0)` with `s = strength/100`; strength 0 is skipped with no work. A stack of 1 at 100 % equals the plain style.
- Polaroid may only be the top layer (moved there if needed); its strength blends the photo area only, the frame is always full strength.
- Unknown style → `Error('Unknown style "<id>"')`.
- Live path: inputs ≤ 480 px long edge should run each style in ≤ ~60 ms. Measured timings and caveats: `docs/handoffs/G-opencv-js-expert.md`.

## Pencil (colour dodge)
1. `gray = cvtColor(src, RGBA2GRAY)`
2. `inv = bitwise_not(gray)`
3. `blur = GaussianBlur(inv, Size(k,k), 0)` with **k = odd(map(Detail, 100→5, 0→51))** (more detail → smaller blur)
4. `invBlur = bitwise_not(blur)`
5. `out = divide(gray, invBlur, scale 256)`
6. Contrast: `out.convertTo(out, -1, alpha, (1-alpha)*128)`, alpha = map(Contrast, 0→1.0, 100→2.5)

## Ink outline
1. `gray` → `medianBlur(gray, 5)` (or `bilateralFilter` on RGB for cleaner lines; slower)
2. **Lines mode:** `edges = Canny(g, t1, 2.5·t1)`, t1 = map(Detail, 100→20, 0→150); optional `dilate` 2×2; `out = bitwise_not(edges)`
3. **Fill mode:** `out = adaptiveThreshold(g, 255, ADAPTIVE_THRESH_MEAN_C, THRESH_BINARY, blockSize, C)`, blockSize = odd(map(Detail, 100→5, 0→31)), C = map(Contrast, 0→2, 100→12)

## Charcoal
1. `g = GaussianBlur(gray, Size(3,3))`
2. `edges = Canny(g, t1, 2·t1)` with low t1 (Detail), `dilate` 3×3 for thick strokes
3. `tone = gray.convertTo(-1, 0.6, 0)` (or `equalizeHist` for punchier contrast)
4. `out = addWeighted(tone, 1.0, edges, -β, 0)`, β = map(Contrast, 0→0.4, 100→1.0)
5. Optional paper grain: a cached noise Mat added at low weight

## Quality rules
- Preview at ≤ 800 px long edge while dragging; final render at ≤ 2048 px on Save.
- Same parameters must give the same image (deterministic: seed any noise).
- Store `{style, params}` with each saved sketch so it can be re-rendered, plus `layers` for stacks (G-contract §6).

## Visual checks for QA
Portrait, landscape, low-light, high-contrast and flat-colour test photos for each of the 15 styles at slider 1 0/50/100 × slider 2 0/50/100, plus Polaroid output size and a few 2–3 layer stacks at 0/50/100 % strength.
