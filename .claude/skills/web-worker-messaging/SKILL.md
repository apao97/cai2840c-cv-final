---
name: web-worker-messaging
description: The message protocol between the page and the OpenCV Web Worker — classic worker, matFromImageData in, ImageData out, transferable buffers, request ids and latest-request-wins. Use when writing engine.js or sketch.worker.js, or calling the engine from UI code.
---

# Web Worker architecture & messaging (S9)

Owner: webassembly-expert · Also used by: opencv-js-expert, indexeddb-expert, web-platform-engineer, qa-test-engineer

## Shape
One long-lived **classic** worker `src/sketch.worker.js` (classic so `importScripts` can load the UMD opencv.js). The page talks to it only through `src/engine.js`.

## Messages (contract)
| Direction | Message |
|---|---|
| worker → page | `{type:'ready'}` · `{type:'fatal', message}` |
| page → worker | `{type:'render', id, style, params:{detail, contrast, mode?, stampText?}, imageData}` (any of the 15 style ids in `docs/handoffs/F-contract.md` §1; = a stack of 1 at 100 %) |
| page → worker | `{type:'renderStack', id, layers:[{style, params, strength}], imageData, live?:boolean}` (G-contract §3) |
| worker → page | `{type:'result', id, imageData}` · `{type:'error', id, message}` (same replies for both requests) |

- Additive fields from decision D-04 (`ready.version`, `result.ms`, `error.fatal`, …) may appear; the contract fields above never change.
- The worker answers `renderStack` with `self.applyStack(cv, imageData, layers)` from `src/styles.js` (skill `sketch-style-algorithms`). The old `render` must keep working.
- Returned ImageData may be **larger** than the input (Polaroid border). Size canvases from the reply.

- Pass `imageData` with its buffer in the **transfer list**: `postMessage(msg, [msg.imageData.data.buffer])`. Transfer is zero-copy, and the sender's buffer becomes unusable, so send a **copy** if the page still needs the original.
- Everything else goes by structured clone (copied).
- Workers have no DOM: no `cv.imread`/`cv.imshow`, no `document`. They do have `IndexedDB`, `fetch`, timers and `OffscreenCanvas` (can encode Blobs with `convertToBlob`).

## engine.js API (contract for UI code)
```js
const engine = new SketchEngine('/src/sketch.worker.js');
await engine.ready;                                   // rejects after 30 s
const out = await engine.render(style, params, imageData, { timeoutMs: 15000 });
const out2 = await engine.renderStack(layers, imageData, { timeoutMs, live }); // G-contract §3
engine.restart();                                     // terminate + respawn
```
- Each call gets an increasing `id`; results for stale ids are dropped (**latest wins**) so slider drags never show an older frame.
- The UI debounces slider input (100–150 ms) before calling `render`/`renderStack`.
- Errors are rejected promises with a plain message; the UI shows them, it never shows a raw stack.
- Copy-before-transfer, `{supersede:false}` for Save renders and `StaleRenderError`: decision D-05 in `docs/handoffs/decisions.md`.

## Live frames (`live: true`, G-contract §3)
- At most **one live frame in flight**. A new frame that arrives while the worker is busy is **dropped**, not queued (latest-wins already covers ids).
- **Watchdog:** live frames **4 s**; normal renders 15 s (Save renders 30 s, D-05).
- A live frame that times out restarts the worker **once**, then the live loop resumes.
- An error on a live frame shows only a **status line** (`.live__status`), never a modal.
- Live frames are ~480 px long edge; the Shutter re-renders the stack on the full-resolution frame (≤ 2048 px) as a normal render.

## Who may touch what
- Only `opencv-js-expert` edits the style functions (`src/styles.js`) that the worker imports by `importScripts('/src/styles.js')`.
- Only `webassembly-expert` edits `engine.js` and the worker shell.
- Saving to IndexedDB happens on the **main thread** in v1 (db.js), after `toBlob`.
