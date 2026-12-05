---
name: cv-mat-lifecycle
description: Leak-free cv.Mat handling in OpenCV.js — delete every Mat, Size, Point and MatVector in finally, copy pixels out before deleting, reuse Mats for live previews. Use whenever code creates OpenCV.js objects or when hunting memory growth.
---

# cv.Mat lifecycle & leak-free code (S6)

Co-owners: opencv-js-expert, webassembly-expert · Also used by: qa-test-engineer

## Why
A `cv.Mat` is a small JS handle; its pixels live in the **WebAssembly heap** (Emscripten), which the JS garbage collector never frees. Wasm memory can grow but never shrinks, so leaks only end when the worker is terminated.
Scale: 640×480 RGBA ≈ 1.2 MB; a 2048-px image ≈ 12 MB per RGBA Mat; a 12-MP photo ≈ 48 MB. Leaking ~1.5 MB per webcam frame reaches 1 GiB in ~700 frames.

## Must delete
`cv.Mat`, `cv.MatVector`, every Mat returned by `vec.get(i)`, and helpers made with `new` (`cv.Size`, `cv.Point`, `cv.Scalar`, kernel Mats).

## The pattern (use it everywhere)
```js
export function withMats(cv, fn) {
  const owned = [];
  const track = (o) => (owned.push(o), o);
  try { return fn(track); }
  finally { for (const o of owned) { try { o.delete(); } catch {} } }
}
// usage: const out = withMats(cv, (t) => { const g = t(new cv.Mat()); ...; return copyOut(rgba); });
```

## Copy out before delete
`mat.data` is a view into Wasm memory. After the heap grows, old views are **detached**. Always:
```js
const out = new ImageData(new Uint8ClampedArray(rgba.data), rgba.cols, rgba.rows);
```
then let `finally` delete `rgba`.

## Live preview reuse
For slider drags, allocate the working Mats once per image size, keep them on a `session` object, and delete them all when the image changes or the worker resets.

## Review checklist
- [ ] Every `new cv.*` and every `cv.matFrom*` result passes through `track()`.
- [ ] No Mat is stored in a module-level variable without an explicit dispose path.
- [ ] No early `return` before cleanup (the `finally` covers it).
- [ ] Dev builds log heap size after each job; it plateaus after warm-up.
