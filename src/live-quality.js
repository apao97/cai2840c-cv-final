// src/live-quality.js — Live picture size and camera quality (owner: web-platform-engineer, Wave L)
// Pure helpers (no DOM) so the rules can be unit-tested:
//  - which camera resolution to ask for, with fallbacks (CAMERA_STEPS);
//  - how big the shown picture really is in device pixels (devicePixelRatio, object-fit: contain);
//  - which processing size to start at and how to move it with the measured frame rate.
// Everything stays on the device: these numbers only choose sizes for local processing.

/** getUserMedia video constraints, best first. All "ideal", so a camera that can't do them still starts. */
export const CAMERA_STEPS = [
  { width: 1920, height: 1080, frameRate: 30 },
  { width: 1280, height: 720, frameRate: 30 },
  { width: 640, height: 480 },
];

/** Long edge of the frames the worker (OpenCV) path processes. */
export const LIVE_EDGES = [360, 480, 640, 800, 960, 1280];
/** Long edge of the Fast (WebGL 2) render. */
export const FAST_EDGES = [720, 960, 1280, 1600, 1920];

/**
 * Adaptation reads "capacity": how many frames a second the work could do (1000 / average ms per
 * frame), not the frame rate seen, so a 15 fps camera in a dark room doesn't look like a slow device.
 * CPU = worker round trip; one size step costs ~1.5–1.8× the pixels, so going up needs headroom.
 * Fast = the GPU render plus its copy to the canvases on the page.
 */
// Wave M: sharpness first. Step down only when frames take > ~90 ms (CPU) / > ~40 ms (GPU),
// and step up again with modest headroom.
export const CPU_RULES = { down: 11, up: 22, downAfter: 3, upAfter: 3 };
export const FAST_RULES = { down: 24, up: 60, downAfter: 3, upAfter: 3 };

/** Running average of milliseconds per frame. */
export const ema = (avg, ms, k = 0.2) => (avg > 0 ? avg + (ms - avg) * k : ms);
export const capacity = (avgMs) => (avgMs > 0 ? 1000 / avgMs : 0);

/** Video constraints for one step. */
export function cameraConstraints(step, facingMode = 'user') {
  const v = { facingMode, width: { ideal: step.width }, height: { ideal: step.height } };
  if (step.frameRate) v.frameRate = { ideal: step.frameRate };
  return { video: v, audio: false };
}

/** Errors worth retrying with a smaller size (some cameras refuse a size instead of scaling). */
export function retryableCameraError(err) {
  const n = err && err.name;
  return n === 'OverconstrainedError' || n === 'NotReadableError' || n === 'AbortError' || n === 'TypeError';
}

/**
 * Long edge, in device pixels, of a vw×vh picture shown with object-fit: contain in a boxW×boxH
 * (CSS pixels) box at this devicePixelRatio. 0 when anything is unknown.
 */
export function shownEdge(vw, vh, boxW, boxH, dpr = 1) {
  if (!(vw > 0 && vh > 0 && boxW > 0 && boxH > 0)) return 0;
  const s = Math.min(boxW / vw, boxH / vh);
  return Math.round(Math.max(vw, vh) * s * (dpr > 0 ? dpr : 1));
}

/** Largest ladder step ≤ limit; the smallest step when none fits. */
export function fitStep(ladder, limit) {
  let best = ladder[0];
  for (const e of ladder) if (e <= limit) best = e;
  return best;
}

/**
 * Most the picture needs: the shown size (never below `floor`, so small windows stay detailed
 * enough for recordings and the Output Window), and never more than the camera gives.
 */
export function capEdge(ladder, { shown = 0, videoEdge = 0, floor = 640 } = {}) {
  let limit = Math.max(floor, shown || ladder[ladder.length - 1]);
  if (videoEdge > 0) limit = Math.min(limit, Math.max(videoEdge, ladder[0]));
  return fitStep(ladder, limit);
}

/** Where the worker path starts, from the device's cores and memory (both optional hints). */
export function startEdge(ladder, { cores = 4, memory = 4, cap = Infinity } = {}) {
  // Wave M: start sharp (at the shown size, up to 960 px) and let adaptation step down if needed.
  let e = cores >= 6 ? 960 : cores >= 4 ? 800 : 640;
  if (memory && memory <= 2) e = Math.min(e, 480);
  return fitStep(ladder, Math.min(e, cap));
}

export function newAdaptState(edge) {
  return { edge, low: 0, high: 0, ceiling: Infinity };
}

/**
 * One step of adaptation, once a second. Returns a new state; `changed` says the edge moved.
 * Down: fps < rules.down for `downAfter` checks; that size then becomes a ceiling (no flapping).
 * Up: fps ≥ rules.up for `upAfter` checks, below the ceiling and the cap.
 * Over the cap (window got smaller): straight down to the cap.
 */
export function adapt(st, { fps, ladder, cap = Infinity, rules = CPU_RULES }) {
  const s = { ...st, changed: false };
  const i = Math.max(0, ladder.indexOf(s.edge));
  if (s.edge > cap) {
    const e = fitStep(ladder, cap);
    if (e !== s.edge) return { ...s, edge: e, low: 0, high: 0, changed: true };
  }
  if (!(fps > 0)) return s;
  s.low = fps < rules.down ? s.low + 1 : 0;
  s.high = fps >= rules.up ? s.high + 1 : 0;
  if (s.low >= rules.downAfter && i > 0) {
    return { ...s, ceiling: s.edge, edge: ladder[i - 1], low: 0, high: 0, changed: true };
  }
  const next = ladder[i + 1];
  if (s.high >= rules.upAfter && next && next < s.ceiling && next <= cap) {
    return { ...s, edge: next, low: 0, high: 0, changed: true };
  }
  return s;
}
