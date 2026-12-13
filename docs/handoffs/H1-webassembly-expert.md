## HANDOFF — webassembly-expert — Wave H1 (+ H2 model loader): renderScene, sessions, models
Status: done for my files. The unit suite is not all green because of failures in other owners' files (see "How I checked it").
Files changed: `src/engine.js`, `src/sketch.worker.js`, `src/fx/models.js` (new)

### Exact API — engine (`src/engine.js`)
```js
import { SketchEngine, MESSAGES, LIVE_TIMEOUT_MS /*4000*/, RENDER_TIMEOUT_MS /*15000*/, MAX_LAYERS /*3*/ } from './engine.js';

// Unchanged: resolve with a bare ImageData
engine.render(style, params, imageData, { timeoutMs, supersede, transfer })
engine.renderStack(layers, imageData, { timeoutMs, live, supersede, transfer })

// New: resolves with an OBJECT, not a bare ImageData
const { imageData, extras } = await engine.renderScene(scene, imageData,
  { live = false, sessionId, frameIndex = 0, timeoutMs, supersede = true, transfer = false });
//   scene: deep-copied at call time (structuredClone). Needs scene.layers with 1–3 entries,
//          otherwise it rejects with RenderError MESSAGES.badStack before anything is sent.
//   extras: null or { palette?, faces?, maskCoverage?, trail? }. trail is an RGBA ImageData (H-D11).
//   sessionId: keys the worker's per-session state. Omit it for a one-off photo render (no state kept).
//   frameIndex: integer ≥ 0 (living grain phase). Default timeout: 4 s if live, else 15 s.
//   Live semantics are identical to renderStack. A frame that arrives while busy or not ready
//   rejects StaleRenderError {live, dropped}; a live timeout restarts the worker
//   (EngineTimeoutError {live, consecutive}); every live error has err.live = true.
engine.resetSession(sessionId)   // fire-and-forget; a worker restart clears all sessions anyway

// Models (H2, H-D7)
const { model, path } = await engine.loadModel('pphumanseg');   // or 'yunet', or the .onnx file name
engine.cancelModel('pphumanseg') // → true if a load was pending; that load rejects AbortError
engine.addEventListener('progress', (e) => e.detail)   // { model, loaded, total } in bytes
engine.addEventListener('model', (e) => e.detail)      // { model, state:'lost', reason, message }
engine.fx   // from 'ready': { loaded:[urls], failed:{url:text}, renderScene:boolean }
```
loadModel rejections:
| err.name | err.reason | Meaning | UI (H-D7) |
|---|---|---|---|
| `ModelLoadError` | `network` | fetch failed, HTTP error or wrong byte count | revert the switch, offer retry |
| `ModelLoadError` | `engine` | engine failed or not ready, unknown model, or the FS write failed | revert the switch |
| `AbortError` | `cancelled` | `cancelModel` was called (switch turned off) | ignore |

Other loadModel behaviour:
- loadModel is outside the render queue and has no watchdog, so renders keep running during a download.
- Calling loadModel again for a name that is already loading returns the same promise.
- After a worker restart, the engine reloads every loaded model on its own (from Cache Storage, with no new download). If that reload fails, the engine emits `model` {state:'lost'} so the UI can turn the switch off.
- `cancelModel` also stops that silent reload.

### Exact API — worker messages (`src/sketch.worker.js`)
| Direction | Message |
|---|---|
| page → worker | `{type:'renderScene', id, scene, imageData, live, sessionId, frameIndex}` |
| worker → page | `{type:'result', id, imageData, ms, heapBytes, extras?}`. `extras.trail.data.buffer` is transferred alongside the image buffer. |
| page → worker | `{type:'resetSession', sessionId}` (no reply) |
| page → worker | `{type:'loadModel', id, model}` · `{type:'cancelModel', model}` |
| worker → page | `{type:'progress', model, loaded, total}` · `{type:'modelLoaded', id, model, path}` · `{type:'modelError', id, model, reason, message}` |
| worker → page | `ready` gains `fx: {loaded, failed, renderScene}` (an additive field, D-04) |

How the worker handles these messages:
- **Script loading.** After `styles.js`, the worker loads `FX_SCRIPTS` in this order: `models, views, temporal, segment, face, palette, scene`. `scene.js` comes last because it looks the other modules up. Every one is optional: a 404 or a script error is recorded in `fx.failed` and that feature stays off, while `render` and `renderStack` keep working. While temporal, segment, face and palette don't exist yet, each worker start makes 4 requests that return 404. That costs a little and causes no harm.
- **Ready timing.** `ready` is posted only after every script has loaded.
- **renderScene validation.**
  - `scene.layers` follows the renderStack rules: 1–3 layers, known ids, unique ids, Polaroid moved to the top.
  - When `split.on`, `split.subject` follows the same rules, and Polaroid inside it is rejected with badStack (§2c, H-D4: styles are unique per side).
  - Unknown keys pass through untouched.
  - If `self.renderScene` is missing and the scene has no Lab feature on, the worker falls back to `applyStack`. Otherwise it returns the error "Lab effects aren't available…".
  - Dev only (`?debug=1`): a `__hang` or `__throw` layer works in renderScene too.
- **What renderScene receives.** `self.renderScene(cv, imageData, scene, {sessionId, frameIndex, live, state})` may return an ImageData or `{imageData, extras}`.
- **Sessions.** Kept in a `Map` (LRU, at most 4). An evicted or reset state is disposed:
  - `state.dispose()` is called if it exists.
  - Any value with `.delete()` (Mat, MatVector, Net) is deleted, walking plain objects up to 3 levels deep, so `state.<stage>.<mat>` is covered as `fx/scene.js` documents.
  - Calls without a sessionId get a temporary state that is disposed after the job.

### Exact API — `src/fx/models.js` (worker, `self.FX.models`)
`MODELS` · `CACHE_NAME = 'lenslab-models-v1'` · `load(name, {signal?, onProgress?, cv?}) → Promise<path>` · `cancel(name)` · `path(name)` · `isLoaded(name)`.

Load sequence:
1. Read from Cache Storage. The cache key is the URL, so the file name is part of the key.
2. If not cached, `fetch('/vendor/models/<file>')` and stream it, posting progress at most once per 64 KiB or 100 ms, plus a final message.
3. Check the byte count. For progress, the known sizes (232,589 B / 6,163,938 B) are always used as `total`, because `content-length` can be missing or be the compressed size.
4. Put the downloaded file into the cache (best effort; quota errors are ignored).
5. `cv.FS_createDataFile('/', file, bytes, true, false, false)`, once per worker.

Paths: `/face_detection_yunet_2023mar.onnx` and `/human_segmentation_pphumanseg_2023mar.onnx`. Use them with `cv.readNetFromONNX(path)` / `cv.FaceDetectorYN.create(path, …)`. Source URLs and sizes are exactly as routed from netlify-static-deploy-expert.

What I did:
- Added `renderScene`, `resetSession`, `loadModel` and `cancelModel` to the engine, sharing the queue, supersede, live-drop and watchdog paths with `render` and `renderStack`.
- Added to the worker: optional fx script loading, per-session LRU state with recursive disposal, scene validation, the model messages, and extras/trail transfer.
- Wrote `src/fx/models.js` (Cache Storage → fetch with progress → size check → FS).
- `render` and `renderStack` behave and time out exactly as before.
How I checked it:
- `node --check` passes on all three files.
- `cd tests && npm run -s test:unit`: 127 tests, 120 pass, 7 fail. None of the failures is in my files:
  - #13: the Netlify config test still expects `command = "sh scripts/fetch-opencv.sh"`. netlify-static-deploy-expert added `&& sh scripts/fetch-models.sh`, so the test needs updating.
  - #60, #61, #62, #71, #72, #118: these come from the Draft pack in `styles.js`, which now has 19 styles while the tests expect 15. A Draft style also calls `cv.bilateralFilter`, which `tests/fixtures/opencv-stub.js` does not implement.
  - #4 (worker contract) failed once during my rewrite. I restored the literal `msg.type !== 'render'` and `[out.data.buffer]` it checks for, and it passes now.
- I also ran a throwaway smoke test (outside the repo, deleted afterwards). It used the real worker, `styles.js`, `fx/scene.js`, `fx/views.js` and `fx/models.js` in a Node vm with the OpenCV stub, behind the real engine, with a fake fetch, Cache Storage and FS. It checked:
  - Missing fx files are tolerated, and `engine.fx` is reported.
  - `render` and `renderStack` still work. renderScene resolves `{imageData, extras}`, and a plain scene gives bytes identical to `applyStack`. The `edges` view renders.
  - The validation cases above (duplicates, Polaroid in subject, unknown id, empty) are rejected.
  - The LRU keeps 4 sessions, and an evicted session's nested Mat is deleted. `resetSession` works.
  - A live frame is dropped while another is in flight, and `sessionId`/`frameIndex` reach the worker.
  - Models: the right URL is requested, progress reaches total = 232,589, the file is cached, and a second load does not fetch again. A network failure gives reason `network`, a cancel gives reason `cancelled`, and loading by file name works. After a restart, the model is reloaded silently from the cache with no new fetch.
- The smoke test found one bug, which I fixed. A quick cancel followed by a reload joined the load that was still aborting and got `cancelled`. `cancel()` now drops the in-flight entry immediately.
- Not tested in a real browser: the real `cv.FS_createDataFile`, real Cache Storage and the 4 s live hang. QA should run these on a real build.
Decisions made:
- `renderScene` resolves `{imageData, extras}` (extras is `null` when there are none). `render` and `renderStack` still resolve a bare ImageData.
- All fx scripts are optional, including `scene.js` and `views.js`. A broken feature file must not take every style down with it.
- Model names are `yunet` and `pphumanseg`; the full file names are accepted as aliases. `cancelled` is a third reason code next to `network` and `engine` (H-D7), so the UI can ignore cancellations without treating them as failures.
- No session state survives a worker restart. After a watchdog reset, trails start again from empty.
Needs from: web-platform-engineer — Use `renderScene` for Studio and Live:
  - Read `.imageData` from the result object.
  - Give each Live session or photo its own `sessionId`, and call `resetSession` on a new photo, camera flip or Live exit.
  - Pass `frameIndex` on Live frames and on the shutter frame.
  - For the shutter render only, keep `extras.trail` (H-D11).
  - Model switches: show the size, call `loadModel` and show `progress` events. On reasons `network`/`engine`, revert the switch. Call `cancelModel` when the switch is turned off. Listen for `model` {state:'lost'}.
Needs from: opencv-js-expert — `fx/segment.js` and `fx/face.js` should get model paths through `self.FX.models.path('pphumanseg' | 'yunet')`. If the path is null, the stage is skipped. Keep Net and FaceDetector objects under `state.<stage>` (or in a module-level cache with its own dispose), so eviction frees them. Also, the Draft styles use `cv.bilateralFilter`, which the test stub lacks (see QA below).
Needs from: qa-test-engineer — Fix the test side:
  - Update #13 for the new build command, and update the 15-style tests (#60–62, #71, #72, #118) to 19 styles. Add `bilateralFilter` to `tests/fixtures/opencv-stub.js`.
  - Add `/src/fx/*.js` to the vm worker harness `FILES` if you want scene coverage there.
  - New unit tests could cover: renderScene object result, the 4-session LRU with dispose, resetSession, loadModel progress/network/cancel, and silent reload after restart.
  - Browser checks on the real build: model download, cache, FS and the live 4 s watchdog via renderScene.
Open questions for orchestrator: none

- Follow-up (X-ray): `runJob` in `src/sketch.worker.js` now transfers `extras.final.data.buffer` (the un-viewed result when `scene.view` is `edges`/`luma`) the same way as `extras.trail`. Duplicate buffers are skipped, nothing else changed. `node --check` OK; unit tests 126/127 pass, and the only failure is #13 (Netlify build-command test, QA side).
