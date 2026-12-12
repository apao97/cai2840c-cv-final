// A fake `cv` that records every allocation, so tests can prove each style deletes
// every Mat/Size/kernel (skill cv-mat-lifecycle) and passes valid arguments
// (skill opencv-js-api). It is NOT OpenCV: the pixel maths is simple (box blur for
// GaussianBlur, nearest/box resize, gradient "Canny", rectangles for putText) so that
// slider-direction and determinism checks have real pixels to measure.
//
// Wave F additions (docs/handoffs/F-opencv-js-expert.md "cv.* used per style"):
//   resize (dst exactly dsize, src type kept), copyMakeBorder (BORDER_CONSTANT + 4-value scalar),
//   Mat.zeros, putText (optional: createMockCv({ putText: false }) removes it),
//   INTER_NEAREST/LINEAR/AREA, BORDER_CONSTANT, FONT_HERSHEY_SIMPLEX, LINE_AA,
//   GaussianBlur with non-square Size(k,1).
// Constant values match OpenCV's C++ enums (imgproc.hpp / core.hpp).
export function createMockCv({ putText = true } = {}) {
  const alive = new Set();
  const calls = [];
  let created = 0;
  const C = {
    CV_8U: 0, CV_8UC1: 0, CV_8UC4: 24,
    COLOR_RGBA2GRAY: 11, COLOR_GRAY2RGBA: 9, COLOR_RGBA2RGB: 1,
    BORDER_CONSTANT: 0, BORDER_DEFAULT: 4, ADAPTIVE_THRESH_MEAN_C: 0, ADAPTIVE_THRESH_GAUSSIAN_C: 1,
    THRESH_BINARY: 0, THRESH_BINARY_INV: 1,
    INTER_NEAREST: 0, INTER_LINEAR: 1, INTER_AREA: 3,
    FONT_HERSHEY_SIMPLEX: 0, LINE_AA: 16,
  };
  const channelsOf = (type) => (type === C.CV_8UC4 ? 4 : 1);
  const clamp = (v) => (v < 0 ? 0 : v > 255 ? 255 : Math.round(v));
  class Mat {
    constructor(rows = 0, cols = 0, type = C.CV_8UC1) {
      this.rows = rows; this.cols = cols; this._type = type; this._deleted = false;
      this.data = new Uint8Array(rows * cols * channelsOf(type));
      alive.add(this); created++;
    }
    type() { return this._type; }
    channels() { return channelsOf(this._type); }
    _assertAlive() { if (this._deleted) throw new Error('use after delete'); }
    _shape(rows, cols, type) {
      this._assertAlive();
      this.rows = rows; this.cols = cols; this._type = type;
      this.data = new Uint8Array(rows * cols * channelsOf(type));
    }
    convertTo(dst, rtype, alpha = 1, beta = 0) {
      this._assertAlive();
      calls.push({ fn: 'convertTo', alpha, beta });
      const s = this.data;
      dst._shape(this.rows, this.cols, this._type);
      for (let i = 0; i < s.length; i++) dst.data[i] = clamp(s[i] * alpha + beta);
    }
    delete() {
      if (this._deleted) throw new Error('double delete');
      this._deleted = true; alive.delete(this);
    }
    isDeleted() { return this._deleted; }
    static ones(rows, cols, type) {
      const m = new Mat(rows, cols, type); m.data.fill(1); calls.push({ fn: 'ones', rows, cols }); return m;
    }
    static zeros(rows, cols, type) {
      if (!(rows > 0 && cols > 0)) throw new Error('Mat.zeros needs positive size');
      const m = new Mat(rows, cols, type); calls.push({ fn: 'zeros', rows, cols, type }); return m;
    }
  }
  class Size {
    constructor(w, h) { this.width = w; this.height = h; this._deleted = false; alive.add(this); created++; }
    delete() { if (this._deleted) throw new Error('double delete'); this._deleted = true; alive.delete(this); }
  }
  const liveSize = (fn, s) => { if (!(s instanceof Size) || s._deleted) throw new Error(`${fn} needs a live cv.Size`); };
  const sameAs = (src, dst, type) => { src._assertAlive(); dst._shape(src.rows, src.cols, type ?? src._type); };
  const req1 = (fn, m) => { if (m.channels() !== 1) throw new Error(`${fn} needs 1 channel, got ${m.channels()}`); };
  const isInt = (n) => Number.isInteger(n);

  // Separable box blur, per channel, clamped edges (stands in for GaussianBlur / medianBlur).
  function boxBlur(src, dst, kw, kh) {
    const w = src.cols, h = src.rows, cn = src.channels(), s = src.data;
    const tmp = new Float32Array(s.length);
    const rx = (kw - 1) >> 1, ry = (kh - 1) >> 1;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < cn; c++) {
      let acc = 0;
      for (let d = -rx; d <= rx; d++) acc += s[(y * w + Math.min(w - 1, Math.max(0, x + d))) * cn + c];
      tmp[(y * w + x) * cn + c] = acc / (2 * rx + 1);
    }
    sameAs(src, dst);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < cn; c++) {
      let acc = 0;
      for (let d = -ry; d <= ry; d++) acc += tmp[(Math.min(h - 1, Math.max(0, y + d)) * w + x) * cn + c];
      dst.data[(y * w + x) * cn + c] = clamp(acc / (2 * ry + 1));
    }
  }

  const cv = {
    ...C, Mat, Size,
    matFromImageData(img) {
      const m = new Mat(img.height, img.width, C.CV_8UC4); m.data.set(img.data); calls.push({ fn: 'matFromImageData' }); return m;
    },
    matFromArray(rows, cols, type, arr) {
      if (arr.length !== rows * cols * channelsOf(type)) throw new Error(`matFromArray length ${arr.length} != ${rows}x${cols}x${channelsOf(type)}`);
      const m = new Mat(rows, cols, type); m.data.set(arr);
      let sum = 0; for (let i = 0; i < arr.length; i++) sum += arr[i];
      calls.push({ fn: 'matFromArray', sum }); return m;
    },
    cvtColor(src, dst, code) {
      calls.push({ fn: 'cvtColor', code });
      const s = src.data, n = src.rows * src.cols;
      if (code === C.COLOR_RGBA2GRAY) {
        if (src.channels() !== 4) throw new Error('RGBA2GRAY needs 4ch');
        sameAs(src, dst, C.CV_8UC1);
        for (let i = 0; i < n; i++) dst.data[i] = clamp(0.299 * s[i * 4] + 0.587 * s[i * 4 + 1] + 0.114 * s[i * 4 + 2]);
      } else if (code === C.COLOR_GRAY2RGBA) {
        req1('GRAY2RGBA', src);
        sameAs(src, dst, C.CV_8UC4);
        for (let i = 0; i < n; i++) { dst.data[i * 4] = dst.data[i * 4 + 1] = dst.data[i * 4 + 2] = s[i]; dst.data[i * 4 + 3] = 255; }
      } else throw new Error('unexpected code ' + code);
    },
    bitwise_not(src, dst) {
      calls.push({ fn: 'bitwise_not' });
      const s = src.data; sameAs(src, dst); for (let i = 0; i < s.length; i++) dst.data[i] = 255 - s[i];
    },
    GaussianBlur(src, dst, ksize, sx, sy, border) {
      liveSize('GaussianBlur', ksize);
      if (ksize.width % 2 !== 1 || ksize.height % 2 !== 1) throw new Error('GaussianBlur kernel must be odd');
      calls.push({ fn: 'GaussianBlur', k: ksize.width, kh: ksize.height });
      boxBlur(src, dst, ksize.width, ksize.height);
    },
    medianBlur(src, dst, k) {
      if (k % 2 !== 1 || k <= 1) throw new Error('medianBlur ksize must be odd > 1');
      calls.push({ fn: 'medianBlur', k }); boxBlur(src, dst, k, k);
    },
    divide(a, b, dst, scale = 1, dtype) {
      if (!(b instanceof Mat)) throw new Error('divide needs two Mats in OpenCV.js');
      calls.push({ fn: 'divide', scale });
      const x = a.data, y = b.data; sameAs(a, dst);
      for (let i = 0; i < x.length; i++) dst.data[i] = y[i] ? clamp((x[i] * scale) / y[i]) : 0;
    },
    Canny(src, dst, t1, t2) {
      req1('Canny', src);
      if (!(t1 > 0 && t2 >= t1)) throw new Error('bad Canny thresholds');
      calls.push({ fn: 'Canny', t1, t2 });
      const w = src.cols, s = src.data; sameAs(src, dst, C.CV_8UC1);
      for (let i = 0; i < s.length; i++) {
        const g = Math.abs(s[i] - (s[i + 1] ?? s[i])) + Math.abs(s[i] - (s[i + w] ?? s[i]));
        dst.data[i] = g * 4 > t1 ? 255 : 0;
      }
    },
    adaptiveThreshold(src, dst, max, method, type, blockSize, Cc) {
      req1('adaptiveThreshold', src);
      if (blockSize % 2 !== 1 || blockSize < 3) throw new Error('blockSize must be odd >= 3');
      calls.push({ fn: 'adaptiveThreshold', blockSize, C: Cc });
      sameAs(src, dst); dst.data.fill(255);
    },
    dilate(src, dst, kernel) {
      if (!(kernel instanceof Mat) || kernel._deleted) throw new Error('dilate needs a live kernel Mat');
      calls.push({ fn: 'dilate', k: kernel.rows });
      const s = src.data, w = src.cols, r = kernel.rows - 1; sameAs(src, dst);
      for (let i = 0; i < s.length; i++) { let v = s[i]; for (let d = 1; d <= r; d++) v = Math.max(v, s[i - d] || 0, s[i + d * w] || 0); dst.data[i] = v; }
    },
    addWeighted(a, alpha, b, beta, gamma, dst) {
      if (a.rows !== b.rows || a.cols !== b.cols || a._type !== b._type) throw new Error('addWeighted size/type mismatch');
      calls.push({ fn: 'addWeighted', alpha, beta, gamma });
      const x = a.data, y = b.data; sameAs(a, dst);
      for (let i = 0; i < x.length; i++) dst.data[i] = clamp(x[i] * alpha + y[i] * beta + gamma);
    },
    // cv.resize(src, dst, dsize, fx, fy, interpolation): dst is exactly dsize, same type as src.
    resize(src, dst, dsize, fx = 0, fy = 0, interp = C.INTER_LINEAR) {
      src._assertAlive();
      liveSize('resize', dsize);
      if (!(isInt(dsize.width) && isInt(dsize.height) && dsize.width > 0 && dsize.height > 0)) throw new Error(`resize dsize must be positive ints, got ${dsize.width}x${dsize.height}`);
      if (![C.INTER_NEAREST, C.INTER_LINEAR, C.INTER_AREA].includes(interp)) throw new Error('unexpected interpolation ' + interp);
      calls.push({ fn: 'resize', w: dsize.width, h: dsize.height, interp });
      const sw = src.cols, sh = src.rows, cn = src.channels(), s = src.data;
      const W = dsize.width, H = dsize.height;
      const out = new Uint8Array(W * H * cn);
      const shrink = interp === C.INTER_AREA && (W < sw || H < sh);
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) for (let c = 0; c < cn; c++) {
        let v;
        if (shrink) {
          const x0 = Math.floor((x * sw) / W), x1 = Math.max(x0 + 1, Math.floor(((x + 1) * sw) / W));
          const y0 = Math.floor((y * sh) / H), y1 = Math.max(y0 + 1, Math.floor(((y + 1) * sh) / H));
          let acc = 0, n = 0;
          for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) { acc += s[(yy * sw + xx) * cn + c]; n++; }
          v = acc / n;
        } else {
          v = s[(Math.min(sh - 1, Math.floor((y * sh) / H)) * sw + Math.min(sw - 1, Math.floor((x * sw) / W))) * cn + c];
        }
        out[(y * W + x) * cn + c] = clamp(v);
      }
      dst._shape(H, W, src._type);
      dst.data.set(out);
    },
    // cv.copyMakeBorder(src, dst, top, bottom, left, right, borderType, value)
    copyMakeBorder(src, dst, top, bottom, left, right, borderType, value) {
      src._assertAlive();
      for (const n of [top, bottom, left, right]) if (!(isInt(n) && n >= 0)) throw new Error('copyMakeBorder margins must be ints >= 0');
      if (borderType !== C.BORDER_CONSTANT) throw new Error('expected BORDER_CONSTANT');
      if (!Array.isArray(value) || value.length !== 4) throw new Error('copyMakeBorder value must be a 4-element scalar');
      calls.push({ fn: 'copyMakeBorder', top, bottom, left, right });
      const cn = src.channels(), w = src.cols, h = src.rows, W = w + left + right, H = h + top + bottom;
      const out = new Uint8Array(W * H * cn);
      for (let i = 0; i < W * H; i++) for (let c = 0; c < cn; c++) out[i * cn + c] = value[c];
      for (let y = 0; y < h; y++) out.set(src.data.subarray(y * w * cn, (y + 1) * w * cn), ((y + top) * W + left) * cn);
      dst._shape(H, W, src._type);
      dst.data.set(out);
    },
  };
  if (putText) {
    // cv.putText(img, text, org, fontFace, fontScale, color, thickness, lineType, bottomLeftOrigin)
    // Draws one filled box per non-space character (enough to prove pixels change).
    cv.putText = (img, text, org, font, scale, color, thickness = 1, lineType = 8, blo = false) => {
      img._assertAlive();
      if (typeof text !== 'string') throw new Error('putText text must be a string');
      if (!(org && isInt(org.x) && isInt(org.y))) throw new Error('putText org must be {x,y} ints');
      if (!Array.isArray(color) || color.length !== 4) throw new Error('putText color must be a 4-element scalar');
      if (!(scale > 0) || !(thickness >= 1)) throw new Error('putText scale/thickness');
      calls.push({ fn: 'putText', text, scale, thickness });
      const cn = img.channels(), w = img.cols, h = img.rows;
      const chW = Math.max(1, Math.round(20 * scale)), chH = Math.max(1, Math.round(22 * scale));
      let x = org.x;
      for (const ch of text) {
        if (ch !== ' ') {
          for (let y = Math.max(0, org.y - chH - thickness); y < Math.min(h, org.y + thickness); y++) {
            for (let xx = Math.max(0, x - thickness); xx < Math.min(w, x + chW - 2 + thickness); xx++) {
              for (let c = 0; c < cn; c++) img.data[(y * w + xx) * cn + c] = color[c];
            }
          }
        }
        x += chW;
      }
    };
  }
  return { cv, alive, calls, created: () => created };
}
