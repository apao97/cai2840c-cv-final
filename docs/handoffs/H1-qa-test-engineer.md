## HANDOFF — qa-test-engineer — CP3 / Wave H1 "Looks": tests, Sable's checks, recheck of G-02 / O-G1 / G-03
Status: done. Everything is verified against the OpenCV stub and Chrome's fake camera and microphone. Not verified: real OpenCV.js 4.13.0, Linework live timing, Safari/Firefox, real devices and iOS.

Files changed:
- **New:** `tests/unit/looks.test.mjs`, `tests/unit/scene.test.mjs`, `tests/unit/sessions-models.test.mjs`, `tests/e2e/wave-h1.spec.mjs`.
- **Unit:** `tests/unit/db.test.mjs`, `tests/unit/contracts.test.mjs` (#13), `tests/unit/styles.test.mjs`, `tests/unit/stack.test.mjs`, `tests/unit/worker.test.mjs`.
- **Helpers:** `tests/helpers/mock-cv.mjs`, `tests/fixtures/opencv-stub.js`, `tests/e2e/util.mjs`, `tests/serve.mjs` (`.txt` MIME).
- **E2E:** `tests/e2e/a11y-keyboard.spec.mjs`, `tests/e2e/wave-f.spec.mjs`, `tests/e2e/live-filters.spec.mjs`, `tests/e2e/opencv-api.spec.mjs`.
- **Screenshots:** `tests/screenshots/wave-h1/*.png`.
- **Docs:** `docs/test-report.md` (summary + Wave H1 section), this file.
- No app files were edited, and nothing was committed.

What I did:
1. **Deliberately changed tests updated:**
   - contracts #13: the new build command.
   - 19 styles in 4 groups.
   - Hold to Compare → the Compare toggle + handle (a11y-keyboard; wave-f Polaroid uses End = "All original" and checks the original is centred).
   - Last style is Stipple ("Dots 60 of 100").
   - `styleParams.background.<id>` (H-D4).
   - Screenshots focus after showing Retro.
   - Exact G-03 pill names.
   - `trackRenders` now wraps `renderScene` (`{imageData, extras}`); the `settle()` key includes X-ray and grain.
   - `mock-cv` and `opencv-stub` gained every call on opencv-js-expert's list. `applyColorMap` is mock-only (opt-in), so the browser takes the LUT fallback.
2. **New unit tests (43):**
   - Draft: leaks, leak-on-throw, determinism, mappings, and 8 slider-direction checks on pixels.
   - Living grain: phase absent / 0 / junk → byte-identical for all 19 styles; phase > 0 changes the 8 listed styles and is deterministic per phase; the other 11 ignore it.
   - Views: edges cyan on black; luma via `applyColorMap`, LUT, and LUT after a throw.
   - `renderScene`: plain = `applyStack`; living phase = `frameIndex`; **`extras.final` is the pre-view image for edges and luma (separate buffer) and absent for final**; H2 hooks.
   - Sessions: LRU of 4 with dispose; `resetSession`; a temporary state without an id; restart clears sessions.
   - Models: progress, cache, FS, aliases, network/engine reasons, truncated cache entry, cancel and re-load.
   - `scene.js`: migrate, normalise, per-side `styleParams`, `buildScene`/`readScene`, `validateRecipe` codes, `serializeRecipe`.
   - db: scene/palette/`sceneOf`/recipes.
3. **New e2e tests (20), in `wave-h1`:**
   - Draft group and the "drawing" noun.
   - The Living grain switch and notes; Live `frameIndex`/`sessionId`.
   - X-ray badge and ✕, never in the saved image, the scene, settings, the recording or the thumb; the result canvas is the final picture; "(not recorded)".
   - Compare in the Studio, Live and the detail sheet with the keyboard (arrows ±2, Page ±10, Home/End, Esc).
   - The phone Lab sheet (names, focus, Esc/Done, never open together with Adjust).
   - Scene saved without view; Edit Again restores it.
   - axe with the Lab open.
   - G-02 at 320×568, 375×667 and 390×844; O-G1 at 844×390.
   - G-03 exact name.
   - **Sable's three checks:**
     - the Studio at 375×667 with "Lab · 1" (screenshot)
     - detail Compare on a portrait photo: line vs seam
     - pill size unchanged by the hidden name span
   - `opencv-api.spec` now covers the H1 cv calls, ready for the real build.

How I checked it:
- `cd tests && npm run test:unit` → **170 / 170 pass** (was 127).
- `PW_CHANNEL=chrome PW_PORT=8091 OPENCV_STUB=1 npx playwright test --project=chromium --config playwright.config.mjs` → **82 / 82 pass**, including 2 expected failures (`test.fail`) pinned to H1-01 and H1-02.
  - Run history: run 1 82/82. Run 2: 81 pass + 1 flaky (the Live Compare focus race; fixed in the test, then 10/10 repeats). **Final run 82/82.**
- axe with the Lab open, X-ray and grain on, Compare open, and the Live Lab (1280×800 and 390×844, light and dark): **0 violations**.
- **Rechecks:**
  - **G-01 fixed:** its `test.fail` was removed earlier; the test passes.
  - **G-02 fixed:** Exit Live is tappable and the sheet stays inside the viewport at all three sizes.
  - **O-G1 fixed:** all three sliders are visible without scrolling at 844×390.
  - **G-03 fixed:** the name is exact, and pill size is unchanged by the hidden span.
- The hang I hit in the new unit file was in my test harness, not the app. The dev `__hang` style's `for(;;)` blocks the Node thread that a `vm` worker shares. I replaced it with an `engine.restart()` test; the watchdog path stays covered by the fake-Worker unit test and the Chrome watchdog spec.

Decisions made:
- Open bugs are pinned with `test.fail` plus soft asserts, in tests separate from the passing coverage, so the suite stays green and shows "unexpectedly passed" when they're fixed.
- No pixel assertions on Sable's new Live/Lab classes; screenshots only.
- A negative `phase` and the Polaroid-in-`GRAIN_STYLES` mismatch are logged as observations, not bugs (see the report).
- A flaky Live Compare test was traced to a focus race and fixed in the test (it now waits for the review sheet's `close` handler). The app side is observation O-H6: the late handler re-focuses the shutter 300 ms+ after closing under load. web-platform-engineer could skip that refocus when focus has already moved.

Bugs:
- **BUG H1-01 (low–medium) — web-platform-engineer.** A chip swap, `setLayerStyle()` (`src/app.js` ~758), doesn't call `syncStageState()`. It still toggles `.stage--photo` with the Wave G rule `noun !== 'sketch'`.
  - Draft drawings get the photo stage.
  - The canvas name drops ", X-ray …".
  - The Living-grain note goes stale.
  - Fix: replace the two lines with `syncStageState()`.
- **BUG H1-02 (low–medium) — web-platform-engineer** (Sable for visuals). Compare in the detail sheet spans the whole `#detail-media` box, not the letterboxed image.
  - On a 300×600 photo, 20 % puts the line 63 px left of the image: all result is shown, while the valuetext says "20 percent original". 80 % puts it right of the image.
  - Only about 38–62 % of the handle's travel changes the picture.
  - Line and seam agree, so nothing is drawn wrong; the range and the spoken value are misleading.

Needs from:
- web-platform-engineer — fix H1-01 and H1-02 (and optionally O-H6), then remove `test.fail` from `wave-h1` › "chip swap refreshes the stage…" and "detail Compare on a portrait photo…".
- ui-designer-apple-liquid-glass (Sable) — observation O-H3: the Live Compare toggle icon touches its label at 844×390 (`tests/screenshots/wave-h1/og1-844x390.png`).
- orchestrator — decide O-H1: `GRAIN_STYLES` in `src/scene.js` lists Polaroid, but Polaroid doesn't animate, so a Polaroid-only stack shows no "None of your filters use grain" note.
- Someone with normal internet and real devices — run the build with real OpenCV.js 4.13.0 (no `OPENCV_STUB`) and `e2e/opencv-api.spec.mjs`. That confirms:
  - `bilateralFilter`, `findContours`, `drawContours` (6-argument form), `MatVector`, `erode`, `THRESH_BINARY_INV`, and whether `applyColorMap` exists
  - Linework live timing at 480 px
  - the model downloads, Cache Storage and FS on a real build
  - Safari `captureStream()` from the off-screen result canvas, plus mp4 recording

Open questions for orchestrator:
- O-H1 (above). No commands were denied.
