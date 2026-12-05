---
name: acceptance-signoff
description: Definition of done and sign-off checklists for each phase of the Photo-to-Sketch Studio (design, build, test, deploy). Use when deciding whether a hand-off is complete, accepting a phase, or writing acceptance criteria for a task.
---

# Acceptance criteria & sign-off (S3)

Owner: orchestrator · Also used by: Wren (UX), qa-test-engineer

A task is **done** only when its owner's hand-off lists the files changed, how it was checked, and no open blocker. Phase checklists:

## Design
- [ ] Flows exist for: first visit (OpenCV loading), upload, camera, choose style, adjust Detail/Contrast, save, gallery, open/delete sketch, Repair panel.
- [ ] Every screen has empty, loading, error and permission-denied states.
- [ ] Liquid Glass tokens (color, type, radius, blur, elevation) defined for light and dark, with contrast checked (text ≥ 4.5:1).
- [ ] Reduced-motion and reduced-transparency fallbacks specified.

## Build
- [ ] No OpenCV call runs on the main thread; `cv.imread`/`cv.imshow` are not used in the worker.
- [ ] Every `cv.Mat`/`cv.Size`/`MatVector` is deleted in a `finally`.
- [ ] Pencil, ink and charcoal render; both sliders change the result live (debounced).
- [ ] Saving writes original + sketch + thumb Blobs and metadata in **one** readwrite transaction.
- [ ] Gallery survives a full page reload.
- [ ] Repair panel: restart engine, storage usage, export, reset data.

## Test
- [ ] 50 consecutive renders: Wasm heap plateaus (no growth after warm-up).
- [ ] 12-MP photo: downscaled, no crash.
- [ ] Watchdog: a forced stuck job is terminated and the engine recovers.
- [ ] Two tabs + schema bump: `blocked` message shows; no infinite spinner.
- [ ] DevTools "Simulate custom storage quota": save shows a clear quota error.
- [ ] Keyboard-only and screen-reader pass on main flow.
- [ ] Chrome, Firefox, Safari: main flow works (camera where available).

## Deploy
- [ ] Live on `https://*.netlify.app`; camera prompt appears over HTTPS.
- [ ] `opencv.js` served compressed (br/gzip) from `/vendor/opencv-4.13.0/` with `immutable` caching; `.wasm` (if any) as `application/wasm`.
- [ ] A new deploy's app changes show without clearing cache.
- [ ] No request leaves the site's origin.

## Sign-off note format
`SIGN-OFF <phase>: accepted | rejected — reasons, follow-up tasks with owners`
