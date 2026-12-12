## HANDOFF — netlify-static-deploy-expert — Wave G §8: headers for Live video recording
Status: done
Files changed: `_headers`
What I did:
- Changed the `/*` rule to `Permissions-Policy: camera=(self), microphone=(self), geolocation=()` so `getUserMedia({audio:true})` can work when the user turns Sound on. The browser still asks the user for permission.
- Checked the page CSP (on `/` and `/index.html`). It already has `media-src 'self' blob: mediastream:`, so it needed no change. `blob:` lets the recorded clip play in `<video>`, and `mediastream:` covers camera and mic `srcObject` previews.
- Kept every other header exactly as it was, with no new origins. Updated only the comment above the CSP to say why `media-src` allows `blob:` and `mediastream:`.
- Confirmed nothing else MediaRecorder needs is blocked:
  - CSP does not control `canvas.captureStream()` or `MediaRecorder`.
  - `img-src blob:` covers the first-frame JPEG thumbnail.
  - `<a download href="blob:…">` downloads are not limited by this CSP (it has no `navigate-to`), and blob ZIP export already works this way.
How I checked it:
- Ran `node tests/serve.mjs 8791` and `curl -I` on `/`, `/index.html` and `/src/app.js`. All three return the new Permissions-Policy, and both page URLs return the unchanged CSP. `/vendor/…` returned 404 only because OpenCV is not downloaded in this sandbox.
- Ran `grep` on `src/` and `index.html`: there is no `<meta http-equiv>` CSP that could override the header, and no `fetch()` of blob URLs.
- I did not check the live site, because there was no deploy (as instructed).
Decisions made:
- Left `connect-src 'self'` without `blob:`, because no current code fetches blob URLs. `recorder.js` should keep the Blob from `ondataavailable` chunks directly and never call `fetch(blobUrl)`. If it does call it, the CSP blocks it and `connect-src` would need `blob:` (ask me first).
- No COOP/COEP, which still follows `asset-delivery`.
Needs from: none. `tests/serve.mjs` reads `_headers` itself each time it starts, so it already sends the new header and QA needs no change. Its MIME map has no `.mp4`/`.webm`, but clips are Blob URLs and are never served as files, so this does not matter.
Open questions for orchestrator:
- Before the next deploy, update the `_headers` block in `asset-delivery` (owned by meta-agent) from `microphone=()` to `microphone=(self)`, so the skill matches the file.
- The new header reaches the live site only after the next deploy, which needs Allison's go-ahead.
