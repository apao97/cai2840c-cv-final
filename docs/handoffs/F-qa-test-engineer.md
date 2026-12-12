## HANDOFF — qa-test-engineer — Wave F: tests for 12 Y2K/retro styles, grouped picker, per-style memory, titles, LensLab Studio rename
Status: done (stub/mock verified). Real-OpenCV.js 4.13.0 checks are still open; a ready-made spec exists for them.
Files changed: `tests/helpers/mock-cv.mjs`, `tests/fixtures/opencv-stub.js`, `tests/unit/styles.test.mjs` (rewritten), `tests/unit/db.test.mjs`, `tests/unit/contracts.test.mjs`, `tests/unit/worker.test.mjs` (new), `tests/e2e/wave-f.spec.mjs` (new), `tests/e2e/opencv-api.spec.mjs` (new), `tests/e2e/util.mjs`, `tests/e2e/db-upgrade.spec.mjs`, `tests/e2e/quota.spec.mjs`, `tests/playwright.config.mjs` (`PW_PORT`), `tests/package.json` + lock (`axe-core` devDependency, test-only), `tests/screenshots/wave-f/*.png`, `docs/test-report.md` (Wave F section), this file. No app files were edited.

What I did:
- **Unit tests:**
  - Extended the fake `cv` with the calls on opencv-js-expert's list: `resize` (exact `dsize`), `copyMakeBorder`, `Mat.zeros`, optional `putText`, the `INTER_*` and `BORDER_CONSTANT` constants, `FONT_HERSHEY_SIMPLEX`, `LINE_AA`, and blur with `Size(k,1)`. It now does simple real pixel maths and validates arguments.
  - Moved the style tests to 15 ids. Added leak, leak-on-throw, size, Polaroid-formula, determinism and stamp cases, a monotonic-mapping check, and 24 slider-direction checks on pixels.
  - Added 5 db cases: Untitled, the 120-character cap, `stampText` round-trip, unknown ids, and the new copy.
  - New: the real `sketch.worker.js` runs in Node `vm` behind the real `SketchEngine`. An unknown style id gives `RenderError` "Unknown style …".
- **E2E (Chrome, stub):**
  - Fixed the two copy expectations.
  - New `wave-f.spec`: `<title>`/brand, chips per group, focus and announcement on group switch, `aria-valuetext` per style, per-style memory across reload, Reset scope, the Digicam stamp from `file.lastModified` saved as `stampText` and kept by Edit Again, Polaroid 698×624 with compare centred, save titles "VHS photo, 5 Dec 2026", delete focus order, screenshots (3 groups × light/dark, forced colours, focus), canvas/stage stability at 320/390/1280 px, and axe-core (0 violations).
  - New `opencv-api.spec`: checks inside the worker that the cv API and argument shapes Wave F needs exist.
- Added `trackRenders`/`settle` to `util.mjs`. `waitForChange(page, 0)` can return before the first render lands, which caused two races in my first draft.
- Wrote the Wave F section of `docs/test-report.md`: what passed, what is verified only against the stub, and what still needs real OpenCV.

How I checked it:
- `cd tests && npm run test:unit` → **92 / 92 pass**.
- `PW_PORT=8091 OPENCV_STUB=1 PW_CHANNEL=chrome npx playwright test --config playwright.config.mjs --project=chromium` → **34 / 34 pass**, three full runs, same result. 3 of these are `test.fail` tests pinned to bugs F-01 and F-02. They will report "unexpectedly passed" once the bugs are fixed.
- Reviewed the screenshots by eye. Confirmed the F-01 cause with a focus-event trace.

Decisions made:
- Open bugs are pinned with `test.fail`, using soft asserts so every sub-check still runs. That keeps the suite green and makes the fix visible.
- Canvas stability now measures the stage and the page height separately. The stage never moves. Polaroid's shape change is not counted as a failure, because its larger output is an accepted decision (observation O-2).
- axe-core was installed from npm as a test-only devDependency (npm worked; nothing was blocked). It is injected with `bypassCSP` in the test context only, so the app's CSP is unchanged.
- The Playwright port is configurable (`PW_PORT`). A `node serve.mjs` that I did not start was already holding port 8080 (pid 588). I left it running instead of killing another agent's process.

Bugs (format: `docs/test-report.md` → Wave F → Bugs):
- **BUG F-01 (medium): delete focus is lost after Delete.** In the detail sheet, Delete puts focus on the right card, then the dialog's async `close` handler (`src/app.js` ~845) moves it to `#nav-gallery`. Wrong in all three cases (next, previous, Go to Studio). Owner: **web-platform-engineer**.
- **BUG F-02 (low–medium): the canvas jumps when switching styles at narrow widths.**
  - At ≤ 860 px, `#style-mode-help[hidden]` isn't reserved (the global `[hidden]{display:none !important}` applies), so the page is 75 px taller for Ink and Digicam. Scrolled to the bottom, Ink → Pencil makes the canvas jump 75 px on screen.
  - At 1280 px the page height changes by 126 px (low severity: the canvas doesn't move in the document).
  - Owner: **Sable** (`src/styles.css`).
- **BUG F-03 (low): leftover "sketch" wording in a rename error.** `db.renameSketch` throws "That sketch no longer exists.", and `app.js` shows `err.message`, so photos get "sketch" copy. Owner: **indexeddb-expert**, or web-platform-engineer could map `NotFoundError` to `COPY.itemMissing`.

Needs from:
- web-platform-engineer — fix BUG F-01 (don't let the detail dialog's `close` handler refocus `#nav-gallery` after `scheduleDelete()` has set focus). Then remove `test.fail` from `wave-f` › delete focus.
- Sable — fix BUG F-02: in the ≤ 860 px query, reserve `#style-mode-help[hidden]` like `#style-mode[hidden]` (`display:block !important; visibility:hidden`). Optionally do the same on desktop. Then remove `test.fail` from the two "page height" tests.
- indexeddb-expert — BUG F-03: make the `renameSketch` `NotFoundError` message noun-neutral, e.g. "This item is no longer in your gallery."
- netlify-static-deploy-expert, or anyone on a machine with normal internet — run `sh scripts/fetch-opencv.sh`, then `cd tests && npx playwright test e2e/opencv-api.spec.mjs e2e/wave-f.spec.mjs e2e/leak.spec.mjs` **without** `OPENCV_STUB`. This confirms that `cv.resize`, `cv.copyMakeBorder`, `cv.putText` and `cv.Mat.zeros` exist in 4.13.0 and accept plain-array Scalars and `{x,y}` Points, and that the heap plateaus with the new styles. Send the results back to qa-test-engineer.
- opencv-js-expert — after the real run, look at the 12 styles at 0/50/100 on real photos and check timing at 2048 px (Halftone, Sepia, Polaroid). Optional: observation O-1 (`detail: null` → 0).

Open questions for orchestrator:
- O-2: Polaroid's larger output changes the stage height (+131 px on desktop) and moves the canvas top 19 px in the stacked layout. Is that acceptable as part of the Polaroid decision, or should the stage keep a fixed aspect?
- Real OpenCV.js 4.13.0, Firefox/WebKit (cdn.playwright.dev is blocked) and a manual screen-reader pass are still not verified here. No commands were denied this wave.

### Follow-up — contrast test dark-block lookup (routed by orchestrator)
- `tests/unit/contrast.test.mjs`: the dark token block is now found as the first top-level rule whose selector list starts with `:root[data-theme="dark"]` (so `:root[data-theme="dark"], #live {` works), sliced to its closing brace. Assertions unchanged. `npm run -s test:unit` → 92 / 92 pass. No other changes, no commit.
