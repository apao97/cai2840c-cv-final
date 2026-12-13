/* src/fx/temporal.js — Ghost trails (Wave H2; H-contract §2b, H-D3, H-D11)
 *
 * Classic script for the worker. Registers self.FX.temporal:
 *   sceneStage(cv, imageData, scene, ctx, extras) -> ImageData
 *
 * scene.trails = { on, kind: 'ghost'|'neon'|'pencil', decay 0..100, strength 0..100 }
 *   ghost  translucent copies of moving pixels (colour of the filtered frame)
 *   neon   motion coloured by direction (Farneback optical flow at 1/4 size), screen-blended
 *   pencil motion drawn as soft graphite strokes
 *
 * Live frames update the per-session trail in ctx.state.temporal:
 *   motion = threshold(absdiff(grey/4, prevGrey/4)), upsampled; trail alpha decays by
 *   0.70..0.97 per frame (decay 0..100) and is topped up where there is motion.
 * Non-live renders (the shutter) never update the state: they composite the current trail,
 * scaled to the shutter frame, and return it separately as extras.trail (RGBA, alpha =
 * effective opacity) so the Studio can switch it off or change its strength (H-D11).
 * Uploaded photos have no trail state: the frame is returned unchanged.
 */
(function (root) {
  'use strict';

  var THRESH = 18;

  function decayFactor(decay) {
    var d = Math.max(0, Math.min(100, Number(decay == null ? 60 : decay)));
    return 0.70 + 0.27 * (d / 100);
  }

  function hsvToRgb(hue, out) {                        // hue 0..360, s = v = 1
    var hp = (hue % 360) / 60, x = 1 - Math.abs((hp % 2) - 1), r = 0, g = 0, b = 0;
    if (hp < 1) { r = 1; g = x; } else if (hp < 2) { r = x; g = 1; } else if (hp < 3) { g = 1; b = x; }
    else if (hp < 4) { g = x; b = 1; } else if (hp < 5) { r = x; b = 1; } else { r = 1; b = x; }
    out[0] = r * 255; out[1] = g * 255; out[2] = b * 255;
  }

  /** Grey frame at 1/4 size (Mat, caller owns). */
  function smallGrey(cv, imageData, owned) {
    var src = cv.matFromImageData(imageData); owned.push(src);
    var grey = new cv.Mat(); owned.push(grey);
    cv.cvtColor(src, grey, cv.COLOR_RGBA2GRAY);
    var sw = Math.max(8, Math.round(imageData.width / 4));
    var sh = Math.max(8, Math.round(imageData.height / 4));
    var small = new cv.Mat();
    cv.resize(grey, small, new cv.Size(sw, sh), 0, 0, cv.INTER_AREA);
    return small;
  }

  function resetState(st) {
    if (st.prev) { try { st.prev.delete(); } catch (_) { /* ignore */ } }
    st.prev = null; st.color = null; st.alpha = null; st.w = 0; st.h = 0;
  }

  /** Update the session trail from a live frame. */
  function update(cv, imageData, result, trails, st) {
    var w = imageData.width, h = imageData.height;
    var owned = [];
    try {
      var cur = smallGrey(cv, imageData, owned);
      if (!st.prev || st.w !== w || st.h !== h || st.prev.cols !== cur.cols || st.prev.rows !== cur.rows) {
        resetState(st);
        st.prev = cur;                                   // kept in state (disposed with the session)
        st.w = w; st.h = h;
        st.color = new Uint8ClampedArray(w * h * 3);
        st.alpha = new Float32Array(w * h);
        return;
      }
      owned.push(cur);
      var diff = new cv.Mat(); owned.push(diff);
      cv.absdiff(cur, st.prev, diff);
      var mask = new cv.Mat(); owned.push(mask);
      cv.threshold(diff, mask, THRESH, 255, cv.THRESH_BINARY);
      var soft = new cv.Mat(); owned.push(soft);
      cv.GaussianBlur(mask, soft, new cv.Size(5, 5), 0, 0, cv.BORDER_DEFAULT);
      var big = new cv.Mat(); owned.push(big);
      cv.resize(soft, big, new cv.Size(w, h), 0, 0, cv.INTER_LINEAR);
      var md = big.data;
      var sw = cur.cols, sh = cur.rows;

      var flow = null;
      var kind = trails.kind || 'ghost';
      if (kind === 'neon' && typeof cv.calcOpticalFlowFarneback === 'function') {
        var f = new cv.Mat(); owned.push(f);
        cv.calcOpticalFlowFarneback(st.prev, cur, f, 0.5, 2, 9, 2, 5, 1.1, 0);
        flow = f.data32F;
      }

      var k = decayFactor(trails.decay);
      var col = st.color, al = st.alpha, rd = result.data;
      var rgb = [0, 0, 0];
      for (var y = 0, i = 0; y < h; y++) {
        var sy = Math.min(sh - 1, (y * sh / h) | 0);
        for (var x = 0; x < w; x++, i++) {
          var a = al[i] * k;
          var m = md[i] / 255;
          if (m > 0.08) {
            var c = i * 3, q = i * 4;
            if (kind === 'neon') {
              var hue;
              if (flow) {
                var sx = Math.min(sw - 1, (x * sw / w) | 0), fi = (sy * sw + sx) * 2;
                hue = (Math.atan2(flow[fi + 1], flow[fi]) * 180 / Math.PI + 360) % 360;
              } else {
                hue = ((x / w) * 300 + 200) % 360;       // no flow available: horizontal rainbow
              }
              hsvToRgb(hue, rgb);
            } else if (kind === 'pencil' || kind === 'sketch') {
              rgb[0] = rgb[1] = rgb[2] = 70;
            } else {
              rgb[0] = rd[q]; rgb[1] = rd[q + 1]; rgb[2] = rd[q + 2];
            }
            var t = m >= a ? 1 : m / (a + 1e-6);
            col[c] += (rgb[0] - col[c]) * t;
            col[c + 1] += (rgb[1] - col[c + 1]) * t;
            col[c + 2] += (rgb[2] - col[c + 2]) * t;
            if (m > a) a = m;
          }
          al[i] = a;
        }
      }
      st.prev.delete();
      st.prev = cur;
      owned.splice(owned.indexOf(cur), 1);              // now owned by the state
    } finally {
      for (var j = owned.length - 1; j >= 0; j--) { try { owned[j].delete(); } catch (_) { /* ignore */ } }
    }
  }

  /** Composite the trail over `result` (same size as the trail, or scaled to it). */
  function composite(result, trails, st, wantLayer) {
    var w = result.width, h = result.height;
    var strength = Math.max(0, Math.min(100, Number(trails.strength == null ? 70 : trails.strength))) / 100;
    var kind = trails.kind || 'ghost';
    var gain = kind === 'ghost' ? 0.6 : 0.85;
    var out = new Uint8ClampedArray(result.data);
    var layer = wantLayer ? new Uint8ClampedArray(w * h * 4) : null;
    var same = st.w === w && st.h === h;
    for (var y = 0, i = 0; y < h; y++) {
      var ty = same ? y : Math.min(st.h - 1, (y * st.h / h) | 0);
      for (var x = 0; x < w; x++, i++) {
        var tx = same ? x : Math.min(st.w - 1, (x * st.w / w) | 0);
        var ti = ty * st.w + tx;
        var a = st.alpha[ti] * strength * gain;
        if (a <= 0.004) continue;
        var c = ti * 3, q = i * 4;
        var r = st.color[c], g = st.color[c + 1], b = st.color[c + 2];
        if (kind === 'neon') {                           // screen blend: light trails
          out[q] = 255 - (255 - out[q]) * (255 - r * a) / 255;
          out[q + 1] = 255 - (255 - out[q + 1]) * (255 - g * a) / 255;
          out[q + 2] = 255 - (255 - out[q + 2]) * (255 - b * a) / 255;
        } else {
          out[q] += (r - out[q]) * a;
          out[q + 1] += (g - out[q + 1]) * a;
          out[q + 2] += (b - out[q + 2]) * a;
        }
        if (layer) { layer[q] = r; layer[q + 1] = g; layer[q + 2] = b; layer[q + 3] = Math.round(a * 255); }
      }
    }
    return { image: new ImageData(out, w, h), layer: layer ? new ImageData(layer, w, h) : null };
  }

  function sceneStage(cv, result, scene, ctx, extras) {
    var trails = scene.trails || {};
    var state = (ctx && ctx.state) || {};
    var st = state.temporal || (state.temporal = { prev: null, color: null, alpha: null, w: 0, h: 0 });
    var input = ctx && ctx.input ? ctx.input : result;   // motion is measured on the unfiltered frame if given
    if (ctx && ctx.live) {
      if (input.width !== result.width || input.height !== result.height) input = result;
      update(cv, input, result, trails, st);
      if (!st.alpha) return result;
      return composite(result, trails, st, false).image;
    }
    if (!st.alpha) return result;                       // uploaded photo / no Live history
    var done = composite(result, trails, st, true);
    extras.trail = done.layer;                           // H-D11: the shutter keeps it separately
    return done.image;
  }

  root.FX = root.FX || {};
  root.FX.temporal = { sceneStage: sceneStage, decayFactor: decayFactor };
})(typeof self !== 'undefined' ? self : globalThis);
