# Test report — Photo-to-Sketch Studio

Owner: qa-test-engineer. Date: 2026-12-05. Environment: cloud build sandbox (Linux, Node 22.23.5, Google Chrome stable preinstalled at `/usr/bin/google-chrome`).

## Summary
| Suite | Where | Result |
|---|---|---|
| Unit + contract tests (`tests/unit/*.test.mjs`, node:test) | executed here | **47 / 47 pass** |
| End-to-end (`tests/e2e/*.spec.mjs`, Playwright) in system Chrome with the **OpenCV stub** | executed here | **16 / 16 pass** |
| End-to-end with the **real OpenCV.js 4.13.0** | not executed here | **Not verified here** |
| Firefox / WebKit projects | not executed here | **Not verified here** |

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
| `db-upgrade` ×2 | Other tab opens v2 → this tab closes, banner "updated in another tab", no block; Reset while another tab holds the DB → "Close other Sketch Studio tabs" banner, then reload | pass | — |
| `quota` | CDP `Storage.overrideQuotaForOrigin` 4 KB → Save shows "Storage is full…" with Open Repair | pass | — |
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
