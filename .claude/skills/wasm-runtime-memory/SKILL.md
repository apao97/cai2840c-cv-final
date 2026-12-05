---
name: wasm-runtime-memory
description: How WebAssembly runs OpenCV.js — compiled module, linear memory that only grows, detached buffers, out-of-memory aborts, single-thread vs threads/SIMD builds and cross-origin isolation. Use when reasoning about speed, memory limits, OOM errors or build variants.
---

# WebAssembly runtime & memory model (S8)

Owner: webassembly-expert · Also used by: opencv-js-expert, qa-test-engineer
Full research: `docs/02-webassembly-memory-and-web-workers.md`

## Facts to rely on
- Wasm is a compact binary compiled by the browser to machine code before it runs: near-native speed (no published speed-up factor; measure, don't quote one).
- JS → Wasm calls are **synchronous**: a long filter blocks its thread, so OpenCV runs only in the worker.
- **Module** (compiled, stateless), **Memory** (growable linear byte array: all Mat pixels live here), **Table**, **Instance**.
- Memory grows in 64 KiB pages and **never shrinks**. Growth detaches the old `ArrayBuffer`, so cached typed-array views go stale.
- When growth fails you get an Emscripten abort / out-of-memory error; that OpenCV instance is finished → terminate and respawn the worker.

## Budgets for this app
| Item | Size |
|---|---|
| Max working image | 2048 px long edge (≈ 16 MB RGBA) |
| Pipeline peak | ≈ 5–8 Mats ≈ 60–120 MB at 2048 px |
| Preview image | ≤ 800 px (≈ 2.5 MB RGBA) |

## Build variants
- Ship the **standard single-threaded** build.
- Threads builds need `SharedArrayBuffer`, which requires cross-origin isolation (`Cross-Origin-Opener-Policy: same-origin` + `Cross-Origin-Embedder-Policy: require-corp`, check `crossOriginIsolated`). That would also block cross-origin resources. Do **not** enable without an orchestrator decision.
- SIMD/threads variants and a feature-detecting `loader.js` exist in OpenCV's build script; out of scope for v1.

## Measuring
Log heap bytes after each job in dev (`cv.HEAP8?.length` or the module's memory buffer `byteLength`, depending on build). Expect a plateau.
