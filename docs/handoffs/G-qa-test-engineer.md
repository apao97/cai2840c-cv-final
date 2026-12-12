## HANDOFF — qa-test-engineer — Wave G: tests for Live camera, filter stacks and video
Status: done. Everything is verified against the OpenCV stub and Chrome's fake camera and microphone. Not verified: real OpenCV.js, Firefox/Safari, real devices and iOS.

Files changed:
- New: `tests/unit/stack.test.mjs`, `tests/unit/engine-stack.test.mjs`, `tests/e2e/go-live.spec.mjs`, `tests/e2e/live-filters.spec.mjs`, `tests/e2e/live-video.spec.mjs`, `tests/e2e/live-a11y.spec.mjs`, `tests/e2e/live-helpers.mjs`
- Deleted: `tests/e2e/camera.spec.mjs` (the camera sheet was retired, G-D1)
- Edited: `tests/unit/worker.test.mjs`, `tests/unit/db.test.mjs`, `tests/unit/contrast.test.mjs`, `tests/e2e/util.mjs`, `tests/e2e/watchdog.spec.mjs`, `tests/e2e/wave-f.spec.mjs`, `tests/playwright.config.mjs` (microphone permission)
- Screenshots: `tests/screenshots/wave-g/*.png`
- Docs: `docs/test-report.md` (summary + Wave G section), this file
- No app files were edited, and nothing was committed.

What I did:
- **Ready text:** "Ready. Choose a photo or go live." in `util.mjs` and `watchdog.spec`.
- **Go Live spec** replaces `camera.spec`.
- **Wave F tests updated:** 7 tests changed for G-D5 and flows.md §2.4:
  - `pickGroup` = show the group + tap its first chip
  - the legend is "Style for {Label}"
  - showing a group changes no filter, starts no render and announces nothing
  - there is no "last used in group"; Reset also sets Strength to 100
  - Edit Again focuses the top pill
- **Unit tests, 35 new:**
  - `applyStack`: blend maths ± 1, strength 0 does no work and returns a new object, order, Polaroid on top with the frame identical at any strength, errors, two Polaroids, 50 live-size stacks with 0 leaks
  - `engine.renderStack`: dropping, the live 4 s watchdog → restart → resume, `consecutive`, `err.live`, stats
  - worker: a duplicate style → badStack, plus a check that the worker's copy of the text matches the engine's
  - db: layers, video round trip, bad inputs, `canFit`, `mediaTypeOf`, `layersOf`, `videoExtension`
  - The mock and the stub needed no change. Their `addWeighted` (4-channel), `resize` (1-channel) and `convertTo` are already channel-generic.
- **E2E, 29 new:**
  - tray: swap / add / reorder / remove + Undo, the limit of 3, in-use chips, the Polaroid rules
  - Strength: 0 % equals the photo exactly; 50 % lies between
  - shutter with 2 filters → "Pencil + Glow photo, {date}" with layers stored → Edit Again restores both
  - the stack is shared between Live and the Studio and survives a reload
  - video:
    - the Photo/Video switch
    - recording with timer and locks
    - the review sheet with Save, Download (filename), Discard/Close and Undo; Esc = Discard
    - clips under 1 s discarded
    - not enough space → Download
    - Sound with the fake mic
    - exit while recording → review first
    - the video card and detail view
    - export with `videos/`
  - Esc order, and the camera stopping on shutter and on Exit
  - the live watchdog with `__hang`
  - axe on `#live`, the Add sheet and the review sheet
  - tray stability and the collapsed sheet
  - camera denied
  - screenshots for Sable

How I checked it:
- `cd tests && npm run test:unit` → **127 / 127 pass**.
- `PW_CHANNEL=chrome PW_PORT=8091 OPENCV_STUB=1 npx playwright test --project=chromium --config playwright.config.mjs` → **62 / 62 pass in each of two full runs**, including 3 expected failures (`test.fail`) pinned to G-01 and G-02.
- axe on Live, the Add sheet and the review sheet: **0 violations** (390×844 and 1280×800, light and dark).
- Wave F bugs **F-01, F-02 and F-03 are fixed** in the app. Their tests now pass without `test.fail`.

Decisions made:
- Open bugs are pinned with `test.fail` and soft asserts, so the suite stays green and shows "unexpectedly passed" once they are fixed.
- `aria-disabled` controls are pressed with the keyboard or `force`, because Playwright 1.65 refuses ordinary clicks on them. The app keeps them pressable, as Wren intended.
- No pixel assertions on Sable's in-progress Live classes; screenshots only.
- The accessible-name checks for pills accept "Glow , filter…" until G-03 is fixed.

Bugs:
- **BUG G-01 (medium): Undo after Discard loses the clip.** After Exit Live while recording, the review opens; Discard then closes Live, and the "Video discarded" toast's Undo does nothing, so the clip is lost. `onAction` reopens the review only `if (L.open)` (`src/app.js` ~1683). Owner: **web-platform-engineer**.
- **BUG G-02 (medium): the Adjust sheet covers Exit Live on short phones.** At 320×568 and 375×667 with Adjust open, the sheet covers Exit Live (`elementFromPoint` hits `#style-group`). At 320×568 the sheet's top is at −28 px, so the group switch is cut off. Esc still works. 390×844 is fine. Owner: **Sable** (Live sheet height, the 55dvh decision).
- **BUG G-03 (low): stray space in the pill name.** The accessible name reads "Glow , filter 2 of 2, strength 100 %", because `.layer-pill__select` is a grid, its spans become block-level grid items, and Chrome joins them with a space. Owner: **web-platform-engineer** (markup) or **Sable** (CSS).

Needs from:
- web-platform-engineer — fix G-01: when Live is closed, Undo should reopen the review on its own, or Undo should not be offered on that path. Then remove `test.fail` from `live-video` › "Undo after Discard…". Optionally fix G-03.
- Sable — fix G-02: keep Exit Live tappable and the sheet's top inside the viewport with Adjust open at 320×568 and 375×667. Then remove `test.fail` from `live-a11y` › "Exit Live stays tappable…". Also see observation O-G1: in landscape 844×390 the sliders are only reachable by scrolling the sheet.
- Someone on a normal machine — run the suite with real OpenCV.js 4.13.0 (`sh scripts/fetch-opencv.sh`, then without `OPENCV_STUB`) on Chromium, Firefox and WebKit, plus a real phone (iOS Safari and Android Chrome) for camera, microphone, mp4 recording and hidden-video drawing. Report live ms per style at 480 px (Digicam first) and the heap after about 300 live frames.

Open questions for orchestrator:
- None new. Still unverified: Firefox/Safari, real OpenCV, real camera and microphone, iOS hidden video, and a screen-reader pass. No commands were denied.
