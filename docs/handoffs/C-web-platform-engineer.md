## HANDOFF — web-platform-engineer — Wave C: page, input, camera, wiring
Status: done (static checks); browser run not possible here
Files changed: index.html, favicon.svg, src/app.js, src/camera.js, src/image-input.js, src/zip.js (new, see decision D-07)
What I did:
- index.html: the toolbar, Start (engine status + Choose/Take Photo), Studio (stage, style radios, Ink Lines/Fill, Detail/Contrast, Hold to Compare, Save, New Photo), Gallery, and Camera/Detail/Repair/Confirm dialogs, plus toasts and a live region. Native elements only; no inline styles or scripts (CSP-safe).
- image-input.js: createImageBitmap (falling back to <img>) → ≤ 2048 px working canvas → ≤ 800 px preview ImageData; toBlob encoding; 320 px thumb.
- camera.js: getUserMedia with secure-context check, a waiting state with Cancel, an error→copy map, track stopping, and a capture that isn't mirrored.
- app.js: engine status → UI; 120 ms debounced sliders (render on release); latest-wins previews; Save = full-size render ({supersede:false}, 30 s) → Blobs → db.saveSketch (one tx) → persist() once; paged gallery with object-URL revocation; detail (download, rename, edit again, delete + 6 s Undo); Repair (restart, usage/quota, persist, delete oldest 10, export .zip, reset with confirm); DB banners; prefs restored from settings.
- Test hooks: window.__sketchStudio only when the page URL has ?debug=1 (the worker then gets ?debug=1 too).
How I checked it: node --check on every module; every DOM id used in app.js exists in index.html (no duplicates); contract tests in wave D.
Decisions made:
- The full-size save render gets a 30 s watchdog (previews keep 15 s), because a 2048 px charcoal render is about 6× the preview's pixels.
- Export is a store-only .zip built in the browser (src/zip.js) with no library: originals/, sketches/ and sketches.json.
- Delete is committed after 6 s, or on pagehide (best effort).
Needs from: none
Open questions for orchestrator: src/zip.js and favicon.svg are not in the ownership table; I propose web-platform-engineer as owner (recorded as D-07).
