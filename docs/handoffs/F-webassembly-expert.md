## HANDOFF — webassembly-expert — Wave F: engine/worker copy for LensLab Studio
Status: done
Files changed: `src/engine.js`, `src/sketch.worker.js`
What I did:
- Replaced every user-facing "sketch" string in the engine and worker with "image engine" / "preview" wording. Where `docs/design/flows.md` has an exact string, the code now uses it word for word:
  - `MESSAGES.loadTimeout` = flows §4 `engine.failed`: "The image engine didn't load. Check your connection and reload the page."
  - `MESSAGES.timeout` = flows `engine.timeout` (unchanged text).
  - `MESSAGES.failedTwice` (new key) = flows §3 "Engine failed twice" banner: "The image engine stopped. Restart it in Repair or reload the page." It replaces "crashed + 'If it keeps happening, reload the page.'" in the second-crash path.
  - Fallback render error: "Couldn't update the preview." (`MESSAGES.renderFail`; first sentence of flows `render.fail`).
  - Engine not available: "The image engine isn't available. Restart it in Repair or reload the page." (`MESSAGES.unavailable`).
  - Other strings: "The image engine stopped unexpectedly and was restarted. Please try again.", "The image engine was restarted.", "The image engine couldn't start: …", and in the worker "The image engine is still loading. Try again in a moment." and "Could not load the image styles: …".
- I moved all the inline strings into the exported `MESSAGES` object so that UI and QA can import them instead of copying them. Existing keys (`loadTimeout`, `timeout`, `crashed`, `reset`) still exist.
- Unknown style ids now return `{type:'error', id, message:'Unknown style "<id>". Known styles: <ids from self.STYLES>.'}`. It is still a non-fatal `error`, so the engine rejects with a `RenderError` and the worker is not restarted.
- Confirmed params pass straight through: the worker calls `self.STYLES[style](cv, imageData, msg.params || {})` and never reads, adds or drops a field. `engine.render` makes a shallow copy (`{...params}`) and the browser structured-clones it, so `mode`, `stampText` and any later fields arrive as sent. I updated the JSDoc and protocol comment to say this (style is any id in `self.STYLES`; params may include `stampText`; the output can be larger than the input, as with Polaroid).
How I checked it:
- `node --check src/engine.js` and `node --check src/sketch.worker.js` both pass.
- `cd tests && npm run -s test:unit` → 47 tests, 45 pass, 2 fail. Both failures are the expected 3-style checks: `contracts.test.mjs` "styles.js: every new cv.* … is tracked" (regex `root.STYLES = { pencil, ink, charcoal }`) and `styles.test.mjs` "contract: self.STYLES has exactly pencil, ink, charcoal functions". All engine tests pass, and they compare against `MESSAGES.*`.
- `grep -i sketch` on both files: only the file name `sketch.worker.js` and the class name `SketchEngine` remain. Both are code names, not on screen.
- Not re-run in a browser this wave. I did not change load, readiness, watchdog, latest-wins or heap behaviour.
Decisions made:
- No change to the message protocol, timeouts (30 s ready, 15 s render) or restart logic. Only strings and comments changed.
- I kept the code names `SketchEngine` and `sketch.worker.js`, matching flows.md line 3 ("Code names stay").
- When a style throws, the worker still sends OpenCV's raw text as `message`. `app.js` already shows `COPY.renderFail` for `RenderError` instead of `err.message`, so users never see raw text.
Needs from: qa-test-engineer — update the 2 known 3-style unit tests for the 15-style `self.STYLES` (F-contract). If you want, add a unit test that an unknown style id gives a `RenderError` whose message starts with `Unknown style "`.
Needs from: web-platform-engineer — (optional) import `MESSAGES` from `src/engine.js` instead of copying the engine strings. If `app.js` copies the old "sketch engine" text anywhere for status display, switch it to the flows.md copy. I found no such match in `src/app.js`.
Open questions for orchestrator: none
