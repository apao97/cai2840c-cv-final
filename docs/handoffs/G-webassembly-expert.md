## HANDOFF — webassembly-expert — Wave G: renderStack + live frames
Status: done (the engine and worker side are finished. In a real browser, renderStack only works once opencv-js-expert's `self.applyStack` is in `src/styles.js`.)
Files changed: `src/engine.js`, `src/sketch.worker.js`

### Exact API (for web-platform-engineer, QA)
```js
import { SketchEngine, MESSAGES, LIVE_TIMEOUT_MS /*4000*/, RENDER_TIMEOUT_MS /*15000*/, MAX_LAYERS /*3*/ } from './engine.js';

// Unchanged:
engine.render(style, params, imageData, { timeoutMs, supersede, transfer })   // = stack of 1 at 100 %
engine.ready; engine.restart(); engine.debugHeap();

// New:
engine.renderStack(layers, imageData, { timeoutMs, live = false, supersede = true, transfer = false })
//   layers: 1–3 × { style, params:{detail, contrast, mode?, stampText?}, strength 0–100 }, bottom → top.
//   Each layer and its params are shallow-copied and then structured-cloned. No fields are added or removed.
//   timeoutMs default: 4000 if live, else 15000. Resolves ImageData (bigger when Polaroid is on top).
engine.stats            // { lastRenderMs, lastLiveMs, liveFps, droppedFrames, liveTimeouts }
engine.resetLiveStats() // call on entering/leaving Live
engine.addEventListener('live', (e) => e.detail)
//   detail: {state:'ok', ms, fps} | {state:'error', message} | {state:'timeout', message, consecutive}
```

### Rejections from renderStack (`err.name`; `err.live === true` on every live-frame error)
| name | When | What the UI should do |
|---|---|---|
| `StaleRenderError` + `err.dropped` | live frame sent while a job is in flight or queued, or while the engine is loading or restarting | ignore it (send the next frame) |
| `StaleRenderError` | a newer preview superseded this one (not live) | ignore it, as now |
| `EngineTimeoutError` + `err.consecutive` | live: the frame took over 4 s. The worker is restarted; frames are dropped until `ready`, then flow again | status line `MESSAGES.liveTimeout`. Suggestion: stop Live if `consecutive >= 3` |
| `RenderError` | the style threw, or the stack is invalid (`MESSAGES.badStack`) | live: status line `MESSAGES.liveFail`, no toast or modal |
| `EngineCrashError` / `EngineLoadError` | OOM or abort. The existing auto-restart-once rule applies; a second crash sets the engine to `failed` | the existing banner. Live must stop because the engine is `failed` |
| `EngineResetError` | the job was pending during a restart | ignore it, as now |

Wire message (page → worker): `{type:'renderStack', id, layers, imageData, live}`. The replies are the same as for `render`: `{type:'result', id, imageData, ms, heapBytes}` or `{type:'error', id, message, fatal?}`.

What I did:
- Engine: added `renderStack`, sharing the queue, supersede and transfer logic with `render` through a new `_enqueue`. Live frames are never queued: at most one job is in flight, and every other frame is dropped at once. The live watchdog (4 s) restarts the worker on each timeout without using up the crash auto-restart. The live loop resumes after the new `ready`.
- Engine: added a `live` event, `stats` (fps is a smoothed average over completed live frames; gaps over 2 s are ignored), `resetLiveStats()` and new `MESSAGES`: `liveTimeout`, `liveFail`, `badStack`. The live strings are my wording. Wren can replace them, because the UI should show them through `MESSAGES`.
- Worker: handles `renderStack`. It checks there are 1–3 layers and that every style exists (the unknown-style error lists the known ids). It moves `polaroid` to the top in a stable way (G-contract §2), then calls `self.applyStack(cv, imageData, layers)`. If `applyStack` is missing it returns a clear error. `render` and `renderStack` share one `runJob` that does the size check, transfers the result and detects OOM as fatal.
- Dev only (`?debug=1`): a stack layer of `__hang` or `__throw` runs that dev function directly, so QA can test the 4 s live watchdog without touching `styles.js`.
- Normal renders keep the same timeouts (30 s ready, 15 s render), the same messages and the same behaviour.

How I checked it:
- `node --check` passes on both files. `cd tests && npm run -s test:unit` → 92/92 pass. I did not edit any tests.
- Throwaway smoke scripts (outside the repo, deleted afterwards):
  - Engine with a fake Worker: the `renderStack` message shape is correct, and `stampText`, `mode` and extra layer fields pass through. A busy live frame is dropped and counted. A live error rejects with `live:true`. A live timeout terminates the worker, respawns it and gives `consecutive:1`; frames are dropped until `ready` and then flow again. `render` still sends `type:'render'`. An empty stack is rejected.
  - Worker in a Node `vm` with stubs: polaroid is reordered to the top, params pass through untouched, unknown style and empty stack return errors, and `__throw` is reported.
- Not checked in a real browser yet: it needs `applyStack` and the Live UI. QA should run: live 4 s watchdog with `__hang`, heap plateau over about 300 live frames, and fps at 480 px.
Decisions made:
- Dropped live frames are rejected, not resolved with `null`. That keeps one result type, and the existing UI already ignores `StaleRenderError`.
- Every live timeout restarts the worker (a hang leaves no other way out), and `consecutive` lets the UI give up. "Restart once" means once per stuck frame.
- A Studio preview (supersede) still marks an in-flight live frame stale. In practice Live and the Studio don't render at the same time.
Needs from: web-platform-engineer — drive Live with `requestVideoFrameCallback` or `requestAnimationFrame`: grab a frame of about 480 px and call `engine.renderStack(layers, frame, {live:true, transfer:true})`. Ignore `StaleRenderError`. Show `err.live` errors in `.live__status`. Show "Preview is simplified for speed" when `engine.stats.liveFps < 8`. Call `resetLiveStats()` when entering and leaving Live. For the Shutter, call `renderStack(layers, fullFrame, {supersede:false})` (not live, 15 s).
Needs from: opencv-js-expert — `self.applyStack(cv, imageData, layers)` as in G-contract §4. The worker already validates the layers and puts polaroid on top before calling it, so applyStack can rely on that order.
Needs from: qa-test-engineer — unit tests for `renderStack` (drop while busy, live timeout and resume, `err.live`). Browser tests for the live watchdog (`?debug=1` with layer `__hang`) and for heap over a long live session.
Needs from: ux-designer-apple-hig (Wren) — final copy for `MESSAGES.liveTimeout`, `MESSAGES.liveFail` and `MESSAGES.badStack`. I will drop it in.
Open questions for orchestrator: none

---

## HANDOFF — webassembly-expert — Wave G follow-up: Wren's copy + no duplicate styles (G-D4)
Status: done
Files changed: `src/engine.js`, `src/sketch.worker.js`
What I did:
- `MESSAGES` now uses Wren's final copy:
  - `liveTimeout` = "The preview got stuck, so it restarted."
  - `liveFail` = "A filter hit a problem. Still trying…"
  - `badStack` = "These filters can't be combined. Remove one and try again."
- Worker: a `renderStack` that uses the same style id twice now returns `{type:'error', id, message: <badStack text>}` (G-contract §9 G-D4). A wrong layer count (not 1–3) returns the same text. The engine still rejects a bad count before sending, with `RenderError` + `MESSAGES.badStack`.
- The worker is a classic script and cannot import `MESSAGES`, so it keeps a copy of the badStack text in `BAD_STACK`, with a comment saying to keep the two in sync.
- Unchanged: the duplicate check runs in the worker, as asked, not in the engine. The UI should stop duplicates before they reach the engine; the worker is the safety net.
How I checked it:
- `node --check` passes on both files.
- `cd tests && npm run -s test:unit` → 92 tests: 91 pass, 1 fail. The failure is `contrast.test.mjs` "dark: text on glass … focus ring ≥ 3:1", with the error `missing token glass-bg`. That test reads `src/styles.css`, owned by Sable, which seems to be mid-edit in parallel. It is not related to the engine or worker, and every engine test passes.
Decisions made: one shared text for every stack-shape error (count or duplicate), so the UI shows a single message.
Needs from: ui-designer-apple-liquid-glass (Sable) / qa-test-engineer — fix the `glass-bg` token that `tests/unit/contrast.test.mjs` expects in `src/styles.css`, or update the test.
Needs from: qa-test-engineer — (optional) unit test: a stack with a duplicate style id gives an error whose message equals `MESSAGES.badStack`.
Open questions for orchestrator: none

---

## HANDOFF — webassembly-expert — Wave G follow-up 2: timeout copy
Status: done
Files changed: `src/engine.js`
What I did:
- `MESSAGES.timeout` is now the exact `docs/design/flows.md` §4 `engine.timeout` string: "That took too long, so we restarted the engine. Try a smaller photo or fewer filters." This is also the same text as `engineTimeout` in `src/app.js`.
- I followed flows.md's wording ("restarted the engine"), not the example in the request ("restarted the image engine"). flows.md is the copy source, and this keeps engine.js and app.js identical.
How I checked it: `node --check` on both files passes. `cd tests && npm run -s test:unit` gives 92/92 passing, so the earlier `glass-bg` contrast failure is fixed now too. The engine timeout test compares against `MESSAGES.timeout`, so it follows the new text.
Decisions made: flows.md wins over the paraphrase in the request.
Needs from: none
Open questions for orchestrator: if you want "the image engine" in this sentence, Wren needs to change flows.md §4 and `src/app.js` first. I will match it.
