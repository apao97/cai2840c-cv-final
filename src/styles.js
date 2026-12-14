/* src/styles.js — sketch, Y2K and retro style pipelines (owner: opencv-js-expert)
 *
 * Classic script, loaded ONLY inside the worker with importScripts('/src/styles.js').
 * Contract: self.STYLES = { pencil, ink, charcoal,                       (sketch)
 *                           digicam, flash, webcam, glow, glitch, crossprocess,  (Y2K, wave F)
 *                           polaroid, sepia, vhs, pixel, halftone, noir }        (retro, wave F)
 *   each (cv, imageData, params) -> ImageData (RGBA; Polaroid output is LARGER than input).
 *   params = { detail: 0..100, contrast: 0..100, mode?, stampText? }
 *     mode: ink 'lines' | 'fill'; digicam 'stamp' (default) | 'clean'. stampText: digicam only.
 *   Sketch sliders — Detail: higher = finer, more lines. Contrast: higher = darker lines, whiter paper.
 *   Wave F sliders — higher = more of the slider's label (see each style's comment block and
 *   docs/handoffs/F-contract.md §1).
 * Wave G: self.applyStack(cv, imageData, layers) -> ImageData applies up to 3 layers
 *   {style, params, strength 0..100} bottom to top (docs/handoffs/G-contract.md).
 *
 * Rules honoured here (skills cv-mat-lifecycle, opencv-js-api):
 *   - no cv.imread / cv.imshow (DOM only); input comes from cv.matFromImageData
 *   - every Mat / Size / Point / kernel is created through track() and deleted in finally
 *   - pixels are copied out of the Wasm heap before the Mats are deleted
 *   - kernel sizes forced odd; Canny/adaptiveThreshold get 8-bit single-channel input
 * Recipes follow .claude/skills/sketch-style-algorithms; constants are starting points
 * that were NOT benchmarked here (OpenCV could not be executed in the build sandbox).
 */
(function (root) {
  'use strict';

  // ---------- helpers ----------
  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }

  /** Normalise slider value: number 0..100, default 50. */
  function slider(v) {
    const n = Number(v);
    return Number.isFinite(n) ? clamp(n, 0, 100) : 50;
  }

  /** Linear map of t in 0..100 from a (at 0) to b (at 100). */
  function lerp100(t, a, b) { return a + (b - a) * (t / 100); }

  /** Force an odd integer >= min. */
  function odd(n, min) {
    let k = Math.round(n);
    if (k % 2 === 0) k += 1;
    return Math.max(min || 1, k);
  }

  /** Run fn with a tracker; everything tracked is deleted in finally. */
  function withMats(fn) {
    const owned = [];
    const track = (o) => { owned.push(o); return o; };
    try {
      return fn(track);
    } finally {
      for (let i = owned.length - 1; i >= 0; i--) {
        try { owned[i].delete(); } catch (_) { /* already deleted */ }
      }
    }
  }

  /** Gray CV_8UC1 -> RGBA ImageData copied out of the Wasm heap. */
  function grayToImageData(cv, gray, track) {
    const rgba = track(new cv.Mat());
    cv.cvtColor(gray, rgba, cv.COLOR_GRAY2RGBA, 0);
    // Copy BEFORE the finally deletes rgba (mat.data is a view into Wasm memory).
    return new ImageData(new Uint8ClampedArray(rgba.data), rgba.cols, rgba.rows);
  }

  function toGray(cv, imageData, track) {
    const src = track(cv.matFromImageData(imageData));
    const gray = track(new cv.Mat());
    cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY, 0);
    return gray;
  }

  /** Deterministic paper grain (mulberry32, fixed seed) -> CV_8UC1 Mat, values around 128. */
  function grainMat(cv, rows, cols, track) {
    let a = 0x5eed1234 >>> 0;
    const buf = new Uint8Array(rows * cols);
    for (let i = 0; i < buf.length; i++) {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      const r = ((t ^ (t >>> 14)) >>> 0) / 4294967296; // 0..1
      buf[i] = 128 + Math.round((r - 0.5) * 96);      // 80..176
    }
    return track(cv.matFromArray(rows, cols, cv.CV_8UC1, buf));
  }

  // ---------- slider -> parameter mapping (exported for tests and docs) ----------
  const mapping = {
    pencil(p) {
      return {
        blurK: odd(lerp100(p.detail, 51, 5), 3),          // Detail 0 -> 51, 100 -> 5
        // Contrast pivots on white paper: out = 255 - alpha*(255 - x)
        alpha: p.contrast <= 50 ? lerp100(p.contrast * 2, 0.6, 1.2)
                                : lerp100((p.contrast - 50) * 2, 1.2, 2.5),
      };
    },
    ink(p) {
      const mode = p.mode === 'fill' ? 'fill' : 'lines';
      const t1 = lerp100(p.detail, 150, 20);                // Detail 100 -> 20, 0 -> 150
      return {
        mode,
        t1, t2: 2.5 * t1,
        lineWidth: p.contrast < 34 ? 1 : p.contrast < 67 ? 2 : 3, // dilate size (1 = none)
        blockSize: odd(lerp100(p.detail, 31, 5), 3),       // Detail 100 -> 5, 0 -> 31
        C: lerp100(p.contrast, 2, 12),
      };
    },
    charcoal(p) {
      const t1 = lerp100(p.detail, 120, 15);
      return {
        t1, t2: 2 * t1,
        strokeK: p.detail > 70 ? 2 : 3,                     // finer strokes at high detail
        beta: lerp100(p.contrast, 0.4, 1.0),
        toneAlpha: 0.6, toneBeta: lerp100(p.contrast, 70, 100),
        grain: 0.12,
      };
    },
  };

  function normParams(params) {
    const p = params || {};
    return {
      detail: slider(p.detail), contrast: slider(p.contrast), mode: p.mode,
      stampText: typeof p.stampText === 'string' ? p.stampText : '',
      phase: phaseOf(p.phase),
    };
  }

  /** Living-grain phase (H-contract §1b): integer frame index; absent/junk -> 0. */
  function phaseOf(v) {
    const n = Number(v);
    return Number.isFinite(n) ? Math.trunc(n) : 0;
  }

  // ---------- styles ----------
  function pencil(cv, imageData, params) {
    const m = mapping.pencil(normParams(params));
    return withMats((track) => {
      const gray = toGray(cv, imageData, track);
      const inv = track(new cv.Mat());
      cv.bitwise_not(gray, inv);
      const blur = track(new cv.Mat());
      const ksize = track(new cv.Size(m.blurK, m.blurK));
      cv.GaussianBlur(inv, blur, ksize, 0, 0, cv.BORDER_DEFAULT);
      const invBlur = track(new cv.Mat());
      cv.bitwise_not(blur, invBlur);
      const dodge = track(new cv.Mat());
      cv.divide(gray, invBlur, dodge, 256, -1);            // colour dodge
      const out = track(new cv.Mat());
      dodge.convertTo(out, -1, m.alpha, 255 * (1 - m.alpha));
      return grayToImageData(cv, out, track);
    });
  }

  function ink(cv, imageData, params) {
    const m = mapping.ink(normParams(params));
    return withMats((track) => {
      const gray = toGray(cv, imageData, track);
      const smooth = track(new cv.Mat());
      cv.medianBlur(gray, smooth, 5);
      const out = track(new cv.Mat());
      if (m.mode === 'fill') {
        cv.adaptiveThreshold(smooth, out, 255, cv.ADAPTIVE_THRESH_MEAN_C,
          cv.THRESH_BINARY, m.blockSize, m.C);
      } else {
        const edges = track(new cv.Mat());
        cv.Canny(smooth, edges, m.t1, m.t2, 3, false);     // white edges on black
        let lines = edges;
        if (m.lineWidth > 1) {
          const kernel = track(cv.Mat.ones(m.lineWidth, m.lineWidth, cv.CV_8U));
          lines = track(new cv.Mat());
          cv.dilate(edges, lines, kernel);
        }
        cv.bitwise_not(lines, out);                         // black lines on white
      }
      return grayToImageData(cv, out, track);
    });
  }

  function charcoal(cv, imageData, params) {
    const m = mapping.charcoal(normParams(params));
    return withMats((track) => {
      const gray = toGray(cv, imageData, track);
      const g = track(new cv.Mat());
      const k3 = track(new cv.Size(3, 3));
      cv.GaussianBlur(gray, g, k3, 0, 0, cv.BORDER_DEFAULT);
      const edges = track(new cv.Mat());
      cv.Canny(g, edges, m.t1, m.t2, 3, false);
      const kernel = track(cv.Mat.ones(m.strokeK, m.strokeK, cv.CV_8U));
      const thick = track(new cv.Mat());
      cv.dilate(edges, thick, kernel);
      const smudge = track(new cv.Mat());
      cv.GaussianBlur(thick, smudge, k3, 0, 0, cv.BORDER_DEFAULT);
      const tone = track(new cv.Mat());
      gray.convertTo(tone, -1, m.toneAlpha, m.toneBeta);
      const drawn = track(new cv.Mat());
      cv.addWeighted(tone, 1.0, smudge, -m.beta, 0, drawn);
      const grain = grainMat(cv, drawn.rows, drawn.cols, track);
      const out = track(new cv.Mat());
      // grain is centred on 128: add (grain-128)*w  ==  addWeighted(drawn,1, grain,w, -128*w)
      cv.addWeighted(drawn, 1.0, grain, m.grain, -128 * m.grain, out);
      return grayToImageData(cv, out, track);
    });
  }

  // ======================================================================
  // Wave F: Y2K and retro photo filters (contract docs/handoffs/F-contract.md)
  //
  // Approach: OpenCV does the neighbourhood work (resize, blur, Canny, borders,
  // text); per-pixel colour curves, noise and compositing run as JS loops over
  // copies of the pixels (allowed by contract §2; <= 2048 px). Output alpha is 255.
  // Sizes that should look the same at preview (800 px) and save (2048 px) are
  // given in "800-px units" and multiplied by S = longEdge / 800.
  // Noise is seeded from (style id, width*height) only, so moving a slider changes
  // its strength but never reshuffles the pattern.
  // ======================================================================

  const FALLBACK = { INTER_NEAREST: 0, INTER_LINEAR: 1, INTER_AREA: 3, BORDER_CONSTANT: 0,
    FONT_HERSHEY_SIMPLEX: 0, LINE_AA: 16,
    THRESH_BINARY_INV: 1, RETR_EXTERNAL: 0, RETR_LIST: 1, CHAIN_APPROX_NONE: 1 };
  function K(cv, name) { return typeof cv[name] === 'number' ? cv[name] : FALLBACK[name]; }

  function hashStr(s) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    return h;
  }
  /** mulberry32 seeded from style id + width*height (+ living-grain phase). Returns () -> [0, 1).
   *  Seed = base XOR mix(phase); phase 0 leaves the base seed untouched, so output is
   *  byte-identical to the pre-H1 behaviour. */
  function makeRng(styleId, w, h, phase) {
    let a = (hashStr(styleId) ^ Math.imul((w * h) >>> 0, 0x9e3779b1)) >>> 0;
    if (phase) a = (a ^ Math.imul(phase >>> 0, 0x85ebca6b) ^ 0x27d4eb2f) >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  /** Triangular noise in (-1, 1), roughly bell-shaped. */
  function tri(rng) { return rng() + rng() - 1; }

  /** Living-grain drift for scan lines, in rows per phase step (sub-pixel). */
  const SCAN_DRIFT = 0.25;
  /**
   * Scan-line multiplier for row y. Dark lines cover [0, lineT) of every `period` rows,
   * shifted down by `offset` rows (may be fractional). A row partly covered gets a
   * proportional darkening. offset 0 returns exactly `darkF` or 1 (pre-H1 output).
   */
  function scanFactor(y, period, lineT, offset, darkF) {
    let cov;
    if (offset === 0) {
      cov = (y % period) < lineT ? 1 : 0;
    } else {
      let p = (y - offset) % period;
      if (p < 0) p += period;
      // overlap of [p, p+1) with [0, lineT) and with the next line [period, period+lineT)
      cov = Math.max(0, Math.min(p + 1, lineT) - p) + Math.max(0, Math.min(p + 1, period + lineT) - Math.max(p, period));
      cov = Math.min(1, cov);
    }
    return cov === 0 ? 1 : cov === 1 ? darkF : 1 - (1 - darkF) * cov;
  }

  function scaleOf(w, h) { return Math.max(w, h) / 800; }
  function luma(r, g, b) { return (77 * r + 150 * g + 29 * b) >> 8; }
  function screen(a, b) { return 255 - ((255 - a) * (255 - b)) / 255; }
  function smooth(t) { return t * t * (3 - 2 * t); }
  /** 256-entry lookup table from fn: 0..1 -> 0..1 (clamped by the typed array). */
  function lut(fn) {
    const t = new Uint8ClampedArray(256);
    for (let i = 0; i < 256; i++) t[i] = Math.round(255 * fn(i / 255));
    return t;
  }

  /** Input RGBA Mat plus a JS copy of its pixels. */
  function readRGBA(cv, imageData, track) {
    const src = track(cv.matFromImageData(imageData));
    return { src, w: src.cols, h: src.rows, px: new Uint8ClampedArray(src.data) };
  }
  /** Copy a Mat's pixels out of the Wasm heap. */
  function pixelsOf(mat) { return new Uint8ClampedArray(mat.data); }
  function rgbaMat(cv, px, w, h, track) { return track(cv.matFromArray(h, w, cv.CV_8UC4, px)); }
  /** Final ImageData from a JS buffer (already outside the Wasm heap). */
  function finish(px, w, h) {
    for (let i = 3; i < px.length; i += 4) px[i] = 255;
    return new ImageData(px, w, h);
  }

  function resizeMat(cv, src, w, h, interp, track) {
    const dst = track(new cv.Mat());
    const size = track(new cv.Size(Math.max(1, w), Math.max(1, h)));
    cv.resize(src, dst, size, 0, 0, interp);
    return dst;
  }
  /** Gaussian blur with an explicit odd kernel derived from sigma. */
  function gaussMat(cv, src, sigma, track) {
    const k = odd(sigma * 6 + 1, 3);
    const dst = track(new cv.Mat());
    const size = track(new cv.Size(k, k));
    cv.GaussianBlur(src, dst, size, sigma, sigma, cv.BORDER_DEFAULT);
    return dst;
  }
  /** Large-radius blur: shrink, blur with sigma 3, grow back (keeps 2048-px renders fast). */
  function wideBlur(cv, src, sigma, track) {
    if (sigma <= 3) return gaussMat(cv, src, Math.max(0.5, sigma), track);
    const f = 3 / sigma;
    const small = resizeMat(cv, src, Math.round(src.cols * f), Math.round(src.rows * f),
      K(cv, 'INTER_AREA'), track);
    const blurred = gaussMat(cv, small, 3, track);
    return resizeMat(cv, blurred, src.cols, src.rows, K(cv, 'INTER_LINEAR'), track);
  }
  /** Horizontal-only blur (tape chroma bleed). k is forced odd; k < 3 returns src. */
  function horizBlur(cv, src, k, track) {
    k = odd(k, 1);
    if (k < 3) return src;
    const dst = track(new cv.Mat());
    const size = track(new cv.Size(k, 1));
    cv.GaussianBlur(src, dst, size, 0, 0, cv.BORDER_DEFAULT);
    return dst;
  }
  /** Squared normalised distance from centre: 0 at centre, 0.5 at edge midpoints, 1 at corners. */
  // Live-speed buffer reuse (G-contract §4): plain JS tables, never Mats, so no
  // delete path is needed. Read-only after creation; keyed by size so live frames
  // (same size every frame) reuse them. One entry is kept per cache.
  let radialCache = null;
  function radialTables(w, h) {
    if (radialCache && radialCache.w === w && radialCache.h === h) return radialCache;
    const cx = (w - 1) / 2, cy = (h - 1) / 2;
    const dx2 = new Float32Array(w), dy2 = new Float32Array(h);
    for (let x = 0; x < w; x++) { const d = cx > 0 ? (x - cx) / cx : 0; dx2[x] = d * d / 2; }
    for (let y = 0; y < h; y++) { const d = cy > 0 ? (y - cy) / cy : 0; dy2[y] = d * d / 2; }
    radialCache = { w, h, dx2, dy2 };
    return radialCache;
  }
  /** Table of r2^p for r2 in [0, 1] (1024 steps); replaces a per-pixel Math.pow. */
  function powTable(p) {
    const t = new Float32Array(1025);
    for (let i = 0; i <= 1024; i++) t[i] = Math.pow(i / 1024, p);
    return t;
  }

  // ---------- Digicam date stamp (contract §3) ----------
  const STAMP_ORANGE = [255, 138, 31]; // #FF8A1F
  /**
   * Draw `text` bottom-right in orange with a soft glow, into px (RGBA, w x h).
   * Text is drawn with cv.putText into a small stamp-sized Mat, not the full image.
   * Skips silently if cv.putText is missing or the text is empty; a stamp failure
   * never fails the photo. Returns true when drawn.
   */
  function drawStamp(cv, px, w, h, text, track) {
    if (typeof cv.putText !== 'function' || !cv.Mat || typeof cv.Mat.zeros !== 'function') return false;
    // Hershey fonts are ASCII only.
    const s = String(text == null ? '' : text).replace(/[^\x20-\x7E]/g, '').trim().slice(0, 32);
    if (!s) return false;
    const capH = Math.max(9, w * 0.034);              // digit height ~3.4% of width
    const scale = capH / 22;                          // Hershey simplex: ~22 px digit height at scale 1 (estimate)
    const thick = Math.max(1, Math.round(scale * 1.7));
    let units = 0;                                    // advance widths in Hershey units (estimate)
    for (const ch of s) units += ch === ' ' ? 16 : (ch === "'" || ch === '.' || ch === ':') ? 8 : 20;
    const pad = Math.ceil(thick * 3 + capH * 0.3);
    const bw = Math.min(w, Math.ceil(units * scale) + thick + 2 * pad);
    const bh = Math.min(h, Math.ceil(capH) + 2 * pad);
    if (bw < 4 || bh < 4) return false;
    const margin = Math.round(Math.min(w, h) * 0.045);
    const x0 = clamp(w - margin + pad - bw, 0, w - bw);
    const y0 = clamp(h - margin + pad - bh, 0, h - bh);
    const org = { x: pad, y: pad + Math.round(capH) };
    const white = [255, 255, 255, 255];
    const font = K(cv, 'FONT_HERSHEY_SIMPLEX'), aa = K(cv, 'LINE_AA');
    let core, glow;
    try {
      const coreM = track(cv.Mat.zeros(bh, bw, cv.CV_8UC1));
      cv.putText(coreM, s, org, font, scale, white, thick, aa, false);
      const haloM = track(cv.Mat.zeros(bh, bw, cv.CV_8UC1));
      cv.putText(haloM, s, org, font, scale, white, thick * 3, aa, false);
      core = pixelsOf(coreM);
      glow = pixelsOf(gaussMat(cv, haloM, Math.max(1, thick * 1.2), track));
    } catch (_) {
      return false; // decoration only; the tracked Mats are still deleted by withMats
    }
    const [or, og, ob] = STAMP_ORANGE;
    for (let y = 0; y < bh; y++) {
      for (let x = 0; x < bw; x++) {
        const j = y * bw + x;
        const ga = (glow[j] / 255) * 0.55, ca = core[j] / 255;
        if (ga === 0 && ca === 0) continue;
        const i = ((y0 + y) * w + (x0 + x)) * 4;
        let r = screen(px[i], or * ga), g = screen(px[i + 1], og * ga), b = screen(px[i + 2], ob * ga);
        r += (or - r) * ca; g += (og - g) * ca; b += (ob - b) * ca;
        px[i] = r; px[i + 1] = g; px[i + 2] = b;
      }
    }
    return true;
  }

  // ---------- slider mapping for the new styles ----------
  // Every value moves monotonically with its slider in the "more of the label" direction.
  Object.assign(mapping, {
    digicam(p) {
      return {
        grain: lerp100(p.detail, 0, 34),            // Grain: noise amplitude (8-bit levels)
        glow: lerp100(p.contrast, 0, 1.1),          // Glow: bloom strength
        threshold: lerp100(p.contrast, 215, 150),   // Glow: more of the image blooms
        bloomFrac: 0.02,                            // bloom sigma = 2% of long edge
        stamp: p.mode !== 'clean',                  // default mode 'stamp'
      };
    },
    flash(p) {
      return { vignette: lerp100(p.detail, 0, 0.85), punch: lerp100(p.contrast, 0, 1), centre: 1.12 };
    },
    webcam(p) {
      return { block: lerp100(p.detail, 1.6, 9), wash: lerp100(p.contrast, 0, 1) }; // block in 800-px units
    },
    glow(p) {
      return {
        sigmaFrac: lerp100(p.detail, 0.006, 0.04),  // Softness: blur radius (fraction of long edge)
        mix: lerp100(p.detail, 0.05, 0.45),         // Softness: how much of the blur replaces the base
        glow: lerp100(p.contrast, 0.15, 1.0),       // Glow: screen strength
        tint: lerp100(p.contrast, 0.25, 0.6),       // Glow: pink-lavender haze
      };
    },
    glitch(p) {
      return {
        shift: lerp100(p.detail, 0, 0.03),          // R/B offset, fraction of width
        bands: Math.round(lerp100(p.detail, 0, 10)), // displaced slices
        bandShift: lerp100(p.detail, 0, 0.08),      // slice displacement, fraction of width
        scan: lerp100(p.contrast, 0, 0.55),         // scan-line darkening
      };
    },
    crossprocess(p) {
      return { shift: lerp100(p.detail, 0, 1), contrast: lerp100(p.contrast, 0, 1) };
    },
    polaroid(p) {
      return { fade: lerp100(p.detail, 0, 1), warmth: lerp100(p.contrast, -0.3, 1.0) };
    },
    sepia(p) {
      const age = lerp100(p.detail, 0, 1);
      return {
        age,
        grain: 4 + 24 * age,
        scratches: Math.round(14 * age),
        dust: Math.round(60 * age),
        lift: 10 + 30 * age,
        vignette: 0.2 + 0.4 * age,
        tone: lerp100(p.contrast, 0.3, 1.0),        // Tone: blend gray -> full sepia
      };
    },
    vhs(p) {
      return { noise: lerp100(p.detail, 0, 1), bleed: lerp100(p.contrast, 0, 1) };
    },
    pixel(p) {
      return {
        block: lerp100(p.detail, 2, 24),            // pixel size in 800-px units
        levels: Math.max(2, Math.round(16 * Math.pow(2 / 16, p.contrast / 100))), // 16 -> 6 -> 2
      };
    },
    halftone(p) {
      return {
        cell: lerp100(p.detail, 4, 20),             // dot pitch in 800-px units
        gamma: lerp100(p.contrast, 1.7, 0.6),       // Ink: lower gamma = bigger dots
        edges: clamp((p.contrast - 25) / 75, 0, 1), // Ink: bold outline weight
      };
    },
    noir(p) {
      return { grain: lerp100(p.detail, 0, 1), gain: lerp100(p.contrast, 1, 12), vignette: 0.5 };
    },
  });

  // ---------- Y2K ----------

  /* Digicam — early-2000s CCD point-and-shoot.
   * Recipe: warm per-channel LUT (+exposure, R up, B down) and +12% saturation ->
   *   highlight bloom (pixels above a threshold, wideBlur, screen-blended) ->
   *   orange date stamp (mode 'stamp', params.stampText) -> CCD colour noise,
   *   stronger in shadows.
   * Grain (detail): noise amplitude 0..34.  Glow (contrast): bloom strength 0..1.1 and
   *   threshold 215..150 (more highlights bloom).  mode 'clean' skips the stamp.
   */
  function digicam(cv, imageData, params) {
    const p = normParams(params);
    const m = mapping.digicam(p);
    return withMats((track) => {
      const { w, h, px } = readRGBA(cv, imageData, track);
      const rng = makeRng('digicam', w, h, p.phase);
      const lr = lut((t) => t * 1.10 + 0.04), lg = lut((t) => t * 1.05 + 0.025), lb = lut((t) => t * 0.94 + 0.012);
      const hl = new Uint8ClampedArray(px.length);
      const thr = m.threshold, span = 255 - thr;
      for (let i = 0; i < px.length; i += 4) {
        let r = lr[px[i]], g = lg[px[i + 1]], b = lb[px[i + 2]];
        const L = luma(r, g, b);
        r = L + (r - L) * 1.12; g = L + (g - L) * 1.12; b = L + (b - L) * 1.12;
        px[i] = r; px[i + 1] = g; px[i + 2] = b;
        const k = L > thr ? (L - thr) / span : 0;
        hl[i] = px[i] * k; hl[i + 1] = px[i + 1] * k; hl[i + 2] = px[i + 2] * k; hl[i + 3] = 255;
      }
      if (m.glow > 0) {
        const bloom = pixelsOf(wideBlur(cv, rgbaMat(cv, hl, w, h, track), m.bloomFrac * Math.max(w, h), track));
        const gain = 2.2 * m.glow;
        for (let i = 0; i < px.length; i += 4) {
          for (let c = 0; c < 3; c++) px[i + c] = screen(px[i + c], Math.min(255, bloom[i + c] * gain));
        }
      }
      if (m.stamp) drawStamp(cv, px, w, h, p.stampText, track);
      if (m.grain > 0) {
        for (let i = 0; i < px.length; i += 4) {
          const L = luma(px[i], px[i + 1], px[i + 2]);
          const amp = m.grain * (1.25 - (L / 255) * 0.75);
          const n = tri(rng) * amp * 0.6;
          px[i] += n + (rng() - 0.5) * amp * 0.8;
          px[i + 1] += n + (rng() - 0.5) * amp * 0.8;
          px[i + 2] += n + (rng() - 0.5) * amp * 0.8;
        }
      }
      return finish(px, w, h);
    });
  }

  /* Flash — on-camera flash.
   * Recipe: radial gain (centre x1.12, falls off toward corners) -> contrast LUT that
   *   steepens around mid-grey and crushes blacks -> saturation boost, slight cool cast.
   * Vignette (detail): edge falloff 0..0.85.  Punch (contrast): contrast x1..x1.9,
   *   black crush 0..7%, saturation x1..x1.55.
   */
  let flashFalloff = null; // r2^0.8 table, built once
  function flash(cv, imageData, params) {
    const m = mapping.flash(normParams(params));
    return withMats((track) => {
      const { w, h, px } = readRGBA(cv, imageData, track);
      const { dx2, dy2 } = radialTables(w, h);
      const P = m.punch, bk = 0.07 * P;
      const curve = lut((t) => (((t - 0.5) * (1 + 0.9 * P) + 0.5 - 0.04 * P) - bk) / (1 - bk));
      const sat = 1 + 0.55 * P;
      const fall = flashFalloff || (flashFalloff = powTable(0.8));
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const i = (y * w + x) * 4;
          const g = m.centre * (1 - m.vignette * fall[((dx2[x] + dy2[y]) * 1024 + 0.5) | 0]);
          let r = curve[Math.min(255, (px[i] * g) | 0)];
          let gg = curve[Math.min(255, (px[i + 1] * g) | 0)];
          let b = curve[Math.min(255, (px[i + 2] * g) | 0)];
          const L = luma(r, gg, b);
          r = L + (r - L) * sat; gg = L + (gg - L) * sat; b = L + (b - L) * sat;
          px[i] = r * 0.99; px[i + 1] = gg; px[i + 2] = b * 1.03 + 2;
        }
      }
      return finish(px, w, h);
    });
  }

  /* Webcam — 2003 USB webcam.
   * Recipe: resize down (INTER_AREA) to 1/block, slight Gaussian blur, wash-out tone
   *   (lifted blacks, capped whites, lower saturation, blue-green tint, faint noise) on
   *   the small image, then resize up with INTER_NEAREST so blocks stay hard.
   * Blockiness (detail): block 1.6..9 px per 800 px.  Wash-out (contrast): black lift
   *   10..70, white cap 250..220, saturation 0.9..0.35, tint stronger.
   */
  function webcam(cv, imageData, params) {
    const m = mapping.webcam(normParams(params));
    return withMats((track) => {
      const { src, w, h } = readRGBA(cv, imageData, track);
      const b = Math.max(1, m.block * scaleOf(w, h));
      const sw = Math.max(1, Math.round(w / b)), sh = Math.max(1, Math.round(h / b));
      const small = resizeMat(cv, src, sw, sh, K(cv, 'INTER_AREA'), track);
      const soft = gaussMat(cv, small, 0.7, track);
      const spx = pixelsOf(soft);
      const W = m.wash, rng = makeRng('webcam', w, h, phaseOf(params && params.phase));
      const lift = 10 + 60 * W, top = 250 - 30 * W, sat = 0.9 - 0.55 * W;
      const tone = lut((t) => (lift + Math.pow(t, 0.95) * (top - lift)) / 255);
      const tg = 3 + 5 * W, tb = 6 + 10 * W;
      for (let i = 0; i < spx.length; i += 4) {
        let r = tone[spx[i]], g = tone[spx[i + 1]], bb = tone[spx[i + 2]];
        const L = luma(r, g, bb);
        const n = tri(rng) * 6;
        spx[i] = L + (r - L) * sat + n;
        spx[i + 1] = L + (g - L) * sat + tg + n;
        spx[i + 2] = L + (bb - L) * sat + tb + n;
        spx[i + 3] = 255;
      }
      const up = resizeMat(cv, rgbaMat(cv, spx, sw, sh, track), w, h, K(cv, 'INTER_NEAREST'), track);
      return finish(pixelsOf(up), w, h);
    });
  }

  /* Glow — dreamy Y2K soft focus.
   * Recipe: wideBlur copy; base = mix(sharp, blur); screen-blend blur^2 (bright parts
   *   glow most); screen a pink-lavender haze (120,70,140); slight green pull.
   * Softness (detail): blur sigma 0.6%..4% of long edge, mix 0.05..0.45.
   * Glow (contrast): screen strength 0.15..1.0, haze 0.25..0.6.
   */
  function glow(cv, imageData, params) {
    const m = mapping.glow(normParams(params));
    return withMats((track) => {
      const { src, w, h, px } = readRGBA(cv, imageData, track);
      const bl = pixelsOf(wideBlur(cv, src, m.sigmaFrac * Math.max(w, h), track));
      const haze = [120 * m.tint, 70 * m.tint, 140 * m.tint];
      const mult = [1.0, 0.95, 1.0];
      const gk = (1.3 * m.glow) / 255;
      for (let i = 0; i < px.length; i += 4) {
        for (let c = 0; c < 3; c++) {
          const v = bl[i + c];
          const base = px[i + c] * (1 - m.mix) + v * m.mix;
          const o = screen(base, Math.min(255, v * v * gk));
          px[i + c] = screen(o, haze[c]) * mult[c];
        }
      }
      return finish(px, w, h);
    });
  }

  /* Glitch — digital corruption.
   * Recipe: red sampled +shift px, blue -shift px (RGB split); seeded horizontal slices
   *   displaced sideways, ~40% of them with rotated channels; thin dark scan lines
   *   every ~3 px (per 800 px); +15% saturation.
   * Shift (detail): split 0..3% of width, slices 0..10, slice offset 0..8% of width.
   *   Shift 0 = no split, no slices.
   * Scan lines (contrast): line darkening 0..55%.
   */
  function glitch(cv, imageData, params) {
    const m = mapping.glitch(normParams(params));
    return withMats((track) => {
      const { w, h, px } = readRGBA(cv, imageData, track);
      const ph = phaseOf(params && params.phase);
      const S = scaleOf(w, h), rng = makeRng('glitch', w, h, ph);
      const scanOff = ph * SCAN_DRIFT;
      const s = Math.round(m.shift * w);
      const rowOff = new Int32Array(h), rowRot = new Uint8Array(h);
      for (let k = 0; k < m.bands; k++) {
        const y0 = Math.floor(rng() * h);
        const bh = Math.max(1, Math.round((0.005 + rng() * 0.05) * h));
        const off = Math.round((rng() * 2 - 1) * m.bandShift * w);
        const rot = rng() < 0.4 ? 1 : 0;
        for (let y = y0; y < Math.min(h, y0 + bh); y++) { rowOff[y] += off; rowRot[y] |= rot; }
      }
      const period = Math.max(2, Math.round(3 * S)), lineT = Math.max(1, Math.round(S));
      const out = new Uint8ClampedArray(px.length);
      const wm = w - 1;
      for (let y = 0; y < h; y++) {
        const o = rowOff[y], row = y * w;
        const f = scanFactor(y, period, lineT, scanOff, 1 - m.scan);
        for (let x = 0; x < w; x++) {
          const xr = clamp(x + s + o, 0, wm), xg = clamp(x + o, 0, wm), xb = clamp(x - s + o, 0, wm);
          let r = px[(row + xr) * 4], g = px[(row + xg) * 4 + 1], b = px[(row + xb) * 4 + 2];
          if (rowRot[y]) { const t = r; r = g; g = b; b = t; }
          const L = luma(r, g, b);
          const i = (row + x) * 4;
          out[i] = (L + (r - L) * 1.15) * f;
          out[i + 1] = (L + (g - L) * 1.15) * f;
          out[i + 2] = (L + (b - L) * 1.15) * f;
        }
      }
      return finish(out, w, h);
    });
  }

  /* Cross-process — slide film developed in C-41.
   * Recipe: per-channel curves (LUTs). Base S-curve S(t,k) = t + 2k(smoothstep(t) - t).
   *   R: steeper S, darker shadows.  G: S + shadow/highlight lift.  B: gentle S,
   *   compressed to [0.13s, 1-0.19s] -> cyan-green shadows, yellow highlights.
   *   Then saturation x(1 + 0.25c).
   * Shift (detail): colour-curve offsets 0..1.  Contrast (contrast): S-curve 0.15..1.0.
   */
  function crossprocess(cv, imageData, params) {
    const m = mapping.crossprocess(normParams(params));
    return withMats((track) => {
      const { w, h, px } = readRGBA(cv, imageData, track);
      const s = m.shift, a = 0.15 + 0.85 * m.contrast;
      const S = (t, k) => t + (smooth(t) - t) * 2 * k;
      const lr = lut((t) => S(t, a * 1.3) - s * 0.10 * (1 - t) * (1 - t) + s * 0.04 * t);
      const lg = lut((t) => S(t, a) + s * 0.07 * (1 - t) + s * 0.03 * t);
      const lb = lut((t) => S(t, a * 0.5) * (1 - 0.32 * s) + 0.13 * s);
      const sat = 1 + 0.25 * m.contrast;
      for (let i = 0; i < px.length; i += 4) {
        const r = lr[px[i]], g = lg[px[i + 1]], b = lb[px[i + 2]];
        const L = luma(r, g, b);
        px[i] = L + (r - L) * sat; px[i + 1] = L + (g - L) * sat; px[i + 2] = L + (b - L) * sat;
      }
      return finish(px, w, h);
    });
  }

  // ---------- Retro ----------

  /* Polaroid — 70s instant photo.  OUTPUT IS LARGER THAN INPUT.
   * Recipe: slight Gaussian softening -> fade (lifted blacks, lowered whites, lower
   *   saturation) -> warm cast + teal shadows -> soft vignette -> cv.copyMakeBorder with
   *   off-white #F6F3EB: sides/top 6% of the short edge, bottom 24% -> faint paper noise
   *   on the border.
   * Fade (detail): black lift 6..64, white 250..224, saturation 1..0.62.
   * Warmth (contrast): R +(-7..24), G +(-2..8), B -(-8..26); 0 is slightly cool.
   */
  function polaroid(cv, imageData, params) { return polaroidAt(cv, imageData, params, 1); }

  /* Polaroid with a layer strength s (0..1], used by applyStack (G-contract §2):
   * the filtered photo is addWeighted with the unframed input at s, THEN the frame is
   * added at full strength. s = 1 is plain Polaroid. */
  function polaroidAt(cv, imageData, params, s) {
    const m = mapping.polaroid(normParams(params));
    return withMats((track) => {
      const { src, w, h } = readRGBA(cv, imageData, track);
      const S = scaleOf(w, h);
      const px = pixelsOf(gaussMat(cv, src, Math.max(0.5, 0.7 * S), track));
      const f = m.fade, Wm = m.warmth;
      const lift = 6 + 58 * f, top = 250 - 26 * f, sat = 1 - 0.38 * f;
      const tone = lut((t) => (lift + t * (top - lift)) / 255);
      const { dx2, dy2 } = radialTables(w, h);
      const teal = 0.4 + f;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const i = (y * w + x) * 4;
          let r = tone[px[i]], g = tone[px[i + 1]], b = tone[px[i + 2]];
          const L = luma(r, g, b), sh = 1 - L / 255;
          const v = 1 - 0.15 * (dx2[x] + dy2[y]);
          r = (L + (r - L) * sat + 24 * Wm) * v;
          g = (L + (g - L) * sat + 8 * Wm + 6 * sh * teal) * v;
          b = (L + (b - L) * sat - 26 * Wm + 8 * sh * teal) * v;
          px[i] = r; px[i + 1] = g; px[i + 2] = b; px[i + 3] = 255;
        }
      }
      const m0 = Math.min(w, h);
      const side = Math.max(2, Math.round(0.06 * m0)), bottom = Math.max(6, Math.round(0.24 * m0));
      let photo = rgbaMat(cv, px, w, h, track);
      if (s < 1) {
        const mixed = track(new cv.Mat());
        cv.addWeighted(photo, s, src, 1 - s, 0, mixed);
        photo = mixed;
      }
      const framed = track(new cv.Mat());
      cv.copyMakeBorder(photo, framed, side, bottom, side, side,
        K(cv, 'BORDER_CONSTANT'), [246, 243, 235, 255]);
      const W = framed.cols, H = framed.rows;
      const out = pixelsOf(framed);
      const rng = makeRng('polaroid', w, h);
      for (let y = 0; y < H; y++) {
        const inRow = y >= side && y < side + h;
        for (let x = 0; x < W; x++) {
          if (inRow && x >= side && x < side + w) continue;
          const i = (y * W + x) * 4, n = tri(rng) * 2.5;
          out[i] += n; out[i + 1] += n; out[i + 2] += n;
        }
      }
      return finish(out, W, H);
    });
  }

  /* Sepia — old photograph.
   * Recipe: slight Gaussian softening -> luminance -> gradient map
   *   (20,12,6) / (150,108,66) / (250,238,212), blended with plain grey by Tone ->
   *   lifted blacks -> vignette -> film grain -> seeded light scratches (near-vertical,
   *   slight drift) and dust specks (dark and light discs).
   * Age (detail): grain 4..28, scratches 0..14, dust 0..60, black lift 10..40,
   *   vignette 0.2..0.6, softening grows.
   * Tone (contrast): sepia strength 0.3..1.0.
   */
  function sepia(cv, imageData, params) {
    const m = mapping.sepia(normParams(params));
    return withMats((track) => {
      const { src, w, h } = readRGBA(cv, imageData, track);
      const S = scaleOf(w, h), rng = makeRng('sepia', w, h, phaseOf(params && params.phase));
      const px = pixelsOf(gaussMat(cv, src, Math.max(0.5, (0.5 + 0.8 * m.age) * S), track));
      const stops = [[20, 12, 6], [150, 108, 66], [250, 238, 212]];
      const map = [0, 1, 2].map((c) => lut((t) => {
        const a = t < 0.5 ? stops[0][c] : stops[1][c], b = t < 0.5 ? stops[1][c] : stops[2][c];
        const u = t < 0.5 ? t * 2 : (t - 0.5) * 2;
        return (a + (b - a) * u) / 255;
      }));
      const { dx2, dy2 } = radialTables(w, h);
      const lk = 1 - m.lift / 255;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const i = (y * w + x) * 4;
          const L = luma(px[i], px[i + 1], px[i + 2]);
          const v = 1 - m.vignette * (dx2[x] + dy2[y]);
          const n = tri(rng) * m.grain;
          for (let c = 0; c < 3; c++) {
            const col = L * (1 - m.tone) + map[c][L] * m.tone;
            px[i + c] = (m.lift + col * lk) * v + n;
          }
        }
      }
      const lineW = Math.max(1, Math.round(S));
      for (let k = 0; k < m.scratches; k++) {
        let x = rng() * w;
        const y0 = Math.floor(rng() * h * 0.6), len = Math.floor((0.2 + 0.8 * rng()) * h);
        const drift = (rng() - 0.5) * 0.02, a = 0.25 + 0.5 * rng(), add = 60 + 50 * rng();
        for (let y = y0; y < Math.min(h, y0 + len); y++, x += drift) {
          for (let d = 0; d < lineW; d++) {
            const xi = Math.floor(x) + d;
            if (xi < 0 || xi >= w) continue;
            const i = (y * w + xi) * 4;
            for (let c = 0; c < 3; c++) px[i + c] += add * a;
          }
        }
      }
      for (let k = 0; k < m.dust; k++) {
        const cx = rng() * w, cy = rng() * h, r = (0.5 + rng() * 1.5) * S;
        const dark = rng() < 0.6, a = 0.4 + 0.5 * rng();
        const r2 = r * r;
        for (let y = Math.max(0, Math.floor(cy - r)); y <= Math.min(h - 1, Math.ceil(cy + r)); y++) {
          for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(w - 1, Math.ceil(cx + r)); x++) {
            if ((x - cx) * (x - cx) + (y - cy) * (y - cy) > r2) continue;
            const i = (y * w + x) * 4;
            for (let c = 0; c < 3; c++) {
              const t = dark ? px[i + c] * 0.3 : 240;
              px[i + c] += (t - px[i + c]) * a;
            }
          }
        }
      }
      return finish(px, w, h);
    });
  }

  /* VHS — 80s/90s tape.
   * Recipe: two horizontal GaussianBlurs of the input: a small one for luma (tape
   *   softness), a wide one for chroma (bleed). Recombine Y (sharp-ish) with Cb/Cr
   *   (bled, shifted right) via YCbCr, chroma x1.1..1.3 with a slight red push,
   *   lifted blacks / lowered whites, luma noise, faint scan lines, a seeded
   *   tracking-noise band in the lower fifth (rows jittered sideways + bright noise),
   *   and sparse white dropout streaks.
   * Noise (detail): noise 4..30, band strength 0.3..1.0, band height 3..6% of height,
   *   streaks 0..1% of rows.
   * Bleed (contrast): chroma blur 2..28 px and shift 1..6 px (per 800 px), saturation.
   */
  function vhs(cv, imageData, params) {
    const m = mapping.vhs(normParams(params));
    return withMats((track) => {
      const { src, w, h } = readRGBA(cv, imageData, track);
      const ph = phaseOf(params && params.phase);
      const S = scaleOf(w, h), rng = makeRng('vhs', w, h, ph);
      const scanOff = ph * SCAN_DRIFT;
      const N = m.noise, B = m.bleed;
      const chroma = pixelsOf(horizBlur(cv, src, (2 + 26 * B) * S, track));
      const lum = pixelsOf(horizBlur(cv, src, Math.max(3, 2.2 * S), track));
      const cShift = Math.round((1 + 5 * B) * S), csat = 1.1 + 0.2 * B;
      const amp = 4 + 26 * N, band = 0.3 + 0.7 * N;
      const rowOff = new Int32Array(h), rowBoost = new Float32Array(h);
      let u = rng();
      if (ph) u = (((makeRng('vhs', w, h, 0)() - ph * 0.004) % 1) + 1) % 1; // band rolls ~0.5% of height per frame
      const yc = h * (0.78 + u * 0.12), half = Math.max(2, h * (0.015 + 0.015 * N));
      for (let y = Math.max(0, Math.floor(yc - half)); y < Math.min(h, Math.ceil(yc + half)); y++) {
        const e = 1 - Math.abs(y - yc) / half;
        rowOff[y] = Math.round((rng() - 0.5) * w * 0.07 * band * e);
        rowBoost[y] = band * (0.4 + 0.6 * e);
      }
      const period = Math.max(2, Math.round(2 * S)), lineT = Math.max(1, Math.round(S * 0.6));
      const lift = 12, top = 240, yk = (top - lift) / 255;
      const out = new Uint8ClampedArray(lum.length);
      const wm = w - 1;
      for (let y = 0; y < h; y++) {
        const off = rowOff[y], boost = rowBoost[y], row = y * w;
        const lineF = scanFactor(y, period, lineT, scanOff, 0.88);
        for (let x = 0; x < w; x++) {
          const il = (row + clamp(x + off, 0, wm)) * 4;
          const ic = (row + clamp(x - cShift + off, 0, wm)) * 4;
          let Y = 0.299 * lum[il] + 0.587 * lum[il + 1] + 0.114 * lum[il + 2];
          const R = chroma[ic], G = chroma[ic + 1], Bc = chroma[ic + 2];
          const cb = (-0.1687 * R - 0.3313 * G + 0.5 * Bc) * csat;
          const cr = (0.5 * R - 0.4187 * G - 0.0813 * Bc) * csat + 4;
          Y += tri(rng) * amp;
          if (boost > 0) Y += boost * (rng() < 0.3 ? 200 * rng() : rng() * 90 - 20);
          Y = lift + Y * yk;
          const i = (row + x) * 4;
          out[i] = (Y + 1.402 * cr) * lineF;
          out[i + 1] = (Y - 0.344136 * cb - 0.714136 * cr) * lineF;
          out[i + 2] = (Y + 1.772 * cb) * lineF;
        }
      }
      const streaks = Math.round(h * 0.01 * N);
      for (let k = 0; k < streaks; k++) {
        const y = Math.floor(rng() * h), x0 = Math.floor(rng() * w), len = Math.floor(rng() * w * 0.1);
        for (let x = x0; x < Math.min(w, x0 + len); x++) {
          const i = (y * w + x) * 4, a = 0.5 + 0.5 * rng();
          for (let c = 0; c < 3; c++) out[i + c] += (250 - out[i + c]) * a;
        }
      }
      return finish(out, w, h);
    });
  }

  /* 8-bit — pixel art.
   * Recipe: resize down (INTER_AREA) by the pixel size -> +20% saturation, +5% contrast
   *   -> quantise each channel to `levels` -> resize up with INTER_NEAREST.
   * Pixel size (detail): 2..24 px per 800 px.  Posterize (contrast): levels per channel
   *   16 -> 6 (default) -> 2 (exponential).
   */
  function pixel(cv, imageData, params) {
    const m = mapping.pixel(normParams(params));
    return withMats((track) => {
      const { src, w, h } = readRGBA(cv, imageData, track);
      const b = Math.max(1, m.block * scaleOf(w, h));
      const sw = Math.max(1, Math.round(w / b)), sh = Math.max(1, Math.round(h / b));
      const spx = pixelsOf(resizeMat(cv, src, sw, sh, K(cv, 'INTER_AREA'), track));
      const L1 = m.levels - 1;
      const q = lut((t) => Math.round(clamp((t - 0.5) * 1.05 + 0.5, 0, 1) * L1) / L1);
      for (let i = 0; i < spx.length; i += 4) {
        const r = spx[i], g = spx[i + 1], bb = spx[i + 2];
        const L = luma(r, g, bb);
        spx[i] = q[clamp(Math.round(L + (r - L) * 1.2), 0, 255)];
        spx[i + 1] = q[clamp(Math.round(L + (g - L) * 1.2), 0, 255)];
        spx[i + 2] = q[clamp(Math.round(L + (bb - L) * 1.2), 0, 255)];
        spx[i + 3] = 255;
      }
      const up = resizeMat(cv, rgbaMat(cv, spx, sw, sh, track), w, h, K(cv, 'INTER_NEAREST'), track);
      return finish(pixelsOf(up), w, h);
    });
  }

  /* Comic dots — pop-art halftone.
   * Recipe: grey -> Gaussian blur (sigma = cell/2) gives local darkness -> 45-degree AM
   *   screen: spot(u,v) = 0.5 - 0.25(cos 2pi u/c + cos 2pi v/c); ink where darkness >
   *   spot, anti-aliased -> black ink (24,22,30) on cream paper (248,240,220) ->
   *   optional bold outlines: Canny(50,130) on lightly blurred grey, dilated.
   * Dot size (detail): dot pitch 4..20 px per 800 px.
   * Ink (contrast): darkness gamma 1.7..0.6 (bigger dots), outline weight 0 below 25,
   *   up to 1 at 100 (0.33 at default).
   */
  function halftone(cv, imageData, params) {
    const m = mapping.halftone(normParams(params));
    return withMats((track) => {
      const { w, h } = { w: imageData.width, h: imageData.height };
      const gray = toGray(cv, imageData, track);
      const S = scaleOf(w, h), c = Math.max(3, m.cell * S);
      const dark = pixelsOf(wideBlur(cv, gray, Math.max(0.8, c / 2), track));
      let edge = null;
      if (m.edges > 0) {
        const g2 = gaussMat(cv, gray, Math.max(0.8, S), track);
        const e = track(new cv.Mat());
        cv.Canny(g2, e, 50, 130, 3, false);
        const kk = Math.max(2, Math.round(1.5 * S));
        const kernel = track(cv.Mat.ones(kk, kk, cv.CV_8U));
        const thick = track(new cv.Mat());
        cv.dilate(e, thick, kernel);
        edge = pixelsOf(thick);
      }
      const paper = [248, 240, 220], inkC = [24, 22, 30];
      const fq = (2 * Math.PI) / c, aaK = c / 2.2, R2 = Math.SQRT1_2;
      const out = new Uint8ClampedArray(w * h * 4);
      // Live speed: cos and pow come from tables instead of per-pixel calls.
      // cosU[x+y] = 0.25 cos(2pi (x+y)/(c sqrt2)); cosV[y-x+w-1] likewise for (y-x).
      // Living grain: the screen drifts by sub-pixel amounts per phase step (0 at phase 0).
      const ph = phaseOf(params && params.phase);
      const du = ph ? ph * 0.37 : 0, dv = ph ? ph * 0.23 : 0;
      const cosU = new Float32Array(w + h), cosV = new Float32Array(w + h);
      for (let k = 0; k < w + h; k++) {
        cosU[k] = 0.25 * Math.cos((k * R2 + du) * fq);
        cosV[k] = 0.25 * Math.cos(((k - (w - 1)) * R2 + dv) * fq);
      }
      const dlut = new Float32Array(256);   // grey value -> ink darkness after gamma
      for (let g = 0; g < 256; g++) dlut[g] = Math.pow(clamp((1 - g / 255 - 0.06) / 0.94, 0, 1), m.gamma);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const j = y * w + x;
          const spot = 0.5 - cosU[x + y] - cosV[y - x + w - 1];
          let a = clamp((dlut[dark[j]] - spot) * aaK + 0.5, 0, 1);
          if (edge && edge[j]) a = Math.max(a, (m.edges * edge[j]) / 255);
          const i = j * 4;
          out[i] = paper[0] + (inkC[0] - paper[0]) * a;
          out[i + 1] = paper[1] + (inkC[1] - paper[1]) * a;
          out[i + 2] = paper[2] + (inkC[2] - paper[2]) * a;
        }
      }
      return finish(out, w, h);
    });
  }

  /* Noir — film noir black & white.
   * Recipe: grey (cvtColor) -> normalised sigmoid contrast curve with 4% black crush ->
   *   vignette (0.5) -> clumpy film grain: seeded noise Mat (matFromArray) blurred
   *   slightly, added mostly in the midtones.
   * Grain (detail): grain amplitude 0..1 (x60 before blur).
   * Contrast (contrast): sigmoid gain 1..12 (near-linear -> hard).
   */
  function noir(cv, imageData, params) {
    const m = mapping.noir(normParams(params));
    return withMats((track) => {
      const w = imageData.width, h = imageData.height;
      const gpx = pixelsOf(toGray(cv, imageData, track));
      const S = scaleOf(w, h);
      const sg = (t) => 1 / (1 + Math.exp(-m.gain * (t - 0.5)));
      const lo = sg(0), hi = sg(1);
      const curve = lut((t) => ((sg(t) - lo) / (hi - lo) - 0.04) / 0.96);
      let grain = null;
      if (m.grain > 0) {
        const rng = makeRng('noir', w, h, phaseOf(params && params.phase));
        const buf = new Uint8Array(w * h);
        for (let i = 0; i < buf.length; i++) buf[i] = 128 + Math.round(tri(rng) * 60 * m.grain);
        const nm = track(cv.matFromArray(h, w, cv.CV_8UC1, buf));
        grain = pixelsOf(gaussMat(cv, nm, Math.max(0.5, 0.6 * S), track));
      }
      const { dx2, dy2 } = radialTables(w, h);
      const out = new Uint8ClampedArray(w * h * 4);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const j = y * w + x;
          let v = curve[gpx[j]] * (1 - m.vignette * (dx2[x] + dy2[y]));
          if (grain) { const t = v / 255; v += (grain[j] - 128) * 0.9 * (4 * t * (1 - t) + 0.3); }
          const i = j * 4;
          out[i] = v; out[i + 1] = v; out[i + 2] = v;
        }
      }
      return finish(out, w, h);
    });
  }

  // ======================================================================
  // Wave H1: Draft pack (contract docs/handoffs/H-contract.md §1a)
  // Black/white or two-colour drawings. All sizes in 800-px units x S.
  // ======================================================================

  Object.assign(mapping, {
    blueprint(p) {
      return {
        block: lerp100(p.detail, 31, 7),          // Detail: adaptive-threshold block (smaller = finer)
        C: lerp100(p.detail, 14, 4),              // Detail: lower C = more pixels become lines
        t1: lerp100(p.detail, 140, 30),           // Detail: Canny low threshold (t2 = 2.5 t1)
        gridOn: p.contrast > 0,                   // Grid 0 = no grid
        spacing: lerp100(p.contrast, 80, 12),     // Grid: line spacing, denser when higher
      };
    },
    linework(p) {
      return {
        t1: lerp100(p.detail, 120, 25),           // Detail: Canny low threshold
        minLen: lerp100(p.detail, 140, 14),       // Detail: shortest kept contour (points)
        weight: lerp100(p.contrast, 1.2, 5),      // Weight: outer contour thickness
        sigmaColor: 60,
      };
    },
    crosshatch(p) {
      return {
        spacing: lerp100(p.detail, 14, 5),        // Density: hatch spacing (tighter when higher)
        alpha: lerp100(p.contrast, 0.7, 1.9),     // Contrast: tone stretch
      };
    },
    stipple(p) {
      return {
        cell: lerp100(p.detail, 10, 3.2),         // Dots: jittered-grid cell (smaller = more dots)
        gain: lerp100(p.contrast, 1, 10),         // Contrast: sigmoid gain on darkness
      };
    },
  });

  /** Normalised sigmoid S-curve on 0..1 with gain g (g -> 0 is nearly linear). */
  function sCurve(g) {
    const sg = (t) => 1 / (1 + Math.exp(-g * (t - 0.5)));
    const lo = sg(0), hi = sg(1);
    return (t) => (sg(t) - lo) / (hi - lo);
  }

  /* Blueprint — cyanotype drafting sheet.
   * Recipe: grey -> medianBlur 5 -> adaptiveThreshold (MEAN_C, BINARY_INV; dark detail
   *   becomes line) at 55 % weight, max'd with Canny edges at 100 % -> slight Gaussian
   *   (ink bleed) -> light linework (232,242,250) on Prussian blue (18,56,104) with
   *   low-frequency paper mottling (seeded small noise, resize INTER_LINEAR up) and fine
   *   grain -> optional faint drafting grid (minor lines, every 5th major).
   * Detail (detail): block 31..7 px, C 14..4, Canny t1 140..30.
   * Grid (contrast): 0 = no grid; otherwise spacing 80..12 px per 800 px.
   */
  function blueprint(cv, imageData, params) {
    const m = mapping.blueprint(normParams(params));
    return withMats((track) => {
      const w = imageData.width, h = imageData.height, S = scaleOf(w, h);
      const gray = toGray(cv, imageData, track);
      const smooth = track(new cv.Mat());
      cv.medianBlur(gray, smooth, 5);
      const fill = track(new cv.Mat());
      cv.adaptiveThreshold(smooth, fill, 255, cv.ADAPTIVE_THRESH_MEAN_C, K(cv, 'THRESH_BINARY_INV'),
        odd(Math.max(3, m.block * Math.max(1, S)), 3), m.C);
      const edges = track(new cv.Mat());
      cv.Canny(smooth, edges, m.t1, 2.5 * m.t1, 3, false);
      const fp = pixelsOf(fill), ep = pixelsOf(edges);
      const lines = new Uint8Array(w * h);
      for (let j = 0; j < lines.length; j++) lines[j] = Math.max(ep[j], fp[j] * 0.55);
      const soft = pixelsOf(gaussMat(cv, track(cv.matFromArray(h, w, cv.CV_8UC1, lines)),
        Math.max(0.5, 0.6 * S), track));
      // Paper mottling: a coarse seeded noise field, smoothly enlarged.
      const rng = makeRng('blueprint', w, h);
      const mw = Math.max(2, Math.round(w / (40 * S))), mh = Math.max(2, Math.round(h / (40 * S)));
      const coarse = new Uint8Array(mw * mh);
      for (let j = 0; j < coarse.length; j++) coarse[j] = 128 + Math.round(tri(rng) * 100);
      const mott = pixelsOf(resizeMat(cv, track(cv.matFromArray(mh, mw, cv.CV_8UC1, coarse)), w, h,
        K(cv, 'INTER_LINEAR'), track));
      // Grid flags per column/row: 0 none, 1 minor, 2 major.
      const gx = new Uint8Array(w), gy = new Uint8Array(h);
      if (m.gridOn) {
        const sp = Math.max(4, m.spacing * S), half = Math.max(0.5, 0.45 * S);
        const mark = (arr, n) => {
          for (let x = 0; x < n; x++) {
            const i = Math.round(x / sp);
            if (Math.abs(x - i * sp) < half) arr[x] = i % 5 === 0 ? 2 : 1;
          }
        };
        mark(gx, w); mark(gy, h);
      }
      const base = [18, 56, 104], ink = [232, 242, 250], gridA = [0, 0.14, 0.26];
      const out = new Uint8ClampedArray(w * h * 4);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const j = y * w + x, i = j * 4;
          const mo = 1 + (mott[j] - 128) / 128 * 0.15;
          const g = gridA[Math.max(gx[x], gy[y])];
          const a = Math.max(soft[j] / 255 * 0.95, g);
          const n = tri(rng) * 4;
          for (let c = 0; c < 3; c++) out[i + c] = base[c] * mo + (ink[c] - base[c] * mo) * a + n;
        }
      }
      return finish(out, w, h);
    });
  }

  /* Linework — architectural contour isolation.
   * Recipe: grey -> bilateralFilter (d 5, sigmaColor 60) -> Canny -> dilate 2x2 (closes
   *   1-px gaps) -> (a) findContours RETR_LIST: every contour at least minLen points
   *   long is drawn thin; (b) close the edge map (dilate + erode, kernel ~7 px per
   *   800 px) -> findContours RETR_EXTERNAL: outer silhouettes drawn thick on top.
   *   Black on white, drawn with drawContours (LINE_AA).
   * Detail (detail): Canny t1 120..25, shortest kept contour 140..14 points per 800 px.
   * Weight (contrast): outer thickness 1.2..5 px per 800 px; inner = 40 % of outer (>= 1).
   */
  function linework(cv, imageData, params) {
    const m = mapping.linework(normParams(params));
    return withMats((track) => {
      const w = imageData.width, h = imageData.height, S = scaleOf(w, h);
      const gray = toGray(cv, imageData, track);
      const smooth = track(new cv.Mat());
      cv.bilateralFilter(gray, smooth, 5, m.sigmaColor, 5, cv.BORDER_DEFAULT);
      const edges = track(new cv.Mat());
      cv.Canny(smooth, edges, m.t1, 2.5 * m.t1, 3, false);
      const k2 = track(cv.Mat.ones(2, 2, cv.CV_8U));
      const joined = track(new cv.Mat());
      cv.dilate(edges, joined, k2);
      const kc = odd(7 * S, 3);
      const kClose = track(cv.Mat.ones(kc, kc, cv.CV_8U));
      const grown = track(new cv.Mat());
      cv.dilate(joined, grown, kClose);
      const closed = track(new cv.Mat());
      cv.erode(grown, closed, kClose);
      // White canvas: zeros -> bitwise_not.
      const black = track(cv.Mat.zeros(h, w, cv.CV_8UC1));
      const canvas = track(new cv.Mat());
      cv.bitwise_not(black, canvas);
      const ink = [0, 0, 0, 0], aa = K(cv, 'LINE_AA');
      const outerT = Math.max(1, Math.round(m.weight * S));
      const innerT = Math.max(1, Math.round(outerT * 0.4));
      const minPts = m.minLen * S;
      const drawLong = (src, mode, minLen, thickness) => {
        const contours = track(new cv.MatVector());
        const hier = track(new cv.Mat());
        cv.findContours(src, contours, hier, K(cv, mode), K(cv, 'CHAIN_APPROX_NONE'));
        const n = contours.size();
        for (let i = 0; i < n; i++) {
          const c = contours.get(i);          // a new Mat header: delete it right away
          let len;
          try { len = c.rows; } finally { c.delete(); }
          if (len >= minLen) cv.drawContours(canvas, contours, i, ink, thickness, aa);
        }
      };
      drawLong(joined, 'RETR_LIST', minPts, innerT);
      drawLong(closed, 'RETR_EXTERNAL', minPts * 2, outerT);
      const cp = pixelsOf(canvas);
      const out = new Uint8ClampedArray(w * h * 4);
      for (let j = 0; j < cp.length; j++) { const i = j * 4; out[i] = out[i + 1] = out[i + 2] = cp[j]; }
      return finish(out, w, h);
    });
  }

  /* Crosshatch — pen hatching.
   * Recipe: grey -> Gaussian -> darkness t, contrast-stretched -> four tone bands; each
   *   band adds one hatch direction: 0 deg (t > 0.26), 45 (0.45), 90 (0.62), 135 (0.80),
   *   with soft band edges. Every hatch line gets a seeded offset (+-25 % of spacing).
   *   Anti-aliased lines, plus Canny outlines (40/120) at 80 %. Ink (30,30,38) on
   *   paper (250,248,242).
   * Density (detail): spacing 14..5 px per 800 px.  Contrast (contrast): stretch 0.7..1.9.
   */
  function crosshatch(cv, imageData, params) {
    const m = mapping.crosshatch(normParams(params));
    return withMats((track) => {
      const w = imageData.width, h = imageData.height, S = scaleOf(w, h);
      const gray = toGray(cv, imageData, track);
      const blur = gaussMat(cv, gray, Math.max(0.8, S), track);
      const edges = track(new cv.Mat());
      cv.Canny(blur, edges, 40, 120, 3, false);
      const gp = pixelsOf(blur), ep = pixelsOf(edges);
      const sp = Math.max(3, m.spacing * S), hw = Math.max(0.4, 0.45 * S);
      const R2 = Math.SQRT1_2, rng = makeRng('crosshatch', w, h);
      const nLines = Math.ceil((w + h) / sp) + 4;
      const jit = [0, 1, 2, 3].map(() => {
        const a = new Float32Array(nLines);
        for (let k = 0; k < nLines; k++) a[k] = (rng() - 0.5) * 0.5 * sp;
        return a;
      });
      const thr = [0.26, 0.45, 0.62, 0.8];
      const tone = new Float32Array(256);
      for (let g = 0; g < 256; g++) tone[g] = clamp((1 - g / 255 - 0.5) * m.alpha + 0.5, 0, 1);
      const lineA = (coord, dir) => {
        const k = Math.floor(coord / sp);
        const d = Math.abs(coord - k * sp - sp / 2 - jit[dir][k]);
        return clamp(hw - d + 0.5, 0, 1);
      };
      const paper = [250, 248, 242], inkC = [30, 30, 38];
      const out = new Uint8ClampedArray(w * h * 4);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const j = y * w + x, t = tone[gp[j]];
          let a = 0;
          for (let dir = 0; dir < 4; dir++) {
            const wgt = clamp((t - thr[dir]) * 10, 0, 1);
            if (wgt === 0) break;              // bands are cumulative
            const coord = dir === 0 ? y : dir === 2 ? x : dir === 1 ? (x + y) * R2 : (x - y + h) * R2;
            a = Math.max(a, lineA(coord, dir) * wgt);
          }
          if (ep[j]) a = Math.max(a, 0.8);
          const i = j * 4;
          for (let c = 0; c < 3; c++) out[i + c] = paper[c] + (inkC[c] - paper[c]) * a;
        }
      }
      return finish(out, w, h);
    });
  }

  /* Stipple — dot drawing.
   * Recipe: grey -> wideBlur (sigma = cell/2) = local darkness -> sigmoid contrast ->
   *   jittered grid: each cell has a seeded point; a dot is placed with probability =
   *   darkness, radius 0.30..0.60 of the cell growing with darkness (+-15 % seeded),
   *   anti-aliased. Black dots (20,20,25) on paper (250,247,240). Exactly four random
   *   numbers per cell, so the pattern stays put while sliders move.
   *   Living grain: params.phase reseeds the dots.
   * Dots (detail): cell 10..3.2 px per 800 px.  Contrast (contrast): sigmoid gain 1..10.
   */
  function stipple(cv, imageData, params) {
    const m = mapping.stipple(normParams(params));
    return withMats((track) => {
      const w = imageData.width, h = imageData.height, S = scaleOf(w, h);
      const gray = toGray(cv, imageData, track);
      const cs = Math.max(2.2, m.cell * S);
      const gp = pixelsOf(wideBlur(cv, gray, Math.max(0.8, cs / 2), track));
      const curve = sCurve(m.gain);
      const dark = new Float32Array(256);
      for (let g = 0; g < 256; g++) dark[g] = clamp(curve(1 - g / 255), 0, 1);
      const rng = makeRng('stipple', w, h, phaseOf(params && params.phase));
      const ink = new Float32Array(w * h);
      const cols = Math.ceil(w / cs), rows = Math.ceil(h / cs);
      for (let cy = 0; cy < rows; cy++) {
        for (let cx = 0; cx < cols; cx++) {
          const jx = rng(), jy = rng(), pick = rng(), size = rng();
          const px = (cx + 0.1 + 0.8 * jx) * cs, py = (cy + 0.1 + 0.8 * jy) * cs;
          if (px >= w || py >= h) continue;
          const d = dark[gp[(py | 0) * w + (px | 0)]];
          if (pick >= d) continue;
          const r = Math.max(0.6, cs * (0.3 + 0.3 * d) * (0.85 + 0.3 * size));
          const x0 = Math.max(0, Math.floor(px - r - 1)), x1 = Math.min(w - 1, Math.ceil(px + r + 1));
          const y0 = Math.max(0, Math.floor(py - r - 1)), y1 = Math.min(h - 1, Math.ceil(py + r + 1));
          for (let y = y0; y <= y1; y++) {
            for (let x = x0; x <= x1; x++) {
              const dist = Math.hypot(x + 0.5 - px, y + 0.5 - py);
              const a = clamp(r - dist + 0.5, 0, 1);
              const j = y * w + x;
              if (a > ink[j]) ink[j] = a;
            }
          }
        }
      }
      const paper = [250, 247, 240], inkC = [20, 20, 25];
      const out = new Uint8ClampedArray(w * h * 4);
      for (let j = 0; j < ink.length; j++) {
        const a = ink[j], i = j * 4;
        out[i] = paper[0] + (inkC[0] - paper[0]) * a;
        out[i + 1] = paper[1] + (inkC[1] - paper[1]) * a;
        out[i + 2] = paper[2] + (inkC[2] - paper[2]) * a;
      }
      return finish(out, w, h);
    });
  }

  // ======================================================================
  // Wave G: layer stacks (contract docs/handoffs/G-contract.md §1, §2, §4)
  // ======================================================================

  const MAX_LAYERS = 3;

  /** Strength 0..100 -> 0..1; missing or junk -> 1 (contract default 100). */
  function strengthOf(layer) {
    const n = Number(layer && layer.strength);
    if (layer == null || layer.strength == null || !Number.isFinite(n)) return 1;
    return clamp(n, 0, 100) / 100;
  }

  /** out = addWeighted(filtered, s, input, 1 - s, 0) on RGBA; both images must be the same size. */
  function blendImages(cv, filtered, input, s) {
    if (filtered.width !== input.width || filtered.height !== input.height) {
      throw new Error('Layer output size changed; only Polaroid may change size (top layer only)');
    }
    return withMats((track) => {
      const a = track(cv.matFromImageData(filtered));
      const b = track(cv.matFromImageData(input));
      const out = track(new cv.Mat());
      cv.addWeighted(a, s, b, 1 - s, 0, out);
      return new ImageData(new Uint8ClampedArray(out.data), out.cols, out.rows);
    });
  }

  /**
   * applyStack(cv, imageData, layers) -> ImageData
   *   layers: [{ style, params, strength 0..100 (default 100) }, ...], 0..3 of them,
   *   applied bottom (index 0) to top. A stack of 1 at 100 equals STYLES[style].
   * Rules:
   *   - Every style id is checked first; unknown -> Error('Unknown style "<id>"').
   *   - Strength 0 layers are skipped (no work). Strength 100 uses the filter output as is.
   *   - Polaroid is moved to the top (stable order for the rest). If several Polaroid
   *     layers are given, only the topmost one is used. Its strength blends the photo
   *     area only; the frame is always full strength (and absent if strength is 0).
   *   - Always returns a new ImageData (never the input object), so the caller may
   *     transfer it.
   */
  function applyStack(cv, imageData, layers) {
    if (layers == null) layers = [];
    if (!Array.isArray(layers)) throw new Error('Layers must be an array');
    if (layers.length > MAX_LAYERS) throw new Error('At most ' + MAX_LAYERS + ' layers are allowed');
    for (const l of layers) {
      const id = l && l.style;
      if (typeof id !== 'string' || !Object.prototype.hasOwnProperty.call(root.STYLES, id)) {
        throw new Error('Unknown style "' + id + '"');
      }
    }
    const body = layers.filter((l) => l.style !== 'polaroid');
    const frames = layers.filter((l) => l.style === 'polaroid');
    const topFrame = frames.length ? frames[frames.length - 1] : null;

    let cur = imageData;
    for (const layer of body) {
      const s = strengthOf(layer);
      if (s <= 0) continue;
      const filtered = root.STYLES[layer.style](cv, cur, layer.params);
      cur = s >= 1 ? filtered : blendImages(cv, filtered, cur, s);
    }
    if (topFrame) {
      const s = strengthOf(topFrame);
      if (s > 0) cur = polaroidAt(cv, cur, topFrame.params, Math.min(1, s));
    }
    if (cur === imageData) {
      cur = new ImageData(new Uint8ClampedArray(imageData.data), imageData.width, imageData.height);
    }
    return cur;
  }

  root.STYLES = { pencil, ink, charcoal };
  // Wave F additions (Y2K, then retro).
  Object.assign(root.STYLES, {
    digicam, flash, webcam, glow, glitch, crossprocess,
    polaroid, sepia, vhs, pixel, halftone, noir,
  });
  // Wave H1: Draft pack.
  Object.assign(root.STYLES, { blueprint, linework, crosshatch, stipple });
  // Wave M: "No filter" — the camera picture as it is, so Lab effects and green screen show on it.
  root.STYLES.none = function none(cv, imageData) {
    return new ImageData(new Uint8ClampedArray(imageData.data), imageData.width, imageData.height);
  };
  // Wave G: layer stacks (worker calls self.applyStack for 'renderStack').
  root.applyStack = applyStack;
  // Not part of the contract; exposed for tests and the design docs.
  root.STYLE_MAPPING = mapping;
})(typeof self !== 'undefined' ? self : globalThis);
