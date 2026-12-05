/* src/styles.js — sketch style pipelines (owner: opencv-js-expert)
 *
 * Classic script, loaded ONLY inside the worker with importScripts('/src/styles.js').
 * Contract: self.STYLES = { pencil, ink, charcoal }, each (cv, imageData, params) -> ImageData.
 *   params = { detail: 0..100, contrast: 0..100, mode?: 'lines' | 'fill' (ink only) }
 *   Detail:   higher = finer, more lines.     Contrast: higher = darker lines, whiter paper.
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
    return { detail: slider(p.detail), contrast: slider(p.contrast), mode: p.mode };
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

  root.STYLES = { pencil, ink, charcoal };
  // Not part of the contract; exposed for tests and the design docs.
  root.STYLE_MAPPING = mapping;
})(typeof self !== 'undefined' ? self : globalThis);
