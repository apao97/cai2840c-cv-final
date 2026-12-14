# Photo-to-Sketch Studio — team guide for Claude Code

CAI2840C computer vision final project. A user uploads a photo or takes one with the webcam, OpenCV.js turns it into a **pencil sketch, ink outline or charcoal drawing** with **Detail** and **Contrast** sliders, and every finished sketch is saved to a gallery (the scan library) that survives a page refresh.

**App display name: LensLab Studio** (decision F-D2). The IndexedDB database stays `sketch-studio` and the repo name is unchanged. Wave F added 12 Y2K/Retro filters with per-style slider labels ([F-contract](docs/handoffs/F-contract.md)). Wave G added Live camera mode with stacks of up to 3 filters, each with its own strength, plus Live video recording ([G-contract](docs/handoffs/G-contract.md)). Wave H added the Draft group (19 styles), the Scene model and the Lab: Living grain, X-ray, Compare, Ghost trails, Person & background, Face sparkle, Colour palette + Looks that match, Recipes (file and `#r=` link, Python bridge in `python/`) and Boomerang & Speed ([architecture](docs/architecture.md), [H-contract](docs/handoffs/H-contract.md)). Wave I added Live **Fast mode**: WebGL 2 shaders (`src/gpu/gl-filters.js`) with a PNG face mask placed by YuNet landmarks. Wave J added 8 procedural Face sparkle kinds (`src/fx/overlays.js`, OffscreenCanvas 2D in the worker), motion particles with Ghost trails, and a Background treatment for Person & background (`split.bg`: none/dim/mono/scan). Wave K added **Green screen** (`src/fx/greenscreen.js`; scene `greenscreen`; `renderScene` takes an optional transferred `background` ImageData), the installable app (`manifest.webmanifest`, `sw.js`, registered on https outside `?debug=1`) and the Output Window (`output.html`) for OBS Virtual Camera in Zoom and Discord (`docs/zoom-discord.md`). Wave L added camera quality: HD camera constraints with fallback and Live frame sizes that follow the shown size (devicePixelRatio) and measured speed (`src/live-quality.js`). Wave M added style `none` (No filter), the quick effects bar, One Euro face smoothing and optional MediaPipe Face Mesh tracking with face mesh effects (`src/face-track.js`, `src/mesh-fx.js`, `scripts/fetch-mediapipe.sh`; scene `mesh`), green screen edge refinement and light wrap, and GPU person cutout in Fast mode (`engine.personMask`). Wave N made the app Photo Booth-like: Start Camera with No filter, a simple Live mode (Effects · Shutter · Controls) and the Effects grid; 14 cute face stickers (`scene.mesh.kinds`) and 12 hand powers with MediaPipe Hands (`src/hand-track.js`, `src/hand-fx.js`; scene `hands`). Wave O added 7 skills (opencv-js, opencv-python, scikit-image, pillow-imaging, tensorflow-js, ultralytics-yolo, skill-creator), **Things** — object effects from NanoDet-Plus in the worker (`src/fx/objects.js`, `engine.detectObjects`, `src/object-fx.js`; scene `objects`) — and `python/lenslab_batch.py` (Pillow batch + contact sheet, cv2.dnn Things, scikit-image SSIM/PSNR compare). Ultralytics YOLO (AGPL-3.0) never ships.

## Fixed decisions (do not revisit)
- **Everything runs in the browser.** Deployed to **Netlify as a static site**: no servers, no Netlify Functions, no API keys, no data leaves the device.
- **OpenCV.js 4.13.0** (pinned by number) does the computer vision. It is WebAssembly and runs in **one classic Web Worker**, so the page never freezes.
- **IndexedDB** database `sketch-studio` keeps the scan library (original + sketch image Blobs, settings, history).
- Plain HTML/CSS/JS with native ES modules; no framework, no bundler.

Research behind every decision: [docs/README.md](docs/README.md). Team definition: [docs/expert-roster.md](docs/expert-roster.md).

## The team
Ten project subagents live in `.claude/agents/`; 30 project skills live in `.claude/skills/<skill-name>/SKILL.md`. Each agent's `skills:` field preloads the skills it owns (●) and uses (○) in the roster's skill matrix.

| Agent | Persona | Job |
|---|---|---|
| `orchestrator` | — | Runs the team: plans waves, launches experts in parallel, routes hand-offs, signs off phases |
| `meta-agent` | — | Builds and maintains the agents and skills themselves |
| `opencv-js-expert` | — | 19 styles + filter stacks + `src/fx/*` in OpenCV.js, slider mapping, Mat hygiene |
| `webassembly-expert` | — | Loading OpenCV.js, the worker and engine, Wasm memory, watchdog |
| `indexeddb-expert` | — | Gallery database: schema, migrations, transactions, quota, export |
| `ui-designer-apple-liquid-glass` | **Sable** | Apple-style Liquid Glass visual design, tokens, `styles.css` |
| `ux-designer-apple-hig` | **Wren** | Apple HIG-style flows, states, copy, interaction accessibility |
| `web-platform-engineer` | — | The page: upload, camera, canvas, sliders, gallery, wiring |
| `netlify-static-deploy-expert` | — | `netlify.toml`, `_headers`, serving opencv.js, live deploy |
| `qa-test-engineer` | — | Tests, leak/hang/quota/upgrade checks, DevTools recovery guide |

## How the team works

### The orchestrator runs experts in parallel
- Start the team with **`claude --agent orchestrator`** so the orchestrator is the main thread and can launch the experts (its `tools` list allows exactly these nine subagents). It also works when delegated to from a normal session.
- The orchestrator splits work into **waves**. Every task in a wave that doesn't depend on another task is launched **at the same time**: several Agent calls in a single message. It waits only between waves.
- Default full-build waves:
  1. **A (parallel):** Wren · opencv-js-expert · webassembly-expert · indexeddb-expert · netlify-static-deploy-expert
  2. **B:** Sable (needs Wren's flows)
  3. **C:** web-platform-engineer (needs A + B)
  4. **D (parallel):** qa-test-engineer, with bug fixes routed to owners in parallel
  5. **E:** netlify-static-deploy-expert deploys → qa-test-engineer smoke-tests the live URL

### Agents hand work to each other through the orchestrator
- Experts **cannot call each other**: only the orchestrator has the `Agent` tool; every expert has `disallowedTools: Agent`.
- Every expert finishes every task with a **HANDOFF block** (format in the `technical-writing` skill), saves it to `docs/handoffs/<wave>-<agent>.md`, and returns it to the orchestrator.
- When a hand-off says `Needs from: <agent> — <request>`, the orchestrator starts that agent with the request, the relevant decisions and file paths. Nothing passes agent-to-agent directly.
- An agent never edits a file another agent owns; it asks for the change in its hand-off and the orchestrator routes it.
- The orchestrator records cross-team decisions in `docs/handoffs/decisions.md`.

## Shared contracts (what lets experts build in parallel)

### File ownership
| Path | Owner |
|---|---|
| `index.html`, `favicon.svg`, `src/app.js`, `src/camera.js`, `src/image-input.js`, `src/style-catalog.js`, `src/zip.js`, `src/recorder.js`, `src/live-quality.js`, `src/face-track.js`, `src/mesh-fx.js`, `src/hand-track.js`, `src/hand-fx.js`, `src/object-fx.js` | web-platform-engineer |
| `src/engine.js`, `src/sketch.worker.js` | webassembly-expert |
| `src/styles.js` (style functions run in the worker), `src/gpu/gl-filters.js` (Fast mode shaders) | opencv-js-expert |
| `src/db.js` | indexeddb-expert |
| `src/styles.css`, `docs/design/visual-spec.md` | Sable |
| `docs/design/flows.md` | Wren |
| `netlify.toml`, `_headers`, `scripts/fetch-opencv.sh`, `scripts/fetch-models.sh`, `scripts/fetch-mediapipe.sh` | netlify-static-deploy-expert |
| `tests/`, `docs/test-report.md` | qa-test-engineer |
| `.claude/`, `docs/expert-roster.md`, this file's team section | meta-agent |
| `README.md`, `docs/final-report.md`, `docs/handoffs/decisions.md` | orchestrator |

### Interfaces
- **OpenCV path:** `/vendor/opencv-4.13.0/opencv.js`, fetched at Netlify build time (not committed).
- **Worker messages:** page → `{type:'render', id, style, params:{detail, contrast, mode?, stampText?}, imageData}` or `{type:'renderStack', id, layers, imageData, live?}`; worker → `{type:'ready'}`, `{type:'fatal', message}`, `{type:'result', id, imageData}`, `{type:'error', id, message}`. Image buffers are transferred.
- **engine.js:** `engine.ready`, `engine.render(style, params, imageData, {timeoutMs})`, `engine.renderStack(layers, imageData, {timeoutMs, live})`, `engine.restart()`, `engine.stats`, `live` events.
- **styles.js:** `self.STYLES` with 20 style ids (No filter `none`, 3 sketch, 6 Y2K, 6 Retro, 4 Draft — [F-contract](docs/handoffs/F-contract.md), [H-contract](docs/handoffs/H-contract.md) §1a), each `(cv, imageData, params) → ImageData`; `self.applyStack(cv, imageData, layers)` for 1–3 layers `{style, params, strength}` ([G-contract](docs/handoffs/G-contract.md)).
- **db.js:** `saveSketch` (optional `title`, `layers`, video items with `mediaType:'video'`), `listSketches`, `getImage`, `renameSketch`, `deleteSketch`, `getSettings`, `setSetting`, `exportAll`, `storageInfo`, `requestPersistence`, `resetAll`, plus `canFit`, `layersOf`, `mediaTypeOf`, `sceneOf`, `videoExtension`; recipes `getRecipes`, `saveRecipe`, `deleteRecipe`; optional `scene` and `palette` on save.
- **Things (Wave O):** `engine.detectObjects(imageData)` → worker `{type:'detectObjects', id, imageData}` → `{type:'result', id, objects}` (`[{cls,label,score,x,y,w,h}]` normalized, `null` if the finder isn't loaded).
- **Fast mode (Wave I/M):** `engine.personMask(imageData)` → `{mask: Uint8Array(192²), size}` (Wave M); `engine.detectFaces(imageData)` → worker `{type:'detectFaces', id, imageData}` → `{type:'result', id, faces}` (YuNet landmarks, `null` if the finder isn't loaded). GPU rendering happens on the page (WebGL 2, not OpenCV); the mask PNG convention is eyes 40 % down at 35 %/65 % across.
- **Scenes (Wave H):** `renderScene {id, scene, imageData, live, sessionId, frameIndex}` → `{imageData, extras}`; `scene.analyze = {palette:'photo'|'result'}` asks for `extras.palette` (never saved). Recipes: `src/recipe-link.js`, schema `recipes/recipe.schema.json`.
- **Sliders:** two per style, 0–100, default 50, higher = more; labels differ per style (`src/style-catalog.js`). Each layer also has a Strength 0–100 %.
- **Images:** preview ≤ 800 px, saved ≤ 2048 px; original JPEG q0.9, sketch PNG, thumb JPEG ~320 px.

## Rules for every agent
- Delete every `cv.Mat`/`cv.Size`/`MatVector` in a `finally`; no OpenCV on the main thread.
- Never `await` non-IndexedDB work inside an IndexedDB transaction.
- No third-party runtime requests; everything is served from the site's own origin.
- Cite official docs for platform facts; mark anything unverified.
- Deploying or changing the Netlify site needs the user's go-ahead.

## Running locally
Serve the repo root over `http://localhost` (for example `npx netlify dev`, which also runs the OpenCV fetch script), never `file://`.

## Notes on the agent files
- Frontmatter follows the official Claude Code docs: https://code.claude.com/docs/en/sub-agents and https://code.claude.com/docs/en/skills.
- `netlify-static-deploy-expert` lists `mcp__Netlify__*` in `tools`; that resolves only if a Netlify MCP server named `Netlify` is configured in your Claude Code. Without it, the agent gives manual import steps instead.
