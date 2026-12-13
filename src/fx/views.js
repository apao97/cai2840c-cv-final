/* src/fx/views.js — X-ray structure views (owner: opencv-js-expert)
 *
 * Classic script, loaded ONLY inside the worker (sketch.worker.js, after styles.js).
 * Registers self.FX.views = { apply, VIEWS }.
 *
 *   self.FX.views.apply(cv, imageData, view) -> ImageData (same size, RGBA, alpha 255)
 *     view 'final' (or missing/unknown) -> a copy of the input, no OpenCV work
 *     view 'edges' -> Canny edge map of the image, cyan (0,255,255) on black
 *     view 'luma'  -> false-colour luminance map ("Brightness" on screen):
 *                     cv.applyColorMap(gray, COLORMAP_TURBO) when the build has it,
 *                     otherwise a built-in LUT ramp with the same blue -> red order
 *
 * A viewing aid only (H-contract §1d): never saved, never recorded.
 * Rules (skills cv-mat-lifecycle, opencv-js-api): no DOM; every cv object is tracked and
 * deleted in finally; pixels are copied out before delete; deterministic.
 */
(function (root) {
  'use strict';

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

  function copyOf(imageData) {
    return new ImageData(new Uint8ClampedArray(imageData.data), imageData.width, imageData.height);
  }

  function grayOf(cv, imageData, track) {
    const src = track(cv.matFromImageData(imageData));
    const gray = track(new cv.Mat());
    cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY, 0);
    return gray;
  }

  /* Edges: grey -> Gaussian 3x3 -> Canny(50, 150) -> cyan on black.
   * Thresholds are fixed so the view shows the image's structure, not slider noise. */
  function edges(cv, imageData) {
    return withMats((track) => {
      const w = imageData.width, h = imageData.height;
      const gray = grayOf(cv, imageData, track);
      const blur = track(new cv.Mat());
      const k = track(new cv.Size(3, 3));
      cv.GaussianBlur(gray, blur, k, 0, 0, cv.BORDER_DEFAULT);
      const e = track(new cv.Mat());
      cv.Canny(blur, e, 50, 150, 3, false);
      const ep = new Uint8ClampedArray(e.data);           // copy out of the Wasm heap
      const out = new Uint8ClampedArray(w * h * 4);
      for (let j = 0; j < ep.length; j++) {
        const i = j * 4, v = ep[j];
        out[i] = 0; out[i + 1] = v; out[i + 2] = v; out[i + 3] = 255;
      }
      return new ImageData(out, w, h);
    });
  }

  // Fallback ramp (dark blue -> blue -> cyan -> green -> yellow -> orange -> dark red),
  // stops chosen to read like a "turbo"-style map. Linear between stops.
  const RAMP = [
    [0.00, [48, 18, 59]], [0.15, [65, 105, 225]], [0.32, [30, 190, 220]], [0.50, [100, 235, 100]],
    [0.68, [240, 215, 40]], [0.84, [245, 110, 25]], [1.00, [122, 4, 3]],
  ];
  let rampLut = null;
  function ramp() {
    if (rampLut) return rampLut;
    rampLut = new Uint8ClampedArray(256 * 3);
    for (let g = 0; g < 256; g++) {
      const t = g / 255;
      let k = 0;
      while (k < RAMP.length - 2 && t > RAMP[k + 1][0]) k++;
      const [t0, c0] = RAMP[k], [t1, c1] = RAMP[k + 1];
      const u = (t - t0) / (t1 - t0);
      for (let c = 0; c < 3; c++) rampLut[g * 3 + c] = Math.round(c0[c] + (c1[c] - c0[c]) * u);
    }
    return rampLut;
  }

  /** True when this OpenCV.js build exposes applyColorMap (not in every opencv.js config). */
  function hasColorMap(cv) {
    return typeof cv.applyColorMap === 'function'
      && (typeof cv.COLORMAP_TURBO === 'number' || typeof cv.COLORMAP_JET === 'number')
      && typeof cv.COLOR_BGR2RGBA === 'number';
  }

  /* Luma: grey -> applyColorMap (BGR out) -> BGR2RGBA, else the LUT ramp in JS. */
  function luma(cv, imageData) {
    return withMats((track) => {
      const w = imageData.width, h = imageData.height;
      const gray = grayOf(cv, imageData, track);
      if (hasColorMap(cv)) {
        try {
          const bgr = track(new cv.Mat());
          const map = typeof cv.COLORMAP_TURBO === 'number' ? cv.COLORMAP_TURBO : cv.COLORMAP_JET;
          cv.applyColorMap(gray, bgr, map);
          const rgba = track(new cv.Mat());
          cv.cvtColor(bgr, rgba, cv.COLOR_BGR2RGBA, 0);
          return new ImageData(new Uint8ClampedArray(rgba.data), rgba.cols, rgba.rows);
        } catch (_) {
          /* fall through to the LUT ramp; tracked Mats are still deleted */
        }
      }
      const gp = new Uint8ClampedArray(gray.data);
      const lut = ramp();
      const out = new Uint8ClampedArray(w * h * 4);
      for (let j = 0; j < gp.length; j++) {
        const i = j * 4, g = gp[j] * 3;
        out[i] = lut[g]; out[i + 1] = lut[g + 1]; out[i + 2] = lut[g + 2]; out[i + 3] = 255;
      }
      return new ImageData(out, w, h);
    });
  }

  const VIEWS = ['final', 'edges', 'luma'];

  function apply(cv, imageData, view) {
    if (view === 'edges') return edges(cv, imageData);
    if (view === 'luma') return luma(cv, imageData);
    return copyOf(imageData);
  }

  root.FX = root.FX || {};
  root.FX.views = { apply, VIEWS, hasColorMap };
})(typeof self !== 'undefined' ? self : globalThis);
