# Wave H contract — Creative CV features (owner: orchestrator)

Source: Allison's LensLab Studio spec, section 3. Architecture: [`../architecture.md`](../architecture.md). Everything here is additive. Waves F/G contracts still hold. Build it in three checkpoints: **H1 Looks**, **H2 Motion/Faces/Segmentation**, **H3 Colour/Sharing**. Don't commit; the orchestrator pushes after each checkpoint's tests pass.

## 0. Shared rules
- Every feature is **off by default** and has one toggle in the **Lab** panel (Studio and Live). Defaults never change existing output.
- The **Scene** (architecture §3) is the single data shape. `src/scene.js` (web-platform-engineer) owns validation, defaults and recipe (de)serialisation. The worker accepts a Scene.
- New worker message: `{type:'renderScene', id, scene, imageData, live?, sessionId, frameIndex}` → `{type:'result', id, imageData, extras?}`. `extras` may carry `{palette, faces, maskCoverage}`. Old `render`/`renderStack` keep working (each is a Scene with only `layers`). `engine.renderScene(scene, imageData, {live, sessionId, frameIndex, timeoutMs})`. `engine.resetSession(sessionId)` clears worker state.
- Worker scripts: `src/fx/*.js` are classic scripts loaded by `sketch.worker.js` after `styles.js`. Each one registers on `self.FX.<name>`. The same `track()`/`finally`, copy-out and determinism rules apply as in styles.js.
- Feature names on screen (Wren finalises the copy): **Ghost trails**, **Subject & background**, **Face sparkle**, **Living grain**, **Compare** (split-wipe), **X-ray**, **Palette**, **Recipes**, **Boomerang & speed**.

## 1. H1 — Looks (no models)
### 1a. Draft pack: a new style group `draft`, label "Draft". 4 styles, same `(cv, imageData, params)` contract, two sliders each, higher = more.
| id | Label | Slider 1 | Slider 2 | Look |
|---|---|---|---|---|
| `blueprint` | Blueprint | Detail | Grid | Cyanotype drafting: white linework (adaptive threshold + Canny) on Prussian blue with paper mottling; slider 2 = faint drafting grid density |
| `linework` | Linework | Detail | Weight | Architectural contour isolation: contours by `findContours` on a bilateral-smoothed edge map; outer contours thick, inner thin, black on white |
| `crosshatch` | Crosshatch | Density | Contrast | Tone banded into 4 levels, each level adds a hatching direction (0°, 45°, 90°, 135°) with seeded jitter |
| `stipple` | Stipple | Dots | Contrast | Seeded dot sampling with density ∝ darkness (blue-noise-ish via jittered grid), black dots on paper |
Catalog: group `draft` after `retro`; noun "drawing"; hints ≤ 4 words.

### 1b. Living grain (`scene.grain.living`)
When on, styles with grain, noise, halftone or scan-line patterns (digicam, sepia, vhs, noir, glitch, halftone, webcam, stipple, polaroid where applicable) take `params.phase = frameIndex` (integer). The seed becomes `base ⊕ phase`, and halftone/scan-line offsets drift by sub-pixel amounts per phase. With `living` off, or for still photos without a frame index, phase = 0 and output is identical to today. The saved photo from the shutter uses the phase of the captured frame.

### 1c. Compare (split-wipe) — main thread only, `src/ui/wipe.js`
A draggable vertical curtain over the preview: left = input (camera frame or photo), right = current Scene result. Both are drawn on one canvas from the last input + last result, with no extra render. Keyboard: the handle is a slider (arrow keys ±2 %, Home/End). It works in Studio and Live. It never affects saved output or recordings: record from the result canvas, not the composite display. It replaces "Hold to Compare" only if Wren decides so; otherwise both stay.

### 1d. X-ray (`scene.view`: `final` | `edges` | `luma`) — `src/fx/views.js`
After the pipeline, `edges` shows a Canny edge map of the final image in cyan on black; `luma` shows a false-colour luminance map (cv.applyColorMap if available, else a LUT ramp). It is a viewing aid only: never saved, never recorded, and the shutter saves `final`.

## 2. H2 — Motion, faces, segmentation
### 2a. Models — netlify-static-deploy-expert + webassembly-expert
- `scripts/fetch-models.sh` (called from the Netlify build command) downloads at build time into `vendor/models/`:
  - `face_detection_yunet_2023mar.onnx` (232,589 B, MIT): `https://media.githubusercontent.com/media/opencv/opencv_zoo/main/models/face_detection_yunet/face_detection_yunet_2023mar.onnx`
  - `human_segmentation_pphumanseg_2023mar.onnx` (6,163,938 B, Apache-2.0): `https://media.githubusercontent.com/media/opencv/opencv_zoo/main/models/human_segmentation_pphumanseg/human_segmentation_pphumanseg_2023mar.onnx`
  - Verify size and SHA-256 (record the hashes in the script), fail the build on mismatch, and include the licence texts in `vendor/LICENSES-models.txt` (moved out of `vendor/models/` so no two `_headers` rules set Content-Type on it; H-D12).
- `_headers`: `/vendor/models/*` immutable caching, `Content-Type: application/octet-stream`.
- `src/fx/models.js` (webassembly-expert): `self.FX.models.load(name) → Promise<path>`. It does `fetch('/vendor/models/…')`, caches in Cache Storage `lenslab-models-v1`, `cv.FS_createDataFile`, loads once per worker and reports progress via a `{type:'progress', model, loaded, total}` message. The engine re-emits it as an `engine` `progress` event. Load failure is non-fatal: the feature turns itself off with a message.

### 2b. Ghost trails (`scene.trails`) — `src/fx/temporal.js`, Live and recording only
- State per session: previous ¼-size grey frame and a float or 8-bit trail accumulator.
- `kind`: `ghost` (translucent copies of moving pixels), `neon` (motion coloured by direction from Farneback at ¼ size, hue = angle, glow), `sketch` (motion edges drawn as pencil strokes).
- Per frame: `trail = trail·decay + motion·(1 − decay)`, composited over the stack result with `strength`. `decay` 0–100 maps to roughly 0.70–0.97.
- In the Studio on a still photo, the toggle is disabled with a hint ("Works in Live").

### 2c. Subject & background (`scene.split`) — `src/fx/segment.js`
- Model: PP-HumanSeg (input 192×192 RGB, normalised as in opencv_zoo's demo; output 2-channel logits → person probability). Run on photos once; in Live every 3rd frame, with an EMA-smoothed mask (α ≈ 0.6) upsampled with feathering (`feather` 0–100 → blur radius).
- `scene.layers` = background stack; `scene.split.subject` = subject stack (1–3 layers, same rules: unique styles, Polaroid not allowed inside split, max 3 each). Composite: `out = mask·subject + (1 − mask)·background`.
- Polaroid as the top background layer frames the composite.
- `extras.maskCoverage` (0–1) lets the UI say "No person found" when it is under 2 %.

### 2d. Face sparkle (`scene.overlays`) — `src/fx/face.js`
- YuNet via `cv.FaceDetectorYN` (input ≤ 320 px; score threshold 0.7; up to 4 faces). Landmarks: right eye, left eye, nose tip, right and left mouth corners. Head tilt comes from the eye line, scale from the eye distance. EMA smoothing per face (match by nearest centre).
- `kind`: `starburst` (4-point Y2K sparkles at the eye corners and cheek), `pixel` (8-bit pixel badges and hearts above the head), `frame` (retro chrome frame accents around the face box), `spotlight` (a soft vignette centred on the face). All are original vector shapes drawn with cv drawing calls (`fillPoly`, `circle`, `line`, `ellipse`) or an OffscreenCanvas 2D in the worker. No bitmap assets, no emoji fonts.
- Overlays follow position, scale and tilt, are baked into saved photos and recordings, and are drawn after trails.
- `extras.faces` = count, for "No face found" hints.

## 3. H3 — Colour & sharing
### 3a. Palette — `src/fx/palette.js` + `src/ui/palette.js`
- `self.FX.palette.extract(cv, imageData, k=5)`: downscale to ≤ 64 px, convert RGBA → RGB float, `cv.kmeans` (k 5, 3 attempts, `KMEANS_PP_CENTERS`, seeded via a deterministic initial labels option if available; otherwise sort the output deterministically). Return `[{hex, rgb, share}]` sorted by share.
- It can run on the input, the result or a live frame (at most once per second in Live). The UI shows swatches with hex labels and a copy button.
- **Match mood**: map palette statistics (mean hue/warmth, saturation, brightness, contrast) to 1-click preset Scenes. At least 6 rules, e.g. warm + bright → Digicam + Glow; desaturated + dark → Noir; high-saturation blues → VHS + Glitch; pastel → Polaroid; muted earthy → Sepia; mostly white/high-key → Blueprint or Linework. Rules live in `src/ui/palette.js` as data.

### 3b. Recipes — `src/scene.js` + `src/ui/recipes.js`
- Recipe = a Scene minus `view`, plus `{"name": "...", "created": ISO}`. Schema: `recipes/recipe.schema.json` (JSON Schema 2020-12). Examples in `recipes/*.json`.
- Export: download `.lenslab.json` and **Copy share link** = `https://<site>/#r=<base64url(deflate(json))>`. Use CompressionStream where available, else plain base64url; cap the link at 2,000 chars. Import: file picker, paste JSON, or open a `#r=` link, which shows a confirm sheet before applying. Validate strictly and drop unknown fields; an unknown style id → error listing it.
- Saved recipes list in settings (`recipes`, max 50). Saved gallery items store their full `scene`.

### 3c. Boomerang & speed — `src/video-fx.js` (review sheet and video detail)
- Options: **Boomerang** (forward then reverse), **Speed** 0.5× / 1× / 2×. Re-encode on the device.
  - Boomerang: decode up to the first 6 s with `requestVideoFrameCallback` into ≤ 480 px ImageBitmaps (cap 120 frames), then draw forward + reverse onto a canvas recorded with MediaRecorder at the clip's frame rate.
  - Speed: draw frames at the adjusted rate. Audio is dropped for boomerang; for speed it is dropped with a note.
- The result opens in the review sheet as a new clip (Save / Download / Discard); the original is untouched.

### 3d. Python bridge — opencv-js-expert, `python/`
- `python/lenslab_recipe.py`: reads a recipe JSON (validated against the schema with the `jsonschema` package if present) and applies the supported styles with cv2. Required: pencil, ink, charcoal, sepia, noir, pixel, blueprint, linework; others are skipped with a warning. The output is close to the web, not bit-exact.
- `python/README.md`: usage `python lenslab_recipe.py recipe.lenslab.json in.jpg out.png`, `pip install opencv-python numpy` (optionally `jsonschema`). This is how the browser app "pairs with Python/OpenCV workflows".

## 4. Gallery / DB (indexeddb-expert)
- Records may store `scene` (full Scene minus `view`). `layers` is still written (bottom stack) for older code. Optional `palette` (array of hex) on save.
- No DB version change.

## 5. Owners per checkpoint
| CP | opencv-js-expert | webassembly-expert | indexeddb-expert | web-platform-engineer | Sable | Wren | netlify | QA |
|---|---|---|---|---|---|---|---|---|
| H1 | Draft pack, living grain in styles, fx/views.js, fx/scene.js pipeline skeleton | renderScene message, sessions, frameIndex | `scene` field | scene.js, catalog draft group, ui/lab-panel.js, ui/wipe.js, X-ray switch | Lab panel, wipe handle, Draft swatches | (done in CP2) | — | tests |
| H2 | fx/temporal.js, fx/segment.js, fx/face.js | fx/models.js, progress events | — | Lab toggles for trails/split/overlays, subject stack editor, progress UI | split editor, overlay chips | (CP2) | fetch-models.sh, _headers | tests |
| H3 | fx/palette.js, python/ bridge, recipe examples | — | palette field, recipes setting | ui/palette.js, ui/recipes.js, video-fx.js, share links | palette, recipes, boomerang UI | (CP2) | — | tests + final spec audit |

## 6. Orchestrator decisions on Wren's Wave H design (docs/handoffs/H-wren.md)
- H-D1: Wren's renames accepted: **Person & background** (the finder detects people only; matches the spec's foreground/background intent), **Colour palette**, trail kind **Pencil**, X-ray view **Brightness**.
- H-D2: **Compare replaces Hold to Compare** everywhere (split-wipe handle is a slider). QA removes Hold-to-Compare tests.
- H-D3: **Shutter photos include the current Ghost trail** (what you see is what you save, as for overlays). This supersedes Wren's decision 5 and the contract's "Live/recording only" for the shutter case; trails stay unavailable for uploaded photos.
- H-D4: Styles are unique **per side** in Person & background; `scene.js` keeps per-side `styleParams`.
- H-D5: "Looks that match" presets change filters only, never Lab switches.
- H-D6: Recipe-confirm dialog has no "Use and Save"; Not Now focused; the `#r=` fragment is cleared on load.
- H-D7: Model download: size shown before, cancel on switch-off, failure reverts the switch (webassembly-expert provides bytes progress, a reason code `network` | `engine`, and an AbortController-based cancel).
- H-D8: Wide Live: Lab is a section in the right-hand column (Sable's proposal); phones use the Lab button + half sheet.
- H-D9: `--switch-on` accepted for switches (contrast reasons), distinct from `--accent`.
- H-D10: Polaroid on the Person side shows the tag "Background only" (Wren to confirm wording in copy table).
- H-D11: Shutter + Ghost trail: the worker returns the frozen trail separately as `extras.trail` (RGBA, same size as the captured frame) for the shutter render only. The Studio keeps it in memory for that photo, so the trail can be switched off/on and its Strength adjusted (Kind and Trail length locked, "Set in Live"). It is **not** stored in IndexedDB: Edit Again on such an item shows `trails.cantRecreate` with the trail switch off and disabled. The saved image includes the trail as it was when saved.
- H-D12: Model licences are served at `/vendor/LICENSES-models.txt` (outside the `/vendor/models/*` octet-stream rule), so Netlify's default `.txt` type applies and no overlapping `Content-Type` rules exist. README and final report credit YuNet (MIT) and PP-HumanSeg (Apache-2.0) and link this file.
