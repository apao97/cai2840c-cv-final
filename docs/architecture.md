# LensLab Studio — architecture and file structure

**Status:** proposal by the orchestrator, 2026-12-12. Sections 1–2 of the spec (studio, filter stacks, Live photo/video, gallery) are built (Waves A–G). This document records the architecture that exists and extends it for section 3 (creative CV features, **Wave H**). The binding details for Wave H are in [`handoffs/H-contract.md`](handoffs/H-contract.md).

## 1. Principles (unchanged)
1. **100 % client-side, static on Netlify.** No servers, functions, API keys or uploads. Everything, including ML models, is served from the site's own origin.
2. **OpenCV.js 4.13.0 does the computer vision**, in **one classic Web Worker**. The page never runs OpenCV and never freezes.
3. **Canvas 2D for display and compositing; no WebGL.** All pixel work happens in OpenCV's WebAssembly, where it is easy to test and keeps one code path for photos, Live frames and recorded video. WebGL would duplicate every effect in shaders for little gain at ≤ 720 px live frames. (Revisit only if live frame budgets can't be met.)
4. **Small ONNX models via `cv.dnn` instead of a second ML library.** OpenCV.js 4.13.0 includes `dnn` (`readNetFromONNX`, `blobFromImage`), `FaceDetectorYN` (YuNet), optical flow (`calcOpticalFlowFarneback`, `calcOpticalFlowPyrLK`), `createBackgroundSubtractorMOG2` and `kmeans` (checked in `platforms/js/opencv_js.config.py` at tag 4.13.0). So segmentation and face landmarks need no TensorFlow.js or MediaPipe.
5. **One data model everywhere: the Scene.** A photo edit, a Live session, a saved gallery item and a shared recipe all describe the same `Scene` object, so "Edit again", recipes and Python export are the same JSON.
6. **Features are modules with a toggle,** off by default, each with its own worker module, UI module and tests. Heavy features load their model only when first switched on.
7. **Deterministic by default.** Same input + same Scene (+ same frame index for animated effects) = same pixels. This is what makes the tests meaningful.
8. **IndexedDB `sketch-studio` v1 stays readable.** New fields are additive; no migration unless a store or index changes.

## 2. Runtime layers

```
┌───────────────────────────── Main thread (ES modules) ─────────────────────────────┐
│ index.html                                                                          │
│ src/app.js ── state, routing between Start / Studio / Live / Gallery / Repair       │
│   ├─ src/style-catalog.js   groups → styles → slider labels, hints, packs           │
│   ├─ src/scene.js (H)       Scene model: validate, defaults, migrate, recipe I/O    │
│   ├─ src/image-input.js     decode, downscale, ImageData                            │
│   ├─ src/camera.js          getUserMedia, flip, stop on hidden tab                  │
│   ├─ src/recorder.js        captureStream + MediaRecorder, review                   │
│   ├─ src/ui/lab-panel.js (H)      Effects drawer: trails, split, overlays, grain…   │
│   ├─ src/ui/wipe.js (H)           draggable split-wipe curtain + X-ray switch       │
│   ├─ src/ui/palette.js (H)        swatches, hex copy, match-mood presets            │
│   ├─ src/ui/recipes.js (H)        export/import JSON, share link (#r=…)             │
│   ├─ src/video-fx.js (H)          boomerang / speed re-encode on review             │
│   ├─ src/engine.js          SketchEngine: worker lifecycle, watchdog, live loop API │
│   ├─ src/db.js              IndexedDB gallery, settings, history, quota             │
│   └─ src/zip.js             export                                                  │
└──────────────────────────────────────┬──────────────────────────────────────────────┘
                         postMessage (transferred ImageData)
┌──────────────────────────── src/sketch.worker.js (classic) ────────────────────────┐
│ importScripts: /vendor/opencv-4.13.0/opencv.js, /src/styles.js, /src/fx/*.js (H)   │
│   styles.js            15 (+4 Draft) style functions, self.applyStack               │
│   fx/scene.js (H)      self.renderScene: pipeline order, per-session state          │
│   fx/temporal.js (H)   motion trails (frame diff / optical flow, decaying buffer)  │
│   fx/segment.js (H)    PP-HumanSeg person mask, smoothing, region compositing      │
│   fx/face.js (H)       YuNet landmarks, smoothing, overlay drawing                 │
│   fx/palette.js (H)    k-means dominant colours                                    │
│   fx/views.js (H)      X-ray structure views (edges, luma)                         │
│   fx/models.js (H)     lazy model fetch → Cache Storage → cv.FS_createDataFile     │
└─────────────────────────────────────────────────────────────────────────────────────┘
Static assets (Netlify): /vendor/opencv-4.13.0/opencv.js and /vendor/models/*.onnx, both fetched at build time by scripts/fetch-*.sh, immutable cache.
```

## 3. The Scene (one model for edits, Live, gallery, recipes, Python)

```jsonc
{
  "app": "lenslab", "v": 1,
  "layers": [ { "style": "vhs", "params": { "detail": 60, "contrast": 40 }, "strength": 80 } ],   // 1–3, bottom → top (existing)
  "split":    { "on": false, "subject": [ /* 1–3 layers for the person */ ], "feather": 50 },     // layers above = background
  "trails":   { "on": false, "kind": "neon", "decay": 60, "strength": 70 },                      // Live/video only
  "overlays": { "on": false, "kind": "starburst", "strength": 80 },                              // face-anchored
  "grain":    { "living": false },                                                                 // animate grain/halftone phase
  "view":     "final"                                                                              // "final" | "edges" | "luma" (X-ray, never saved)
}
```
- Missing blocks = off, so every existing saved item and stack is a valid Scene.
- Pipeline order in the worker: **segment → per-region layer stacks → composite → trails → overlays → view**. Grain phase comes from the frame index.
- The worker keeps **per-session state** (previous frame, trail buffer, smoothed mask, smoothed landmarks) keyed by a `sessionId`. The state resets on new photo, camera flip, Live exit or worker restart.

## 4. Repository layout

```
/                         publish dir (Netlify)
├── index.html  favicon.svg  _headers  netlify.toml  README.md  CLAUDE.md
├── src/
│   ├── app.js            UI state + screens (2.2k lines; new features go in src/ui/*, not here)
│   ├── style-catalog.js  scene.js(H)  engine.js  db.js  camera.js  recorder.js  image-input.js  zip.js  video-fx.js(H)
│   ├── ui/(H)            lab-panel.js  wipe.js  palette.js  recipes.js
│   ├── sketch.worker.js  styles.js
│   ├── fx/(H)            scene.js  temporal.js  segment.js  face.js  palette.js  views.js  models.js
│   └── styles.css
├── vendor/               (build output, git-ignored) opencv-4.13.0/opencv.js, models/*.onnx
├── scripts/              fetch-opencv.sh, fetch-models.sh(H)
├── python/(H)            lenslab_recipe.py — apply a recipe's supported styles with cv2; README
├── recipes/(H)           recipe.schema.json, example recipes
├── tests/                unit (node:test + mock cv), e2e (Playwright + OpenCV stub), fixtures, screenshots
├── docs/                 research 01–05, architecture.md, design/, handoffs/, test-report.md
└── .claude/              agents/ (10), skills/ (23)
```

## 5. Live performance budget (per frame, ~480 px)
| Stage | Budget | How |
|---|---|---|
| Base stack (1–3 layers) | ≤ 60 ms | existing; drop to 360 px when fps < 8 |
| Segmentation | ≤ 25 ms amortised | 192×192 input, run every 3rd frame, reuse + EMA-smooth the mask |
| Face landmarks | ≤ 15 ms amortised | YuNet at ≤ 320 px, every 2nd frame, EMA-smooth landmarks |
| Trails | ≤ 8 ms | frame difference on a ¼-size grey frame; Farneback only for the direction-coloured "neon" kind at ¼ size |
| Overlays / views | ≤ 5 ms | drawing only |
The engine already drops frames instead of queueing; the Lab panel shows "simplified for speed" when a feature had to skip work.

## 6. Checkpoints
| CP | Content | Gate |
|---|---|---|
| 1 | Push Waves F+G (spec §1–2) | unit + e2e green |
| 2 | This architecture, H-contract, Wren flows, Sable visuals | design sign-off |
| 3 · H1 Looks | Draft pack (Blueprint, Linework, Crosshatch, Stipple), living grain & halftone drift, split-wipe curtain, X-ray views | tests green → push |
| 4 · H2 Motion, faces, segmentation | build-time model fetch + lazy loader, motion trails, subject/background split, face-anchored overlays | tests green → push |
| 5 · H3 Colour & sharing | palette + match-mood presets, JSON recipes + share link, boomerang/speed, Python recipe bridge | tests green → push, final spec check |

## 7. What can only be verified on the live site
The research sandbox can't download OpenCV.js or run a real camera, so every checkpoint is tested against the OpenCV stub/mock plus headless Chrome with a fake camera. The `e2e/opencv-api.spec.mjs` suite (and its Wave H additions) must be run once against the real OpenCV.js and models, on the deployed site or a normal machine, before the final report.
