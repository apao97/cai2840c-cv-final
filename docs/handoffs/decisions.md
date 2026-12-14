# Cross-team decisions

Owner: orchestrator. Each entry names the decision, the reason, and who it affects. The fixed decisions in `CLAUDE.md` (static Netlify site, OpenCV.js 4.13.0 in one classic worker, IndexedDB `sketch-studio`, plain HTML/CSS/JS) are not repeated here.

| ID | Date | Decision | Reason | Affects |
|---|---|---|---|---|
| D-01 | 2026-12-05 | **The orchestrator built every wave itself** and wrote a hand-off per role in `docs/handoffs/`. Wave order and file ownership were kept. | The Agent tool was not available in this session (the orchestrator ran as a subagent), so experts could not be launched. | all |
| D-02 | 2026-12-05 | Ship the **official single-file `opencv.js` 4.13.0**, fetched at Netlify build time by `scripts/fetch-opencv.sh`. The build fails if the file is missing, < 1 MB or HTML, and warns if it is > 10 MB. | `netlify-static-hosting` contract. The slim split build stays the documented fallback (new folder name, never overwrite). | netlify, webassembly |
| D-03 | 2026-12-05 | Readiness = `Module.onRuntimeInitialized`, **or** `cv.Mat` already present after `importScripts`, **or** `cv.then(callback)`. Never `await cv`. The first one to fire wins. | The 4.13.0 build couldn't be inspected here; this covers every known build shape. | webassembly |
| D-04 | 2026-12-05 | Worker messages get **additive** fields: `ready.version`, `ready.heapBytes`, `result.ms`, `result.heapBytes`, `error.fatal`. The contract fields are unchanged. | The leak test needs heap numbers. Repair shows the engine version and render time. `fatal` lets the engine respawn after OOM/abort. | webassembly, web-platform, qa |
| D-05 | 2026-12-05 | `engine.render()` **copies** the input ImageData before transferring it (`{transfer:true}` opts out). `{supersede:false}` keeps Save renders from being dropped by latest-wins. Superseded renders reject with `StaleRenderError`, which the UI ignores. The Save render's watchdog is 30 s; previews keep 15 s. | Prevents detached-buffer bugs in UI code. A 2048 px render has ~6× the pixels of an 800 px preview. | webassembly, web-platform |
| D-06 | 2026-12-05 | Dev-only `__hang` and `__throw` styles exist **only** when the worker URL has `?debug=1` (set when the page URL has `?debug=1`). Test hooks are on `window.__sketchStudio` only in that mode. | The watchdog e2e test needs a stuck job. Production code paths are unchanged. | webassembly, web-platform, qa |
| D-07 | 2026-12-05 | New files `src/zip.js` (Export as a store-only .zip, no library) and `favicon.svg` are **owned by web-platform-engineer**. | Not in the ownership table. Export must work with no third-party code. | web-platform, meta-agent (add to table) |
| D-08 | 2026-12-05 | Glass alpha **0.80 light / 0.82 dark** (the skill draft said 0.55). Accent blue and red are **fill-only** colours, never text on glass. The focus ring is `#0050a8` (light) or `#5eb0ff` (dark) plus a halo. | 0.55 fails 4.5:1 for secondary text over a dark photo. Accent and red text reach only ~3–3.7:1 on the worst backdrop (computed; `tests/unit/contrast.test.mjs`). | Sable, web-platform |
| D-09 | 2026-12-05 | Delete = remove at once + **6 s Undo**, committed on timeout or `pagehide`. Reset App Data and Delete Oldest 10 use a confirm dialog with **Cancel** as the default focus. | HIG forgiveness: Undo for reversible actions, confirmation for irreversible bulk ones. | Wren, web-platform |
| D-10 | 2026-12-05 | Page **CSP** only on `/` and `/index.html`: `default-src 'self'`, with `blob:` for images, `mediastream:`/`blob:` for media, and `'unsafe-eval' 'wasm-unsafe-eval'` in `script-src`. No COOP/COEP. | Enforces "no request leaves the origin". The eval allowances cover browsers that apply the page policy to the worker, where OpenCV.js (Emscripten/embind) needs them. Unverified with real OpenCV. | netlify, qa |
| D-11 | 2026-12-05 | Pencil contrast pivots on white paper (`out = 255 − α·(255 − x)`, α 0.6→1.2→2.5). Charcoal tone = `0.6·gray + (70→100)`, plus fixed-seed paper grain. | Keeps "higher Contrast = darker lines, whiter paper" true at both ends, and keeps output deterministic. Constants are untuned (no real renders possible here). | opencv-js |
| D-12 | 2026-12-05 | Tests live in `tests/` with their own `package.json` (Playwright, fake-indexeddb). There is **no `package.json` at the repo root**. | Keeps Netlify's build to the single fetch step (Netlify runs `npm install` only when the base directory has a package.json). | qa, netlify |
| D-13 | 2026-12-05 | A test-only **OpenCV stub** (`tests/fixtures/opencv-stub.js`) is served only when `OPENCV_STUB=1`. Stub results are reported separately from real-OpenCV results. | Real OpenCV and Playwright browsers could not be downloaded here (proxy 403). The stub lets the UI, worker, engine and DB wiring be tested in the preinstalled Chrome. | qa |

## Sign-off notes
- `SIGN-OFF Design: accepted` — flows, states (empty, loading, error, permission) for every screen, tokens for light and dark with computed contrast ≥ 4.5:1, and reduced-motion/transparency fallbacks (`docs/design/`).
- `SIGN-OFF Build: accepted with one caveat` — every box is ticked by static checks, unit tests and stub e2e in Chrome. Caveat: real OpenCV.js 4.13.0 rendering has not run anywhere yet. Follow-up for qa-test-engineer: run `npm run test:e2e` with the real file on a normal machine.
- `SIGN-OFF Test: partial` — verified: watchdog, two-tab upgrade, quota, keyboard, 12-MP downscale (Chrome, stub). Not verified here: heap plateau with real Wasm, screen reader, Firefox, Safari. Follow-ups: qa-test-engineer (real-OpenCV e2e on chromium/firefox/webkit, VoiceOver/NVDA pass); opencv-js-expert (tune constants on real photos).
- `SIGN-OFF Deploy: not started` — waiting for Allison's go-ahead. No site was created or deployed.

## Wave F — Y2K and Retro filters, LensLab Studio (2026-12-05)
- F-D1: 12 new styles in two new groups (Y2K, Retro) per `docs/handoffs/F-contract.md`; params shape unchanged, per-style slider labels.
- F-D2: App display name is **LensLab Studio**. IndexedDB name stays `sketch-studio` (renaming would orphan saved galleries); repo name unchanged.
- F-D3: Slider values are remembered per style (`styleParams[id]`); unused styles start at 50/50; Reset affects only the current style.
- F-D4: Digicam date stamp uses `file.lastModified` (uploads) or capture time (camera) and is saved with the item.
- F-D5: Save title is "{Label} {noun}, {D Mon YYYY}"; db fallback "Untitled"; "Comic dots photo" accepted.
- F-D6: Polaroid output may exceed 2048 px because of its border; the stage may change shape for Polaroid (QA O-2 accepted).
- F-D7: Ink Lines-mode Contrast stays stepped (1/2/3 px).
- F-D8: "sketch engine" → "image engine"; side pane widened to 380 px.
- Sign-off: Design accepted. Build accepted pending real OpenCV.js 4.13.0 run. Test: 92/92 unit, 34/34 e2e against the stub; real-OpenCV checks (`e2e/opencv-api.spec.mjs`) still to run.

## Wave H (2026-12-12)
- Architecture: docs/architecture.md; binding contract and decisions H-D1…H-D12: docs/handoffs/H-contract.md §6.
- H-D12: model licences at /vendor/LICENSES-models.txt.

## Wave H3 / checkpoint 5 (2026-12-13)
- H3-D1: The palette is computed in the worker as part of `renderScene` when `scene.analyze.palette` is set ('photo' = input, 'result' = final pre-X-ray image); no new worker message. In Live it is requested at most once a second. `cv.kmeans` (KMEANS_PP_CENTERS, 3 attempts, `setRNGSeed` when present) with a deterministic JS k-means fallback; output sorted by share, ties by hex.
- H3-D2: Look buttons take their name from the visible text (WCAG 2.5.3 label in name); "Replaces your filters." is the accessible description (supersedes the aria-label wording in flows §7.10).
- H3-D3: Share links: `'z'` + base64url(deflate-raw) or `'j'` + base64url(JSON); refused above 2,000 characters. A `#r=` link pasted into an open tab is handled on `hashchange` as well as on load.
- H3-D4: Recipes strip the Digicam date stamp text; Save as Recipe from the detail sheet uses the item's full scene.
- H3-D5: Boomerang copies ≤ 120 frames (first 6 s) into ≤ 480 px canvases; Speed re-records while playing at the new rate (flat memory). Sound is always dropped. A saved gallery video opens in the review sheet with Save hidden until a new clip is made.
- H3-D6: Python bridge `python/lenslab_recipe.py` ports pencil, ink, charcoal, sepia, noir, pixel, blueprint, linework with the same slider mapping; other styles and browser-only effects are skipped with a warning.
- Sign-off CP5: 182/182 unit, 96/96 Chromium e2e against the OpenCV stub, 7/7 Python unittest, axe 0 serious/critical. Real OpenCV.js + models still to be checked on the live site.

## Wave I / Fast mode (2026-12-14)
- I-D1: Live gets a GPU path. With Fast mode on, each display frame goes <video> → WebGL 2 texture → one of three fragment shaders (vhs, sketch, dots) → result canvas (recorded) → display canvas. The worker isn't used for those frames. This doesn't break the "no OpenCV on the main thread" rule, because WebGL isn't OpenCV.
- I-D2: Face mask: YuNet runs in the worker through a new `detectFaces` message, on ≤ 320 px frames, at most 10 times a second with one request in flight. The mask quad is eased toward each detection (k = 0.35 per frame) and dropped after 0.5 s with no face.
- I-D3: Mask convention: PNG eyes 40 % down, at 35 % and 65 % across. The user's PNG is ≤ 2 MB, PNG only, scaled to ≤ 1024 px, and stored as the `fastMaskPng` setting. The default is assets/masks/heart-shades.png (original art).
- I-D4: The Fast shutter saves straight to the gallery (with Undo) and stays in Live, because the GPU look can't be re-applied in the Studio. Fast items save `layers: [{style:'fast-<kind>'}]`, so they get no Edit Again. Fast videos record the GPU canvas.
- I-D5: Compare and X-ray are hidden in Fast mode. The switch is locked while recording, since the frame size would change. Without WebGL 2, or after a lost context, the app falls back to the worker filters and says so in the Lab.
- Licensing: the shaders and renderer have no third-party code. YuNet is MIT. MIT and Apache 2.0 cover copyright, and Apache 2.0 also has a contributor patent grant. Neither guarantees freedom from every patent.
- Sign-off: 187/187 unit, 103/103 Chromium e2e (OpenCV stub; real WebGL 2 in headless Chrome), axe 0 serious/critical.

## Wave J / more Face sparkle kinds and split effects (2026-12-14)
- J-D1: Eight new Face sparkle kinds (OVERLAY_KINDS, now 12) are drawn procedurally in the worker on an OffscreenCanvas 2D context (src/fx/overlays.js), using only lines, arcs, polygons, gradients and plain text, in face-local units (1 = eye distance) so they rotate and scale with the head. The kinds are wings, badges, viewfinder, streak, target, meters, scan and visor. The styling is original and generic; no SDK and no copied HUD design. Without OffscreenCanvas the frame is left unchanged.
- J-D2: Strength scales opacity and, gently, size (0.8× to 1×). Viewfinder and Status meters draw at the frame edges, so they show even with no face in view. Meters show only generic measures (face size, picture brightness, tilt).
- J-D3: With Ghost trails and Face sparkle both on in Live, particles spawn along the recent path of each face, in proportion to how far it moved. They last 14–26 frames, are capped at 120, use the kind's colours, and are kept in the Live session state only.
- J-D4: Person & background gains a Background treatment, `split.bg` = none | dim | mono | scan. It is applied per pixel with weight (1 − mask), so the person stays sharp and the edge follows Edge softness. It is saved in scenes and recipes, and appears in the recipe summary.
- J-D5: No face data is stored. Positions are smoothed per Live session, cleared on exit, and never saved.
- Sign-off: 192/192 unit, 108/108 Chromium e2e (OpenCV stub; drawing covered by unit tests and checked visually in Chrome), axe 0 serious/critical. Real-camera look still to be checked on the live site.

## Wave K / Green screen, desktop app, Zoom & Discord (2026-12-14)
- K-D1: Green screen is a scene block (`greenscreen`: key chroma|person, color, tolerance, softness, spill, bg blur|color|image|video, bgColor, filterBg). It keys the camera picture before any other stage. With "Filters on the background too" (the default) the new background is composited before the filters; otherwise it is composited right after them, so the background stays as it is and trails and overlays still draw on top.
- K-D2: The colour key uses distance in the CbCr plane (brightness ignored, so shadows on the backdrop still key), a smoothstep ramp, edge-only 3×3 smoothing, then spill removal of the key's strongest channel. Person cutout reuses PP-HumanSeg, with the mask smoothed in Live session state only. Blur is offered with Person cutout only, because blurring a green backdrop just gives a blurry backdrop.
- K-D3: Picture and video backgrounds stay on the device (IndexedDB settings `gsImage`/`gsVideo`, ≤ 15 MB / 60 MB). Each render gets the frame drawn to cover the frame size, as a transferred `background` ImageData. Recipes carry the settings, never the files; without the file the background colour is used.
- K-D4: Fast mode supports the colour key in the shader, with the same CbCr maths. The background stays unfiltered, and Blur maps to Colour there.
- K-D5: The desktop app is an installable PWA: manifest with 192/512 and maskable icons, and a service worker (vendor cache-first, everything else network-first with an offline fallback). It is registered on https only and never in `?debug=1` test runs.
- K-D6: Video calls: a browser can't create a system camera, so the Live result canvas (no Compare, no X-ray) is streamed at 30 fps to a same-origin Output Window (`output.html`). OBS Studio's built-in Virtual Camera (GPL-2.0, external, not bundled) captures it for Zoom and Discord. Documented in the app's "Zoom & Discord" guide and docs/zoom-discord.md with official OBS and web.dev sources.
- Sign-off: 200/200 unit, 116/116 Chromium e2e (colour key checked end to end through the worker; GPU key checked visually), axe 0 serious/critical.

## Wave L / Camera quality and Live sharpness (2026-12-14)
- L-D1: The camera is asked for 1920×1080 at 30 fps, then 1280×720 at 30 fps, then 640×480, then any camera (src/live-quality.js `CAMERA_STEPS`). Every value is `ideal`, so most cameras simply pick their closest mode; the smaller steps run only after OverconstrainedError, NotReadableError, AbortError or TypeError. A blocked or missing camera is never asked twice. Source: MDN MediaTrackConstraints (ideal vs exact).
- L-D2: Worker frames are no longer a fixed ~480 px (G-contract §5 updated). The size comes from the ladder 360/480/640/800/960/1280. It starts from the device's cores and memory and is capped by the picture's shown long edge in device pixels (object-fit: contain × devicePixelRatio, read every second so moving between screens counts), with a 480 px floor for recordings and the Output Window. It is never larger than the camera frame.
- L-D3: The size adapts once a second from capacity (1000 / average ms per frame), not from the frame rate seen, so a slow camera doesn't look like a slow device. It steps down after 2 seconds below 14, and that size becomes a ceiling until the filters change. It steps up after 4 seconds at 36 or more. Fast mode uses the ladder 720/960/1280/1600/1920 (down below 45, up at 110), starting at the shown size. Sizes never change while recording.
- L-D4: Frames are paced by the camera. With requestVideoFrameCallback, a frame is filtered only when the camera has a new one, so a 120 Hz screen doesn't redo the same frame. If the callbacks stop for 400 ms, pacing falls back to every display frame. Frames are downscaled with imageSmoothingQuality 'medium'.
- L-D5: The studio preview stays ≤ 800 px (contract), and the saved image ≤ 2048 px. Everything still runs on the device; no face or person data is kept.
