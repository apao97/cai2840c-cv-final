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
| page → worker | `{type:'render', id, style:'pencil'\|'ink'\|'charcoal', params:{detail, contrast, mode?}, imageData}` |
| worker → page | `{type:'result', id, imageData}` · `{type:'error', id, message}` |

- Pass `imageData` with its buffer in the **transfer list**: `postMessage(msg, [msg.imageData.data.buffer])`. Transfer is zero-copy, and the sender's buffer becomes unusable, so send a **copy** if the page still needs the original.
- Everything else goes by structured clone (copied).
- Workers have no DOM: no `cv.imread`/`cv.imshow`, no `document`. They do have `IndexedDB`, `fetch`, timers and `OffscreenCanvas` (can encode Blobs with `convertToBlob`).

## engine.js API (contract for UI code)
```js
const engine = new SketchEngine('/src/sketch.worker.js');
await engine.ready;                                   // rejects after 30 s
const out = await engine.render(style, params, imageData, { timeoutMs: 15000 });
engine.restart();                                     // terminate + respawn
```
- Each call gets an increasing `id`; results for stale ids are dropped (**latest wins**) so slider drags never show an older frame.
- The UI debounces slider input (100–150 ms) before calling `render`.
- Errors are rejected promises with a plain message; the UI shows them, it never shows a raw stack.

## Who may touch what
- Only `opencv-js-expert` edits the style functions (`src/styles.js`) that the worker imports by `importScripts('/src/styles.js')`.
- Only `webassembly-expert` edits `engine.js` and the worker shell.
- Saving to IndexedDB happens on the **main thread** in v1 (db.js), after `toBlob`.
