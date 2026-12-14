// src/face-track.js — steadier face tracking and the optional face mesh (owner: web-platform-engineer, Wave M)
//
// 1. OneEuro: the One Euro filter (Casiez, Roussel & Vogel, CHI 2012), a speed-adaptive low-pass
//    filter: strong smoothing while a face is still (no jitter), light smoothing while it moves
//    (little lag). Used for every tracked number: centre, eye distance, angle and mesh points.
// 2. FaceTracks: keeps a stable id per face across frames (greedy nearest-centre matching), so
//    several faces each get their own smoothing, and forgets a face 0.5 s after it was last seen.
// 3. MeshTracker: MediaPipe Face Mesh (npm @mediapipe/face_mesh, Apache-2.0, self-hosted under
//    /vendor/, loaded only when someone turns on Detailed face tracking). 478 points per face,
//    up to 3 faces, on this device. Nothing is saved or sent: points live in memory for the
//    current Live session or photo only.
//
// Coordinates here are normalized: x, y in 0..1 of the frame, eye distance as a share of width.

export const FM_VERSION = '0.4.1633559619';
export const FM_BASE = `/vendor/mediapipe-face-mesh-${FM_VERSION}/`;
export const FM_MAX_FACES = 3;

// Landmark indices of the MediaPipe canonical face model (Apache-2.0 data from MediaPipe).
export const LM = Object.freeze({
  oval: [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109],
  lipsOuter: [61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291, 409, 270, 269, 267, 0, 37, 39, 40, 185],
  lipsInner: [78, 95, 88, 178, 87, 14, 317, 402, 318, 324, 308, 415, 310, 311, 312, 13, 82, 81, 80, 191],
  eyeR: [33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246],   // subject's right (image left)
  eyeL: [263, 249, 390, 373, 374, 380, 381, 382, 362, 398, 384, 385, 386, 387, 388, 466],
  browR: [70, 63, 105, 66, 107, 55, 65, 52, 53, 46],
  browL: [300, 293, 334, 296, 336, 285, 295, 282, 283, 276],
  irisR: 468, irisL: 473, nose: 1, mouthTop: 13, mouthBottom: 14, mouthR: 61, mouthL: 291,
});

// ---------------------------------------------------------------- One Euro filter
const alphaFor = (cutoff, dt) => { const r = 2 * Math.PI * cutoff * dt; return r / (r + 1); };

export class OneEuro {
  /** minCutoff (Hz): smoothing when still; beta: how fast smoothing relaxes with speed. */
  constructor({ minCutoff = 1.2, beta = 0.25, dCutoff = 1.0 } = {}) {
    this.minCutoff = minCutoff; this.beta = beta; this.dCutoff = dCutoff;
    this.x = null; this.dx = 0; this.t = null;
  }
  reset() { this.x = null; this.dx = 0; this.t = null; }
  /** Filter value x observed at time t (seconds). */
  filter(x, t) {
    if (this.x == null || this.t == null || !(t > this.t)) { this.x = x; this.t = t; this.dx = 0; return x; }
    const dt = Math.min(0.5, t - this.t);
    const dx = (x - this.x) / dt;
    this.dx += alphaFor(this.dCutoff, dt) * (dx - this.dx);
    const cutoff = this.minCutoff + this.beta * Math.abs(this.dx);
    this.x += alphaFor(cutoff, dt) * (x - this.x);
    this.t = t;
    return this.x;
  }
}

/** Unwrap angle b next to a, so filtering never jumps across ±π. */
export function nearAngle(a, b) {
  let d = b - a;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return a + d;
}

// ---------------------------------------------------------------- tracks
/** Geometry from two eye centres and a nose (normalized; eye = distance as a share of width). */
export function geometryOf(re, le, nose, aspect = 1) {
  const cx = (re.x + le.x) / 2, cy = (re.y + le.y) / 2;
  const dx = le.x - re.x, dy = (le.y - re.y) / aspect;
  return { cx, cy, eye: Math.max(0.004, Math.hypot(dx, dy)), angle: Math.atan2(dy, dx), re, le, nose: nose || { x: cx, y: cy + 0.6 * Math.hypot(dx, dy) * aspect } };
}

const KEYS = ['cx', 'cy', 'eye', 'angle'];

/**
 * Stable, smoothed faces. update(detections, t) takes [{cx, cy, eye, angle, ...extra}] and returns
 * the tracked list in the same shape plus {id}. Extra fields (re, le, nose, points, mouth, blink…)
 * are smoothed when they are numbers, points {x,y}, or a Float32Array of points.
 */
export class FaceTracks {
  constructor({ maxFaces = 4, forgetMs = 500, minCutoff = 1.2, beta = 0.25 } = {}) {
    this.maxFaces = maxFaces; this.forgetMs = forgetMs; this.opts = { minCutoff, beta };
    this.tracks = []; this.nextId = 1;
  }
  reset() { this.tracks = []; }
  update(dets, t) {
    const now = t * 1000;
    const free = this.tracks.slice();
    const out = [];
    for (const d of (dets || []).slice(0, this.maxFaces)) {
      let best = -1, bestD = Infinity;
      free.forEach((tr, i) => { const dd = Math.hypot(tr.last.cx - d.cx, tr.last.cy - d.cy); if (dd < bestD) { bestD = dd; best = i; } });
      let tr;
      if (best >= 0 && bestD < Math.max(0.08, d.eye * 2)) tr = free.splice(best, 1)[0];
      else { tr = { id: this.nextId++, f: {}, last: null }; this.tracks.push(tr); }
      tr.seen = now;
      tr.last = this._smooth(tr, d, t);
      out.push(tr.last);
    }
    this.tracks = this.tracks.filter((tr) => now - tr.seen <= this.forgetMs);
    return out;
  }
  _f(tr, key, opts) { return tr.f[key] || (tr.f[key] = new OneEuro(opts || this.opts)); }
  _smooth(tr, d, t) {
    const s = { id: tr.id };
    for (const k of KEYS) {
      const v = k === 'angle' && tr.last ? nearAngle(tr.last.angle, d.angle) : d[k];
      s[k] = this._f(tr, k).filter(v, t);
    }
    for (const [k, v] of Object.entries(d)) {
      if (KEYS.includes(k)) continue;
      if (typeof v === 'number') s[k] = this._f(tr, k, { minCutoff: 2, beta: 0.5 }).filter(v, t);
      else if (v && typeof v.x === 'number') s[k] = { x: this._f(tr, k + '.x').filter(v.x, t), y: this._f(tr, k + '.y').filter(v.y, t) };
      else if (v instanceof Float32Array) {
        const arr = tr.f[k] || (tr.f[k] = { prev: null, filters: [] });
        const res = new Float32Array(v.length);
        for (let i = 0; i < v.length; i++) {
          const fl = arr.filters[i] || (arr.filters[i] = new OneEuro({ minCutoff: 1.5, beta: 0.4 }));
          res[i] = fl.filter(v[i], t);
        }
        s[k] = res;
      } else s[k] = v;
    }
    return s;
  }
}

// ---------------------------------------------------------------- face mesh → numbers
const P = (pts, i) => ({ x: pts[2 * i], y: pts[2 * i + 1] });
const dist = (a, b, aspect = 1) => Math.hypot(a.x - b.x, (a.y - b.y) / aspect);

/** Mouth openness: inner-lip gap / mouth width (≈ 0 closed, ≈ 0.4+ wide open). */
export function mouthOpen(pts, aspect = 1) {
  const w = dist(P(pts, LM.mouthR), P(pts, LM.mouthL), aspect);
  return w > 0 ? dist(P(pts, LM.mouthTop), P(pts, LM.mouthBottom), aspect) / w : 0;
}
/** Eye openness (lid gap / eye width): ≈ 0.25–0.35 open, < 0.12 closed. */
export function eyeOpen(pts, side, aspect = 1) {
  const [o, i, t, b] = side === 'L' ? [263, 362, 386, 374] : [33, 133, 159, 145];
  const w = dist(P(pts, o), P(pts, i), aspect);
  return w > 0 ? dist(P(pts, t), P(pts, b), aspect) / w : 0;
}

/**
 * One MediaPipe face (array of {x,y,z}, normalized) → a tracker detection: geometry from the iris
 * centres, plus points (Float32Array x,y pairs), mouth and eye openness.
 */
export function meshDetection(landmarks, aspect = 1) {
  const n = landmarks.length;
  const pts = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) { pts[2 * i] = landmarks[i].x; pts[2 * i + 1] = landmarks[i].y; }
  const re = n > LM.irisR ? P(pts, LM.irisR) : { x: (pts[66] + pts[266]) / 2, y: (pts[67] + pts[267]) / 2 };
  const le = n > LM.irisL ? P(pts, LM.irisL) : { x: (pts[526] + pts[724]) / 2, y: (pts[527] + pts[725]) / 2 };
  const g = geometryOf(re, le, P(pts, LM.nose), aspect);
  return { ...g, points: pts, mouth: mouthOpen(pts, aspect), blinkR: eyeOpen(pts, 'R', aspect), blinkL: eyeOpen(pts, 'L', aspect) };
}

/** Normalized faces → pixel geometry for the mask / overlays ({cx, cy, eye, angle, re, le, nose}). */
export function toPixels(f, w, h) {
  return {
    cx: f.cx * w, cy: f.cy * h, eye: f.eye * w, angle: f.angle,
    re: { x: f.re.x * w, y: f.re.y * h }, le: { x: f.le.x * w, y: f.le.y * h }, nose: { x: f.nose.x * w, y: f.nose.y * h },
  };
}

// ---------------------------------------------------------------- MediaPipe loaders (Face Mesh, Hands)
const scripts = new Map();
/** Load a self-hosted MediaPipe solution script once; resolves when its global exists. */
export function loadMpScript(src, globalName) {
  if (globalThis[globalName]) return Promise.resolve();
  if (!scripts.has(src)) {
    scripts.set(src, new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src;
      s.async = true;
      s.onload = () => (globalThis[globalName] ? resolve() : reject(new Error(`${globalName} did not load`)));
      s.onerror = () => { scripts.delete(src); reject(new Error(`${globalName} download failed`)); };
      document.head.append(s);
    }));
  }
  return scripts.get(src);
}

/**
 * One MediaPipe solution, loaded on demand (state: idle → loading → ready | error) and asked one
 * image at a time. cfg = {base, script, global, options, field} — field = the results list
 * (multiFaceLandmarks / multiHandLandmarks). detect() resolves the raw list ([] if none) or null.
 */
export class MpTracker extends EventTarget {
  constructor(cfg) { super(); this.cfg = cfg; this.state = 'idle'; this.error = ''; this._sol = null; this._busy = false; this._res = null; }
  _set(state, error = '') { this.state = state; this.error = error; this.dispatchEvent(new CustomEvent('state', { detail: { state, error } })); }
  load() {
    if (this.state === 'ready') return Promise.resolve(true);
    if (this._loading) return this._loading;
    this._set('loading');
    const c = this.cfg;
    this._loading = (async () => {
      try {
        await loadMpScript(c.base + c.script, c.global);
        const sol = new globalThis[c.global]({ locateFile: (f) => c.base + f });
        sol.setOptions(c.options);
        sol.onResults((r) => { this._res = r; });
        await sol.initialize();
        this._sol = sol;
        this._set('ready');
        return true;
      } catch (err) {
        this._set('error', String(err && err.message || err));
        return false;
      } finally {
        this._loading = null;
      }
    })();
    return this._loading;
  }
  get busy() { return this._busy; }
  async detect(image, { still = false } = {}) {
    if (this.state !== 'ready' || this._busy || !image) return null;
    this._busy = true;
    try {
      if (still) this._sol.setOptions({ ...this.cfg.options, staticImageMode: true });
      this._res = null;
      await this._sol.send({ image });
      if (still) this._sol.setOptions({ ...this.cfg.options, staticImageMode: false });
      const r = this._res;
      return (r && r[this.cfg.field]) || [];
    } catch (_) {
      return null;
    } finally {
      this._busy = false;
    }
  }
}

/** MediaPipe Face Mesh: 478 points (with irises) on up to 3 faces. */
export class MeshTracker extends MpTracker {
  constructor() {
    super({ base: FM_BASE, script: 'face_mesh.js', global: 'FaceMesh', field: 'multiFaceLandmarks',
      options: { maxNumFaces: FM_MAX_FACES, refineLandmarks: true, minDetectionConfidence: 0.5, minTrackingConfidence: 0.5 } });
  }
}
