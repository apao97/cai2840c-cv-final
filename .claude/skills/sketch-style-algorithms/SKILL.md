---
name: sketch-style-algorithms
description: The pencil, ink and charcoal sketch recipes in OpenCV.js and how the Detail and Contrast sliders map to their parameters. Use when implementing, tuning, reviewing or designing around the three sketch styles.
---

# Sketch-style algorithms (S5)

Owner: opencv-js-expert · Also used by: Sable, Wren, qa-test-engineer
Input: RGBA `CV_8UC4` from `cv.matFromImageData`. Output: 8-bit gray → converted to RGBA `ImageData`.
These are standard non-photorealistic recipes; tune constants with the sliders.

## Slider contract (shared with UX/UI)
| Slider | Range | Default | Meaning to the user |
|---|---|---|---|
| Detail | 0–100 | 50 | Higher = finer, more lines |
| Contrast | 0–100 | 50 | Higher = darker lines, whiter paper |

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
- Store `{style, params}` with each saved sketch so it can be re-rendered.

## Visual checks for QA
Portrait, landscape, low-light, high-contrast and flat-colour test photos for each style at Detail 0/50/100 × Contrast 0/50/100.
