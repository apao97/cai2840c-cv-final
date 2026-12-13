/* src/fx/palette.js — Colour palette (H-contract §3a)
 *
 * Classic script, loaded ONLY inside the worker (before fx/scene.js). Registers:
 *   self.FX.palette.extract(cv, imageData, k = 5) -> [{hex:'#E8A33C', rgb:[r,g,b], share:0.34}, …]
 *     sorted by share (largest first; ties by hex), shares sum to 1.
 *
 * Method: downscale to ≤ 64 px (cv.resize INTER_AREA), drop transparent pixels, then cluster the
 * RGB values with cv.kmeans (k clusters, 3 attempts, KMEANS_PP_CENTERS). OpenCV's k-means++ start is
 * random, so the RNG is reseeded first when the build has cv.setRNGSeed, and the output is sorted
 * deterministically either way. Builds without cv.kmeans (and the test stub) use the same algorithm in
 * JS with a deterministic farthest-point start.
 * Rules (skill cv-mat-lifecycle): every cv object is tracked and deleted in finally; no DOM.
 */
(function (root) {
  'use strict';

  const MAX_EDGE = 64;

  function withMats(fn) {
    const owned = [];
    const track = (o) => { owned.push(o); return o; };
    try { return fn(track); } finally {
      for (let i = owned.length - 1; i >= 0; i--) { try { owned[i].delete(); } catch (_) { /* already deleted */ } }
    }
  }

  const hex2 = (v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0').toUpperCase();
  const toHex = (rgb) => `#${hex2(rgb[0])}${hex2(rgb[1])}${hex2(rgb[2])}`;

  /** ≤ 64 px RGB samples as a flat Float32Array [r,g,b, r,g,b, …] (opaque pixels only). */
  function samples(cv, imageData) {
    return withMats((track) => {
      const src = track(cv.matFromImageData(imageData));
      const s = Math.min(1, MAX_EDGE / Math.max(imageData.width, imageData.height));
      let data = src.data;
      if (s < 1) {
        const small = track(new cv.Mat());
        const w = Math.max(1, Math.round(imageData.width * s));
        const h = Math.max(1, Math.round(imageData.height * s));
        cv.resize(src, small, new cv.Size(w, h), 0, 0, cv.INTER_AREA);
        data = small.data;
      }
      const out = new Float32Array((data.length / 4) * 3);
      let n = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] < 128) continue;
        out[n++] = data[i]; out[n++] = data[i + 1]; out[n++] = data[i + 2];
      }
      return out.subarray(0, n);
    });
  }

  /** OpenCV k-means: returns {centers:[[r,g,b]…], counts:[…]} or null when unavailable. */
  function kmeansCv(cv, pts, k) {
    if (typeof cv.kmeans !== 'function' || typeof cv.TermCriteria !== 'function') return null;
    return withMats((track) => {
      const n = pts.length / 3;
      const data = track(cv.matFromArray(n, 3, cv.CV_32F, Array.from(pts)));
      const labels = track(new cv.Mat());
      const centers = track(new cv.Mat());
      const type = (cv.TERM_CRITERIA_EPS || cv.TermCriteria_EPS || 2) + (cv.TERM_CRITERIA_MAX_ITER || cv.TermCriteria_MAX_ITER || 1);
      const criteria = new cv.TermCriteria(type, 20, 1.0);
      if (typeof cv.setRNGSeed === 'function') cv.setRNGSeed(1234);
      cv.kmeans(data, k, labels, criteria, 3, cv.KMEANS_PP_CENTERS, centers);
      const c = [];
      for (let i = 0; i < k; i++) c.push([centers.floatAt(i, 0), centers.floatAt(i, 1), centers.floatAt(i, 2)]);
      const counts = new Array(k).fill(0);
      for (let i = 0; i < n; i++) counts[labels.intAt(i, 0)]++;
      return { centers: c, counts };
    });
  }

  /** Same algorithm in JS: farthest-point start from the mean colour, then Lloyd iterations. */
  function kmeansJs(pts, k) {
    const n = pts.length / 3;
    const d2 = (i, c) => { const a = pts[i * 3] - c[0], b = pts[i * 3 + 1] - c[1], e = pts[i * 3 + 2] - c[2]; return a * a + b * b + e * e; };
    const mean = [0, 0, 0];
    for (let i = 0; i < n; i++) { mean[0] += pts[i * 3]; mean[1] += pts[i * 3 + 1]; mean[2] += pts[i * 3 + 2]; }
    mean[0] /= n; mean[1] /= n; mean[2] /= n;
    const centers = [];
    const best = new Float64Array(n).fill(Infinity);
    let ref = mean;
    for (let c = 0; c < k; c++) {
      let far = 0, farD = -1;
      for (let i = 0; i < n; i++) {
        best[i] = Math.min(best[i], d2(i, ref));
        const d = c === 0 ? d2(i, mean) : best[i];
        if (d > farD) { farD = d; far = i; }
      }
      ref = [pts[far * 3], pts[far * 3 + 1], pts[far * 3 + 2]];
      centers.push(ref.slice());
    }
    const labels = new Int32Array(n);
    for (let it = 0; it < 20; it++) {
      let moved = false;
      for (let i = 0; i < n; i++) {
        let bi = 0, bd = Infinity;
        for (let c = 0; c < k; c++) { const d = d2(i, centers[c]); if (d < bd) { bd = d; bi = c; } }
        if (labels[i] !== bi) { labels[i] = bi; moved = true; }
      }
      const sum = centers.map(() => [0, 0, 0, 0]);
      for (let i = 0; i < n; i++) { const s = sum[labels[i]]; s[0] += pts[i * 3]; s[1] += pts[i * 3 + 1]; s[2] += pts[i * 3 + 2]; s[3]++; }
      for (let c = 0; c < k; c++) if (sum[c][3]) centers[c] = [sum[c][0] / sum[c][3], sum[c][1] / sum[c][3], sum[c][2] / sum[c][3]];
      if (!moved && it > 0) break;
    }
    const counts = new Array(k).fill(0);
    for (let i = 0; i < n; i++) counts[labels[i]]++;
    return { centers, counts };
  }

  function extract(cv, imageData, k = 5) {
    const pts = samples(cv, imageData);
    const n = pts.length / 3;
    if (!n) return [];
    const kk = Math.max(1, Math.min(k, n));
    let res = null;
    try { res = kmeansCv(cv, pts, kk); } catch (_) { res = null; }
    if (!res) res = kmeansJs(pts, kk);
    // merge clusters that round to the same hex, then sort by share, ties by hex
    const byHex = new Map();
    res.centers.forEach((c, i) => {
      if (!res.counts[i]) return;
      const hex = toHex(c);
      const e = byHex.get(hex);
      if (e) e.count += res.counts[i];
      else byHex.set(hex, { hex, rgb: c.map((v) => Math.max(0, Math.min(255, Math.round(v)))), count: res.counts[i] });
    });
    return [...byHex.values()]
      .sort((a, b) => b.count - a.count || (a.hex < b.hex ? -1 : 1))
      .map((e) => ({ hex: e.hex, rgb: e.rgb, share: Math.round((e.count / n) * 1000) / 1000 }));
  }

  root.FX = root.FX || {};
  root.FX.palette = { extract, toHex };
})(typeof self !== 'undefined' ? self : globalThis);
