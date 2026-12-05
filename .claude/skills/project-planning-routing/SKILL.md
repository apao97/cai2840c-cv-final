---
name: project-planning-routing
description: Plan the Photo-to-Sketch Studio work as parallel waves and route each task to the right expert subagent. Use when breaking down a request, deciding which agents run at the same time, or passing one agent's hand-off to the next.
---

# Project planning & task routing (S1)

Owner: orchestrator · Also used by: meta-agent

## Fixed project decisions (never re-plan these)
- 100% in the browser, deployed to **Netlify as a static site**: no servers, no Netlify Functions, no API keys.
- **OpenCV.js 4.13.0** does the computer vision, inside **one classic Web Worker** (WebAssembly).
- **IndexedDB** (`sketch-studio`) keeps the scan library (gallery), settings and history.
- Plain HTML/CSS/JS, no framework and no bundler.

## How to plan
1. Restate the goal in one sentence and list the deliverables (files) it produces.
2. Split it into tasks that each have **one owner** (see the routing table) and a clear "done" check.
3. Draw the dependencies. Tasks with no dependency between them go in the **same wave** and are launched **in parallel**: several Agent calls in a single message.
4. Before a wave starts, make sure every agent in it has the shared contracts it needs (CLAUDE.md → "Shared contracts"). Contracts are what let experts build in parallel without talking to each other.
5. After each wave, read every hand-off, resolve conflicts, update the plan, then launch the next wave.

## Routing table
| Task is about… | Route to |
|---|---|
| Sketch styles, OpenCV.js calls, slider → parameter mapping | `opencv-js-expert` |
| Loading opencv.js, the worker, Wasm memory, watchdog | `webassembly-expert` |
| Gallery storage, schema, migrations, quota, export | `indexeddb-expert` |
| Screen flows, states, copy, accessibility behaviour | `ux-designer-apple-hig` (Wren) |
| Visual style, tokens, CSS look, glass materials | `ui-designer-apple-liquid-glass` (Sable) |
| Page markup, camera, canvas, sliders, wiring modules | `web-platform-engineer` |
| netlify.toml, _headers, vendoring opencv.js, live deploy | `netlify-static-deploy-expert` |
| Tests, leak/hang checks, DevTools recovery guide | `qa-test-engineer` |
| Adding/changing agents or skills | `meta-agent` |

## Default waves for a full build
- **Wave A (parallel):** Wren (flows), opencv-js-expert (`src/styles.js`), webassembly-expert (`src/sketch.worker.js`, `src/engine.js`), indexeddb-expert (`src/db.js`), netlify-static-deploy-expert (`netlify.toml`, `_headers`, OpenCV vendor script).
- **Wave B:** Sable (needs Wren's flows).
- **Wave C:** web-platform-engineer (needs Wave A modules + Sable's tokens).
- **Wave D (parallel):** qa-test-engineer, plus fixes routed back to owners.
- **Wave E:** netlify-static-deploy-expert deploys; qa-test-engineer smoke-tests the live URL.

## Routing a hand-off
Experts cannot call each other. When a hand-off says `needs-from: X`, you start X with: the original task, the relevant part of the hand-off, and the files to read. Never forward a whole transcript; forward the decision and the file paths.
