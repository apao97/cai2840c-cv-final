---
name: plain-web-stack
description: The project's no-framework, no-bundler static web stack — file layout, ES modules on the page, one classic worker, no build step except vendoring opencv.js. Use when creating files, deciding where code goes, or reviewing whether a dependency or tool is allowed.
---

# Plain HTML/CSS/JS stack (S17)

Owner: web-platform-engineer · Also used by: meta-agent, Sable, netlify-static-deploy-expert

## Rules
- Static files only. No React/Vue, no bundler, no TypeScript compile, no npm runtime dependencies.
- Page code uses native **ES modules** (`<script type="module" src="/src/app.js">`).
- The OpenCV worker is a **classic** worker (needs `importScripts`).
- No third-party CDNs: every runtime file is served from the site's own origin.
- Netlify publishes the repo root (`publish = "."`), see `netlify-static-hosting`.

## Layout (contract — one owner per file)
```
index.html                     web-platform-engineer
favicon.svg                    web-platform-engineer
src/app.js                     web-platform-engineer (UI wiring, state)
src/camera.js                  web-platform-engineer
src/image-input.js             web-platform-engineer (decode, downscale, ImageData)
src/style-catalog.js           web-platform-engineer (GROUPS, STYLES, getStyle — F-contract §4)
src/zip.js                     web-platform-engineer (store-only .zip for Export, no library — D-07)
src/recorder.js                web-platform-engineer (Live video: captureStream + MediaRecorder — G-contract §8)
src/engine.js                  webassembly-expert
src/sketch.worker.js           webassembly-expert
src/styles.js                  opencv-js-expert (style functions, loaded by the worker)
src/db.js                      indexeddb-expert
src/styles.css                 Sable
vendor/opencv-4.13.0/          netlify-static-deploy-expert (downloaded at build)
netlify.toml, _headers, scripts/fetch-opencv.sh   netlify-static-deploy-expert
tests/                         qa-test-engineer
docs/design/                   Wren + Sable
```
Do not edit a file you don't own; send the change through the orchestrator as a hand-off.

## Naming
The app's display name is **LensLab Studio** (decision F-D2). The IndexedDB database stays **`sketch-studio`** (renaming would orphan saved galleries), and the repo and file names are unchanged.

## Local dev
Serve over `http://localhost` (any static server or `npx netlify dev`), never `file://` (camera and workers need a proper origin).
