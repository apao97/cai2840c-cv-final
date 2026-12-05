## HANDOFF — opencv-js-expert — Wave A: style pipelines
Status: done (logic); visual tuning not verified (OpenCV cannot run in this sandbox)
Files changed: src/styles.js
What I did:
- self.STYLES = { pencil, ink, charcoal }, each (cv, imageData, params) -> ImageData, as a classic script for importScripts.
- Every Mat/Size/kernel goes through track() and is deleted in finally (withMats); pixels copied out before delete.
- Slider mapping in self.STYLE_MAPPING (pencil blur k 51→5 odd; ink Canny t1 150→20, t2 = 2.5·t1, line width 1–3 from Contrast, fill blockSize 31→5 odd, C 2→12; charcoal Canny t1 120→15, dilate 3/2, β 0.4→1.0, seeded paper grain).
How I checked it: node --check; unit test with a mock cv (tests/unit/styles.test.mjs, wave D) checks allocation/deletion balance, odd kernels, output size.
Decisions made:
- Pencil contrast pivots on white paper (out = 255 − α·(255 − x), α 0.6→1.2→2.5) so "higher = darker lines, whiter paper" holds and paper stays white at low contrast.
- Charcoal tone = 0.6·gray + (70→100) instead of 0.6·gray + 0, so the paper is not muddy; grain is a fixed-seed mulberry32 pattern (deterministic).
- No Mat reuse across renders in v1 (simpler, leak-proof); reuse can come later if the 150 ms preview budget is missed.
Needs from: webassembly-expert — worker must load /src/styles.js after opencv.js and pass the cv object as the first argument.
Open questions for orchestrator: constants need a visual pass on real photos once a browser with OpenCV is available.
