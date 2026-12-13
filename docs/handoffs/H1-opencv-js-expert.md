## HANDOFF — opencv-js-expert — H1 Looks: Draft pack, living grain, X-ray views, Scene pipeline
Status: done. Checked with a behavioural fake cv only; not yet run against real OpenCV.js 4.13.0. Linework in particular can only be judged with real OpenCV (see below).
Files changed: `src/styles.js`, `src/fx/views.js` (new), `src/fx/scene.js` (new)

What I did:
- **Draft pack (§1a)** in `src/styles.js`: `blueprint`, `linework`, `crosshatch`, `stipple`, with mapping entries and a recipe/slider comment block each. They are registered with `Object.assign(root.STYLES, { blueprint, linework, crosshatch, stipple })`. The `root.STYLES = { pencil, ink, charcoal };` line is unchanged. Every slider moves one way, in the "more" direction:
  - **Blueprint**: white linework (adaptiveThreshold MEAN_C/BINARY_INV at 55 %, max'd with Canny) on Prussian blue (18,56,104), with seeded low-frequency paper mottling and fine grain.
    - Detail: block 31→7, C 14→4, Canny t1 140→30.
    - Grid: 0 = no grid; otherwise spacing 80→12 px per 800 px, every 5th line major.
  - **Linework**: bilateralFilter (gray, d 5) → Canny → dilate 2×2. Then (a) `findContours` RETR_LIST: contours ≥ minLen points are drawn thin. (b) The edges are closed (dilate + erode, ~7 px per 800 px) → `findContours` RETR_EXTERNAL: outer silhouettes are drawn thick. Black on white, `drawContours` LINE_AA.
    - Detail: Canny t1 120→25, minLen 140→14 points per 800 px.
    - Weight: outer 1.2→5 px per 800 px; inner = 40 % of outer.
  - **Crosshatch**: darkness, contrast-stretched, in 4 cumulative bands (0.26/0.45/0.62/0.80), each adding a direction (0°, 45°, 90°, 135°). Each line gets a seeded offset (±25 % of spacing); lines are anti-aliased, plus Canny(40,120) outlines.
    - Density: spacing 14→5 px per 800 px.
    - Contrast: stretch 0.7→1.9.
  - **Stipple**: a jittered grid with exactly 4 seeded numbers per cell. A dot is placed with probability = darkness (sigmoid contrast); dot radius 0.30–0.60 of the cell, growing with darkness; anti-aliased black dots on paper.
    - Dots: cell 10→3.2 px per 800 px.
    - Contrast: sigmoid gain 1→10.
- **Living grain (§1b)**: `params.phase` (integer; absent or junk = 0).
  - Seed = base XOR mix(phase); phase 0 leaves the base seed untouched.
  - The phase reseeds digicam, sepia (scratches and dust flicker), vhs, noir, glitch, webcam and stipple.
  - The VHS tracking band rolls ~0.5 % of the height per frame.
  - Scan lines (glitch, vhs) drift 0.25 row per frame, with sub-pixel coverage.
  - The halftone screen drifts 0.37 / 0.23 px per frame along its two axes.
- **`src/fx/views.js` (§1d)**: `self.FX.views.apply(cv, imageData, view)`.
  - `edges`: Gaussian 3×3 → Canny(50,150) → cyan (0,255,255) on black.
  - `luma` ("Brightness"): `cv.applyColorMap(gray, COLORMAP_TURBO, or JET)` → `COLOR_BGR2RGBA` when the build has it. Otherwise, or if it throws, a built-in dark-blue→red LUT ramp.
  - `final` or unknown: a copy of the input.
  - Also exports `VIEWS` and `hasColorMap(cv)`.
- **`src/fx/scene.js`**: `self.renderScene(cv, imageData, scene, ctx) → { imageData, extras? }` (also `self.FX.scene.render`).
  - Order: segment → stacks → composite → trails → overlays → view.
  - H1 runs the layer stack through `applyStack`, then the view. When `scene.grain.living`, each layer gets `params.phase = ctx.frameIndex`; otherwise phase is 0. The caller's scene is never changed.
  - **H2 hooks are no-ops**, clearly marked. Each H2 module registers `sceneStage` on `FX.segment` / `FX.temporal` / `FX.face`, and scene.js looks it up at call time. The signatures are fixed in the file's header comment.
  - Stage data goes under `ctx.state.<stage>`.
  - `extras` is returned only when a stage set something. The input object is never returned.

How I checked it:
- `node --check` passes on all three files.
- **Phase 0 is byte-identical (proof).** Before any H1 edit I hashed 2,163 outputs: 15 styles × 3 sizes (160×120, 97×131, 480×360) × Detail {0,37,50,100} × Contrast {0,50,73,100} × mode {none, clean, fill}, plus a 3-layer stack with Polaroid. After the H1 changes, all 2,163 match with phase **absent**, **0** and **"junk"**: **0 differ**. Also, `renderScene` with living off (any frameIndex) or living on at frame 0 is identical to `applyStack`.
- Every listed style changes output at phase 3 and is deterministic for a given phase. Living on at frame 5 equals `applyStack` with phase 5, and frames 5 and 6 differ.
- Draft pack, Detail/Contrast {0,1,50,99,100} plus junk params: correct size, 0 live objects, also when Canny or resize throws, and deterministic.
- Views: `edges` is pure cyan on black. `luma` works on both paths: the applyColorMap path, and the fallback when it throws. Neither leaks. `final` and an unknown view give the stack output.
- With the H2 hooks absent, split/trails/overlays turned on are no-ops. A registered test hook is dispatched and can set `extras` and `ctx.state`.
- I checked a 480-px contact sheet of Blueprint, Crosshatch and Stipple by eye and raised the Crosshatch band thresholds after that review. The fake's `adaptiveThreshold` is global, so Blueprint's big fills there are an artefact of the fake.
- Live timing, median at 480×360, measured in Node with the JS fake (not a browser): all 19 styles 3–29 ms.
  - Draft pack: blueprint 20.7, crosshatch 14.1, stipple 16.0, linework 9.7 (fake contours, not meaningful).
  - `views` edges 8.2 ms, luma 4.3 ms.
  - Scene with vhs + halftone + living + luma: 41 ms.
  - 2048 px: Draft pack 237–393 ms each.
- **Not met / unmeasured:** no style is known to miss the ~60 ms target. **Linework is unmeasured**, because `bilateralFilter`, `findContours` and one `drawContours` call per kept contour only run in real OpenCV. It is the main risk on busy frames; check it first in the browser.
- `cd tests && npm run -s test:unit`: **121 pass, 6 fail**. None is caused by a bug in this work:
  - #60 and #71 expect exactly 15 styles; the contract adds 4.
  - #61 and #62 loop over every style using the QA mock, which lacks `bilateralFilter`/`findContours`/`MatVector`/`drawContours`/`erode`.
  - #72 compares with `src/style-catalog.js`, which does not have the `draft` group yet.
  - #13 is the `netlify.toml` build-command regex (not my file).
  - The `track()` static check still passes.

### New cv.* per style/view (for the QA mock)
| Where | Functions | Constants |
|---|---|---|
| blueprint | `cvtColor(RGBA2GRAY)`, `medianBlur(5)`, `adaptiveThreshold(src1ch, dst, 255, ADAPTIVE_THRESH_MEAN_C, THRESH_BINARY_INV, odd≥3, C)`, `Canny`, `matFromArray(h,w,CV_8UC1)` ×2, `GaussianBlur`, `resize(…, INTER_LINEAR)` on CV_8UC1 (upscale) | `ADAPTIVE_THRESH_MEAN_C`, `THRESH_BINARY_INV` (fallback 1), `CV_8UC1`, `INTER_LINEAR`, `BORDER_DEFAULT` |
| linework | `cvtColor`, `bilateralFilter(gray1ch, dst, 5, 60, 5, BORDER_DEFAULT)`, `Canny`, `Mat.ones(2,2,CV_8U)`, `Mat.ones(k,k,CV_8U)`, `dilate` ×2, `erode`, `Mat.zeros(h,w,CV_8UC1)`, `bitwise_not`, `new cv.MatVector()` ×2, `findContours(img1ch, vec, hier, mode, CHAIN_APPROX_NONE)`, `vec.size()`, `vec.get(i)` → `.rows` then `.delete()`, `drawContours(canvas, vec, i, [0,0,0,0], intThickness, LINE_AA)` (6-argument form) | `RETR_LIST` (1), `RETR_EXTERNAL` (0), `CHAIN_APPROX_NONE` (1), `LINE_AA` (16) — fallbacks in brackets |
| crosshatch | `cvtColor`, `GaussianBlur`, `Canny(40,120)` | — |
| stipple | `cvtColor`, `GaussianBlur`, `resize` (INTER_AREA down, INTER_LINEAR up) on CV_8UC1 when sigma > 3 px | `INTER_AREA`, `INTER_LINEAR` |
| views `edges` | `matFromImageData`, `cvtColor`, `new cv.Size(3,3)`, `GaussianBlur`, `Canny(50,150)` | `COLOR_RGBA2GRAY`, `BORDER_DEFAULT` |
| views `luma` | `cvtColor`; optional `applyColorMap(gray, bgr, map)` + `cvtColor(COLOR_BGR2RGBA)` | `COLORMAP_TURBO` or `COLORMAP_JET`, `COLOR_BGR2RGBA` (used only if all present) |
| living grain | no new cv functions | — |

- The mock's `MatVector.get(i)` must return a deletable Mat with `rows`, and `MatVector`/`hier` must be deletable.
- **Unverified against 4.13.0:** `bilateralFilter`, `findContours`, `drawContours` (and its 6-argument form), `MatVector`, `erode` and `applyColorMap` are taken from the documented OpenCV.js API, not run here. `applyColorMap` is guarded. Please add them to `e2e/opencv-api.spec.mjs`.

Decisions made:
- **Polaroid paper grain is not animated** (§1b says "where applicable"). The frame is paper, and shimmering paper looks like a bug. Blueprint mottling and crosshatch jitter also stay fixed (not on the contract list).
- The phase is folded into the seed with a hash (not a plain XOR), so consecutive frames get unrelated noise. Phase 0 skips the fold, which guarantees identity.
- The VHS band position at phase > 0 is derived from the base seed plus a slow roll, so the band moves smoothly instead of jumping each frame.
- In H1, Person & background turned on renders the whole frame with the background stack (`scene.layers`), so nothing breaks before H2.
- In Linework, "outer" means the outer silhouettes of the closed edge map (RETR_EXTERNAL). RETR_CCOMP parent/child on a 1-px edge map would make every line both outer and inner.

Needs from:
- qa-test-engineer:
  - Update #60/#71 to the 19 ids.
  - Extend `tests/helpers/mock-cv.mjs` with `bilateralFilter`, `MatVector` (size/get/delete), `findContours`, `drawContours`, `erode`, `adaptiveThreshold` with THRESH_BINARY_INV, 1-channel `resize`, and `RETR_*`/`CHAIN_APPROX_NONE`, so #61/#62 cover the Draft pack.
  - Add tests: phase absent = 0 = byte-identical for all styles; phase > 0 changes the 8 listed styles; `renderScene` living off equals `applyStack`; views cyan-on-black and luma fallback; no leaks.
  - In the browser: Linework timing on 480-px frames; confirm `applyColorMap` exists or the fallback is used.
- web-platform-engineer: add the `draft` group (after `retro`, noun "drawing") with blueprint/linework/crosshatch/stipple and their slider labels (Detail·Grid, Detail·Weight, Density·Contrast, Dots·Contrast). This fixes #72.
- netlify-static-deploy-expert (or orchestrator): #13 (the `netlify.toml` build-command regex) fails; not my file.
- webassembly-expert: nothing new. `renderScene` matches the worker's call. `extras` is omitted when empty.

Open questions for orchestrator:
- Should Polaroid paper grain animate with living grain? Currently no (see Decisions).
- If the browser shows Linework over budget on busy frames, which do you prefer: (a) skip the thin RETR_LIST pass in Live, or (b) draw all kept contours in one `drawContours(-1)` call via a filtered MatVector?

---

## HANDOFF — opencv-js-expert — CP3 follow-up: extras.final for X-ray views
Status: done
Files changed: `src/fx/scene.js`

What I did:
- When an X-ray view (`edges` or `luma`) is applied, `renderScene` now also returns `extras.final`: the final (pre-view) ImageData. Live recordings and the shutter can use it, so they never contain the view.
  - It is a separate ImageData with its own buffer (never the input object), so the worker can transfer it next to `imageData`.
  - With view `final`, missing or unknown, nothing extra is returned (`extras` stays absent unless another stage sets it).
- Recorded the orchestrator's decisions:
  - Polaroid paper grain stays still (no change needed).
  - If Linework is over budget in Live, all kept contours will be batched into one `drawContours` call, with the thin contours kept. **Not applied yet**, because Linework hasn't been measured in a browser. This is a small change in `linework()` once QA reports the timing. It would add `MatVector.push_back` (unverified in 4.13.0) to the QA mock list.

How I checked it:
- `node --check src/fx/scene.js` passes.
- Harness (`/tmp/fharness/scene.mjs`, outside the repo). All checks pass, and every earlier scene/view check still passes:
  - For `edges` and `luma`, `extras.final` is byte-identical to `applyStack` of the layers, uses a buffer separate from `imageData`, and `imageData` shows the view.
  - No `extras` for views `final`, missing or `bogus`.
  - With empty layers, `extras.final` is a copy of the input, not the input object.
- `cd tests && npm run -s test:unit`: **120 pass, 7 fail.** These are the 6 known failures (#13, #60, #61, #62, #71, #72) plus **#118** ("all 15 styles render through the real worker"). #118 has the same cause as #61/#62: it renders every registered style, now including Linework, through the QA mock, which lacks `cv.bilateralFilter`. It is not caused by this change.

Needs from:
- qa-test-engineer: the mock extension listed above (`bilateralFilter`, `MatVector`, `findContours`, `drawContours`, `erode`, …) also fixes #118. Add a check for `extras.final` (present and pre-view for `edges`/`luma`; absent otherwise).
- webassembly-expert: transfer `extras.final.data.buffer` with the result (the orchestrator says this is already done).

Open questions for orchestrator: none
