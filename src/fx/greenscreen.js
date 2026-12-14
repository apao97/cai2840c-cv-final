/* src/fx/greenscreen.js — Green screen: key the camera picture and put a new background behind it (Wave K)
 *
 * Classic script, loaded ONLY inside the worker (after segment.js, before scene.js). Registers
 * self.FX.greenscreen:
 *   prepare(cv, imageData, gs, ctx) → {alpha:Float32Array(w*h), fg:ImageData, bg:ImageData} | null
 *       alpha 1 = keep (you), 0 = replace. fg = the input with green/blue spill removed (chroma).
 *       null when keying can't run (person finder not loaded): the frame is left as it is.
 *   composite(img, alpha, bg) → ImageData           img over bg through alpha
 *   chromaAlpha(data, w, h, gs) → Float32Array      pure (unit-tested)
 *   despill(data, gs) → Uint8ClampedArray           pure
 *   keyChroma(hex) → {cb, cr, dom}                  the key colour in YCbCr, and its strongest channel
 *
 * gs = scene.greenscreen = {on, key:'chroma'|'person', color:'#rrggbb', tolerance, softness, spill,
 *       bg:'blur'|'color'|'image'|'video', bgColor:'#rrggbb', filterBg:boolean}
 * 'blur' applies with Person cutout only; with a colour key it falls back to the colour.
 * ctx.background: ImageData from the page for 'image' / 'video' (same size as the frame; resized
 * here if not). Colour and blur backgrounds are made here. Nothing is saved: in Live the person
 * mask is smoothed in the session state only and cleared on exit.
 *
 * Chroma key: distance from the key colour in the CbCr plane (brightness ignored, so shadows on the
 * backdrop still key), a soft ramp set by Tolerance and Edge softness, a 3×3 smoothing of the alpha
 * edge, then spill removal: the key's strongest channel is pulled down to the larger of the other two.
 */
(function (root) {
  'use strict';

  function hexRgb(hex) {
    var m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''));
    var n = m ? parseInt(m[1], 16) : 0x00b140;
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function cbcr(r, g, b) {
    return [-0.168736 * r - 0.331264 * g + 0.5 * b + 128, 0.5 * r - 0.418688 * g - 0.081312 * b + 128];
  }
  function keyChroma(hex) {
    var c = hexRgb(hex);
    var k = cbcr(c[0], c[1], c[2]);
    var dom = c[1] >= c[0] && c[1] >= c[2] ? 1 : c[2] >= c[0] ? 2 : 0;
    return { cb: k[0], cr: k[1], dom: dom };
  }
  var pct = function (v, d) { var n = Number(v); return isFinite(n) ? Math.max(0, Math.min(100, n)) : d; };

  /** Alpha from the CbCr distance to the key colour (1 = keep). */
  function chromaAlpha(data, w, h, gs) {
    var k = keyChroma(gs.color);
    var tol = 8 + pct(gs.tolerance, 40) * 0.7;         // 8 … 78 in CbCr units
    var soft = 2 + pct(gs.softness, 30) * 0.5;         // 2 … 52
    var a = new Float32Array(w * h);
    for (var p = 0, i = 0; p < a.length; p++, i += 4) {
      var c = cbcr(data[i], data[i + 1], data[i + 2]);
      var d = Math.hypot(c[0] - k.cb, c[1] - k.cr);
      var t = (d - tol) / soft;
      a[p] = t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t);
    }
    // smooth the edge only (3×3 mean where neighbours disagree): cleaner hair and outlines
    var out = new Float32Array(a);
    for (var y = 1; y < h - 1; y++) {
      for (var x = 1; x < w - 1; x++) {
        var q = y * w + x, v = a[q];
        var s = a[q - w - 1] + a[q - w] + a[q - w + 1] + a[q - 1] + v + a[q + 1] + a[q + w - 1] + a[q + w] + a[q + w + 1];
        var mean = s / 9;
        if (Math.abs(mean - v) > 0.02) out[q] = mean;
      }
    }
    return out;
  }

  /** Remove the key colour's tint from the kept picture (green or blue fringe). */
  function despill(data, gs) {
    var out = new Uint8ClampedArray(data);
    var amt = pct(gs.spill, 50) / 100;
    if (amt <= 0) return out;
    var dom = keyChroma(gs.color).dom;
    var o1 = (dom + 1) % 3, o2 = (dom + 2) % 3;
    for (var i = 0; i < out.length; i += 4) {
      var cap = Math.max(out[i + o1], out[i + o2]);
      var v = out[i + dom];
      if (v > cap) out[i + dom] = v - (v - cap) * amt;
    }
    return out;
  }

  function solid(w, h, hex) {
    var c = hexRgb(hex);
    var d = new Uint8ClampedArray(w * h * 4);
    for (var i = 0; i < d.length; i += 4) { d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = 255; }
    return new ImageData(d, w, h);
  }

  /** A strong, smooth blur of the frame (quarter size → blur → back up), for 'blur' backgrounds. */
  function blurred(cv, imageData) {
    var owned = [];
    function t(o) { owned.push(o); return o; }
    try {
      var w = imageData.width, h = imageData.height;
      var src = t(cv.matFromImageData(imageData));
      var sw = Math.max(8, Math.round(w / 4)), sh = Math.max(8, Math.round(h / 4));
      var small = t(new cv.Mat());
      cv.resize(src, small, new cv.Size(sw, sh), 0, 0, cv.INTER_AREA);
      var k = 2 * Math.max(2, Math.round(Math.min(sw, sh) * 0.06)) + 1;
      var b = t(new cv.Mat());
      cv.GaussianBlur(small, b, new cv.Size(k, k), 0, 0, cv.BORDER_DEFAULT);
      var big = t(new cv.Mat());
      cv.resize(b, big, new cv.Size(w, h), 0, 0, cv.INTER_LINEAR);
      return new ImageData(new Uint8ClampedArray(big.data), w, h);
    } finally {
      for (var i = owned.length - 1; i >= 0; i--) { try { owned[i].delete(); } catch (_) { /* ignore */ } }
    }
  }

  function fitTo(cv, bg, w, h) {
    if (bg.width === w && bg.height === h) return bg;
    var owned = [];
    try {
      var m = cv.matFromImageData(bg); owned.push(m);
      var r = new cv.Mat(); owned.push(r);
      cv.resize(m, r, new cv.Size(w, h), 0, 0, cv.INTER_LINEAR);
      return new ImageData(new Uint8ClampedArray(r.data), w, h);
    } finally {
      for (var i = owned.length - 1; i >= 0; i--) { try { owned[i].delete(); } catch (_) { /* ignore */ } }
    }
  }

  /** The person finder's mask (PP-HumanSeg), smoothed over Live frames like Person & background. */
  function personAlpha(cv, imageData, ctx) {
    var seg = root.FX && root.FX.segment;
    if (!seg || typeof seg.personMask !== 'function' || typeof seg.fullMask !== 'function') return null;
    var st = ctx && ctx.state ? (ctx.state.greenscreen || (ctx.state.greenscreen = { prob: null, count: 0 })) : { prob: null, count: 0 };
    var live = !!(ctx && ctx.live);
    var prob = st.prob;
    if (!live || !prob || st.count % 2 === 0) {
      var fresh = seg.personMask(cv, imageData);
      if (!fresh) return null;
      if (live && prob) for (var i = 0; i < fresh.length; i++) fresh[i] = prob[i] * 0.4 + fresh[i] * 0.6;
      prob = fresh;
      st.prob = live ? prob : null;
    }
    st.count++;
    return seg.fullMask(cv, prob, imageData.width, imageData.height, 35);
  }

  function prepare(cv, imageData, gs, ctx) {
    var w = imageData.width, h = imageData.height;
    var alpha, fg = imageData;
    if (gs.key === 'person') {
      alpha = personAlpha(cv, imageData, ctx);
      if (!alpha) return null;                            // finder not loaded yet
    } else {
      alpha = chromaAlpha(imageData.data, w, h, gs);
      fg = new ImageData(despill(imageData.data, gs), w, h);
    }
    var bg;
    // Blur needs the real background, so it pairs with Person cutout; with a colour key it would
    // only blur the backdrop, so a colour is used instead.
    if (gs.bg === 'color' || (gs.bg === 'blur' && gs.key !== 'person')) bg = solid(w, h, gs.bgColor);
    else if ((gs.bg === 'image' || gs.bg === 'video') && ctx && ctx.background) bg = fitTo(cv, ctx.background, w, h);
    else bg = blurred(cv, imageData);                     // 'blur', or a picture/video that isn't there
    return { alpha: alpha, fg: fg, bg: bg };
  }

  function composite(img, alpha, bg) {
    var w = img.width, h = img.height;
    var a = img.data, b = bg.data, out = new Uint8ClampedArray(w * h * 4);
    for (var p = 0, q = 0; p < alpha.length; p++, q += 4) {
      var m = alpha[p], im = 1 - m;
      out[q] = a[q] * m + b[q] * im;
      out[q + 1] = a[q + 1] * m + b[q + 1] * im;
      out[q + 2] = a[q + 2] * m + b[q + 2] * im;
      out[q + 3] = 255;
    }
    return new ImageData(out, w, h);
  }

  root.FX = root.FX || {};
  root.FX.greenscreen = { prepare: prepare, composite: composite, chromaAlpha: chromaAlpha, despill: despill, keyChroma: keyChroma, hexRgb: hexRgb };
})(typeof self !== 'undefined' ? self : globalThis);
