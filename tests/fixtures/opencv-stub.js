/* tests/fixtures/opencv-stub.js — TEST-ONLY stand-in for opencv.js (qa-test-engineer).
 * Served at /vendor/opencv-4.13.0/opencv.js ONLY when tests/serve.mjs runs with OPENCV_STUB=1,
 * because the real OpenCV.js could not be downloaded in the build sandbox.
 * It implements just the calls src/styles.js makes, with simple real pixel maths, so the page,
 * worker, engine, IndexedDB and UI wiring can be tested in a browser. It is NOT OpenCV:
 * visual quality, real Wasm memory and real OpenCV errors are not covered by stub runs.
 * Like the official build, it waits for Module.onRuntimeInitialized (called asynchronously).
 */
(function (root) {
  'use strict';
  var C = { CV_8U: 0, CV_8UC1: 0, CV_8UC4: 24, COLOR_RGBA2GRAY: 11, COLOR_GRAY2RGBA: 9, BORDER_DEFAULT: 4,
    ADAPTIVE_THRESH_MEAN_C: 0, THRESH_BINARY: 0 };
  var live = 0;
  function ch(t) { return t === C.CV_8UC4 ? 4 : 1; }
  function Mat(rows, cols, type) { this.rows = rows || 0; this.cols = cols || 0; this._t = type || 0; this.data = new Uint8Array(this.rows * this.cols * ch(this._t)); live++; }
  Mat.prototype.type = function () { return this._t; };
  Mat.prototype.channels = function () { return ch(this._t); };
  Mat.prototype.delete = function () { if (this._del) throw new Error('double delete'); this._del = true; this.data = null; live--; };
  Mat.prototype._shape = function (r, c, t) { this.rows = r; this.cols = c; this._t = t; this.data = new Uint8Array(r * c * ch(t)); };
  Mat.prototype.convertTo = function (dst, rt, a, b) { var s = this.data; dst._shape(this.rows, this.cols, this._t); for (var i = 0; i < s.length; i++) dst.data[i] = clamp(s[i] * (a == null ? 1 : a) + (b || 0)); };
  Mat.ones = function (r, c, t) { var m = new Mat(r, c, t); m.data.fill(1); return m; };
  function Size(w, h) { this.width = w; this.height = h; live++; }
  Size.prototype.delete = function () { live--; };
  function clamp(v) { return v < 0 ? 0 : v > 255 ? 255 : Math.round(v); }
  function same(src, dst, t) { dst._shape(src.rows, src.cols, t == null ? src._t : t); }
  function boxBlur(src, dst, k) {
    same(src, dst); var r = (k - 1) >> 1, w = src.cols, h = src.rows, s = src.data, d = dst.data;
    for (var y = 0; y < h; y++) { var acc = 0, n = 0;
      for (var x = -r; x < w; x++) { var xi = x + r; if (xi < w) { acc += s[y * w + xi]; n++; } var xo = x - r - 1; if (xo >= 0) { acc -= s[y * w + xo]; n--; } if (x >= 0) d[y * w + x] = acc / n; } }
  }
  var cv = {
    Mat: Mat, Size: Size,
    matFromImageData: function (img) { var m = new Mat(img.height, img.width, C.CV_8UC4); m.data.set(img.data); return m; },
    matFromArray: function (r, c, t, a) { var m = new Mat(r, c, t); m.data.set(a); return m; },
    cvtColor: function (src, dst, code) {
      var s = src.data, n = src.rows * src.cols, i;
      if (code === C.COLOR_RGBA2GRAY) { same(src, dst, C.CV_8UC1); for (i = 0; i < n; i++) dst.data[i] = clamp(0.299 * s[i * 4] + 0.587 * s[i * 4 + 1] + 0.114 * s[i * 4 + 2]); }
      else { same(src, dst, C.CV_8UC4); for (i = 0; i < n; i++) { dst.data[i * 4] = dst.data[i * 4 + 1] = dst.data[i * 4 + 2] = s[i]; dst.data[i * 4 + 3] = 255; } }
    },
    bitwise_not: function (src, dst) { var s = src.data; same(src, dst); for (var i = 0; i < s.length; i++) dst.data[i] = 255 - s[i]; },
    GaussianBlur: function (src, dst, k) { if (k.width % 2 === 0) throw new Error('even kernel'); boxBlur(src, dst, k.width); },
    medianBlur: function (src, dst, k) { boxBlur(src, dst, k); },
    divide: function (a, b, dst, scale) { var x = a.data, y = b.data; same(a, dst); for (var i = 0; i < x.length; i++) dst.data[i] = y[i] ? clamp(x[i] * scale / y[i]) : 0; },
    Canny: function (src, dst, t1) {
      same(src, dst, C.CV_8UC1); var w = src.cols, s = src.data;
      for (var i = 0; i < s.length; i++) { var g = Math.abs(s[i] - (s[i + 1] || s[i])) + Math.abs(s[i] - (s[i + w] || s[i])); dst.data[i] = g * 8 > t1 ? 255 : 0; }
    },
    adaptiveThreshold: function (src, dst, max, m, t, block, Cc) { var tmp = new Mat(); boxBlur(src, tmp, block); same(src, dst); for (var i = 0; i < src.data.length; i++) dst.data[i] = src.data[i] > tmp.data[i] - Cc ? max : 0; tmp.delete(); },
    dilate: function (src, dst, kernel) { var s = src.data, w = src.cols, r = kernel.rows - 1; same(src, dst); for (var i = 0; i < s.length; i++) { var v = s[i]; for (var d = 1; d <= r; d++) { v = Math.max(v, s[i - d] || 0, s[i + d * w] || 0); } dst.data[i] = v; } },
    addWeighted: function (a, al, b, be, g, dst) { var x = a.data, y = b.data; same(a, dst); for (var i = 0; i < x.length; i++) dst.data[i] = clamp(x[i] * al + y[i] * be + g); },
    HEAP8: new Int8Array(1024),
    __liveObjects: function () { return live; },
  };
  for (var k in C) cv[k] = C[k];
  var M = root.Module || {};
  for (var key in cv) M[key] = cv[key];
  root.cv = M;
  setTimeout(function () { if (typeof M.onRuntimeInitialized === 'function') M.onRuntimeInitialized.call(M); }, 50);
})(self);
