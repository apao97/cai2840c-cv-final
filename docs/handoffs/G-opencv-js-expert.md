## HANDOFF — opencv-js-expert — Wave G: applyStack + live-speed styles
Status: done. Checked with a behavioural fake cv only; not yet run in a browser with real OpenCV.js 4.13.0.
Files changed: `src/styles.js` (only)

What I did:
- Added `self.applyStack(cv, imageData, layers) → ImageData`, following G-contract §1, §2 and §4:
  - Layers run bottom (index 0) to top.
  - A layer with strength `s` = strength/100 below 1 is blended as `cv.addWeighted(filtered, s, input, 1 − s, 0, out)` on RGBA. Strength 100 uses the filter output directly. Strength 0 is skipped with no work. A missing or non-numeric strength counts as 100.
  - Every style id is checked before any work starts. An unknown id throws `Error('Unknown style "<id>"')`. A non-array throws `Layers must be an array`, and more than 3 layers throws `At most 3 layers are allowed`. Zero layers returns a copy of the input.
  - Polaroid is moved to the top; the other layers keep their order. If the stack contains more than one Polaroid, only the topmost is used.
  - Polaroid's strength blends only the photo area: `polaroidAt` addWeights the filtered photo with the unframed input, then `copyMakeBorder` adds the frame at full strength. At strength 0 Polaroid is skipped, so there is no frame either.
  - `applyStack` always returns a new ImageData, never the input object, so the worker can transfer it safely.
- `root.STYLES = { pencil, ink, charcoal };` plus the `Object.assign(root.STYLES, …)` pattern is kept. `root.applyStack` is set after it.
- Live-speed changes, all still deterministic and all JS tables (never cached Mats, so there is no delete path to manage):
  - The radial vignette tables are cached for the last frame size. Live frames are the same size every frame, so they reuse them.
  - Flash now uses a lookup table for its falloff curve instead of `Math.pow` per pixel. Output differs by at most ±1 level from Wave F.
  - Halftone uses tables for its cos and pow terms instead of computing them for every pixel. Its darkness blur now uses `wideBlur` (shrink, blur, grow) instead of a full-size Gaussian with a kernel up to ~150 px at 2048 px.
- `polaroid(cv, img, params)` is unchanged in behaviour; it now calls `polaroidAt(…, 1)`.

How I checked it:
- `node --check src/styles.js`: OK.
- `cd tests && npm run -s test:unit`: **92 pass, 0 fail.** A grep confirms every `new cv.*`, `cv.matFrom*` and `cv.Mat.ones/zeros` goes through `track()`.
- Throwaway harness `/tmp/fharness/stack.mjs` (outside the repo, fake cv with a real `addWeighted`). All checks pass:
  - A stack of 1 at 100 % (and with strength missing) is byte-identical to `STYLES[id]` for all 15 styles.
  - Strength 0 returns a copy of the input (a new object).
  - At 50 % strength each pixel is the average of the filtered and the input pixel, within 1 level.
  - A 3-layer stack and a Polaroid-first stack are deterministic. A 160×120 Polaroid stack returns 174×156.
  - At Polaroid strengths 50 % and 100 % the frame pixels are identical.
  - The 4 error cases throw the messages above.
  - There are 0 live objects after every case, after errors, and after 50 mixed renders.
- Live timing: median of 15 renders of a 480×360 frame at 50/50, **measured in Node with the JS fake**. The fake's blur and resize are slow JS, so real Wasm should be equal or faster. Not measured in a browser.

  | Style | ms |
  |---|---|
  | digicam | 44.9 |
  | charcoal | 24.5 |
  | glow | 26.4 |
  | halftone | 22.4 |
  | sepia | 22.0 |
  | polaroid | 20.9 |
  | webcam | 20.4 |
  | pencil | 15.6 |
  | vhs | 14.4 |
  | pixel | 13.8 |
  | noir | 11.8 |
  | ink | 10.7 |
  | flash | 6.2 |
  | glitch | 2.3 |
  | crossprocess | 1.8 |

  - **Every style is under the ~60 ms target on its own. None is known to miss it.** Digicam is closest, so check it first in the browser.
  - A **3-layer stack adds up**: VHS + Glow + Halftone took 84.9 ms. Each blended layer also costs one `addWeighted` (small). A 3-layer live stack will probably run at about 10–12 fps rather than 16+. That is still above the contract's 8 fps "simplified" threshold, but it is an estimate.
- 2048×1536 full renders still finish in 60–750 ms with the fake, inside the 1.5 s budget.

New cv.* functions for QA's fake (beyond the Wave F list):
- `cv.addWeighted(a, alpha, b, beta, gamma, dst)` on **CV_8UC4** Mats: in `applyStack` (non-Polaroid layers with 0 < strength < 100) and in Polaroid when its strength is below 100. Sizes and types must match.
- Halftone now calls `resize` (INTER_AREA, INTER_LINEAR) on a **CV_8UC1** Mat via `wideBlur` when its blur sigma is above 3 px, i.e. at most sizes.
- `Mat.prototype.convertTo` is unchanged (pencil and charcoal already used it), but a stack fake needs it.

Decisions made:
- Polaroid at strength 0 is skipped entirely, so no frame is drawn. The contract says strength 0 means no work and the layer has no effect. The frame is full strength whenever strength > 0.
- With more than one Polaroid layer, only the top one is used rather than throwing. The UI already prevents it, and the worker should not fail a live frame over it.
- More than 3 layers throws, because silently dropping layers would hide a UI bug.
- Grain and noise stay seeded by (style, frame size), so in Live mode the grain pattern is fixed from frame to frame (it does not animate). This keeps "same input + params = same output". If animated grain is wanted, it needs a new param (e.g. `params.frame`) in the contract.

Needs from:
- webassembly-expert — For `renderStack`, call `self.applyStack(cv, msg.imageData, msg.layers)`. Map the old `render` message to `applyStack(cv, img, [{style, params, strength:100}])` or keep calling `STYLES[style]` directly; the results are byte-identical. Errors are plain `Error`s with user-readable messages. Please log the worker time per live frame in dev, so QA can confirm the ≤ 60 ms target with real OpenCV.
- qa-test-engineer — Add `addWeighted` (CV_8UC4) to `tests/helpers/mock-cv.mjs` (and 1-channel `resize` if the mock checks channels). Add `applyStack` tests:
  - A stack of 1 at 100 % is identical to the plain style.
  - Strength 0 makes no cv calls beyond the copy.
  - Polaroid is moved to the top, its frame is the same at any non-zero strength, and its output size is correct.
  - Unknown style, more than 3 layers and a non-array all throw.
  - 50 live-size stacks leave 0 live objects.
  - In the browser, measure per-style worker time on 480-px frames, with Digicam first.

Open questions for orchestrator:
- Is about 85 ms (estimated) for a heavy 3-layer live stack acceptable, given the "simplified" note at < 8 fps? If not, the live path could render at ~360 px when 3 layers are active (engine or UI choice; styles.js already scales its sizes with resolution).
- Animated grain in Live mode needs a contract change (see Decisions).
