---
name: camera-canvas-input
description: Getting images and video into the app — file upload, webcam capture with getUserMedia over HTTPS, Live mode with filter stacks, recording the live canvas with captureStream + MediaRecorder (optional mic), permission and error states, stopping tracks, downscaling to 2048 px, and encoding Blobs with toBlob. Use when building or testing upload, camera, Live, recording, preview or save-encoding code.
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

## Live mode (G-contract §3, §5)
- **Go Live** on Start and in the Studio opens `#live`. Front camera by default; show `.live__flip` only when more than one camera exists. Reuse the permission/denied/in-use states above.
- Loop: draw the `<video>` (hidden) to a ~480 px canvas → `engine.renderStack(layers, frame, {live:true})` → draw the result on the visible `.live__stage` canvas. **One frame in flight**; drop frames while busy; 4 s watchdog (skill `web-worker-messaging`).
- Mirror the **preview** for the front camera only; saved photos and videos are **not** mirrored.
- If fps < 8, show "Preview is simplified for speed" in `.live__status` (no numbers). Live errors go to the status line, never a modal.
- **Shutter (Photo):** grab the current camera frame at full resolution (≤ 2048 px), render the stack as a normal render, open it in the Studio ready to save.
- **Exit Live** stops every camera (and mic) track.

## Live video recording (G-contract §8, `src/recorder.js`)
- Photo / Video switch next to the shutter ("Photo" default). In Video the shutter becomes **Record**; while recording it shows **Stop**, an mm:ss timer and a pulsing dot (static under reduced motion).
- Record the **filtered live canvas** as seen, layers baked in: `canvas.captureStream()` + `MediaRecorder`. Draw an **unmirrored** frame to the recorded canvas. Size = live preview size; fps = live fps. Layer and strength changes during recording are allowed and show in the clip.
- **Max 60 s**, then stop by itself with a toast.
- MIME type: first `MediaRecorder.isTypeSupported` of `video/mp4;codecs=avc1`, `video/webm;codecs=vp9`, `video/webm;codecs=vp8`, `video/webm`. No `MediaRecorder` → hide Video with a one-line explanation.
- **Sound** toggle, off by default. When on, `getUserMedia({audio:true})` and add the audio track to the recorded stream; if denied, record silently and say so. Needs `microphone=(self)` in `_headers` (skill `asset-delivery`). Stop the mic track when recording ends or Live exits.
- After Stop: review sheet with `<video controls playsinline>` and **Save to Gallery**, **Download**, **Discard**. Make the thumb (JPEG, first frame) **before** calling `db.saveSketch({mediaType:'video', video, thumb, durationMs, mimeType, layers, title})`; check `db.canFit` first and offer Download if it won't fit. Revoke the clip's object URL on close. Nothing leaves the device.

## Save encoding (before the IndexedDB transaction)
```js
const toBlob = (c, type, q) => new Promise(r => c.toBlob(r, type, q));
original = await toBlob(srcCanvas, 'image/jpeg', 0.9);
sketch   = await toBlob(outCanvas, 'image/png');
thumb    = await toBlob(thumbCanvas, 'image/jpeg', 0.8);   // ~320 px
```
Use `toBlob`, never `toDataURL` (sync, base64, larger).
