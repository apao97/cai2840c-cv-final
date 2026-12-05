## HANDOFF — webassembly-expert — Wave A: worker + engine
Status: done (logic); OpenCV load not executed here
Files changed: src/sketch.worker.js, src/engine.js
What I did:
- Classic worker: defines self.Module (onRuntimeInitialized, onAbort) before importScripts('/vendor/opencv-4.13.0/opencv.js'), then importScripts('/src/styles.js'); handles already-initialised and thenable builds with .then(callback), never await cv.
- Protocol per contract; additive fields version, ms, heapBytes on ready/result; error messages carry fatal:true for abort/OOM.
- SketchEngine (EventTarget): ready (30 s timeout), render() with latest-wins (StaleRenderError), single job in flight, 15 s watchdog → terminate + respawn (EngineTimeoutError), auto-restart once on crash, restart(), debugHeap(), 'status' and 'heap' events.
- Dev-only styles __hang and __throw exist only when the worker URL has ?debug=1 (watchdog test).
How I checked it: node --check; unit tests with a fake Worker (tests/unit/engine.test.mjs, wave D).
Decisions made:
- render() copies the input ImageData before transferring (opt out with {transfer:true}) so callers never hold a detached buffer.
- {supersede:false} for Save so a slider drag cannot drop the full-size render.
- Worker rejects images over 2048×2048 pixels as a safety net.
Needs from: web-platform-engineer — construct with new SketchEngine('/src/sketch.worker.js' + (debug ? '?debug=1' : '')), ignore StaleRenderError, show MESSAGES.* copy.
Open questions for orchestrator: none
