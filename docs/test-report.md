# Test report — LensLab Studio (repo: Photo-to-Sketch Studio)

Owner: qa-test-engineer. Date: 2026-12-05. Environment: cloud build sandbox (Linux, Node 22.23.5, Google Chrome stable preinstalled at `/usr/bin/google-chrome`).

## Summary
Latest run: **Wave G** (Live camera, filter stacks, video), 2026-12-12. Details in [Wave G](#wave-g--live-camera-filter-stacks-and-video-2026-12-12). The Wave D and Wave F sections below are kept as the record of those waves; their tests still run and pass.

| Suite | Where | Result |
|---|---|---|
| Unit + contract tests (`tests/unit/*.test.mjs`, node:test) | executed here | **127 / 127 pass** (Wave F: 92) |
| End-to-end (`tests/e2e/*.spec.mjs`, Playwright 1.65.2) in system Chrome with the **OpenCV stub**, fake camera and microphone | executed here | **62 / 62 pass** in each of two full runs. That includes **3 expected failures** pinned to open bugs G-01 and G-02. |
| End-to-end with the **real OpenCV.js 4.13.0** | not executed here | **Not verified here** |
| Firefox / WebKit projects, real cameras and microphones, iOS | not executed here | **Not verified here** |

**Why real OpenCV wasn't run:** the sandbox proxy refused `https://docs.opencv.org/4.13.0/opencv.js` (HTTP 403). The Playwright browser download from `cdn.playwright.dev` was also refused (403). Per the task rules, I made no workaround for either. The preinstalled Google Chrome was used instead (`PW_CHANNEL=chrome`).

**What the stub is:** `tests/fixtures/opencv-stub.js` is our own test-only stand-in. It is served at `/vendor/opencv-4.13.0/opencv.js` only when `OPENCV_STUB=1`. It implements the ~15 calls `src/styles.js` makes using simple pixel maths, and it calls `Module.onRuntimeInitialized` asynchronously, as the real build does. Stub runs therefore prove the page, worker protocol, engine (watchdog, latest-wins), IndexedDB, Repair panel and UI wiring in a real browser. They do **not** prove OpenCV visual quality, real Wasm heap behaviour or real OpenCV loading.

## How to run
```sh
# from the repo root
sh scripts/fetch-opencv.sh               # needs normal internet; puts opencv.js in vendor/
cd tests && npm install
npm run test:unit                         # 47 node tests, no browser needed
npx playwright install                    # browsers (or use PW_CHANNEL=chrome for system Chrome)
npm run test:e2e                          # real OpenCV, chromium + firefox + webkit
OPENCV_STUB=1 PW_CHANNEL=chrome npx playwright test --config playwright.config.mjs --project=chromium   # wiring only
```
`tests/serve.mjs` serves the repo root and applies the rules in `_headers` (including the page CSP), so local runs see the same headers as Netlify.

## Unit and contract tests (executed: 47 pass)
| File | What it proves |
|---|---|
| `styles.test.mjs` (9) | With a mock `cv` that tracks every allocation: all 3 styles × 7 Detail × 7 Contrast values return RGBA ImageData of the input size and **leave 0 live Mats/Sizes/kernels**. Cleanup also works when an OpenCV call throws. Gaussian/median kernels and `blockSize` are always odd. Canny/adaptiveThreshold get 1-channel input. Sliders map monotonically (higher Detail = finer, higher Contrast = darker). Charcoal grain is deterministic. Each slider changes the OpenCV parameters. |
| `engine.test.mjs` (10) | With a fake Worker: `ready` resolves / times out at 30 s / rejects on `fatal`. Render messages match the contract, and the buffer transferred is a **copy**. Latest-wins: one job in flight, stale previews reject with `StaleRenderError`. Save renders are never dropped. **Watchdog** terminates, respawns and the next render works. A crash auto-restarts once, then fails, and `restart()` recovers. Restarting during load settles the old `ready`. |
| `db.test.mjs` (8) | On fake-indexeddb: the v1 schema (stores, keyPaths, indexes) is exact. Save writes metadata + 3 Blobs + history. The tested `QuotaExceededError` (thrown by `put`) **rolls back everything** and keeps its name and friendly message. Also covered: paging with `before`, `deleteOldest`, settings, and `exportAll` with awaits between items. `versionchange` → the connection closes and `outdated` is emitted. An old tab gets a `VersionError` event. Reset while another connection holds the database emits `blocked`, then completes. |
| `zip.test.mjs` (3) | CRC-32 check value. An archive parsed back here keeps UTF-8 names, sizes and CRCs. File-name sanitising works. |
| `contrast.test.mjs` (4) | Reads tokens from `src/styles.css`. Text and secondary text on glass composited over **pure white and pure black photos** are ≥ 4.5:1 in light and dark. The focus ring is ≥ 3:1. Button labels are ≥ 4.5:1. Fallback media queries exist. |
| `contracts.test.mjs` (13) | Build checklist, statically: no `cv.*` or opencv.js on the main thread. No `imread`/`imshow` in the worker or styles. `Module` is defined before `importScripts`, and the code never awaits `cv`. Every `new cv.*`/`matFrom*`/`Mat.ones` is tracked. The engine/db/worker APIs match `CLAUDE.md`. Save opens exactly **one** readwrite transaction over `sketches+images+history`, and Blobs are created before it. Sliders are 0–100 with default 50, and the debounce is 120 ms. Size limits are 2048/800/320. Shipped files contain no absolute third-party URLs. `index.html` has no inline scripts, style attributes or handlers (CSP-safe), and its ids are unique and match `app.js`. The Repair panel controls exist. `netlify.toml`, `_headers`, the fetch script and `.gitignore` follow the contract. |

## End-to-end tests (executed with stub in Chrome: 16 pass)
| Spec | Checklist item | Stub result | Real OpenCV |
|---|---|---|---|
| `load` ×3 | OpenCV ready ≤ 30 s, buttons enable, `cv` absent on page; no request leaves the origin; blocked `opencv.js` → "didn't load" + Reload (no endless spinner) | pass | not verified here |
| `styles` ×3 | 3 styles render, are not blank, are light paper; Detail, Contrast, Reset and Ink Fill each change pixels; **12-MP (4000×3000) → 2048×1536**, renders and saves; rapid drags end on the latest value | pass | not verified here |
| `save-gallery` ×2 | Save → **reload** → card still there with JPEG original, PNG sketch, JPEG thumb and params; rename; delete + Undo; delete commits | pass | — (no OpenCV dependence beyond rendering) |
| `leak` | 50 renders, heap plateaus | pass, **but meaningless with the stub** (fixed 1 KB heap) | **not verified here** |
| `watchdog` | Dev-only `__hang` style → `EngineTimeoutError` after 2 s, worker terminated and respawned, next render OK | pass (real worker, real `terminate()`) | not verified here |
| `db-upgrade` ×2 | Other tab opens v2 → this tab closes, banner "updated in another tab", no block; Reset while another tab holds the DB → "Close other LensLab Studio tabs" banner (Wave F copy), then reload | pass | — |
| `quota` | CDP `Storage.overrideQuotaForOrigin` 4 KB → Save shows "Storage is full. Delete or export some items from your gallery." (Wave F copy) with Open Repair | pass | — |
| `a11y-keyboard` ×2 | Skip link; focus lands on the style radios; ArrowRight changes the style; PageUp → `aria-valuetext` "Detail 60 of 100"; Space-hold compare (`aria-pressed`); Enter saves and the live region announces; Repair dialog focus in/Escape/focus back; accessible names; all measured targets ≥ 44 px | pass | — |
| `camera` | Fake camera: Take Photo → Capture → Studio; all tracks stopped after close | pass | — |

A separate screenshot pass (light and dark: Start, Studio, Gallery, Repair) logged **no console errors, no warnings and no CSP violations** with the `_headers` CSP applied.

## Acceptance "Test" checklist status
| Item | Status |
|---|---|
| 50 renders: Wasm heap plateaus | **Not verified here** (needs real OpenCV; `tests/e2e/leak.spec.mjs` ready) |
| 12-MP photo downscaled, no crash | Verified for downscale and app flow (stub); real OpenCV memory not verified |
| Watchdog terminates a stuck job, engine recovers | **Verified** in Chrome (real worker terminate/respawn; stub OpenCV) |
| Two tabs + schema bump: message shows, no infinite spinner | **Verified** in Chrome |
| Simulated storage quota → clear quota error | **Verified** in Chrome (CDP; same mechanism as DevTools) |
| Keyboard-only and screen-reader pass | Keyboard: **verified** (automated). Screen reader: **not verified here** (manual VoiceOver/NVDA needed) |
| Chrome, Firefox, Safari main flow | Chrome: verified with stub. Firefox, Safari: **not verified here** |

## Open issues / risks
1. **Real OpenCV 4.13.0 never loaded here.** Readiness handling covers three cases: `onRuntimeInitialized`, already initialised, and a thenable `cv`. Which one the 4.13.0 build uses is unverified. First thing to run on a normal machine: `npm run test:e2e`.
2. **File size vs Netlify's 10 MB note.** The 4.12.0 file measured 10.87 MB. If 4.13.0 is similar, the upload may fail. The build log prints the size and a warning. Fallback: slim split build in a new versioned folder.
3. **CSP and OpenCV.** The page CSP allows `'unsafe-eval' 'wasm-unsafe-eval'` in case a browser applies it to the worker (Emscripten/embind). Unverified with the real build.
4. **Style constants** are untuned starting points (no real renders were possible).

## Bugs found and fixed during this wave
- `BUG QA-1`: e2e clicked style `<label>`s, but the transparent radio sits on top. Fixed in the tests: they now use `.check()`, which matches real input and assistive tech. The app was not at fault.
- `BUG QA-2`: two contract regexes were too broad (they matched the meta description and a TOML comment). Fixed in the tests.
- `BUG QA-4` (owner Sable): segmented-control options were 38 px tall, under the 44 px target. Fixed in `src/styles.css` (now `var(--hit)`); the e2e target check is raised to 44 px and passes.
- `BUG QA-3`: the engine unit test raised unhandled rejections for stale renders. Fixed in the test by attaching handlers early. The app awaits every render at once, so it was not affected.

---

## Wave F — Y2K and retro styles (2026-12-05)
Scope: 12 new styles in `src/styles.js`, the grouped picker with per-style slider memory (`index.html`, `src/app.js`, `src/style-catalog.js`), chip CSS (`src/styles.css`), title handling in `src/db.js`, engine/worker copy, and the "LensLab Studio" rename. The checks follow `docs/handoffs/F-contract.md` and these orchestrator decisions:
- Polaroid output may be larger than 2048 px.
- Ink Lines contrast is stepped.
- Each style keeps its own slider values, and focus stays on the group switch.
- The Digicam stamp date comes from `file.lastModified` (upload) or the capture time (camera), and is saved with the item.

### How to run (Wave F additions)
```sh
cd tests && npm install                                   # now also installs axe-core (test-only devDependency)
npm run test:unit                                         # 92 tests
OPENCV_STUB=1 PW_CHANNEL=chrome npx playwright test --config playwright.config.mjs --project=chromium
PW_PORT=8091 ...                                          # new: use another port if 8080 is taken
```
Screenshots are written to `tests/screenshots/wave-f/` (picker × 3 groups × light/dark, full page, chip focus, forced colours, stage at 320/390/1280 px).

### Results: unit (executed: 92 / 92 pass)
| File | Wave F cases |
|---|---|
| `helpers/mock-cv.mjs` | The fake `cv` now does simple real pixel maths: box blur (any odd `Size(k,h)`, including `Size(k,1)`), RGBA↔gray, gradient "Canny" and dilate. New calls, each validating its arguments: `resize` (dst exactly `dsize`, integer size, known `INTER_*`), `copyMakeBorder` (int margins, `BORDER_CONSTANT`, 4-value scalar), `Mat.zeros`, and an optional `putText` (int `{x,y}`, 4-value colour; `createMockCv({putText:false})` removes it). New constants: `INTER_NEAREST/LINEAR/AREA`, `BORDER_CONSTANT`, `FONT_HERSHEY_SIMPLEX`, `LINE_AA` (OpenCV enum values). |
| `styles.test.mjs` (46, was 9) | **Contract:** `self.STYLES` has exactly the 15 ids, and they equal the catalog ids, groups and order. Hints are ≤ 4 words. `displayName`/`nounOf` fall back for unknown ids. **Size + leaks:** all 15 styles × 7 × 7 slider values × every mode return RGBA with alpha 255 at the right size and leave 0 live objects. The other 11 new styles keep the input size, including 2×2 and odd sizes. **Polaroid:** size formula `(w+2·side)×(h+side+bottom)` checked on 7 shapes; the hand-off examples (800×600 → 872×780, 2048×1536 → 2232×1997, 2048² → 2294×2663) agree; the border is #F6F3EB ± noise; the bottom is thickest. **Leak on throw:** `cvtColor`, `GaussianBlur`, `resize`, `copyMakeBorder` and `matFromArray` each forced to throw, in every style → 0 leaks. Output is never a view of a deleted Mat. Junk params → same output as 50/50. **Determinism:** byte-identical output across two runs for all 15 styles at 0/50/100, with `Math.random` booby-trapped. There is no `Math.random`/`cv.randn` in the source, and one slider step does not reshuffle the noise. **Digicam stamp:** pixels change only in the bottom-right quadrant and are orange. `clean`, empty text, non-ASCII-only text and missing `putText` all equal the clean output. A throwing `putText` is survived with 0 leaks. Default mode is `stamp`. `putText` gets a 1-channel Mat, int Point, Hershey + `LINE_AA` and a 4-value colour. **Mapping:** every numeric mapping value of the 12 new styles is monotonic in each slider, and each slider moves at least one value. 8-bit levels are 16/6/2. Ink Lines width steps 1/1/2/2/3/3 at 0/33/34/66/67/100 (accepted). **Slider direction (24 cases, on mock pixels):** each style × slider renders at 0 and 100 and checks a metric that matches the label, e.g. Grain → more pixel noise, Glow → brighter, Vignette → darker corners, Blockiness/Pixel size → fewer neighbour changes, Wash-out → lifted blacks and less contrast, Softness → less fine detail, Scan lines → darker, Fade → lifted blacks, Warmth/Tone → more R−B, Posterize → fewer colours, Ink → darker, Contrast/Punch → higher std-dev. Also checked: 50 lies between 0 and 100. |
| `db.test.mjs` (13, was 8) | No title, a blank title or a non-string title → "Untitled". Titles are trimmed; > 120 characters is cut to 120 on save and on rename. `digicam` with `mode` + `stampText` round-trips through save → list → 3 Blobs → `exportAll` → delete, and later caller mutation doesn't leak into the record. Unknown/future style ids are stored as-is, and pre-Wave-F records still list. The quota copy is the new noun-neutral text, and no db message says "Sketch Studio". |
| `worker.test.mjs` (3, new) | Runs the **real `src/sketch.worker.js`** in a Node `vm` context (stub OpenCV + real `styles.js`) behind the **real `SketchEngine`**. An unknown style id → `RenderError` "Unknown style "lomo-2030". Known styles: …" listing the ids; the engine stays `ready` and the next render works. All 15 styles render through the worker; Polaroid comes back larger (80×60 → 88×78). `mode`/`stampText` reach the worker unchanged. |
| `contracts.test.mjs` | The tracking check now also covers `cv.Mat.zeros`. It asserts that the 12 new ids are added with `Object.assign(root.STYLES, …)` and that there's no `Math.random`/`randn`/`imread`/`imshow`. |

### Results: e2e in Chrome with the stub (executed)
| Spec | What it checks | Result |
|---|---|---|
| `db-upgrade` / `quota` | Copy updated to "Close other LensLab Studio tabs" and "Storage is full. Delete or export some items from your gallery." | pass |
| `wave-f` › title | `<title>` contains LensLab Studio. No "Sketch Studio", "sketch engine" or "Sketch updated" in visible text or ARIA labels. | pass |
| `wave-f` › chips per group | For each group: `data-group`, legend "X styles", chip ids in catalog order, accessible radio names, `aria-describedby` → hint text, first style checked, `#style-hint` (aria-hidden), `.stage--photo` only for Y2K/Retro. The mode toggle shows only for Ink ("Ink style") and Digicam ("Date stamp") with the first mode checked. No `title` tooltips. | pass |
| `wave-f` › group switch (keyboard) | Arrow keys on the group radios switch the group. **Focus stays on the group radio** after the render lands. The live region (polite) says "Digicam selected. Sliders: Grain and Glow." / "Polaroid selected. Sliders: Fade and Warmth.", and "Preview updated" does not overwrite it. Arrow keys in the chip grid change the style. | pass |
| `wave-f` › per-style labels | For all 15 styles: `#detail-label`/`#contrast-label`, the sliders' accessible names, `aria-valuetext` "{label} 50 of 100" and the helper line. PageUp → "Grain 60 of 100" (Noir). | pass |
| `wave-f` › memory + Reset | Set Pencil Detail 80, Ink → Fill, Digicam Grain 70 + No stamp, VHS Bleed 30. Each style shows its own values when switching back, and the group remembers its last style. Settings `style`/`styleParams` are persisted. **After a full reload:** Retro/VHS is restored, "Bleed 30 of 100", Pencil 80, Ink Fill. **Reset** on Digicam → 50/50, mode stays No stamp; Pencil and VHS keep their values. | pass |
| `wave-f` › Digicam stamp | File with `lastModified` 14 Jul 2003 → saved `params.stampText` is `'03 07 14` with mode `stamp`. Orange pixels bottom-right with the stamp, not without. Edit Again keeps `'03 07 14` (the Blob has no date), focus goes to the checked chip, and the detail line reads "Digicam photo · Grain 50 · Glow 50 · Date stamp". No stamp → no `stampText` saved. | pass |
| `wave-f` › Polaroid | 640×480 → canvas **698×624**. Hold to Compare keeps 698×624 with the original centred (centre pixel equals the original's). Saved record is 698×624. | pass |
| `wave-f` › titles (en-GB) | Save title "VHS photo, 5 Dec 2026". Card name "VHS photo, saved 5 Dec 2026" (default title not repeated). Detail title and line "VHS photo · Noise 50 · Bleed 50 · 5 Dec 2026". After rename the card reads "…: Beach day". Pencil saves "Pencil sketch, 5 Dec 2026". | pass |
| `wave-f` › delete focus | Middle card → next card, last → previous, only card → Go to Studio. The toast says "Photo deleted". | **expected fail: BUG F-01** |
| `wave-f` › screenshots | Picker × Sketch/Y2K/Retro × light/dark, full page, chip focus, forced colours | done. Reviewed by eye: checked chip has ✓ and bold name, dark mode is legible, forced colours show the system border. |
| `wave-f` › stage stability ×3 | At 320, 390 and 1280 px, switching Y2K → Retro → Sketch → Ink → Pencil → Y2K → Digicam → Flash: the stage top never moves. The canvas top and stage height don't change, except on Polaroid (accepted, see O-2). | pass |
| `wave-f` › page height (stacked) ×2 | At 320/390 px the page height must stay the same, so the canvas doesn't jump on screen when scrolled to the bottom | **expected fail: BUG F-02** |
| `wave-f` › axe | axe-core 4 (npm, test-only, injected with `bypassCSP` in the test context only) on `#view-studio`. WCAG 2.0/2.1 A + AA, three groups × light/dark. | pass. **0 violations of any impact.** |
| `opencv-api` ×2 (new) | Inside the worker: `resize`, `copyMakeBorder`, `putText`, `GaussianBlur`, `matFromArray`, `Mat.zeros` exist. Constants are `INTER_NEAREST` 0, `INTER_LINEAR` 1, `INTER_AREA` 3, `BORDER_CONSTANT` 0, `FONT_HERSHEY_SIMPLEX` 0, `LINE_AA` 16. Plain-array Scalar, `{x,y}` Point, `Size(5,1)` and exact `dsize` all work. Polaroid 800×600 → 872×780, and the Digicam stamp changes pixels. | pass **against the stub only.** This is the ready-made check to run with the real file. |
| All Wave D specs | load, styles, save-gallery, leak, watchdog, a11y-keyboard, camera | pass, no changes needed |

Canvas-stability measurements (stub, document px; Δ against the start):

| Width | Switching to a style with a mode (Ink, Digicam) | Back to one without (Pencil, Flash) | Retro (Polaroid) |
|---|---|---|---|
| 320 | page +75, stage/canvas 0 | page −75 → canvas jumps 75 px on screen if scrolled to the bottom | canvas top −19 (stage fixed 320 px; taller image) |
| 390 | page +75, stage/canvas 0 | page −75, same jump | stage +11, canvas top −19 |
| 1280 | page +126, stage/canvas 0 | page −126 | stage +131 (canvas grows with the border) |

### Verified only against the stub or mock (not real OpenCV)
- Every pixel-level claim above: slider directions, determinism, the stamp's position and colour, Polaroid border colour. The mock and stub do simple maths of their own: box blur instead of Gaussian, nearest/box resize, boxes instead of Hershey glyphs, gradient instead of Canny.
- That OpenCV.js accepts the argument shapes `styles.js` uses: plain arrays as `Scalar` in `copyMakeBorder`/`putText`, a plain `{x,y}` object as `Point`, and `new cv.Size(k,1)` for horizontal blur.
- Render times. The stub's timings mean nothing.

### Still needs real OpenCV.js 4.13.0 in a browser
1. `npx playwright test e2e/opencv-api.spec.mjs` without `OPENCV_STUB`. It confirms that `cv.resize`, `cv.copyMakeBorder`, `cv.putText` and `cv.Mat.zeros` exist in the worker build, with the constant values and argument shapes above, and that a Digicam stamp and a Polaroid border appear. The opencv-js-expert's own probe of these was denied by the session safety check, so this is still open.
2. **Real looks:** each of the 12 styles at slider 0/50/100 on portrait, landscape, low-light and flat-colour photos (`sketch-style-algorithms` visual checks). Check that the date stamp is legible: the glyph width was estimated, not measured.
3. **Timing:** each style ≤ ~1.5 s at 2048 px (contract §2). Watch Halftone and Sepia, the slowest per opencv-js-expert's estimate, and Polaroid at 2048 → 2232×1997.
4. **Heap plateau** (`leak.spec`) with the new styles, especially Polaroid (larger output) and Digicam (two `Mat.zeros` per render).
5. Firefox and WebKit (the Playwright browsers can't be downloaded here), and a screen-reader pass of the group switch and chip grid (VoiceOver/NVDA, manual).

### Bugs (Wave F)
Status on 2026-12-12: **F-01, F-02 and F-03 are fixed** in the app. The tests that pinned them now pass without `test.fail`.

- `BUG F-01: steps` Gallery with 3 items → open the middle card → Delete · `expected` focus moves to the next card, else the previous card, else Go to Studio (flows.md §2.8) · `actual` focus is briefly on the right card, then ends on `#nav-gallery` for all three cases. `scheduleDelete()` sets focus synchronously, then the `<dialog>` `close` event fires asynchronously, and its handler (`app.js` ~line 845) calls `el.navGallery.focus()` because `detailTrigger` is `null` · `browser` Chrome stable (system), Playwright 1.65.2 · `evidence` focusin trace: card "Pencil sketch…" → `nav-gallery`. Test: `wave-f` › delete focus (marked `test.fail`) · **`suspected owner` web-platform-engineer.** Medium severity: keyboard and screen-reader users lose their place in the gallery. Possible fix: in the `close` handler, skip refocusing when a delete set focus (a flag), or move the focus work into the `close` handler.
- `BUG F-02: steps` 390 px wide, scrolled to the bottom of the studio, Ink → Pencil (or Digicam → Flash) · `expected` the canvas doesn't move (visual-spec §4.1: the hidden `#style-mode` keeps its slot) · `actual` the page gets 75 px shorter, the browser clamps the scroll, and the canvas jumps 75 px on screen. Same at 320 px. `#style-mode[hidden]` is reserved (`styles.css:366`), but its helper line `#style-mode-help[hidden]` falls back to the global `[hidden]{display:none !important}` (`styles.css:139`), so its line and margin are not reserved. (b) At 1280 px the page height changes 126 px for the same reason. Sable chose not to reserve space on desktop, and the canvas doesn't move in the document there, so (b) is low severity · `evidence` measurement table above; tests `wave-f` › page height (marked `test.fail`); screenshots `tests/screenshots/wave-f/stage-*.png` · **`suspected owner` Sable** (`src/styles.css`). Low–medium severity. Possible fix: reserve `#style-mode-help[hidden]` the same way (`display:block !important; visibility:hidden`) inside the ≤ 860 px query.
- `BUG F-03: steps` Open a photo's detail sheet; delete it in another tab; Rename · `expected` noun-neutral copy such as "This item is no longer in your gallery." (flows.md) · `actual` the app shows `db.renameSketch`'s message "That sketch no longer exists." (`db.js:274`), and `app.js` displays `err.message` · `evidence` code read; not exercised in e2e · **`suspected owner` indexeddb-expert** (or web-platform-engineer could show `COPY.itemMissing` for `NotFoundError`). Low severity.

### Observations (no bug filed; orchestrator to decide)
- **O-1:** `normParams` maps `detail: null` to 0, not the default 50, because `Number(null)` is 0. The app always sends numbers, so users are unaffected. Owner if wanted: opencv-js-expert.
- **O-2:** Polaroid's larger output (accepted decision) changes the stage height on desktop (+131 px at a 640×480 input) and moves the canvas top 19 px in the stacked layout. This follows from the decision; it is not a picker layout shift.
- **O-3:** On images under ~100 px wide the Digicam stamp box is clamped to the image width, so long stamp text is clipped. Real previews are ≥ 320 px, so this is negligible.

### Test-code changes this wave (no app files touched)
`tests/helpers/mock-cv.mjs`, `tests/fixtures/opencv-stub.js` (resize, copyMakeBorder, Mat.zeros, putText, channel-aware 2-D blur, new constants), `tests/unit/styles.test.mjs` (rewritten), `tests/unit/db.test.mjs`, `tests/unit/contracts.test.mjs`, `tests/unit/worker.test.mjs` (new), `tests/e2e/wave-f.spec.mjs` (new), `tests/e2e/opencv-api.spec.mjs` (new), `tests/e2e/util.mjs` (`trackRenders`/`settle`: wait until no render is in flight; this fixed two races in my first draft, where `waitForChange(page, 0)` returned on the original photo before the first style render landed), `tests/e2e/db-upgrade.spec.mjs` and `tests/e2e/quota.spec.mjs` (copy), `tests/playwright.config.mjs` (`PW_PORT`), `tests/package.json` (+ `axe-core` devDependency).

---

## Wave G — Live camera, filter stacks and video (2026-12-12)
Scope:
- Live camera mode: Go Live, the filter tray and the Add sheet.
- One shared filter stack of 1–3 filters, each with a Strength.
- Photo shutter, plus video recording with review, save, download and discard.
- Video items in the gallery and in export.

The code under test is `self.applyStack`, `engine.renderStack` with live frames, `renderStack` in the worker, db `layers`/video/`canFit`, and `src/app.js` plus `src/recorder.js`. Checked against `docs/handoffs/G-contract.md` §1–9, `docs/design/flows.md` (Wren's G copy) and the exact DOM in `docs/handoffs/G-web-platform-engineer.md`.

### How to run (Wave G)
```sh
cd tests && npm run test:unit                                        # 127 tests
PW_CHANNEL=chrome PW_PORT=8091 OPENCV_STUB=1 npx playwright test --project=chromium --config playwright.config.mjs
```
- The Chromium project now grants `camera` **and `microphone`** and keeps the fake-device flags.
- Screenshots go to `tests/screenshots/wave-g/`:
  - Live at 320×568, 375×667, 390×844, 844×390 and 1280×800, with Adjust closed and open
  - the Add sheet and the review sheet, light and dark
  - the ending timer and the "unsupported" note
  - the camera-denied message
- There are no pixel assertions on Sable's in-progress classes.

### Results: unit (executed: 127 / 127 pass)
| File | Wave G cases |
|---|---|
| `stack.test.mjs` (11, new) | `applyStack`:<ul><li>**1 layer at 100 %** (or with strength missing) is byte-identical to the plain style, for all 15 styles.</li><li>**Blend maths:** at 25/50/70 %, every channel = filtered·s + input·(1−s) ± 1, through `addWeighted(filtered, s, input, 1−s, 0)`.</li><li>**Strength 0** makes no cv calls and returns a **new** ImageData equal to the input. A 0 % layer mid-stack is skipped.</li><li>**Order:** layers run bottom → top, and swapping the order changes the result.</li><li>**Polaroid:** moved to the top; 80×60 → 88×78; frame pixels identical at 10 %, 50 % and 100 %; at 50 % the photo area ≈ the mean of input and full Polaroid (± 2); 0 % gives no frame. Two Polaroids → only the top one is used.</li><li>**Errors** are thrown before any cv work: unknown style, missing style, > 3 layers, a non-array. Zero layers → a copy of the input.</li><li>**Leaks and determinism:** 50 live-size (480×360) mixed stacks are deterministic and leave 0 objects. A layer that throws mid-stack leaks nothing.</li></ul> |
| `engine-stack.test.mjs` (12, new) | `renderStack`:<ul><li>Message shape, with copied layers and a transferred copy of the image. The old `render()` still sends `type:'render'`.</li><li>0 or > 3 layers, or a non-array → `RenderError` badStack, with nothing sent.</li><li>**Live:** only one frame in flight; the others are rejected as `StaleRenderError {live, dropped}` and counted. Frames are also dropped while a Save render is queued.</li><li>**Live watchdog:** `EngineTimeoutError {live, consecutive}` → the worker is restarted → frames are dropped while it loads → frames resume. `consecutive` counts up and is reset by a good frame. Live timeouts never fail the engine and don't use up the crash auto-restart.</li><li>A non-live stack timeout uses the 15 s message.</li><li>**`err.live`** is set on every live error (RenderError, crash) and never on non-live ones.</li><li>`live` events and stats (`lastLiveMs`, `liveFps`), `resetLiveStats()`, and `EngineLoadError` once the engine has failed.</li></ul> |
| `worker.test.mjs` (+5) | The real `sketch.worker.js` in `vm` behind the real engine:<ul><li>`renderStack` works, and a Polaroid sent first comes back framed (moved to the top).</li><li>**A duplicate style** → error equal to `MESSAGES.badStack`, live or not. The engine stays ready.</li><li>An unknown style in a stack → "Unknown style".</li><li>Live wire messages carry `live:true` and the layers unchanged.</li><li>The worker's `BAD_STACK` text equals the engine's `MESSAGES.badStack`.</li></ul> |
| `db.test.mjs` (+7) | <ul><li>**Layers:** `style`/`params` come from the top layer and strength defaults to 100. The stored copy is independent of the caller; list and export return the layers; a 0 % layer and 3 layers are accepted.</li><li>10 bad `layers` inputs → `TypeError`, nothing written.</li><li>Older items have no `layers` or `mediaType` field; `layersOf` → 1 layer at 100 %; `mediaTypeOf` → image.</li><li>**Video round trip:** save → list (`mediaType`, `durationMs` rounded, `mimeType`, thumb) → `getImage('video')` (and no original or sketch) → export `videoExt` webm/mp4 → delete clears every kind.</li><li>7 bad video inputs → `TypeError`.</li><li>`videoExtension`.</li><li>**`canFit`** with a stubbed `navigator.storage.estimate`: fits; doesn't fit (10 MB / 10 % margin); unknown when the API is missing or throws.</li></ul> |
| `contrast.test.mjs` | The dark token block is found even when its selector lists more than one selector (`:root[data-theme="dark"], #live {`). |

### Results: e2e in Chrome with the stub, fake camera and fake microphone (executed)
| Spec | What it checks | Result |
|---|---|---|
| all specs | Ready text "Ready. Choose a photo or go live." (`util.mjs`, `watchdog.spec`) | pass |
| `go-live` ×4 (replaces `camera.spec`) | <ul><li>`#take-photo` is gone.</li><li>Go Live: focus goes to the heading; "Camera on. Filters: Pencil."; frames ≤ 480 px; mirrored only by CSS `scaleX(-1)`; `<main>` is inert; one live video track.</li><li>Shutter → Studio: focus on Save; "Photo ready…"; `#live-video.srcObject` is null; **0 live tracks**; the photo is larger than the live frame; saved as "Pencil sketch, {date}".</li><li>Exit Live: tracks stopped, inert removed, focus back on the Go Live that opened it, "Camera off.".</li><li>**Esc order:** the Add sheet closes first (focus back on Add Filter, camera still on), then Live exits.</li><li>Go Live from the Studio returns to the Studio's Go Live.</li></ul> | pass |
| `live-filters` ×7 | <ul><li>**Swap vs add:** a chip changes the selected filter; Add Filter stacks (announced "Glow added. 2 of 3 filters."; focus on the new pill). Live order is left → right; the Studio shows the top filter first. Actions only on the selected pill; only valid moves; Remove only with ≥ 2 filters.</li><li>**Reorder:** announces "Noir moved down. Order: …", and focus stays on the move button (or the other one).</li><li>**Remove + Undo** puts the filter back in its place ("Pencil is back.").</li><li>**Limit 3:** Add Filter is `aria-disabled` with the description "Up to 3 filters."; pressing it gives the limit message in the live region and the status line.</li><li>**In-use chip:** `aria-disabled`, `.is-in-use`, description "Already one of your filters"; pressing it changes nothing and announces why.</li><li>**Polaroid:** changing a chip to Polaroid moves it to the top with the message; Polaroid has no move buttons; nothing moves above it; new filters go under it; Strength help "The white frame always shows in full"; the live canvas is framed.</li><li>**Strength (Studio):** `aria-valuetext` "{Label} strength {v} percent", output and pill text. At **0 % the canvas equals the unfiltered photo exactly**; at 50 % it lies between.</li><li>**Shutter with 2 filters** → Save → "Pencil + Glow photo, {date}", `style` = glow, layers [pencil 100, glow 70]; card name; detail "Pencil 100 % + Glow 70 % · {date}". Edit Again restores both filters and focuses the top pill.</li><li>The stack is shared between Live and the Studio and survives a reload.</li></ul> | pass |
| `live-video` ×9 | <ul><li>**Photo/Video switch:** Record label, `.shutter--video`, Sound shown (off), hidden again in Photo.</li><li>**Record ≥ 1 s:** timer (`role=timer`) and "Recording started."; Photo/Video and Sound locked with the "Not available while recording" description.</li><li>**Stop → review:** focus on the title; "Recording stopped, N seconds."; info "0:01 · About … MB · Pencil · No sound".</li><li>**Save:** a video item (`video/webm`, ≥ 1000 ms, thumb JPEG, no original) titled "Pencil video, {date}". The card has `.card--video`, the play badge, its duration and a spoken name. The detail view shows the video, no Edit Again or Compare, and the "Pencil 100 % · 0:01 · {date}" line. Download gives `.webm`/`.mp4`.</li><li>**< 1 s** → "That video was too short to keep.", no review, nothing saved.</li><li>**Download** → Discard becomes "Close", with no discard toast.</li><li>**Discard → Undo** reopens the same clip. Esc in the review = Discard, and Live stays open.</li><li>**No space** (`estimate` stubbed): Save `aria-disabled`, `role=alert` text, Download primary and focused.</li><li>**Sound** (fake mic): "Sound on.", audio track live, review says "Sound"; the mic is released in Photo mode and on exit; Sound is off again next time.</li><li>**Exit while recording** → the review opens first → Save → then Live exits, with 0 tracks and focus on Go Live.</li><li>**Export** zip has `videos/Pencil video, ….webm` and the JSON lists it.</li></ul> | 8 pass + **1 expected fail: BUG G-01** |
| `live-a11y` ×8 | <ul><li>**axe** (WCAG 2.0/2.1 A + AA) on `#live` (Adjust closed and open), `#add-dialog` and `#review-dialog`, at 390×844 and 1280×800, light and dark, with an in-use chip present: **0 violations of any impact**.</li><li>Selecting each pill doesn't move the tray.</li><li>The collapsed sheet doesn't scroll at 375×667.</li><li>Camera denied (`NotAllowedError` forced) → "Camera is blocked…" with Choose Photo Instead, and the shutter disabled.</li><li>Screenshots.</li><li>**Exit Live reachable with Adjust open:** 390×844 passes.</li></ul> | pass + **2 expected fails: BUG G-02** (320×568, 375×667) |
| `watchdog` (+1) | Dev `__hang` as a **live** layer → `EngineTimeoutError {live, consecutive:1}` after ≈ 4 s (3.9–8 s window); the next frame is dropped while loading; frames resume after the restart; `liveTimeouts` = 1 | pass |
| `wave-f` (7 updated) | Updated for decisions G-D5 and flows.md §2.4:<ul><li>`pickGroup` = show the group and tap its first chip.</li><li>The legend is "Style for {Label}".</li><li>Showing a group changes no filter, starts no render and announces nothing ("… selected" is retired).</li><li>No "last used in group"; Reset now also sets Strength to 100.</li><li>Edit Again focuses the top pill.</li><li>Delete focus (F-01) and page height (F-02) now pass with no `test.fail`.</li></ul> | pass |
| Wave D specs | load, styles, save-gallery, leak, quota, db-upgrade, a11y-keyboard, opencv-api | pass |

### Test-side fixes made during this run (no app files touched)
- `util.mjs`: `trackRenders` now also wraps `renderStack` (skipping live frames), and `settle()` compares the last render with `state.stack` (`state.style` no longer exists).
- `aria-disabled` controls are pressed with the keyboard or `force`, because Playwright 1.65 treats them as disabled for clicks. In the app they stay pressable, as intended.
- The live watchdog test first waits for Studio renders to finish; otherwise its stuck frame is dropped at once.

### Bugs (Wave G)
- **`BUG G-01` (medium) — suspected owner: web-platform-engineer.**
  - Steps: Go Live → Video → Record 1.3 s → **Exit Live** → the review opens → **Discard** → Live closes → press **Undo** on "Video discarded".
  - Expected: the clip comes back (flows.md §2.12: a clip is never thrown away silently; Discard offers Undo).
  - Actual: nothing happens and the clip is lost. The toast's `onAction` releases the URLs and reopens the review only `if (L.open)` (`src/app.js` ~1683). Live has already closed because of the pending exit.
  - The same applies when the review opened after the page was hidden and Live was then exited.
  - Browser: Chrome stable (system), Playwright 1.65.2. Evidence: `live-video` › "Undo after Discard…" (`test.fail`).
  - Possible fix: when Live is closed, reopen the review on its own, or don't offer Undo after the exit path.
- **`BUG G-02` (medium) — suspected owner: Sable (`src/styles.css`, Live sheet).**
  - Steps: 320×568 or 375×667 → Go Live → **Adjust**.
  - Expected: Exit Live stays tappable, and the sheet stays inside the viewport.
  - Actual: the sheet grows (Sable's 55dvh decision) and covers Exit Live: `elementFromPoint` at Exit's centre returns `#style-group`. At 320×568 the sheet's top is at **−28 px**, so the group switch is cut off (screenshot `size-320x568-adjust-open.png`).
  - Esc still exits, but touch users must close Adjust first. 390×844 is fine.
  - Evidence: `live-a11y` › "Exit Live stays tappable…" (`test.fail` for 320 and 375).
- **`BUG G-03` (low) — suspected owner: web-platform-engineer or Sable.**
  - The pill's computed accessible name is "Glow **,** filter 2 of 2, strength 100 %", with a space before the comma.
  - Cause: `.layer-pill__select` is a grid (`styles.css:683`), so its spans become block-level grid items and Chrome joins them with spaces.
  - Screen readers will pause slightly differently than Wren's copy; not serious, and axe doesn't flag it.
  - Possible fixes: put the name and the hidden ", filter …" text in one inline wrapper that is the grid item, or set `aria-label` to the exact text (still WCAG 2.5.3-safe, because it starts with the visible label).
  - The tests accept both forms for now.

### Observations (no bug filed)
- **O-G1:** In landscape 844×390 the settings panel (always open on "wide") holds only the group switch, chips and Strength; Detail, Contrast and Reset are reached by scrolling `#live-sheet` (`overflow-y: auto`). Reachable, but easy to miss. For Sable and Wren.
- **O-G2:** Video detail playback was checked only as `src = blob:…`. Headless Chrome doesn't prove the clip decodes or plays.

### Not verified here (Wave G)
1. **Firefox and Safari:** not installed, and the Playwright browser download is blocked. Unverified there:
   - `MediaRecorder` `video/mp4;codecs=avc1` (Safari)
   - `captureStream()`
   - the "Video isn't available" path
   - `facingMode`/flip
   - `inert`
   - `<dialog>` Esc behaviour
2. **Real OpenCV.js 4.13.0:** live-frame speed (≤ ~60 ms per style at 480 px; Digicam first; a 3-filter stack estimated at ~85 ms), heap over a long live session (~300 frames), and how stacks really look. The stub's fps (~12) and its 1 KB heap mean nothing.
3. **Real cameras and microphones:** only Chrome's fake devices were used. Not tested:
   - permission prompts that are ignored
   - microphone denied, none or busy
   - a camera unplugged mid-session (`ended`)
   - 2+ cameras and Flip
   - front/back detection
   - the slow-device note (< 8 fps for 3 s)
   - the 50 s warning and the 60 s auto-stop, which ran only as code paths
4. **iOS:** drawing frames from a hidden `<video>` (Sable's item 7), `playsinline`, and pausing on `visibilitychange`. `requestVideoFrameCallback` is not used (rAF only).
5. A screen-reader pass of Live: VoiceOver or NVDA, manual.

### Test-code changes this wave
- New specs: `tests/e2e/go-live.spec.mjs` (replaces the deleted `camera.spec.mjs`), `tests/e2e/live-filters.spec.mjs`, `tests/e2e/live-video.spec.mjs`, `tests/e2e/live-a11y.spec.mjs`, and the helper file `tests/e2e/live-helpers.mjs`.
- New unit tests: `tests/unit/stack.test.mjs`, `tests/unit/engine-stack.test.mjs`.
- Extended: `tests/unit/worker.test.mjs`, `tests/unit/db.test.mjs`, `tests/unit/contrast.test.mjs`, `tests/e2e/util.mjs`, `tests/e2e/watchdog.spec.mjs`, `tests/e2e/wave-f.spec.mjs`.
- Config: `tests/playwright.config.mjs` (microphone permission).
- Screenshots: `tests/screenshots/wave-g/`.
- `tests/helpers/mock-cv.mjs` and `tests/fixtures/opencv-stub.js` needed no change: both already have channel-generic 4-channel `addWeighted`, 1-channel `resize` and `convertTo` (checked by the stack tests).
