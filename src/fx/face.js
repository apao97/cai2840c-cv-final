/* src/fx/face.js — Face sparkle (Wave H2; H-contract §2d)
 *
 * Classic script for the worker. Registers self.FX.face:
 *   sceneStage(cv, imageData, scene, ctx, extras) -> ImageData
 *   detect(cv, imageData) -> [{x, y, w, h, re:{x,y}, le:{x,y}, nose:{x,y}, score}]  (tests)
 *
 * scene.overlays = { on, kind: 'starburst'|'pixel'|'frame'|'spotlight', strength 0..100 }
 * Faces come from YuNet (opencv_zoo, MIT) through cv.FaceDetectorYN on a copy of the frame
 * scaled to <= 320 px. Landmarks: right eye, left eye, nose tip, mouth corners. Tilt comes
 * from the eye line, scale from the eye distance. Live: detection every 2nd frame, with
 * per-face EMA smoothing (alpha 0.5, matched by nearest centre) in ctx.state.face.
 * All shapes are original vector drawings (cv.line / cv.circle / cv.rectangle); nothing is
 * loaded from images or fonts. Faces are detected on the device only.
 * extras.faces = number of faces found.
 */
(function (root) {
  'use strict';

  var MAX_SIDE = 320;
  var detector = null;
  var detectorPath = null;
  var detectorSize = '';

  function modelPath() {
    var m = root.FX && root.FX.models;
    return m && typeof m.path === 'function' ? m.path('yunet') : null;
  }

  function getDetector(cv, w, h) {
    var p = modelPath();
    if (!p || typeof cv.FaceDetectorYN !== 'function' && !(cv.FaceDetectorYN && cv.FaceDetectorYN.create)) return null;
    var size = new cv.Size(w, h);
    if (!detector || detectorPath !== p) {
      if (detector) { try { detector.delete(); } catch (_) { /* ignore */ } }
      detector = typeof cv.FaceDetectorYN.create === 'function'
        ? cv.FaceDetectorYN.create(p, '', size, 0.7, 0.3, 50)
        : new cv.FaceDetectorYN(p, '', size, 0.7, 0.3, 50);
      detectorPath = p;
      detectorSize = w + 'x' + h;
    } else if (detectorSize !== w + 'x' + h) {
      detector.setInputSize(size);
      detectorSize = w + 'x' + h;
    }
    return detector;
  }

  /** Detect up to 4 faces; coordinates in the frame's own pixels. Returns null if unavailable. */
  function detect(cv, imageData) {
    var w = imageData.width, h = imageData.height;
    var scale = Math.min(1, MAX_SIDE / Math.max(w, h));
    var sw = Math.max(16, Math.round(w * scale)), sh = Math.max(16, Math.round(h * scale));
    var det = getDetector(cv, sw, sh);
    if (!det) return null;
    var owned = [];
    function t(o) { owned.push(o); return o; }
    try {
      var src = t(cv.matFromImageData(imageData));
      var bgr = t(new cv.Mat());
      cv.cvtColor(src, bgr, cv.COLOR_RGBA2BGR);
      var small = bgr;
      if (sw !== w || sh !== h) {
        small = t(new cv.Mat());
        cv.resize(bgr, small, new cv.Size(sw, sh), 0, 0, cv.INTER_AREA);
      }
      var faces = t(new cv.Mat());
      det.detect(small, faces);
      var d = faces.data32F || [];
      var list = [];
      var k = 1 / scale;
      for (var r = 0; r < faces.rows && list.length < 4; r++) {
        var o = r * 15;
        list.push({
          x: d[o] * k, y: d[o + 1] * k, w: d[o + 2] * k, h: d[o + 3] * k,
          re: { x: d[o + 4] * k, y: d[o + 5] * k },
          le: { x: d[o + 6] * k, y: d[o + 7] * k },
          nose: { x: d[o + 8] * k, y: d[o + 9] * k },
          score: d[o + 14],
        });
      }
      return list;
    } finally {
      for (var i = owned.length - 1; i >= 0; i--) { try { owned[i].delete(); } catch (_) { /* ignore */ } }
    }
  }

  /** Geometry used by every overlay. */
  function geometry(f) {
    var cx = (f.re.x + f.le.x) / 2, cy = (f.re.y + f.le.y) / 2;
    var dx = f.le.x - f.re.x, dy = f.le.y - f.re.y;
    var eye = Math.max(4, Math.hypot(dx, dy));
    var angle = Math.atan2(dy, dx);
    return { cx: cx, cy: cy, eye: eye, angle: angle, re: f.re, le: f.le, nose: f.nose || { x: cx, y: cy + eye * 0.6 } };
  }

  /** EMA-smooth live geometries, matching faces by nearest centre. */
  function smooth(prev, next) {
    if (!prev || !prev.length) return next;
    return next.map(function (g) {
      var best = null, bestD = Infinity;
      prev.forEach(function (p) { var d2 = Math.hypot(p.cx - g.cx, p.cy - g.cy); if (d2 < bestD) { bestD = d2; best = p; } });
      if (!best || bestD > g.eye * 1.5) return g;
      function mix(a, b) { return a * 0.5 + b * 0.5; }
      var da = g.angle - best.angle;
      while (da > Math.PI) da -= 2 * Math.PI;
      while (da < -Math.PI) da += 2 * Math.PI;
      return {
        cx: mix(g.cx, best.cx), cy: mix(g.cy, best.cy), eye: mix(g.eye, best.eye), angle: best.angle + da * 0.5,
        re: { x: mix(g.re.x, best.re.x), y: mix(g.re.y, best.re.y) },
        le: { x: mix(g.le.x, best.le.x), y: mix(g.le.y, best.le.y) },
        nose: { x: mix(g.nose.x, best.nose.x), y: mix(g.nose.y, best.nose.y) },
      };
    });
  }

  // Rotate a point (u = along the eye line, v = down the face) around the eye centre.
  function at(g, u, v) {
    var c = Math.cos(g.angle), s = Math.sin(g.angle);
    return { x: Math.round(g.cx + u * c - v * s), y: Math.round(g.cy + u * s + v * c) };
  }

  function sparkle(cv, mat, p, r, angle, color) {
    var aa = cv.LINE_AA;
    var th = Math.max(1, Math.round(r / 7));
    for (var i = 0; i < 2; i++) {
      var a = angle + i * Math.PI / 2;
      var ex = Math.cos(a) * r, ey = Math.sin(a) * r;
      cv.line(mat, { x: Math.round(p.x - ex), y: Math.round(p.y - ey) }, { x: Math.round(p.x + ex), y: Math.round(p.y + ey) }, color, th, aa);
    }
    for (var j = 0; j < 2; j++) {
      var b = angle + Math.PI / 4 + j * Math.PI / 2;
      var fx = Math.cos(b) * r * 0.45, fy = Math.sin(b) * r * 0.45;
      cv.line(mat, { x: Math.round(p.x - fx), y: Math.round(p.y - fy) }, { x: Math.round(p.x + fx), y: Math.round(p.y + fy) }, color, Math.max(1, th - 1), aa);
    }
    cv.circle(mat, p, Math.max(1, Math.round(r / 5)), [255, 255, 255, 255], -1, aa);
  }

  var HEART = ['.XX.XX.', 'XXXXXXX', 'XXXXXXX', '.XXXXX.', '..XXX..', '...X...'];

  function drawKind(cv, mat, g, kind, frameIndex) {
    var aa = cv.LINE_AA;
    if (kind === 'pixel') {
      var cell = Math.max(2, Math.round(g.eye * 0.11));
      var top = -g.eye * 1.7;
      for (var row = 0; row < HEART.length; row++) {
        for (var col = 0; col < HEART[row].length; col++) {
          if (HEART[row][col] !== 'X') continue;
          var p = at(g, (col - 3) * cell, top + row * cell);
          var edge = row === 0 || col === 0 || col === 6 || HEART[row][col - 1] !== 'X' || HEART[row][col + 1] !== 'X';
          var color = edge ? [190, 20, 90, 255] : [255, 80, 160, 255];
          cv.rectangle(mat, { x: p.x - (cell >> 1), y: p.y - (cell >> 1) }, { x: p.x + (cell >> 1), y: p.y + (cell >> 1) }, color, -1, cv.LINE_8);
        }
      }
      [-1.6, 1.6].forEach(function (side) {                   // two pixel stars beside the head
        var c = at(g, side * g.eye, top + cell * 2);
        [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (o) {
          var x = c.x + o[0] * cell, y = c.y + o[1] * cell;
          cv.rectangle(mat, { x: x - (cell >> 1), y: y - (cell >> 1) }, { x: x + (cell >> 1), y: y + (cell >> 1) }, [255, 230, 80, 255], -1, cv.LINE_8);
        });
      });
      return;
    }
    if (kind === 'frame') {
      var hw = g.eye * 1.45, top2 = -g.eye * 1.25, bot = g.eye * 1.85, len = g.eye * 0.55;
      var th = Math.max(2, Math.round(g.eye * 0.08));
      var corners = [[-hw, top2, 1, 1], [hw, top2, -1, 1], [-hw, bot, 1, -1], [hw, bot, -1, -1]];
      corners.forEach(function (c) {
        var o = at(g, c[0], c[1]);
        var a = at(g, c[0] + c[2] * len, c[1]);
        var b = at(g, c[0], c[1] + c[3] * len);
        cv.line(mat, o, a, [215, 227, 240, 255], th, aa);
        cv.line(mat, o, b, [215, 227, 240, 255], th, aa);
        var o2 = at(g, c[0] + c[2] * th * 1.6, c[1] + c[3] * th * 1.6);
        cv.line(mat, o2, at(g, c[0] + c[2] * len * 0.7, c[1] + c[3] * th * 1.6), [90, 220, 255, 255], Math.max(1, th >> 1), aa);
        cv.line(mat, o2, at(g, c[0] + c[2] * th * 1.6, c[1] + c[3] * len * 0.7), [90, 220, 255, 255], Math.max(1, th >> 1), aa);
      });
      return;
    }
    // starburst (default): sparkles at the outer eye corners and one cheek; a gentle twinkle by frame
    var tw = 1 + 0.12 * Math.sin((frameIndex || 0) * 0.6);
    var r = g.eye * 0.32 * tw;
    sparkle(cv, mat, at(g, -g.eye * 0.95, -g.eye * 0.35), r, g.angle, [255, 255, 255, 255]);
    sparkle(cv, mat, at(g, g.eye * 0.95, -g.eye * 0.35), r * 0.8, g.angle, [255, 200, 240, 255]);
    sparkle(cv, mat, at(g, g.eye * 0.85, g.eye * 0.75), r * 0.55, g.angle, [180, 240, 255, 255]);
  }

  function spotlight(imageData, geos, strength) {
    var w = imageData.width, h = imageData.height;
    var out = new Uint8ClampedArray(imageData.data);
    var dark = 0.78 * strength;
    for (var y = 0, i = 0; y < h; y++) {
      for (var x = 0; x < w; x++, i += 4) {
        var keep = 0;                                       // 1 = fully lit
        for (var k = 0; k < geos.length; k++) {
          var g = geos[k];
          var r0 = g.eye * 1.6, r1 = g.eye * 4;
          var d = Math.hypot(x - g.cx, y - (g.cy + g.eye * 0.5));
          var t = d <= r0 ? 1 : d >= r1 ? 0 : 1 - (d - r0) / (r1 - r0);
          t = t * t * (3 - 2 * t);
          if (t > keep) keep = t;
        }
        var f = 1 - dark * (1 - keep);
        out[i] *= f; out[i + 1] *= f; out[i + 2] *= f;
      }
    }
    return new ImageData(out, w, h);
  }

  function sceneStage(cv, imageData, scene, ctx, extras) {
    var ov = scene.overlays || {};
    var kind = ov.kind || 'starburst';
    var strength = Math.max(0, Math.min(100, Number(ov.strength == null ? 80 : ov.strength))) / 100;
    var state = (ctx && ctx.state) || {};
    var st = state.face || (state.face = { geos: null, count: 0 });
    var live = !!(ctx && ctx.live);
    var geos;
    try {
      if (live) {
        var due = !st.geos || st.count % 2 === 0;
        st.count++;
        if (due) {
          var found = detect(cv, imageData);
          if (found === null) return imageData;             // model not loaded
          st.geos = smooth(st.geos, found.map(geometry));
        }
        geos = st.geos || [];
      } else {
        var faces = detect(cv, imageData);
        if (faces === null) return imageData;
        geos = faces.map(geometry);
      }
    } catch (_) {
      return imageData;                                     // detection failed: leave the frame alone
    }
    extras.faces = geos.length;
    if (strength <= 0) return imageData;
    var fx = root.FX && root.FX.overlays;
    var frameIndex = (ctx && ctx.frameIndex) || 0;
    // Wave J: particles along recent face motion when Ghost trails are on too (Live only)
    var parts = live && fx && scene.trails && scene.trails.on ? fx.stepParticles(state, geos, kind, frameIndex) : null;
    var procedural = fx && fx.KINDS.indexOf(kind) >= 0;
    var frameKind = procedural && fx.FRAME_KINDS.indexOf(kind) >= 0;
    if (!geos.length && !frameKind && !(parts && parts.length)) return imageData;
    var opts = { kind: kind, strength: strength, frameIndex: frameIndex, live: live, particles: parts, now: new Date() };
    if (procedural) return fx.draw(imageData, geos, opts);
    var base = imageData;
    if (geos.length) base = kind === 'spotlight' ? spotlight(imageData, geos, strength) : drawCv(cv, imageData, geos, kind, frameIndex, strength);
    return parts && parts.length && fx ? fx.draw(base, geos, opts) : base;
  }

  /** The original kinds (Sparkles, Pixel hearts, Chrome frame), drawn with OpenCV and blended by strength. */
  function drawCv(cv, imageData, geos, kind, frameIndex, strength) {
    var owned = [];
    try {
      var mat = cv.matFromImageData(imageData); owned.push(mat);
      geos.forEach(function (g) { drawKind(cv, mat, g, kind, frameIndex); });
      var drawn = mat.data;
      var src = imageData.data;
      var out = new Uint8ClampedArray(src.length);
      for (var i = 0; i < src.length; i += 4) {
        out[i] = src[i] + (drawn[i] - src[i]) * strength;
        out[i + 1] = src[i + 1] + (drawn[i + 1] - src[i + 1]) * strength;
        out[i + 2] = src[i + 2] + (drawn[i + 2] - src[i + 2]) * strength;
        out[i + 3] = 255;
      }
      return new ImageData(out, imageData.width, imageData.height);
    } finally {
      for (var j = owned.length - 1; j >= 0; j--) { try { owned[j].delete(); } catch (_) { /* ignore */ } }
    }
  }

  root.FX = root.FX || {};
  root.FX.face = { sceneStage: sceneStage, detect: detect, geometry: geometry };
})(typeof self !== 'undefined' ? self : globalThis);
