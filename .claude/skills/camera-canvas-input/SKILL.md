---
name: camera-canvas-input
description: Getting images into the app — file upload, webcam capture with getUserMedia over HTTPS, permission and error states, stopping tracks, downscaling to 2048 px on a canvas, and encoding JPEG/PNG Blobs with toBlob. Use when building or testing upload, camera, preview or save-encoding code.
---

# Camera & canvas input (S18)

Owner: web-platform-engineer · Also used by: opencv-js-expert, Wren, qa-test-engineer

## Upload
`<input type="file" accept="image/*">` → `createImageBitmap(file, { imageOrientation: 'from-image' })` → draw to a canvas scaled so the long edge ≤ **2048** (≤ 800 for preview) → `ctx.getImageData()` → `engine.render`.
Reject non-images and files that fail to decode with a friendly message.

## Camera (MDN getUserMedia)
- Only in **secure contexts** (HTTPS or localhost); otherwise `navigator.mediaDevices` is undefined.
- Always asks permission; the promise may **never settle** if the user ignores the prompt — show a waiting state with Cancel.
- Request: `{ video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false }`.
- Errors: `NotAllowedError` (denied/blocked), `NotFoundError` (no camera), `NotReadableError` (in use by another app), `OverconstrainedError`. Map each to Wren's copy.
- Capture: draw the `<video>` frame to a canvas (mirror the preview only, not the saved image).
- Leaving camera mode: `stream.getTracks().forEach(t => t.stop())`.

## Save encoding (before the IndexedDB transaction)
```js
const toBlob = (c, type, q) => new Promise(r => c.toBlob(r, type, q));
original = await toBlob(srcCanvas, 'image/jpeg', 0.9);
sketch   = await toBlob(outCanvas, 'image/png');
thumb    = await toBlob(thumbCanvas, 'image/jpeg', 0.8);   // ~320 px
```
Use `toBlob`, never `toDataURL` (sync, base64, larger).
