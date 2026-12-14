/* src/fx/overlays.js — procedural face overlays and motion particles (Wave J)
 *
 * Classic script, loaded ONLY inside the worker (before fx/face.js). Registers self.FX.overlays:
 *   KINDS                       the 8 procedural kinds below
 *   draw(imageData, geos, o)    → new ImageData with the overlay composited
 *        o = {kind, strength 0..1, frameIndex, live, particles: state|null, trails: bool, now: Date}
 *   stepParticles(state, geos, kind, frameIndex)   spawn along recent face motion, age, cull
 *
 * Everything is drawn from geometric primitives (lines, arcs, polygons, circles, gradients, plain
 * text) on an OffscreenCanvas 2D context in the worker: no images, no SDKs, nothing leaves the
 * device, and no face data is kept beyond a few smoothed positions per Live session (cleared on
 * exit). Face geometry g = {cx, cy, eye, angle} (eye midpoint, eye distance, eye-line angle) comes
 * from fx/face.js; drawings use face-local units (1 = eye distance, +u right, +v down).
 *
 *   Retro & Y2K:  wings (starburst & wing shapes) · badges (outlined stickers) ·
 *                 viewfinder (vintage marks) · streak (light streak & bloom)
 *   Sci-fi:       target (brackets) · meters (status ticks & meters) · scan (scan grid & contours) ·
 *                 visor (visor highlight bar)
 * Strength scales opacity and, gently, size (0.8× at 0 %, 1× at 100 %).
 * Without OffscreenCanvas (very old browsers) draw() returns the frame unchanged.
 */
(function (root) {
  'use strict';

  var KINDS = ['wings', 'badges', 'viewfinder', 'streak', 'target', 'meters', 'scan', 'visor'];
  var TAU = Math.PI * 2;

  // Particle colours per kind (also used for the original kinds when Ghost trails are on).
  var PARTICLE = {
    starburst: ['#fff6c2', '#ffd1ee', '#b8f0ff'], pixel: ['#ff5fa2', '#ffe066'], frame: ['#e5ecf5', '#5ae4ff'],
    spotlight: ['#ffffff', '#fff2cc'], wings: ['#ff8fd0', '#c8a6ff', '#fff6c2'], badges: ['#ffd23f', '#ff5fa2', '#3ddc97'],
    viewfinder: ['#ffcc66', '#ff8a3d'], streak: ['#ffffff', '#fff2cc', '#b8f0ff'], target: ['#5ff0ff', '#e6fbff'],
    meters: ['#5ff0ff', '#ffffff'], scan: ['#9fe8ff', '#d8f6ff'], visor: ['#e6ecf2', '#7fe3ff'],
  };

  function canvasFor(w, h) {
    if (typeof OffscreenCanvas !== 'function') return null;
    var c = new OffscreenCanvas(w, h);
    var ctx = c.getContext('2d');
    return ctx ? { c: c, ctx: ctx } : null;
  }

  /** Enter face-local units: origin at the eye midpoint, rotated with the head, 1 unit = eye distance. */
  function face(ctx, g, size) {
    ctx.translate(g.cx, g.cy);
    ctx.rotate(g.angle);
    ctx.scale(g.eye * size, g.eye * size);
  }

  function star(ctx, x, y, points, outer, inner, rot) {
    ctx.beginPath();
    for (var i = 0; i < points * 2; i++) {
      var r = i % 2 === 0 ? outer : inner;
      var a = rot + (i * Math.PI) / points - Math.PI / 2;
      if (i === 0) ctx.moveTo(x + r * Math.cos(a), y + r * Math.sin(a));
      else ctx.lineTo(x + r * Math.cos(a), y + r * Math.sin(a));
    }
    ctx.closePath();
  }
  function polygon(ctx, pts) {
    ctx.beginPath();
    pts.forEach(function (p, i) { if (i) ctx.lineTo(p[0], p[1]); else ctx.moveTo(p[0], p[1]); });
    ctx.closePath();
  }

  // ------------------------------------------------------------------ Retro & Y2K
  function wings(ctx, g, s, f) {
    var bob = 0.04 * Math.sin(f * 0.12);
    ctx.save();
    face(ctx, g, s);
    [-1, 1].forEach(function (side) {
      ctx.save();
      ctx.translate(side * 1.55, -0.55 + bob);
      ctx.scale(side, 1);
      ctx.rotate(-0.12 + 0.05 * Math.sin(f * 0.1));
      for (var k = 0; k < 3; k++) {                      // three feather polygons fanning out
        var a = -0.55 + k * 0.42;
        var len = 1.25 - k * 0.22;
        ctx.save();
        ctx.rotate(a);
        polygon(ctx, [[0, 0], [len * 0.35, -0.2], [len, -0.08], [len * 0.92, 0.1], [len * 0.3, 0.16]]);
        var gr = ctx.createLinearGradient(0, 0, len, 0);
        gr.addColorStop(0, 'rgba(255,143,208,0.95)');
        gr.addColorStop(1, 'rgba(200,166,255,0.85)');
        ctx.fillStyle = gr;
        ctx.fill();
        ctx.lineWidth = 0.035;
        ctx.strokeStyle = 'rgba(255,255,255,0.95)';
        ctx.stroke();
        ctx.restore();
      }
      ctx.restore();
    });
    // multi-point starburst above the head, turning slowly with the frame count
    var rot = f * 0.03;
    star(ctx, 0, -1.95 + bob, 8, 0.42, 0.14, rot);
    ctx.fillStyle = 'rgba(255,246,194,0.98)';
    ctx.fill();
    ctx.lineWidth = 0.03;
    ctx.strokeStyle = 'rgba(255,143,208,0.95)';
    ctx.stroke();
    star(ctx, 0, -1.95 + bob, 4, 0.7, 0.05, rot + Math.PI / 4);
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    ctx.fill();
    ctx.restore();
  }

  function outlined(ctx, fill) {
    ctx.lineJoin = 'round';
    ctx.lineWidth = 0.16; ctx.strokeStyle = '#ffffff'; ctx.stroke();   // white rim: reads on dark
    ctx.lineWidth = 0.08; ctx.strokeStyle = '#111111'; ctx.stroke();   // dark line: reads on light
    ctx.fillStyle = fill; ctx.fill();
  }
  function badges(ctx, g, s, f) {
    var wob = 0.06 * Math.sin(f * 0.15);
    ctx.save();
    face(ctx, g, s);
    // star sticker, upper left
    ctx.save(); ctx.translate(-1.55, -1.35); ctx.rotate(-0.25 + wob);
    star(ctx, 0, 0, 5, 0.46, 0.2, 0); outlined(ctx, '#ffd23f');
    ctx.restore();
    // hexagon badge with a small star, upper right
    ctx.save(); ctx.translate(1.6, -1.25); ctx.rotate(0.18 - wob);
    var hex = [];
    for (var i = 0; i < 6; i++) hex.push([0.42 * Math.cos(i * Math.PI / 3), 0.42 * Math.sin(i * Math.PI / 3)]);
    polygon(ctx, hex); outlined(ctx, '#ff5fa2');
    star(ctx, 0, 0, 5, 0.2, 0.09, 0); ctx.fillStyle = '#ffffff'; ctx.fill();
    ctx.restore();
    // crescent arc on the cheek
    ctx.save(); ctx.translate(1.45, 0.95); ctx.rotate(0.5 + wob);
    ctx.beginPath();
    ctx.arc(0, 0, 0.32, -Math.PI * 0.75, Math.PI * 0.75);
    ctx.arc(0.13, 0, 0.24, Math.PI * 0.72, -Math.PI * 0.72, true);
    ctx.closePath(); outlined(ctx, '#3ddc97');
    ctx.restore();
    // round dot sticker, lower left
    ctx.save(); ctx.translate(-1.5, 1.05);
    ctx.beginPath(); ctx.arc(0, 0, 0.2, 0, TAU); outlined(ctx, '#7aa7ff');
    ctx.restore();
    ctx.restore();
  }

  function pad(n, k) { n = String(n); while (n.length < k) n = '0' + n; return n; }
  function viewfinder(ctx, w, h, geos, s, f, live, now) {
    var m = Math.round(Math.min(w, h) * 0.06), len = Math.round(Math.min(w, h) * 0.08);
    var lw = Math.max(2, Math.round(Math.min(w, h) * 0.006));
    ctx.save();
    ctx.lineCap = 'square';
    ctx.strokeStyle = 'rgba(255,236,200,0.92)';
    ctx.shadowColor = 'rgba(0,0,0,0.45)'; ctx.shadowBlur = lw * 2;
    ctx.lineWidth = lw;
    [[m, m, 1, 1], [w - m, m, -1, 1], [m, h - m, 1, -1], [w - m, h - m, -1, -1]].forEach(function (c) {
      ctx.beginPath();
      ctx.moveTo(c[0] + c[2] * len, c[1]); ctx.lineTo(c[0], c[1]); ctx.lineTo(c[0], c[1] + c[3] * len);
      ctx.stroke();
    });
    // status dot (blinks about once a second in Live) and a plain counter / date string
    var fs = Math.max(10, Math.round(Math.min(w, h) * 0.045));
    ctx.font = '600 ' + fs + 'px ui-monospace, "SF Mono", Menlo, Consolas, monospace';
    ctx.textBaseline = 'middle';
    var on = !live || Math.floor(f / 15) % 2 === 0;
    ctx.fillStyle = on ? 'rgba(255,90,60,0.95)' : 'rgba(255,90,60,0.25)';
    ctx.beginPath(); ctx.arc(m + len * 0.5, m + len * 0.75, fs * 0.28, 0, TAU); ctx.fill();
    var secs = Math.floor(f / 30);
    ctx.fillStyle = 'rgba(255,204,102,0.95)';
    ctx.fillText(pad(Math.floor(secs / 3600), 2) + ':' + pad(Math.floor(secs / 60) % 60, 2) + ':' + pad(secs % 60, 2),
      m + len * 0.5 + fs * 0.6, m + len * 0.75);
    var d = now || new Date();
    var date = pad(d.getMonth() + 1, 2) + ' ' + pad(d.getDate(), 2) + ' ’' + pad(d.getFullYear() % 100, 2);
    ctx.textAlign = 'right';
    ctx.fillText(date, w - m - len * 0.3, h - m - len * 0.6);
    // thin focus marks around each face
    ctx.shadowBlur = 0;
    ctx.lineWidth = Math.max(1, lw * 0.6);
    geos.forEach(function (g) {
      ctx.save(); face(ctx, g, s);
      ctx.lineWidth = 0.035;
      ctx.strokeStyle = 'rgba(255,236,200,0.85)';
      [[-1.3, -1.2, 1, 1], [1.3, -1.2, -1, 1], [-1.3, 1.9, 1, -1], [1.3, 1.9, -1, -1]].forEach(function (c) {
        ctx.beginPath();
        ctx.moveTo(c[0] + c[2] * 0.3, c[1]); ctx.lineTo(c[0], c[1]); ctx.lineTo(c[0], c[1] + c[3] * 0.3);
        ctx.stroke();
      });
      ctx.restore();
    });
    ctx.restore();
  }

  /** Soft bloom of the brightest areas (1/8-scale bright pass, smoothed back up) plus flare streaks. */
  function streak(ctx, c, w, h, geos, s, f) {
    var sw = Math.max(8, Math.round(w / 8)), sh = Math.max(8, Math.round(h / 8));
    var small = canvasFor(sw, sh);
    if (small) {
      small.ctx.drawImage(c, 0, 0, sw, sh);
      var img = small.ctx.getImageData(0, 0, sw, sh), d = img.data;
      var best = [];
      for (var i = 0, p = 0; i < d.length; i += 4, p++) {
        var l = (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255;
        var k = Math.max(0, (l - 0.86) / 0.14);            // bright pass: near-white highlights only
        d[i] *= k; d[i + 1] *= k; d[i + 2] *= k; d[i + 3] = 255;
        if (l > 0.9) best.push([l, p % sw, Math.floor(p / sw)]);
      }
      small.ctx.putImageData(img, 0, 0);
      var tiny = canvasFor(Math.max(2, sw >> 2), Math.max(2, sh >> 2));   // two-step upscale = soft blur
      if (tiny) {
        tiny.ctx.imageSmoothingEnabled = true;
        tiny.ctx.drawImage(small.c, 0, 0, tiny.c.width, tiny.c.height);
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        var a0 = ctx.globalAlpha;
        ctx.globalAlpha = a0 * 0.6;
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(tiny.c, 0, 0, w, h);
        ctx.globalAlpha = a0 * 0.3;
        ctx.drawImage(small.c, 0, 0, w, h);
        ctx.restore();
      }
      // flare streaks on up to two bright spots, far apart
      best.sort(function (a, b) { return b[0] - a[0]; });
      var picks = [];
      for (var j = 0; j < best.length && picks.length < 2; j++) {
        var x = (best[j][1] + 0.5) * (w / sw), y = (best[j][2] + 0.5) * (h / sh);
        if (picks.every(function (q) { return Math.hypot(q[0] - x, q[1] - y) > Math.min(w, h) * 0.25; })) picks.push([x, y]);
      }
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      picks.forEach(function (q) { flare(ctx, q[0], q[1], Math.min(w, h) * 0.5 * s, f); });
      ctx.restore();
    }
    // a gentle halo just outside each face, brighter at the top, fading outward
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    geos.forEach(function (g) {
      var r0 = g.eye * 1.7 * s, r1 = g.eye * 2.6 * s;
      var gr = ctx.createRadialGradient(g.cx, g.cy + g.eye * 0.3, r0 * 0.9, g.cx, g.cy + g.eye * 0.3, r1);
      gr.addColorStop(0, 'rgba(255,245,225,0)');             // a ring: the face itself isn't brightened
      gr.addColorStop(0.2, 'rgba(255,245,225,0.24)');
      gr.addColorStop(1, 'rgba(255,245,225,0)');
      ctx.fillStyle = gr;
      ctx.beginPath(); ctx.arc(g.cx, g.cy + g.eye * 0.3, r1, 0, TAU); ctx.fill();
    });
    ctx.restore();
  }
  function flare(ctx, x, y, len, f) {
    var tw = 0.85 + 0.15 * Math.sin(f * 0.2);
    [[1, 0, 1], [0, 1, 0.45], [0.7, 0.7, 0.3], [0.7, -0.7, 0.3]].forEach(function (a) {
      var L = len * a[2] * tw;
      var gr = ctx.createLinearGradient(x - a[0] * L, y - a[1] * L, x + a[0] * L, y + a[1] * L);
      gr.addColorStop(0, 'rgba(255,255,255,0)');
      gr.addColorStop(0.5, 'rgba(255,250,235,0.85)');
      gr.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.strokeStyle = gr;
      ctx.lineWidth = Math.max(1.5, len * 0.012);
      ctx.beginPath(); ctx.moveTo(x - a[0] * L, y - a[1] * L); ctx.lineTo(x + a[0] * L, y + a[1] * L); ctx.stroke();
    });
    var core = ctx.createRadialGradient(x, y, 0, x, y, len * 0.08);
    core.addColorStop(0, 'rgba(255,255,255,0.9)'); core.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = core; ctx.beginPath(); ctx.arc(x, y, len * 0.08, 0, TAU); ctx.fill();
  }

  // ------------------------------------------------------------------ Sci-fi
  var CYAN = 'rgba(95,240,255,0.95)', CYAN_SOFT = 'rgba(95,240,255,0.45)';
  function target(ctx, g, s, f) {
    ctx.save();
    face(ctx, g, s);
    ctx.lineCap = 'round';
    ctx.strokeStyle = CYAN;
    ctx.lineWidth = 0.045;
    // L-shaped corner ticks around the face box
    [[-1.4, -1.35, 1, 1], [1.4, -1.35, -1, 1], [-1.4, 2.0, 1, -1], [1.4, 2.0, -1, -1]].forEach(function (c) {
      ctx.beginPath();
      ctx.moveTo(c[0] + c[2] * 0.42, c[1]); ctx.lineTo(c[0], c[1]); ctx.lineTo(c[0], c[1] + c[3] * 0.42);
      ctx.stroke();
    });
    var oy = 0.35;
    // concentric circles, the outer one as broken arcs that turn slowly
    ctx.lineWidth = 0.025;
    ctx.beginPath(); ctx.arc(0, oy, 1.1, 0, TAU); ctx.strokeStyle = CYAN_SOFT; ctx.stroke();
    ctx.strokeStyle = CYAN;
    var rot = f * 0.02;
    for (var k = 0; k < 4; k++) {
      ctx.beginPath(); ctx.arc(0, oy, 1.55, rot + k * Math.PI / 2 + 0.2, rot + k * Math.PI / 2 + 1.25); ctx.stroke();
    }
    for (var t = 0; t < 24; t++) {                           // tick marks on the outer ring
      var a = rot * -0.5 + (t * TAU) / 24, r1 = 1.62, r2 = t % 6 === 0 ? 1.8 : 1.7;
      ctx.beginPath(); ctx.moveTo(Math.cos(a) * r1, oy + Math.sin(a) * r1); ctx.lineTo(Math.cos(a) * r2, oy + Math.sin(a) * r2); ctx.stroke();
    }
    // axis crosshairs with a gap over the face
    ctx.strokeStyle = CYAN_SOFT;
    [[-2.1, -1.65], [1.65, 2.1]].forEach(function (seg) {
      ctx.beginPath(); ctx.moveTo(seg[0], oy); ctx.lineTo(seg[1], oy); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, oy + seg[0]); ctx.lineTo(0, oy + seg[1]); ctx.stroke();
    });
    ctx.restore();
  }

  function meters(ctx, w, h, geos, s, f, stats) {
    var u = Math.min(w, h);
    var m = Math.round(u * 0.05), lw = Math.max(1, Math.round(u * 0.004));
    var fs = Math.max(9, Math.round(u * 0.032));
    ctx.save();
    ctx.font = '600 ' + fs + 'px ui-monospace, "SF Mono", Menlo, Consolas, monospace';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = lw;
    function label(text, x, y, align) {
      ctx.textAlign = align;
      var tw = ctx.measureText(text).width;
      var bx = align === 'right' ? x - tw - fs * 0.3 : x - fs * 0.3;
      ctx.fillStyle = 'rgba(0,12,20,0.5)';
      ctx.fillRect(bx, y - fs * 0.7, tw + fs * 0.6, fs * 1.4);
      ctx.fillStyle = 'rgba(220,250,255,0.95)';
      ctx.fillText(text, x, y);
    }
    // left vertical meter: face size (how close you are)
    var biggest = geos.reduce(function (a, g) { return Math.max(a, g.eye); }, 0);
    var level = Math.max(0, Math.min(1, biggest / (u * 0.25)));
    var bx = m, by0 = h * 0.28, by1 = h * 0.72, bw = Math.max(6, u * 0.018);
    ctx.strokeStyle = CYAN; ctx.strokeRect(bx, by0, bw, by1 - by0);
    ctx.fillStyle = CYAN_SOFT; ctx.fillRect(bx, by1 - (by1 - by0) * level, bw, (by1 - by0) * level);
    for (var i = 0; i <= 10; i++) {
      var y = by0 + ((by1 - by0) * i) / 10;
      ctx.beginPath(); ctx.moveTo(bx + bw + 2, y); ctx.lineTo(bx + bw + (i % 5 === 0 ? 10 : 5), y); ctx.strokeStyle = CYAN_SOFT; ctx.stroke();
    }
    label('NEAR ' + Math.round(level * 100), bx, by0 - fs, 'left');
    // bottom horizontal meter: picture brightness
    var hx0 = w * 0.3, hx1 = w * 0.7, hy = h - m - bw;
    ctx.strokeStyle = CYAN; ctx.strokeRect(hx0, hy, hx1 - hx0, bw);
    ctx.fillStyle = CYAN_SOFT; ctx.fillRect(hx0, hy, (hx1 - hx0) * stats.luma, bw);
    for (var j = 0; j <= 20; j++) {
      var x = hx0 + ((hx1 - hx0) * j) / 20;
      ctx.beginPath(); ctx.moveTo(x, hy - 2); ctx.lineTo(x, hy - (j % 5 === 0 ? 10 : 5)); ctx.strokeStyle = CYAN_SOFT; ctx.stroke();
    }
    label('LUMA ' + Math.round(stats.luma * 100), hx1 + fs * 0.6, hy + bw / 2, 'left');
    // top-edge ticks drifting slowly, and short labels in the right corners
    var off = (f * 2) % 40;
    ctx.strokeStyle = CYAN_SOFT;
    for (var x2 = w * 0.25 + off; x2 < w * 0.75; x2 += 40) {
      ctx.beginPath(); ctx.moveTo(x2, m * 0.6); ctx.lineTo(x2, m * 0.6 + 6); ctx.stroke();
    }
    var tilt = geos.length ? Math.round((geos[0].angle * 180) / Math.PI) : 0;
    label('FACES ' + geos.length, w - m, m + fs, 'right');
    label('TILT ' + (tilt > 0 ? '+' : '') + tilt + '°', w - m, m + fs * 2.6, 'right');
    ctx.restore();
  }

  function scan(ctx, g, s, f) {
    ctx.save();
    face(ctx, g, s);
    var ry = 1.75, rx = 1.25, oy = 0.35;
    ctx.beginPath(); ctx.ellipse(0, oy, rx, ry, 0, 0, TAU);
    ctx.save();
    ctx.clip();
    // horizontal scanlines
    ctx.strokeStyle = 'rgba(150,230,255,0.35)';
    ctx.lineWidth = 0.018;
    for (var y = oy - ry; y < oy + ry; y += 0.1) { ctx.beginPath(); ctx.moveTo(-rx, y); ctx.lineTo(rx, y); ctx.stroke(); }
    // sweep band moving down and wrapping
    var sy = oy - ry + ((f * 0.04) % (2 * ry));
    var gr = ctx.createLinearGradient(0, sy - 0.35, 0, sy + 0.05);
    gr.addColorStop(0, 'rgba(150,230,255,0)'); gr.addColorStop(1, 'rgba(200,245,255,0.55)');
    ctx.fillStyle = gr; ctx.fillRect(-rx, sy - 0.35, 2 * rx, 0.4);
    ctx.restore();
    // contour mesh: nested ellipses and meridians
    ctx.strokeStyle = 'rgba(170,235,255,0.7)';
    ctx.lineWidth = 0.022;
    for (var k = 1; k <= 3; k++) { ctx.beginPath(); ctx.ellipse(0, oy, rx * k / 3, ry * k / 3, 0, 0, TAU); ctx.stroke(); }
    for (var m2 = -2; m2 <= 2; m2++) {
      ctx.beginPath(); ctx.ellipse(0, oy, Math.abs(m2) * rx / 2.5 + 0.001, ry, 0, -Math.PI / 2, Math.PI / 2, m2 < 0); ctx.stroke();
    }
    ctx.restore();
  }

  function visor(ctx, g, s, f) {
    ctx.save();
    face(ctx, g, s);
    var x0 = -1.45, x1 = 1.45;
    ctx.beginPath();                                          // curved band over the brow and eyes
    ctx.moveTo(x0, -0.55);
    ctx.quadraticCurveTo(0, -1.0, x1, -0.55);
    ctx.lineTo(x1, -0.1);
    ctx.quadraticCurveTo(0, 0.38, x0, -0.1);
    ctx.closePath();
    var gr = ctx.createLinearGradient(0, -0.8, 0, 0.2);
    gr.addColorStop(0, 'rgba(235,240,246,0.9)');
    gr.addColorStop(0.45, 'rgba(150,160,175,0.85)');
    gr.addColorStop(0.55, 'rgba(110,200,235,0.8)');
    gr.addColorStop(1, 'rgba(60,70,85,0.85)');
    ctx.fillStyle = gr;
    ctx.fill();
    ctx.save();
    ctx.clip();
    var sx = -2 + ((f * 0.05) % 4);                           // moving specular shine
    var sh = ctx.createLinearGradient(sx - 0.3, -0.8, sx + 0.3, 0.2);
    sh.addColorStop(0, 'rgba(255,255,255,0)'); sh.addColorStop(0.5, 'rgba(255,255,255,0.6)'); sh.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = sh; ctx.fillRect(-2, -1.2, 4, 1.8);
    ctx.restore();
    ctx.lineWidth = 0.035;
    ctx.strokeStyle = 'rgba(255,255,255,0.95)';
    ctx.beginPath(); ctx.moveTo(x0, -0.55); ctx.quadraticCurveTo(0, -1.0, x1, -0.55); ctx.stroke();
    ctx.strokeStyle = 'rgba(30,36,46,0.8)';
    ctx.beginPath(); ctx.moveTo(x0, -0.1); ctx.quadraticCurveTo(0, 0.38, x1, -0.1); ctx.stroke();
    ctx.restore();
  }

  // ------------------------------------------------------------------ particles (with Ghost trails)
  /**
   * Keep a short history of each face centre; spawn particles along the path in proportion to how
   * far the face moved, then age them. Stored in the Live session state only (cleared on exit).
   */
  function stepParticles(state, geos, kind, frameIndex) {
    var st = state.overlayFx || (state.overlayFx = { hist: [], parts: [], seed: 1 });
    function rnd() { st.seed = (st.seed * 16807) % 2147483647; return (st.seed - 1) / 2147483646; }
    var colours = PARTICLE[kind] || PARTICLE.starburst;
    geos.slice(0, 4).forEach(function (g, i) {
      var p = st.hist[i];
      if (p) {
        var dist = Math.hypot(g.cx - p.cx, g.cy - p.cy);
        var n = Math.min(6, Math.floor(dist / Math.max(4, g.eye * 0.15)));
        for (var k = 0; k < n; k++) {
          var t = (k + rnd()) / Math.max(1, n);
          st.parts.push({
            x: p.cx + (g.cx - p.cx) * t + (rnd() - 0.5) * g.eye * 1.4,
            y: p.cy + (g.cy - p.cy) * t + (rnd() - 0.2) * g.eye * 1.4,
            vx: (rnd() - 0.5) * g.eye * 0.04, vy: -g.eye * (0.01 + rnd() * 0.03),
            r: g.eye * (0.08 + rnd() * 0.1), born: frameIndex, life: 14 + Math.floor(rnd() * 12),
            shape: Math.floor(rnd() * 3), colour: colours[Math.floor(rnd() * colours.length)], spin: rnd() * TAU,
          });
        }
      }
      st.hist[i] = { cx: g.cx, cy: g.cy };
    });
    st.hist.length = Math.min(st.hist.length, Math.max(geos.length, 0) || st.hist.length);
    st.parts = st.parts.filter(function (q) { return frameIndex - q.born < q.life; });
    if (st.parts.length > 120) st.parts = st.parts.slice(-120);
    return st.parts;
  }
  function drawParticles(ctx, parts, frameIndex) {
    ctx.save();
    parts.forEach(function (q) {
      var age = frameIndex - q.born;
      var t = age / q.life;
      var a = Math.max(0, 1 - t);
      var x = q.x + q.vx * age, y = q.y + q.vy * age, r = q.r * (1 - 0.5 * t);
      ctx.globalAlpha = a * a;
      ctx.fillStyle = q.colour;
      if (q.shape === 0) { star(ctx, x, y, 4, r, r * 0.3, q.spin + age * 0.1); ctx.fill(); }
      else if (q.shape === 1) { polygon(ctx, [[x, y - r], [x + r * 0.6, y], [x, y + r], [x - r * 0.6, y]]); ctx.fill(); }
      else { ctx.beginPath(); ctx.arc(x, y, r * 0.45, 0, TAU); ctx.fill(); }
    });
    ctx.restore();
  }

  function meanLuma(d) {
    var s = 0, n = 0;
    for (var i = 0; i < d.length; i += 64) { s += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]; n++; }
    return n ? s / n / 255 : 0;
  }

  /**
   * Draw a procedural kind (or only the particles, for the original kinds) over the frame.
   * Returns a new ImageData, or the input when there is nothing to draw or no OffscreenCanvas.
   */
  function draw(imageData, geos, o) {
    var kind = o.kind, s = Math.max(0, Math.min(1, o.strength));
    var procedural = KINDS.indexOf(kind) >= 0;
    var parts = o.particles || null;
    if ((!procedural && !(parts && parts.length)) || s <= 0) return imageData;
    var w = imageData.width, h = imageData.height;
    var cv = canvasFor(w, h);
    if (!cv) return imageData;
    var ctx = cv.ctx, f = o.frameIndex || 0;
    ctx.putImageData(imageData, 0, 0);
    ctx.globalAlpha = s;
    var size = 0.8 + 0.2 * s;
    if (procedural) {
      if (kind === 'viewfinder') viewfinder(ctx, w, h, geos, size, f, o.live, o.now);
      else if (kind === 'meters') meters(ctx, w, h, geos, size, f, { luma: meanLuma(imageData.data) });
      else if (kind === 'streak') streak(ctx, cv.c, w, h, geos, size, f);
      else geos.forEach(function (g) {
        if (kind === 'wings') wings(ctx, g, size, f);
        else if (kind === 'badges') badges(ctx, g, size, f);
        else if (kind === 'target') target(ctx, g, size, f);
        else if (kind === 'scan') scan(ctx, g, size, f);
        else if (kind === 'visor') visor(ctx, g, size, f);
      });
    }
    if (parts && parts.length) { ctx.globalAlpha = s; drawParticles(ctx, parts, f); }
    return ctx.getImageData(0, 0, w, h);
  }

  /** Kinds that draw marks at the frame edges, so they show even with no face in view. */
  var FRAME_KINDS = ['viewfinder', 'meters'];

  root.FX = root.FX || {};
  root.FX.overlays = { KINDS: KINDS, FRAME_KINDS: FRAME_KINDS, draw: draw, stepParticles: stepParticles };
})(typeof self !== 'undefined' ? self : globalThis);
