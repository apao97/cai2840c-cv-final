# 02 · WebAssembly speed, `cv.Mat` memory, and running OpenCV in a Web Worker

> Scope: why OpenCV.js is fast, why every `cv.Mat` must be deleted, and how to keep the page responsive by doing all image work in a dedicated Web Worker.

---

## 1. How WebAssembly makes OpenCV.js fast

- **What it is:** WebAssembly (Wasm) is a binary instruction format for a stack-based virtual machine and a portable compilation target for languages like C/C++ (webassembly.org). MDN calls it a low-level, assembly-like language that brings near-native performance to the web and is designed to run *alongside* JavaScript, not replace it.
- **Why it's fast:**
  - The binary encoding is compact and quick to load and decode (webassembly.org "Speed" goal).
  - The browser compiles a Wasm **Module** into machine code before running it, instead of interpreting/JIT-warming JS source (MDN *WebAssembly concepts*).
  - It aims for near-native speed by using hardware features common across platforms. *(Neither webassembly.org nor MDN publishes benchmark numbers — don't quote a speed-up factor without measuring it yourself.)*
- **Safety:** it runs in a sandboxed, memory-safe environment and follows the browser's same-origin and permission policies (webassembly.org).
- **What this means for us:** OpenCV's C++ kernels (blur, Canny, thresholding) run as compiled Wasm, and JS only orchestrates. Calls JS→Wasm are synchronous (MDN concepts) — which is exactly why a long filter **blocks whatever thread it runs on**. Hence the worker (section 4).

### Key Wasm concepts (MDN)

| Concept | Meaning | Relevance |
|---|---|---|
| Module | Compiled, stateless Wasm binary; shareable between windows and workers | `opencv.js` contains/loads one |
| Memory | A growable buffer holding the **linear array of bytes** Wasm reads/writes | Where every `cv.Mat`'s pixels live |
| Table | Growable array of references (e.g. functions) | Internal |
| Instance | Module + its runtime state (memory, tables, imports) | One per page/worker that loads OpenCV |

### Optional faster builds (not needed for the MVP)
The OpenCV build script can produce **SIMD** and **threads** variants, plus a `loader.js` that feature-detects the browser and picks wasm / simd / threads / threadsSimd. Threads builds use `cv.parallel_pthreads_set_threads_num()`. Threads rely on `SharedArrayBuffer`, which only exists in **cross-origin-isolated** pages (`Cross-Origin-Opener-Policy: same-origin` + `Cross-Origin-Embedder-Policy: require-corp`, check `crossOriginIsolated`). Those headers can be set on Netlify (doc 04) but also block any cross-origin resource that doesn't opt in. **Recommendation: ship the standard single-threaded build and parallelise by running work in a worker.**

## 2. Why every `cv.Mat` must be deleted

- A `cv.Mat` in JavaScript is a small handle; its pixel buffer is allocated inside **Emscripten's heap = the Wasm linear memory**. The JavaScript garbage collector cannot see or free it. The official tutorial's memory note: call `delete()` to free the Mat's memory in the Emscripten heap.
- The same applies to `cv.MatVector`, any Mat returned by `vec.get(i)`, and objects created with `new` such as `cv.Size`, `cv.Point`, `cv.Scalar` used as arguments.
- **What a leak looks like (worked arithmetic):** a 640×480 RGBA frame is 640·480·4 ≈ 1.23 MB; its gray copy is ≈ 0.31 MB. Leaking those two per frame ≈ 1.5 MB/frame, so ~700 frames ≈ 1 GiB — about 23 s of a 30 fps webcam preview. A 2026 secondary write-up reports exactly this failure (~694 frames to 1 GiB). For 12-MP phone photos one RGBA Mat is ≈ 48 MB, so **a single leaked pipeline run can cost 150–250 MB**.
- Wasm memory can **grow** but not shrink (MDN `WebAssembly.Memory` exposes `grow()`; there is no shrink). After growth the old `ArrayBuffer` is detached, so any typed-array view you kept (`mat.data`, `cv.HEAPU8` views) becomes invalid. **Rule: copy pixels out (`new Uint8ClampedArray(mat.data)`) immediately, then delete.**
- When the heap cannot grow further you get an Emscripten abort / out-of-memory error and the OpenCV instance is unusable → the worker must be restarted (doc 05).

### Patterns that make leaks impossible
```js
// 1) Scope helper: everything created inside is deleted, even on throw.
function withMats(cv, fn) {
  const owned = [];
  const track = (o) => (owned.push(o), o);
  try { return fn(track); }
  finally { for (const o of owned) try { o.delete(); } catch {} }
}

// usage
const imageData = withMats(cv, (t) => {
  const src = t(cv.matFromImageData(input));
  const gray = t(new cv.Mat());
  cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY);
  const rgba = t(new cv.Mat());
  cv.cvtColor(gray, rgba, cv.COLOR_GRAY2RGBA);
  return new ImageData(new Uint8ClampedArray(rgba.data), rgba.cols, rgba.rows);
});
```
2) Reuse long-lived Mats for live slider previews (allocate once per image size, delete on image change).
3) Dev-only leak check: log the heap size (`cv.HEAP8.length` or the module's memory buffer `byteLength`, depending on build) after each job; it should plateau, not climb.

## 3. Why a Web Worker

- Workers run script on a **separate thread** with their own global scope; they **cannot touch the DOM** (`window` throws), but can use `fetch`, `IndexedDB`, timers, and more (MDN *Using Web Workers*).
- Main thread ↔ worker talk only through `postMessage` / `onmessage`. Data is **copied** with the structured clone algorithm — unless you list it as **transferable**, which moves it zero-copy (MDN calls this a large performance win for big data; the sender's buffer becomes unusable).
- A filter running in the worker cannot freeze scrolling, slider dragging, or the "Cancel" button. And if OpenCV gets stuck or runs out of memory, `worker.terminate()` kills that thread immediately and you start a fresh one — **the page survives**.

### Consequences for OpenCV.js
- `cv.imread` and `cv.imshow` need DOM canvases → **not usable in the worker**. Use `cv.matFromImageData(imageData)` in, and return an `ImageData` (or `ImageBitmap`) out.
- Load OpenCV **inside the worker** with `importScripts()` (classic worker). `importScripts` is synchronous, runs scripts in order, and throws a `NETWORK_ERROR` if a script fails to load. `importScripts` is **not** available in module workers (`type: 'module'`), so use a classic worker for the official `opencv.js` (UMD).
- OffscreenCanvas (available in workers in modern browsers) can encode the result to a PNG/JPEG `Blob` in the worker (`convertToBlob`) so the main thread receives a ready-to-store Blob. *(General web-platform knowledge; not from the pages read.)*

## 4. Reference architecture

```
main thread (UI)                          sketch.worker.js (classic worker)
────────────────                          ─────────────────────────────────
file/webcam → ImageBitmap → downscale     importScripts('/vendor/opencv-4.13.0/opencv.js')
  → ImageData ──postMessage(transfer)──▶  Module.onRuntimeInitialized → post {type:'ready'}
sliders (debounced 100–150 ms)           on {type:'render', id, style, params, imageData}
  ──postMessage {render}─────────────▶     withMats(...) pipeline (doc 01)
◀─ {type:'result', id, imageData}────     post result, transfer imageData.data.buffer
draw to <canvas>; Save → toBlob           on error → post {type:'error', id, message}
  → IndexedDB (doc 03)
watchdog: no reply in N s → terminate() → respawn worker → show "Processing was reset"
```

### Worker skeleton
```js
// sketch.worker.js  (classic worker)
self.Module = {
  onRuntimeInitialized() { self.postMessage({ type: 'ready', version: cv.getBuildInformation?.().split('\n')[1] }); }
};
try {
  importScripts('/vendor/opencv-4.13.0/opencv.js');
} catch (e) {
  self.postMessage({ type: 'fatal', message: 'Could not load OpenCV: ' + e.message });
}

self.onmessage = ({ data }) => {
  if (data.type !== 'render') return;
  try {
    const out = STYLES[data.style](cv, data.imageData, data.params); // returns ImageData
    self.postMessage({ type: 'result', id: data.id, imageData: out }, [out.data.buffer]);
  } catch (err) {
    // OpenCV C++ exceptions arrive as numbers (pointers) in some builds
    const msg = typeof err === 'number' && cv.exceptionFromPtr ? cv.exceptionFromPtr(err).msg : String(err?.message ?? err);
    self.postMessage({ type: 'error', id: data.id, message: msg });
  }
};
```

### Main-thread client with watchdog and "latest wins"
```js
class SketchEngine {
  constructor(url = '/sketch.worker.js') { this.url = url; this.spawn(); }
  spawn() {
    this.worker?.terminate();
    this.ready = new Promise((res, rej) => {
      this.worker = new Worker(this.url);
      const t = setTimeout(() => rej(new Error('OpenCV worker did not start')), 30000);
      this.worker.onmessage = (e) => {
        const m = e.data;
        if (m.type === 'ready') { clearTimeout(t); res(); }
        else if (m.type === 'fatal') { clearTimeout(t); rej(new Error(m.message)); }
        else this.pending.get(m.id)?.(m);
      };
      this.worker.onerror = (e) => { clearTimeout(t); rej(e); };
    });
    this.pending = new Map(); this.seq = 0;
  }
  async render(style, params, imageData, timeoutMs = 15000) {
    await this.ready;
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {          // stuck or OOM → kill & respawn
        this.pending.delete(id); this.spawn();
        reject(new Error('Processing took too long and was reset'));
      }, timeoutMs);
      this.pending.set(id, (m) => {
        clearTimeout(timer); this.pending.delete(id);
        m.type === 'result' ? resolve(m.imageData) : reject(new Error(m.message));
      });
      // copy so the original preview stays usable on the main thread
      const copy = new ImageData(new Uint8ClampedArray(imageData.data), imageData.width, imageData.height);
      this.worker.postMessage({ type: 'render', id, style, params, imageData: copy }, [copy.data.buffer]);
    });
  }
}
```
Practical rules:
- **Debounce** slider input, and only render the **latest** request (drop stale results by `id`).
- Render previews at reduced size (e.g. 800 px), render the **saved** version at full size (≤ 2048 px).
- Keep one worker; don't spawn per render (each load re-compiles ~10 MB of Wasm).

## Sources
- WebAssembly home: https://webassembly.org/
- MDN WebAssembly: https://developer.mozilla.org/en-US/docs/WebAssembly
- MDN WebAssembly concepts: https://developer.mozilla.org/en-US/docs/WebAssembly/Guides/Concepts
- MDN `WebAssembly.Memory`: https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/JavaScript_interface/Memory
- MDN Using Web Workers: https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API/Using_web_workers
- MDN `SharedArrayBuffer` (cross-origin isolation): https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/SharedArrayBuffer
- Using OpenCV.js (memory note): https://docs.opencv.org/4.x/d0/d84/tutorial_js_usage.html
- Basic operations (Mat, MatVector delete): https://docs.opencv.org/4.x/de/d06/tutorial_js_basic_ops.html
- Build OpenCV.js (simd/threads/loader): https://docs.opencv.org/4.x/d4/da1/tutorial_js_setup.html
- Secondary (leak measurement): https://www.issoh.co.jp/md/tech/3608
