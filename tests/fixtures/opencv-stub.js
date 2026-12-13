/* tests/fixtures/opencv-stub.js — TEST-ONLY stand-in for opencv.js (qa-test-engineer).
 * Served at /vendor/opencv-4.13.0/opencv.js ONLY when tests/serve.mjs runs with OPENCV_STUB=1,
 * because the real OpenCV.js could not be downloaded in the build sandbox.
 * It implements just the calls src/styles.js makes, with simple real pixel maths, so the page,
 * worker, engine, IndexedDB and UI wiring can be tested in a browser. It is NOT OpenCV:
 * visual quality, real Wasm memory and real OpenCV errors are not covered by stub runs.
 * Like the official build, it waits for Module.onRuntimeInitialized (called asynchronously).
 *
 * Wave F: resize (exact dsize; nearest / area), copyMakeBorder (constant), Mat.zeros, putText
 * (one box per character), channel-aware 2-D box blur (Size(k,1) works), INTER_*, BORDER_CONSTANT,
 * FONT_HERSHEY_SIMPLEX, LINE_AA. Constant values follow OpenCV's C++ enums.
 * Wave H1: bilateralFilter, erode, MatVector (push_back/size/get/delete), findContours (connected
 * components), drawContours (6-arg), adaptiveThreshold BINARY/BINARY_INV, RETR_LIST/EXTERNAL,
 * CHAIN_APPROX_NONE, THRESH_BINARY_INV. No applyColorMap, so X-ray Brightness takes its LUT fallback.
 */
(function (root) {
  'use strict';
  var C = { CV_8U: 0, CV_8UC1: 0, CV_8UC4: 24, COLOR_RGBA2GRAY: 11, COLOR_GRAY2RGBA: 9, BORDER_DEFAULT: 4,
    BORDER_CONSTANT: 0, ADAPTIVE_THRESH_MEAN_C: 0, THRESH_BINARY: 0, THRESH_BINARY_INV: 1, CV_32SC2: 12,
    RETR_EXTERNAL: 0, RETR_LIST: 1, CHAIN_APPROX_NONE: 1,
    INTER_NEAREST: 0, INTER_LINEAR: 1, INTER_AREA: 3, FONT_HERSHEY_SIMPLEX: 0, LINE_AA: 16 };
  var live = 0;
  function ch(t) { return t === C.CV_8UC4 ? 4 : t === C.CV_32SC2 ? 2 : 1; }
  function Mat(rows, cols, type) { this.rows = rows || 0; this.cols = cols || 0; this._t = type || 0; this.data = new Uint8Array(this.rows * this.cols * ch(this._t)); live++; }
  Mat.prototype.type = function () { return this._t; };
  Mat.prototype.channels = function () { return ch(this._t); };
  Mat.prototype.delete = function () { if (this._del) throw new Error('double delete'); this._del = true; this.data = null; live--; };
  Mat.prototype._shape = function (r, c, t) { this.rows = r; this.cols = c; this._t = t; this.data = new Uint8Array(r * c * ch(t)); };
  Mat.prototype.convertTo = function (dst, rt, a, b) { var s = this.data; dst._shape(this.rows, this.cols, this._t); for (var i = 0; i < s.length; i++) dst.data[i] = clamp(s[i] * (a == null ? 1 : a) + (b || 0)); };
  Mat.ones = function (r, c, t) { var m = new Mat(r, c, t); m.data.fill(1); return m; };
  Mat.zeros = function (r, c, t) { return new Mat(r, c, t); };
  function MatVector() { this._items = []; live++; }
  MatVector.prototype.size = function () { return this._items.length; };
  MatVector.prototype.push_back = function (m) { this._items.push(Int32Array.from(m.data)); };
  MatVector.prototype.get = function (i) { var p = this._items[i], m = new Mat(p.length / 2, 1, C.CV_32SC2); m.data = Int32Array.from(p); return m; };
  MatVector.prototype.delete = function () { if (this._del) throw new Error('double delete'); this._del = true; live--; };
  function Size(w, h) { this.width = w; this.height = h; live++; }
  Size.prototype.delete = function () { live--; };
  function clamp(v) { return v < 0 ? 0 : v > 255 ? 255 : Math.round(v); }
  function same(src, dst, t) { dst._shape(src.rows, src.cols, t == null ? src._t : t); }
  // Separable, channel-aware box blur with clamped edges (kw, kh odd).
  function boxBlur(src, dst, kw, kh) {
    var w = src.cols, h = src.rows, cn = ch(src._t), s = src.data, rx = (kw - 1) >> 1, ry = ((kh == null ? kw : kh) - 1) >> 1;
    var tmp = new Float32Array(s.length), x, y, c, d, acc;
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) for (c = 0; c < cn; c++) {
      acc = 0; for (d = -rx; d <= rx; d++) acc += s[(y * w + Math.min(w - 1, Math.max(0, x + d))) * cn + c];
      tmp[(y * w + x) * cn + c] = acc / (2 * rx + 1);
    }
    var out = new Uint8Array(s.length);
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) for (c = 0; c < cn; c++) {
      acc = 0; for (d = -ry; d <= ry; d++) acc += tmp[(Math.min(h - 1, Math.max(0, y + d)) * w + x) * cn + c];
      out[(y * w + x) * cn + c] = clamp(acc / (2 * ry + 1));
    }
    same(src, dst); dst.data.set(out);
  }
  var cv = {
    Mat: Mat, Size: Size, MatVector: MatVector,
    matFromImageData: function (img) { var m = new Mat(img.height, img.width, C.CV_8UC4); m.data.set(img.data); return m; },
    matFromArray: function (r, c, t, a) { var m = new Mat(r, c, t); m.data.set(a); return m; },
    cvtColor: function (src, dst, code) {
      var s = src.data, n = src.rows * src.cols, i;
      if (code === C.COLOR_RGBA2GRAY) { var g = new Uint8Array(n); for (i = 0; i < n; i++) g[i] = clamp(0.299 * s[i * 4] + 0.587 * s[i * 4 + 1] + 0.114 * s[i * 4 + 2]); same(src, dst, C.CV_8UC1); dst.data.set(g); }
      else { var o = new Uint8Array(n * 4); for (i = 0; i < n; i++) { o[i * 4] = o[i * 4 + 1] = o[i * 4 + 2] = s[i]; o[i * 4 + 3] = 255; } same(src, dst, C.CV_8UC4); dst.data.set(o); }
    },
    // Wave H2 (Ghost trails): absdiff + binary threshold, enough for the motion mask.
    absdiff: function (a, b, dst) { var x = a.data, y = b.data; same(a, dst); for (var i = 0; i < x.length; i++) dst.data[i] = Math.abs(x[i] - y[i]); },
    threshold: function (src, dst, t, max, type) { var s = src.data; same(src, dst); for (var i = 0; i < s.length; i++) { var on = s[i] > t; dst.data[i] = (type === C.THRESH_BINARY_INV ? !on : on) ? max : 0; } return t; },
    bitwise_not: function (src, dst) { var s = src.data; same(src, dst); for (var i = 0; i < s.length; i++) dst.data[i] = 255 - s[i]; },
    GaussianBlur: function (src, dst, k) { if (k.width % 2 === 0 || k.height % 2 === 0) throw new Error('even kernel'); boxBlur(src, dst, k.width, k.height); },
    medianBlur: function (src, dst, k) { boxBlur(src, dst, k, k); },
    divide: function (a, b, dst, scale) { var x = a.data, y = b.data; same(a, dst); for (var i = 0; i < x.length; i++) dst.data[i] = y[i] ? clamp(x[i] * scale / y[i]) : 0; },
    Canny: function (src, dst, t1) {
      var w = src.cols, s = src.data, o = new Uint8Array(s.length);
      for (var i = 0; i < s.length; i++) { var g = Math.abs(s[i] - (s[i + 1] || s[i])) + Math.abs(s[i] - (s[i + w] || s[i])); o[i] = g * 8 > t1 ? 255 : 0; }
      same(src, dst, C.CV_8UC1); dst.data.set(o);
    },
    adaptiveThreshold: function (src, dst, max, m, t, block, Cc) { var tmp = new Mat(); boxBlur(src, tmp, block, block); var o = new Uint8Array(src.data.length); for (var i = 0; i < o.length; i++) { var on = src.data[i] > tmp.data[i] - Cc; o[i] = (t === C.THRESH_BINARY_INV ? !on : on) ? max : 0; } tmp.delete(); same(src, dst); dst.data.set(o); },
    bilateralFilter: function (src, dst, d) { var k = d % 2 ? d : d + 1; boxBlur(src, dst, k, k); },
    erode: function (src, dst, kernel) { var s = src.data, w = src.cols, r = kernel.rows - 1, o = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) { var v = s[i]; for (var d = 1; d <= r; d++) { v = Math.min(v, s[i - d] == null ? 0 : s[i - d], s[i + d * w] == null ? 0 : s[i + d * w]); } o[i] = v; } same(src, dst); dst.data.set(o); },
    findContours: function (img, vec, hier) {
      var w = img.cols, h = img.rows, s = img.data, seen = new Uint8Array(w * h);
      for (var st = 0; st < s.length; st++) {
        if (!s[st] || seen[st]) continue;
        var stack = [st], pts = []; seen[st] = 1;
        while (stack.length) {
          var i = stack.pop(), x = i % w, y = (i - x) / w;
          if (x === 0 || y === 0 || x === w - 1 || y === h - 1 || !s[i - 1] || !s[i + 1] || !s[i - w] || !s[i + w]) pts.push(x, y);
          var nb = [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1];
          for (var q = 0; q < 4; q++) { var j = nb[q]; if (j >= 0 && s[j] && !seen[j]) { seen[j] = 1; stack.push(j); } }
        }
        vec._items.push(Int32Array.from(pts));
      }
      hier._shape(1, vec._items.length, C.CV_32SC2);
    },
    drawContours: function (img, vec, idx, color, thick) {
      var cn = ch(img._t), w = img.cols, h = img.rows, r = ((thick || 1) - 1) >> 1;
      var list = idx === -1 ? vec._items : [vec._items[idx]];
      for (var a = 0; a < list.length; a++) { var p = list[a];
        for (var k = 0; k < p.length; k += 2) for (var y = p[k + 1] - r; y <= p[k + 1] + r; y++) for (var x = p[k] - r; x <= p[k] + r; x++) {
          if (x < 0 || y < 0 || x >= w || y >= h) continue;
          for (var c = 0; c < cn; c++) img.data[(y * w + x) * cn + c] = color[c];
        } }
    },
    dilate: function (src, dst, kernel) { var s = src.data, w = src.cols, r = kernel.rows - 1, o = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) { var v = s[i]; for (var d = 1; d <= r; d++) { v = Math.max(v, s[i - d] || 0, s[i + d * w] || 0); } o[i] = v; } same(src, dst); dst.data.set(o); },
    addWeighted: function (a, al, b, be, g, dst) { var x = a.data, y = b.data, o = new Uint8Array(x.length); for (var i = 0; i < x.length; i++) o[i] = clamp(x[i] * al + y[i] * be + g); same(a, dst); dst.data.set(o); },
    resize: function (src, dst, dsize, fx, fy, interp) {
      var sw = src.cols, sh = src.rows, cn = ch(src._t), s = src.data, W = dsize.width, H = dsize.height;
      if (!(W > 0 && H > 0)) throw new Error('resize: bad dsize');
      var o = new Uint8Array(W * H * cn), area = interp === C.INTER_AREA && (W < sw || H < sh);
      for (var y = 0; y < H; y++) for (var x = 0; x < W; x++) for (var c = 0; c < cn; c++) {
        var v;
        if (area) {
          var x0 = Math.floor(x * sw / W), x1 = Math.max(x0 + 1, Math.floor((x + 1) * sw / W));
          var y0 = Math.floor(y * sh / H), y1 = Math.max(y0 + 1, Math.floor((y + 1) * sh / H)), acc = 0, n = 0;
          for (var yy = y0; yy < y1; yy++) for (var xx = x0; xx < x1; xx++) { acc += s[(yy * sw + xx) * cn + c]; n++; }
          v = acc / n;
        } else v = s[(Math.min(sh - 1, Math.floor(y * sh / H)) * sw + Math.min(sw - 1, Math.floor(x * sw / W))) * cn + c];
        o[(y * W + x) * cn + c] = clamp(v);
      }
      dst._shape(H, W, src._t); dst.data.set(o);
    },
    copyMakeBorder: function (src, dst, top, bottom, left, right, type, value) {
      var cn = ch(src._t), w = src.cols, h = src.rows, W = w + left + right, H = h + top + bottom, o = new Uint8Array(W * H * cn), i, c;
      for (i = 0; i < W * H; i++) for (c = 0; c < cn; c++) o[i * cn + c] = (value && value[c]) || 0;
      for (var y = 0; y < h; y++) o.set(src.data.subarray(y * w * cn, (y + 1) * w * cn), ((y + top) * W + left) * cn);
      dst._shape(H, W, src._t); dst.data.set(o);
    },
    putText: function (img, text, org, font, scale, color, thick) {
      var cn = ch(img._t), w = img.cols, h = img.rows, cw = Math.max(1, Math.round(20 * scale)), chh = Math.max(1, Math.round(22 * scale)), t = thick || 1, x = org.x;
      for (var k = 0; k < text.length; k++) {
        if (text[k] !== ' ') {
          for (var y = Math.max(0, org.y - chh); y < Math.min(h, org.y + 1); y++) {
            for (var xx = Math.max(0, x); xx < Math.min(w, x + cw - 3 + t); xx++) {
              var edge = (y - (org.y - chh) < t) || (org.y - y < t) || (xx - x < t) || (x + cw - 3 + t - xx <= t);
              if (edge) for (var c = 0; c < cn; c++) img.data[(y * w + xx) * cn + c] = color[c];
            }
          }
        }
        x += cw;
      }
    },
    HEAP8: new Int8Array(1024),
    __liveObjects: function () { return live; },
  };
  for (var k in C) cv[k] = C[k];
  var M = root.Module || {};
  for (var key in cv) M[key] = cv[key];
  root.cv = M;
  setTimeout(function () { if (typeof M.onRuntimeInitialized === 'function') M.onRuntimeInitialized.call(M); }, 50);
})(self);
