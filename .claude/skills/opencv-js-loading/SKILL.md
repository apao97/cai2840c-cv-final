---
name: opencv-js-loading
description: Load the pinned OpenCV.js 4.13.0 in a classic Web Worker and know when it is ready (Module.onRuntimeInitialized, timeouts, never await cv). Use when writing the loader, debugging "stuck on Loading OpenCV", or changing the OpenCV version or path.
---

# OpenCV.js loading & readiness (S7)

Owner: webassembly-expert · Also used by: opencv-js-expert, web-platform-engineer, netlify-static-deploy-expert

## Version and path (contract)
- Version pinned by number: **4.13.0** (never `4.x`, which is a moving alias; 4.14.0 and 5.x exist).
- Served from **`/vendor/opencv-4.13.0/opencv.js`** (same origin, Netlify). Changing the build = new folder name.

## In the worker (the only place OpenCV loads)
```js
// src/sketch.worker.js — classic worker (importScripts is not available in module workers)
self.Module = {
  onRuntimeInitialized() { self.postMessage({ type: 'ready' }); },
};
try {
  importScripts('/vendor/opencv-4.13.0/opencv.js');
} catch (e) {
  self.postMessage({ type: 'fatal', message: 'Could not load OpenCV: ' + e.message });
}
```
- `Module` must exist **before** `importScripts` runs.
- `importScripts` is synchronous, runs scripts in order, and throws a network error if the file fails.
- **Never `await cv`** from the official build (its Module is thenable; awaiting has been reported to hang). Some builds are already initialised on load: if `self.cv?.Mat` exists right after `importScripts`, post `ready` immediately.

## On the main thread
- `engine.ready` is a promise that rejects after **30 s** with a clear message ("OpenCV didn't load — check your connection and reload").
- UI shows "Loading OpenCV (≈ 3.5 MB)…" and disables Upload/Camera until ready.
- The page itself never loads opencv.js.

## Debug steps
1. Network tab: `opencv.js` status 200, full size, `content-encoding` br/gzip.
2. Console: `fatal` message, CSP or MIME errors.
3. If a split build: `.wasm` must be `application/wasm` (see `asset-delivery`).
