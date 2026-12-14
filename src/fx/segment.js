/* src/fx/segment.js — Person & background (Wave H2; H-contract §2c, H-D4)
 *
 * Classic script for the worker (loaded before fx/scene.js). Registers self.FX.segment:
 *   sceneStage(cv, imageData, scene, ctx, runLayers, extras) -> ImageData | null
 *     Splits the frame into person / background with PP-HumanSeg (opencv_zoo, Apache-2.0)
 *     run through cv.dnn, applies scene.split.subject to the person and scene.layers to the
 *     background, and composites them with a feathered mask. Returns null (scene.js then
 *     renders the plain stack) when the model is not loaded or dnn is missing.
 *     Sets extras.maskCoverage (0..1, share of the frame that is "person").
 *   personMask(cv, imageData) -> Float32Array(192*192) of person probabilities (for tests).
 *
 * Model: 192x192 RGB input, (x - 127.5) / 127.5, output NCHW [1, 2, 192, 192] logits
 * (channel 1 = person), as in opencv_zoo's pphumanseg demo.
 * Live: the model runs every 3rd frame; the probability map is EMA-smoothed (alpha 0.6)
 * in ctx.state.segment. Photos: run once per render, no smoothing.
 * The Net is cached per worker (not per session): it is large and stateless.
 */
(function (root) {
  'use strict';

  var SIZE = 192;
  var N = SIZE * SIZE;
  var net = null;
  var netPath = null;

  function modelPath() {
    var m = root.FX && root.FX.models;
    return m && typeof m.path === 'function' ? m.path('pphumanseg') : null;
  }

  function getNet(cv) {
    var p = modelPath();
    if (!p) return null;
    if (net && netPath === p) return net;
    if (net) { try { net.delete(); } catch (_) { /* ignore */ } net = null; }
    var read = typeof cv.readNetFromONNX === 'function' ? cv.readNetFromONNX : cv.readNet;
    if (typeof read !== 'function' || typeof cv.blobFromImage !== 'function') return null;
    net = read.call(cv, p);
    netPath = p;
    return net;
  }

  /** Person probability map at 192x192 (Float32Array). Throws if dnn fails. */
  function personMask(cv, imageData, theNet) {
    var n = theNet || getNet(cv);
    if (!n) return null;
    var owned = [];
    function t(o) { owned.push(o); return o; }
    try {
      var src = t(cv.matFromImageData(imageData));
      var rgb = t(new cv.Mat());
      cv.cvtColor(src, rgb, cv.COLOR_RGBA2RGB);
      var small = t(new cv.Mat());
      cv.resize(rgb, small, new cv.Size(SIZE, SIZE), 0, 0, cv.INTER_AREA);
      var blob = t(cv.blobFromImage(small, 1 / 127.5, new cv.Size(SIZE, SIZE),
        new cv.Scalar(127.5, 127.5, 127.5), false, false));
      n.setInput(blob);
      var out = t(n.forward());
      var d = out.data32F;
      if (!d || d.length < 2 * N) throw new Error('Unexpected segmentation output');
      var prob = new Float32Array(N);
      for (var i = 0; i < N; i++) {
        var z = d[i] - d[N + i];                       // logit(bg) - logit(person)
        prob[i] = 1 / (1 + Math.exp(z));
      }
      return prob;
    } finally {
      for (var k = owned.length - 1; k >= 0; k--) { try { owned[k].delete(); } catch (_) { /* ignore */ } }
    }
  }

  /** Upsample the 192x192 map to w x h and feather it. Returns Float32Array(w*h) in 0..1. */
  function fullMask(cv, prob, w, h, feather) {
    var owned = [];
    function t(o) { owned.push(o); return o; }
    try {
      var m = t(new cv.Mat(SIZE, SIZE, cv.CV_32F));
      m.data32F.set(prob);
      var big = t(new cv.Mat());
      cv.resize(m, big, new cv.Size(w, h), 0, 0, cv.INTER_LINEAR);
      var f = Math.max(0, Math.min(100, Number(feather) || 0));
      var radius = Math.round((f / 100) * 0.03 * Math.min(w, h));
      if (radius >= 1) {
        var k = 2 * radius + 1;
        var blurred = t(new cv.Mat());
        cv.GaussianBlur(big, blurred, new cv.Size(k, k), 0, 0, cv.BORDER_DEFAULT);
        big = blurred;
      }
      return new Float32Array(big.data32F);
    } finally {
      for (var i = owned.length - 1; i >= 0; i--) { try { owned[i].delete(); } catch (_) { /* ignore */ } }
    }
  }

  function phaseLayers(layers, scene, ctx) {
    var sc = root.FX && root.FX.scene;
    var phase = sc && typeof sc.phaseFor === 'function' ? sc.phaseFor(scene, ctx) : 0;
    return (layers || []).map(function (l) {
      return { style: l.style, strength: l.strength, params: Object.assign({}, l.params, { phase: phase }) };
    });
  }

  var BG_TREATMENTS = ['none', 'dim', 'mono', 'scan'];

  /** One background pixel after the treatment, written into out[0..2] (values may exceed 255: clamped later). */
  function treatBg(out, r, g, b, mode, x, y, pitch, grid, drift) {
    if (mode === 'dim') { out[0] = r * 0.45; out[1] = g * 0.45; out[2] = b * 0.45; return out; }
    var l = 0.299 * r + 0.587 * g + 0.114 * b;
    if (mode === 'mono') { out[0] = out[1] = out[2] = l * 0.85; return out; }
    if (mode === 'scan') {
      var line = (y + pitch - drift) % pitch === 0 ? 1 : 0;
      var cell = x % grid === 0 || y % grid === 0 ? 1 : 0;
      var v = l * 0.5;
      out[0] = v * 0.75 + 60 * line + 22 * cell;
      out[1] = v * 0.95 + 150 * line + 45 * cell;
      out[2] = v * 1.1 + 170 * line + 55 * cell;
      return out;
    }
    out[0] = r; out[1] = g; out[2] = b;
    return out;
  }

  function sceneStage(cv, imageData, scene, ctx, runLayers, extras) {
    var split = scene.split || {};
    var subject = Array.isArray(split.subject) && split.subject.length ? split.subject : null;
    var n;
    try { n = getNet(cv); } catch (_) { n = null; }
    if (!n || !subject) return null;

    var state = (ctx && ctx.state) || {};
    var seg = state.segment || (state.segment = { prob: null, count: 0 });
    var live = !!(ctx && ctx.live);
    var prob;
    if (live) {
      var due = !seg.prob || seg.count % 3 === 0;
      seg.count++;
      if (due) {
        var fresh = personMask(cv, imageData, n);
        if (seg.prob && seg.prob.length === N) {
          for (var i = 0; i < N; i++) seg.prob[i] = 0.6 * fresh[i] + 0.4 * seg.prob[i];
        } else {
          seg.prob = fresh;
        }
      }
      prob = seg.prob;
    } else {
      prob = personMask(cv, imageData, n);
    }

    var covered = 0;
    for (var j = 0; j < N; j++) if (prob[j] > 0.5) covered++;
    extras.maskCoverage = covered / N;

    // Polaroid frames the whole picture: take it out of the background stack and apply it last.
    var bgLayers = (scene.layers || []).filter(function (l) { return l.style !== 'polaroid'; });
    var polaroid = (scene.layers || []).filter(function (l) { return l.style === 'polaroid'; })[0];

    var w = imageData.width, h = imageData.height;
    var person = runLayers(subject);
    var background = bgLayers.length ? runLayers(bgLayers)
      : new ImageData(new Uint8ClampedArray(imageData.data), w, h);
    if (person.width !== w || person.height !== h || background.width !== w || background.height !== h) {
      return null;                                     // size-changing layer slipped through: fall back
    }
    var mask = fullMask(cv, prob, w, h, split.feather == null ? 50 : split.feather);
    var out = new Uint8ClampedArray(w * h * 4);
    var a = person.data, b = background.data;
    // Wave J: background treatment keeps the person apart: 'dim', 'mono' (desaturate, a little
    // darker) or 'scan' (darker, cool scanlines drifting down, a faint grid). Weighted by (1 - mask),
    // so the person stays sharp and the edge follows Edge softness.
    var bg = BG_TREATMENTS.indexOf(split.bg) >= 0 ? split.bg : 'none';
    var fi = (ctx && ctx.frameIndex) || 0;
    var pitch = Math.max(3, Math.round(Math.min(w, h) / 120)), grid = pitch * 8, drift = fi % pitch;
    var px = [0, 0, 0];
    for (var p = 0, q = 0; p < mask.length; p++, q += 4) {
      var m = mask[p];
      var im = 1 - m;
      var br = b[q], bgc = b[q + 1], bb = b[q + 2];
      if (bg !== 'none' && im > 0) {
        treatBg(px, br, bgc, bb, bg, p % w, (p / w) | 0, pitch, grid, drift);
        br = px[0]; bgc = px[1]; bb = px[2];
      }
      out[q] = a[q] * m + br * im;
      out[q + 1] = a[q + 1] * m + bgc * im;
      out[q + 2] = a[q + 2] * m + bb * im;
      out[q + 3] = 255;
    }
    var composite = new ImageData(out, w, h);
    if (polaroid && typeof root.applyStack === 'function') {
      composite = root.applyStack(cv, composite, phaseLayers([polaroid], scene, ctx));
    }
    return composite;
  }

  root.FX = root.FX || {};
  root.FX.segment = { sceneStage: sceneStage, personMask: personMask, SIZE: SIZE, treatBg: treatBg, BG_TREATMENTS: BG_TREATMENTS, fullMask: fullMask };
})(typeof self !== 'undefined' ? self : globalThis);
