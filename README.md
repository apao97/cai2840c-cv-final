# LensLab Studio (CAI2840C computer vision final project)

A camera-and-photo lab that runs **entirely in your browser**. Upload a photo or go **Live** with your webcam, stack up to three filters, add computer-vision effects, and save photos and videos to a gallery that survives a page refresh. Your photos never leave your device.

**What it does**
- **19 styles in four groups**, each with two sliders and a Strength: Sketch (Pencil, Ink, Charcoal), Y2K (Digicam, Flash, Webcam, Glow, Glitch, Cross-process), Retro (Polaroid, Sepia, VHS, 8-bit, Comic dots, Noir) and Draft (Blueprint, Linework, Crosshatch, Stipple).
- **Camera-first, like Photo Booth:** press Start Camera and you're live with no filter. Tap **Effects** for a grid of live previews: cute face stickers (bunny ears, heart eyes, flower crown, bubble gum…), hand **Powers** (energy orbs, lightning, drawing in the air, fire, pinch stars…), **Things** (show the camera a cup, a pet, a snack or a phone and it gets a name tag, a crown, hearts or a neon glow), glow effects, Y2K & retro looks and sketches. Turn on as many as you like; **Controls** shows every slider and the Lab.
- **Quick effects:** No filter (your real picture), Fast mode, Green screen and Face effects are one tap away above the filters.
- **Live camera** with stacks of up to 3 filters, photo capture and video recording. It asks for a Full HD camera at 30 fps (falling back to 720p or less), and sizes the live picture for your screen's pixel density and your device's speed, so it stays sharp without dropping frames.
- **Lab effects:**
  - Living grain: film grain that moves.
  - X-ray: edge and brightness views.
  - Compare: a split-wipe between the photo and the result.
  - Ghost trails: optical-flow motion trails.
  - Person & background: separate filters for each, using PP-HumanSeg segmentation.
  - Face sparkle: 12 overlays that follow faces, using YuNet face detection. Retro & Y2K: Sparkles, Pixel hearts, Chrome frame, Spotlight, Stars & wings, Badge stickers, Viewfinder, Light streaks. Sci-fi: Target brackets, Status meters, Scan grid, Visor bar. All are drawn from plain geometry (lines, arcs, polygons, gradients, text) on the device. With Ghost trails on too, small sparks trail behind moving faces in Live.
  - Person & background can also Dim, desaturate (Mono) or put Scan lines on the background while the person stays sharp.
  - Colour palette: k-means main colours, plus "Looks that match" presets.
- **Sharing:** save a look as a **recipe**, download it as a `.lenslab.json` file or copy a share link (`#r=…`; it shares settings, never photos). The same recipe runs in **Python/OpenCV** ([`python/`](python/README.md)).
- **Boomerang & Speed:** make a new clip from a recording (forward and back, or 0.5×/2×), re-encoded on the device.
- **Green screen:** swap your background for a blur, a colour, or your own picture or video. Use a colour key (green or blue backdrop, with spill removal) or a person cutout (no backdrop needed). It works with every filter and in Fast mode, and is saved in recipes. Picture and video files stay on your device.
- **Desktop app and video calls:** install LensLab as an app (Chrome, Edge, Safari's Add to Dock). It then works offline. Press **Output Window** in Live, and OBS Studio's free Virtual Camera can bring the picture into Zoom and Discord. Guide: [`docs/zoom-discord.md`](docs/zoom-discord.md).
- **Fast mode (GPU):** in Live, three WebGL 2 shaders written for this project (VHS glitch with Bayer dithering, Sketch, Pointillist) run at the display's frame rate, with an optional **PNG face mask** (your own PNG, or the built-in Heart Shades) placed from YuNet's eye landmarks. Without WebGL 2 the app keeps the regular filters.

**How it's built**
- **Computer vision:** [OpenCV.js](https://docs.opencv.org/4.13.0/) **4.13.0** (OpenCV compiled to WebAssembly) in one Web Worker, so the page never freezes. ONNX models run with `cv.dnn` (`FaceDetectorYN`, `readNetFromONNX`).
- **Storage:** IndexedDB database `sketch-studio` (image and video Blobs, settings, recipes).
- **Hosting:** a static site on Netlify. No servers, no functions, no API keys.
- Plain HTML, CSS and JavaScript (ES modules); no framework and no bundler.

Design and research: [`docs/README.md`](docs/README.md) · architecture [`docs/architecture.md`](docs/architecture.md) · flows [`docs/design/flows.md`](docs/design/flows.md) · visual spec [`docs/design/visual-spec.md`](docs/design/visual-spec.md) · decisions [`docs/handoffs/decisions.md`](docs/handoffs/decisions.md) · tests [`docs/test-report.md`](docs/test-report.md).

## How it works
```
Upload / webcam ─► downscale (≤ 2048 px save, ≤ 800 px preview, ~480 px Live) ─► engine.js ─postMessage─► sketch.worker.js
                                                                                  ▲  watchdog          │ opencv.js 4.13.0 (Wasm)
Canvas preview ◄──────────────── {imageData, extras} (transferred) ──────────────┘                     │ styles.js + fx/*: Scene pipeline
Save ─► toBlob / MediaRecorder ─► db.js: one IndexedDB transaction ─► Gallery         segment → layers → trails → faces → view (+ palette)
```

| File | What it does |
|---|---|
| `index.html`, `src/app.js` | Page and UI wiring (upload, Live, filters, Lab, gallery, review sheet, Repair panel) |
| `src/scene.js` | The Scene model: one JSON shape for edits, saved items and recipes; strict recipe validation |
| `src/ui/lab-panel.js`, `src/ui/lab-h2.js`, `src/ui/lab-h3.js`, `src/ui/wipe.js` | Lab rows (Looks, Motion, People, Colour, Share) and the Compare wipe |
| `src/ui/palette.js` | "Looks that match" rules (palette statistics → presets), as data |
| `src/recipe-link.js` | Recipe files and `#r=` share links (deflate + base64url, 2,000-character cap) |
| `src/fx/greenscreen.js`, `src/ui/lab-gs.js` | Green screen: colour key, spill removal, person cutout, new backgrounds; Lab rows |
| `manifest.webmanifest`, `sw.js`, `icons/` | Installable app: manifest, offline service worker, icons |
| `output.html`, `src/output.js` | Output Window for OBS Studio's Virtual Camera (Zoom, Discord) |
| `src/face-track.js`, `src/mesh-fx.js`, `src/ui/lab-mesh.js` | Face tracking (One Euro smoothing, MediaPipe Face Mesh), face effects and cute stickers |
| `src/hand-track.js`, `src/hand-fx.js` | Hand tracking (MediaPipe Hands, gestures) and hand powers |
| `src/fx/objects.js`, `src/object-fx.js` | Things: NanoDet-Plus object finding in the worker (decode + NMS) and the object effects |
| `src/live-quality.js` | Camera resolution steps, shown-size and frame-rate rules for Live picture size |
| `src/gpu/gl-filters.js`, `src/ui/lab-fast.js` | Fast mode: WebGL 2 renderer and shaders, mask placement, Lab rows |
| `assets/masks/heart-shades.png` | Default face mask (original art, made for this project) |
| `src/video-fx.js`, `src/recorder.js` | Boomerang & Speed re-encoding; canvas recording |
| `src/image-input.js`, `src/camera.js`, `src/zip.js` | Decode and downscale photos, webcam capture, `.zip` export |
| `src/engine.js`, `src/sketch.worker.js` | Loads OpenCV in a classic worker; render queue, sessions, models, watchdog, restart |
| `src/styles.js` | The 19 style pipelines and filter stacks (every `cv.Mat` deleted in `finally`) |
| `src/fx/*.js` | Scene pipeline: `segment` (PP-HumanSeg, background treatment), `temporal` (motion trails, Farneback flow), `face` (YuNet), `overlays` (procedural face overlays and motion particles), `views` (X-ray), `palette` (k-means), `objects` (NanoDet-Plus), `models` (ONNX loader) |
| `src/db.js` | IndexedDB schema v1: save/list/delete, recipes, quota, export, reset |
| `src/styles.css` | Liquid-Glass-style design tokens and components (light and dark) |
| `netlify.toml`, `_headers`, `scripts/fetch-opencv.sh`, `scripts/fetch-models.sh` | Netlify build (OpenCV.js and the three ONNX models, SHA-256 checked) and headers |
| `recipes/` | Recipe JSON Schema (2020-12) and example recipes |
| `python/` | `lenslab_recipe.py`: apply a recipe with cv2 (8 styles); `lenslab_batch.py`: batch a folder with Pillow, contact sheet, Things with cv2.dnn, SSIM/PSNR compare with scikit-image |
| `tests/` | Unit, contract and Playwright end-to-end tests |

## Run it locally
You need a local web server. Opening `index.html` from disk (`file://`) won't work, because workers and the camera need a real origin.

1. Download OpenCV.js and the two models once. They are not committed to Git and land in `vendor/` (about 10–11 MB for OpenCV.js, plus 6.4 MB of models):
   ```sh
   sh scripts/fetch-opencv.sh && sh scripts/fetch-models.sh
   ```
2. Start a server from the repo root. Either of these works:
   ```sh
   node tests/serve.mjs            # http://localhost:8080 (applies the same headers as Netlify)
   npx netlify dev                 # Netlify CLI (run the fetch script first)
   ```
3. Open <http://localhost:8080>. The camera works on `localhost` and on HTTPS sites.

### Run the tests
```sh
cd tests
npm install
npm run test:unit                  # 47 unit + contract tests (Node only, no browser)
npx playwright install             # one-time browser download
npm run test:e2e                   # end-to-end tests with real OpenCV (Chromium, Firefox, WebKit)
```
See [`docs/test-report.md`](docs/test-report.md) for what has been verified and what still needs a run with the real OpenCV file.

## Deploy on Netlify
The repo is ready to import. Each push to `main` deploys, and pull requests get deploy previews.

1. Sign in at <https://app.netlify.com> → **Add new site → Import an existing project → GitHub**, then pick `apao97/cai2840c-cv-final`.
2. Use these build settings. `netlify.toml` already sets them, so the form should fill itself in:

   | Setting | Value |
   |---|---|
   | Branch to deploy | `main` |
   | Base directory | *(leave empty: repo root)* |
   | Build command | `sh scripts/fetch-opencv.sh` |
   | Publish directory | `.` |
   | Functions directory | *(none)* |
   | Environment variables | none needed (`OPENCV_VERSION=4.13.0` is set in `netlify.toml`) |
3. Deploy. The build log should show a line like `[fetch-opencv] opencv.js 4.13.0: 10xxxxxx bytes`. The build **fails on purpose** if the download is missing or smaller than 1 MB.
4. Check the live site at `https://<name>.netlify.app`:
   - The camera permission prompt appears (HTTPS).
   - DevTools → Network → `opencv.js` shows status 200, `content-encoding: br` (or gzip) and `cache-control: public, max-age=31536000, immutable`.
   - A second visit loads OpenCV from disk cache, and app changes from a new deploy show without clearing the cache.

**If the deploy fails on file size:** Netlify notes that files over 10 MB may fail to upload, and `opencv.js` is close to that. If the upload fails, switch to a slim split build (`core` + `imgproc`, separate `.wasm`) in a **new** folder such as `vendor/opencv-4.13.0-slim/`. See `.claude/skills/asset-delivery/SKILL.md`.

## If something goes wrong: the Repair panel
Click **Repair** (wrench, top right). Each tool works on its own:

| Problem | Use |
|---|---|
| Stuck on "Updating…", or sketches stopped working | **Restart Engine**. This starts a fresh worker with fresh memory. |
| "Storage is full" | **Delete Oldest 10**, or **Export Gallery** and then delete |
| Worried the browser will clear the gallery | **Protect My Gallery** (asks for persistent storage) and **Export Gallery** (downloads a `.zip` of every original, sketch and a `sketches.json`) |
| Gallery won't load, or a banner asks you to close other tabs | Close other Sketch Studio tabs, then reload |
| Everything is broken | **Reset App Data** deletes the database and reloads. Export first if you can. |

The app recovers by itself in several cases. A render that takes longer than 15 s is stopped and the engine restarts. If OpenCV doesn't load within 30 s, you see a message with Reload. A database upgrade blocked by another tab shows a banner instead of an endless spinner.

## Recovery with Chrome DevTools
Open DevTools with **F12**, **Ctrl+Shift+I** (Windows/Linux) or **Cmd+Option+I** (macOS), then open the **Application** panel.

1. **Look at the gallery data:** Application → **IndexedDB** → `sketch-studio`. Selecting it shows the version (1). Click a store (`sketches`, `images`, `settings`, `history`) to see its rows. The view isn't live, so click **Refresh** after the app changes data.
2. **Delete one bad record:** select the row → **Delete selected**. To empty a store, use **Clear object store**.
3. **Fix a stuck or corrupted database:** close every other Sketch Studio tab, select `sketch-studio` → **Delete database**, then reload. The app recreates it empty.
4. **See storage use or test a full disk:** Application → **Storage** shows usage against the quota. Tick **Simulate custom storage quota** to try the "Storage is full" message.
5. **Reset everything:** Application → **Storage** → tick IndexedDB (plus Cache storage and Unregister service workers) → **Clear site data**. This deletes the gallery.
6. **OpenCV won't load:** Network tab → find `opencv.js` and check that it returned 200 at full size. Tick **Disable cache** and reload.
7. **Tab frozen:** Chrome Task Manager (**Shift+Esc** on Windows/Linux, or ⋮ → More tools → Task manager) → End process.
8. **Camera blocked:** click the site-settings icon left of the address → Camera → Allow → reload.

More detail: [`docs/05-troubleshooting-hangs.md`](docs/05-troubleshooting-hangs.md). Sources: [Chrome DevTools: IndexedDB](https://developer.chrome.com/docs/devtools/storage/indexeddb), [Application panel](https://developer.chrome.com/docs/devtools/application).

## Privacy
Images and videos are processed and stored only in your browser (IndexedDB on this device). The site makes no requests to other origins: OpenCV.js and the face, person and object models are served from the site itself, and faces and objects are found on the device with nothing saved. A recipe link carries only filter settings, never a photo. Browsers may clear stored data under storage pressure, and Safari may clear it after 7 days without a visit, so use **Export Gallery** to keep copies.

## Credits and licences
- **OpenCV / OpenCV.js 4.13.0**: Apache License 2.0. <https://opencv.org>
- **YuNet** face detector (`face_detection_yunet_2023mar.onnx`, OpenCV Zoo): MIT License.
- **PP-HumanSeg** person segmentation (`human_segmentation_pphumanseg_2023mar.onnx`, OpenCV Zoo, from PaddleSeg): Apache License 2.0.
- **MediaPipe Face Mesh** (npm `@mediapipe/face_mesh` 0.4.1633559619, Google): Apache License 2.0. Loaded from this site only when Detailed face tracking is turned on; pinned by SHA-512 in `scripts/fetch-mediapipe.sh`. The face mesh effects drawn on top are this project's own.
- **MediaPipe Hands** (npm `@mediapipe/hands` 0.4.1675469240, Google): Apache License 2.0. Loaded from this site only when a hand power is used; pinned by SHA-512 in `scripts/fetch-mediapipe.sh`. The powers drawn on top are this project's own.
- **NanoDet-Plus** object detector (`object_detection_nanodet_2022nov.onnx`, OpenCV Zoo): Apache License 2.0. 80 everyday objects (COCO classes); the Things effects drawn on top are this project's own.
- **One Euro filter** (face smoothing): the algorithm from Casiez, Roussel & Vogel, CHI 2012; implemented from the paper.
- **Test photo** `tests/fixtures/face-astronaut.jpg`: NASA portrait of Eileen Collins (public domain), as shipped in scikit-image's `data.astronaut()`.
- **Fast mode** uses no third-party code: the shaders and the WebGL 2 renderer are this project's own, and WebGL 2 is a browser API. The Heart Shades mask is original art drawn for this project.
- The three ONNX models come from [OpenCV Zoo](https://github.com/opencv/opencv_zoo), pinned by SHA-256. The deployed site serves their full licence texts at `/vendor/LICENSES-models.txt` (written by `scripts/fetch-models.sh`).
