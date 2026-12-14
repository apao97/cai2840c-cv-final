# Expert Roster — Photo-to-Sketch Studio

> **App display name: LensLab Studio** (decision F-D2, Wave F). "Photo-to-Sketch Studio" remains the team and project name in these files. The IndexedDB database stays `sketch-studio`. Wave F added 12 Y2K/Retro filters ([F-contract](handoffs/F-contract.md)); Wave G added Live mode, filter stacks and video recording ([G-contract](handoffs/G-contract.md)). No roles changed. web-platform-engineer also owns `src/style-catalog.js`, `src/zip.js`, `favicon.svg` and `src/recorder.js`.

> **Project decision (fixed):** everything runs in the browser and is deployed on **Netlify as a static site**: no servers, no serverless functions, no API keys. **OpenCV.js** does the computer vision, **WebAssembly** makes it fast and runs inside a **Web Worker**, and **IndexedDB** keeps the scan library (the sketch gallery).
>
> This file defines the team of expert agents that will design, build, test and deploy the app. Research behind each role is in docs [01](01-opencv-js-functions-and-loading.md)–[05](05-troubleshooting-hangs.md).

---

## 1. The team (10 agents)

| # | Agent (id) | Persona | Required? | One-line job description |
|---|---|---|---|---|
| 1 | `orchestrator` | — | **Required** | Runs the team: turns the brief into a plan, assigns tasks, sets the order of hand-offs, resolves conflicts between experts, and signs off each phase against the acceptance checklist. |
| 2 | `meta-agent` | — | **Required by brief** | Designs and maintains the agents themselves: writes and tunes each agent's prompt, skills and tool access, checks that no two agents duplicate work, and adds or retires roles when the plan changes. |
| 3 | `opencv-js-expert` | — | **Required** | Owns the computer vision: the 15 styles (pencil, ink and charcoal sketches plus 12 Y2K/Retro filters) and filter stacks with per-layer strength (`self.applyStack`), slider-to-parameter mapping, and correct `cv.Mat` creation and deletion. |
| 4 | `webassembly-expert` | — | **Required** | Owns the runtime: loading the pinned OpenCV.js 4.13.0 build, readiness and timeouts, the Web Worker protocol, Wasm memory discipline, and the watchdog that restarts a stuck or out-of-memory worker. |
| 5 | `indexeddb-expert` | — | **Required** | Owns the scan library: database schema and versioned migrations, atomic save/delete transactions for original and sketch image files, settings and history, storage quota, persistence and export. |
| 6 | `ui-designer-apple-liquid-glass` | **Sable** | **Required by brief** | Designs the look: an Apple-style Liquid Glass visual language (translucent layered panels, depth, motion, typography, light/dark), delivered as design tokens and CSS that still pass contrast checks. |
| 7 | `ux-designer-apple-hig` | **Wren** | **Required by brief** | Designs how it works: Apple Human Interface Guidelines-style flows for upload → camera → style → adjust → save → gallery, plus empty, loading, error and permission states, and accessibility. |
| 8 | `web-platform-engineer` | — | Browser-only need | Builds the page itself in plain HTML/CSS/JS: file input, webcam capture (`getUserMedia`), canvas preview and downscaling, debounced sliders, object URLs, and wiring the UI to the worker and database modules. |
| 9 | `netlify-static-deploy-expert` | — | Browser-only need | Gets it live on Netlify: publish folder, `netlify.toml`/`_headers` (caching, `application/wasm`, Permissions-Policy), the OpenCV file-size strategy (under Netlify's 10 MB guidance), HTTPS and deploy previews. |
| 10 | `qa-test-engineer` | — | Browser-only need | Proves it works: test plan, automated browser tests, memory-leak and hang tests, IndexedDB upgrade/quota tests, cross-browser checks, and the Chrome DevTools recovery guide for users and graders. |

### Roles deliberately left out (static Netlify site, browser-only)
Backend/API engineer, database administrator (server DB), authentication/identity, cloud DevOps (containers, Kubernetes), serverless-functions developer, API-key/secrets management, and ML model training. **None of these apply:** nothing runs on a server, no data leaves the device, and OpenCV's filters need no trained model. Security and privacy are handled by `netlify-static-deploy-expert` (headers) and `web-platform-engineer` (camera permissions), and the project report by `orchestrator` with input from all agents.

---

## 2. Skills and who shares them

**Legend.** ● = owns the skill (accountable) · ○ = uses or reviews the skill.
**Columns:** ORC orchestrator · META meta-agent · CV opencv-js-expert · WASM webassembly-expert · IDB indexeddb-expert · SABLE ui-designer · WREN ux-designer · WEB web-platform-engineer · NET netlify-static-deploy-expert · QA qa-test-engineer

### 2.1 Skill matrix

| Skill | ORC | META | CV | WASM | IDB | SABLE | WREN | WEB | NET | QA |
|---|---|---|---|---|---|---|---|---|---|---|
| **S1** Project planning & task routing | ● | ○ | | | | | | | | |
| **S2** Agent design (prompts, skills, tool access) | ○ | ● | | | | | | | | |
| **S3** Acceptance criteria & sign-off | ● | | | | | | ○ | | | ○ |
| **S4** OpenCV.js image processing API | | | ● | ○ | | | | | | ○ |
| **S5** Sketch-style algorithms (pencil / ink / charcoal) | | | ● | | | ○ | ○ | | | ○ |
| **S6** `cv.Mat` lifecycle & leak-free code | | | ● | ● | | | | | | ○ |
| **S7** OpenCV.js loading & readiness | | | ○ | ● | | | | ○ | ○ | |
| **S8** WebAssembly runtime & memory model | | | ○ | ● | | | | | | ○ |
| **S9** Web Worker architecture & messaging | | | ○ | ● | ○ | | | ○ | | ○ |
| **S10** Hang recovery (watchdog, restart, timeouts) | | | | ● | ○ | | ○ | ○ | | ● |
| **S11** IndexedDB schema, versions & migrations | | | | | ● | | | | | ○ |
| **S12** IndexedDB transactions & Blob storage | | | | | ● | | | ○ | | ○ |
| **S13** Storage quota, persistence & export | | | | | ● | | ○ | | | ○ |
| **S14** Apple Liquid Glass visual design (tokens, CSS) | | | | | | ● | ○ | ○ | | |
| **S15** Apple HIG interaction & flow design | | | | | | ○ | ● | ○ | | |
| **S16** Accessibility (contrast, keyboard, reduced motion/transparency) | | | | | | ● | ● | ○ | | ○ |
| **S17** Plain HTML/CSS/JS (no framework, no build step) | | ○ | | | | ○ | | ● | ○ | |
| **S18** Camera & canvas (`getUserMedia`, downscale, `toBlob`) | | | ○ | | | | ○ | ● | | ○ |
| **S19** Browser performance (debounce, preview vs. full size) | | | ○ | ○ | | | ○ | ● | | ○ |
| **S20** Netlify static hosting (`netlify.toml`, `_headers`) | ○ | | | ○ | | | | | ● | ○ |
| **S21** Asset delivery (MIME types, caching, 10 MB file limit) | | | | ○ | | | | | ● | ○ |
| **S22** Browser testing & Chrome DevTools debugging | | | ○ | ○ | ○ | | | ○ | ○ | ● |
| **S23** Technical writing (docs, report, user help) | ● | ○ | ○ | ○ | ○ | ○ | ○ | ○ | ○ | ○ |
| **S24** OpenCV.js in general + `cv.dnn` models (skill `opencv-js`) | | | ● | ○ | | | | ○ | | |
| **S25** OpenCV for Python (skill `opencv-python`) | | | ● | | | | | | | ○ |
| **S26** scikit-image analysis and metrics (skill `scikit-image`) | | | ○ | | | | | | | ● |
| **S27** Pillow imaging (skill `pillow-imaging`) | | | ● | | | | | | | ○ |
| **S28** TensorFlow.js, reference only (skill `tensorflow-js`) | | | ○ | | | | | ● | | |
| **S29** Ultralytics YOLO, offline only: AGPL-3.0 (skill `ultralytics-yolo`) | | | ● | | | | | | | |
| **S30** Skill creation and evals (skill `skill-creator`) | | ● | | | | | | | | |

### 2.2 What each skill means and who shares it

| Skill | What it covers | Shared by |
|---|---|---|
| S1 Planning & routing | Break work into tasks, order dependencies, assign owners, track status | orchestrator, meta-agent |
| S2 Agent design | Write each agent's role prompt, skill list, tools and hand-off rules; spot overlap or gaps | meta-agent, orchestrator |
| S3 Acceptance & sign-off | Definition of done per phase; final checklist (works offline from the network, gallery survives refresh, deploys on Netlify) | orchestrator, ux-designer (Wren), qa-test-engineer |
| S4 OpenCV.js API | Exact signatures, constants (`COLOR_RGBA2GRAY`, `ADAPTIVE_THRESH_MEAN_C`), type rules (8-bit single-channel inputs, odd kernel sizes) | opencv-js-expert, webassembly-expert, qa-test-engineer |
| S5 Sketch algorithms | Colour-dodge pencil, Canny/adaptive-threshold ink, blended charcoal; mapping **Detail** and **Contrast** sliders to parameters | opencv-js-expert, Sable, Wren, qa-test-engineer |
| S6 Mat lifecycle | `delete()` every `Mat`/`Size`/`MatVector` in `finally`; copy pixels out before deleting | opencv-js-expert, webassembly-expert, qa-test-engineer |
| S7 Loading & readiness | `Module.onRuntimeInitialized` in the worker, load timeout, never `await cv`, version pinning (4.13.0) | webassembly-expert, opencv-js-expert, web-platform-engineer, netlify-static-deploy-expert |
| S8 Wasm runtime | Linear memory that only grows, detached buffers after growth, single-thread build (no COOP/COEP) | webassembly-expert, opencv-js-expert, qa-test-engineer |
| S9 Worker messaging | Classic worker + `importScripts`, `matFromImageData` in / `ImageData` out, transferables, "latest request wins" | webassembly-expert, opencv-js-expert, indexeddb-expert (if saving from the worker), web-platform-engineer, qa-test-engineer |
| S10 Hang recovery | Watchdog → `terminate()` → respawn; load timeouts; blocked-DB message; in-app Repair panel | webassembly-expert, qa-test-engineer, indexeddb-expert, Wren, web-platform-engineer |
| S11 Schema & migrations | `sketch-studio` v1 stores (`sketches`, `images`, `settings`, `history`), `onupgradeneeded` fall-through migrations, `onblocked`/`onversionchange` | indexeddb-expert, qa-test-engineer |
| S12 Transactions & Blobs | One `readwrite` tx per save; create Blobs **before** the tx; `QuotaExceededError`; revoke object URLs | indexeddb-expert, web-platform-engineer, qa-test-engineer |
| S13 Quota & persistence | `navigator.storage.estimate()` / `persist()`, eviction rules (incl. Safari 7-day), export/backup UX | indexeddb-expert, Wren, qa-test-engineer |
| S14 Liquid Glass visuals | Translucent layered materials (`backdrop-filter`), depth and specular highlights, system-font type scale, colour tokens, light/dark | Sable, Wren, web-platform-engineer |
| S15 HIG interaction | Clear hierarchy, one primary action per screen, direct manipulation of sliders with live preview, standard gestures and feedback, plain-language errors | Wren, Sable, web-platform-engineer |
| S16 Accessibility | WCAG contrast on glass surfaces, keyboard and screen-reader support for sliders and gallery, `prefers-reduced-motion`, `prefers-reduced-transparency` fallbacks | Sable, Wren, web-platform-engineer, qa-test-engineer |
| S17 Plain web stack | Static files only (HTML, CSS, ES modules + one classic worker); no framework or bundler needed | web-platform-engineer, meta-agent, Sable, netlify-static-deploy-expert |
| S18 Camera & canvas | HTTPS-only camera, permission and error states, stop tracks, downscale to ≤ 2048 px, JPEG/PNG encoding | web-platform-engineer, opencv-js-expert, Wren, qa-test-engineer |
| S19 Browser performance | Debounced sliders, small previews and full-size saves, no main-thread OpenCV, measuring with the Performance panel | web-platform-engineer, opencv-js-expert, webassembly-expert, Wren, qa-test-engineer |
| S20 Netlify hosting | Publish directory, `netlify.toml`, `_headers`, deploy previews, cache invalidation on deploy | netlify-static-deploy-expert, orchestrator, webassembly-expert, qa-test-engineer |
| S21 Asset delivery | `opencv.js` size vs. Netlify's 10 MB guidance, `application/wasm`, versioned `/vendor/opencv-4.13.0/` with long immutable caching, automatic Brotli/gzip | netlify-static-deploy-expert, webassembly-expert, qa-test-engineer |
| S22 Testing & DevTools | Automated browser tests (e.g. Playwright), leak and hang tests, two-tab DB upgrade test, simulated storage quota, Application → IndexedDB / Storage / Clear site data | qa-test-engineer + every engineer agent |
| S23 Technical writing | Docs, README, final project report, in-app help text | all agents; orchestrator assembles |
| S24 OpenCV.js + dnn | General OpenCV.js know-how and ONNX models through `cv.dnn` (YuNet, PP-HumanSeg, NanoDet-Plus); the app stays pinned to 4.13.0 | opencv-js-expert, webassembly-expert, web-platform-engineer |
| S25 OpenCV for Python | `cv2` for the Python recipe bridge and offline checks of the web pipelines | opencv-js-expert, qa-test-engineer |
| S26 scikit-image | SSIM/PSNR comparison of web vs Python output, image measurements | qa-test-engineer, opencv-js-expert |
| S27 Pillow | EXIF rotation, resizing, contact sheets for the Python bridge | opencv-js-expert, qa-test-engineer |
| S28 TensorFlow.js | Reference for in-browser ML alternatives; not used at runtime | web-platform-engineer, opencv-js-expert |
| S29 Ultralytics YOLO | Offline comparisons only: AGPL-3.0, so never shipped in the app | opencv-js-expert |
| S30 Skill creation | Create, test and tune the project's own skills | meta-agent |

### 2.3 Skill count per agent
| Agent | Owns ● | Uses/reviews ○ | Total |
|---|---|---|---|
| orchestrator | 3 (S1, S3, S23) | 2 | 5 |
| meta-agent | 2 (S2, S30) | 3 | 5 |
| opencv-js-expert | 7 (S4–S6, S24, S25, S27, S29) | 9 | 16 |
| webassembly-expert | 5 (S6–S10) | 7 | 12 |
| indexeddb-expert | 3 (S11–S13) | 4 | 7 |
| Sable (ui-designer-apple-liquid-glass) | 2 (S14, S16) | 4 | 6 |
| Wren (ux-designer-apple-hig) | 2 (S15, S16) | 8 | 10 |
| web-platform-engineer | 4 (S17–S19, S28) | 10 | 14 |
| netlify-static-deploy-expert | 2 (S20, S21) | 4 | 6 |
| qa-test-engineer | 3 (S10, S22, S26) | 17 | 20 |

The heaviest overlaps are deliberate: **S6 (Mat lifecycle)** is co-owned by the OpenCV.js and WebAssembly experts because leaks are both an API and a memory problem, and **S16 (Accessibility)** is co-owned by Sable and Wren because glass effects are where contrast fails.

---

## 3. Who leads each phase

| Phase | Lead | Core contributors | Output |
|---|---|---|---|
| 0 · Team setup | meta-agent | orchestrator | Agent prompts and skill files built from this roster |
| 1 · Design | Wren (UX) → Sable (UI) | web-platform-engineer, opencv-js-expert (what each style looks like) | Flows, states, Liquid Glass tokens, slider ranges |
| 2 · Build | orchestrator | opencv-js-expert, webassembly-expert, indexeddb-expert, web-platform-engineer | Worker + pipelines, database module, UI shell |
| 3 · Test | qa-test-engineer | all engineers; Wren and Sable for visual and accessibility review | Test report; leak, hang, quota and upgrade tests passing |
| 4 · Deploy | netlify-static-deploy-expert | webassembly-expert (OpenCV assets), qa-test-engineer (smoke test on the live URL) | Live `*.netlify.app` site, headers verified |
| 5 · Wrap-up | orchestrator | all | Final report, README, demo script |

## 4. Working assumptions for the deploy agent
These are defaults until Allison decides otherwise:
- **OpenCV file:** a small Netlify build step downloads the pinned `opencv.js` 4.13.0 into `/vendor/opencv-4.13.0/` at deploy time, so the ~11 MB file never lives in Git. If Netlify rejects the file as too large, the fallback is a slim split build (`core` + `imgproc`, separate `.wasm`). See [04-netlify-deployment.md](04-netlify-deployment.md).
- **Getting it onto Netlify:** Allison imports `apao97/cai2840c-cv-final` from GitHub in the Netlify UI (team `apao97`). Every push to `main` then deploys automatically. The Netlify connector for Claude is an optional alternative.
