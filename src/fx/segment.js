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
    for (var p = 0, q = 0; p < mask.length; p++, q += 4) {
      var m = mask[p];
      var im = 1 - m;
      out[q] = a[q] * m + b[q] * im;
      out[q + 1] = a[q + 1] * m + b[q + 1] * im;
      out[q + 2] = a[q + 2] * m + b[q + 2] * im;
      out[q + 3] = 255;
    }
    var composite = new ImageData(out, w, h);
    if (polaroid && typeof root.applyStack === 'function') {
      composite = root.applyStack(cv, composite, phaseLayers([polaroid], scene, ctx));
    }
    return composite;
  }

  root.FX = root.FX || {};
  root.FX.segment = { sceneStage: sceneStage, personMask: personMask, SIZE: SIZE };
})(typeof self !== 'undefined' ? self : globalThis);
