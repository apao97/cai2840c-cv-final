// A fake `cv` that records every allocation, so tests can prove each style deletes
// every Mat/Size/kernel (skill cv-mat-lifecycle) and passes valid arguments
// (skill opencv-js-api). It does not do real image processing.
export function createMockCv() {
  const alive = new Set();
  const calls = [];
  let created = 0;
  const C = {
    CV_8U: 0, CV_8UC1: 0, CV_8UC4: 24,
    COLOR_RGBA2GRAY: 11, COLOR_GRAY2RGBA: 9, COLOR_RGBA2RGB: 1,
    BORDER_DEFAULT: 4, ADAPTIVE_THRESH_MEAN_C: 0, ADAPTIVE_THRESH_GAUSSIAN_C: 1,
    THRESH_BINARY: 0, THRESH_BINARY_INV: 1,
  };
  const channelsOf = (type) => (type === C.CV_8UC4 ? 4 : 1);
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
      this.rows = rows; this.cols = cols; this._type = type;
      this.data = new Uint8Array(rows * cols * channelsOf(type)).fill(200);
    }
    convertTo(dst, rtype, alpha, beta) {
      this._assertAlive();
      calls.push({ fn: 'convertTo', alpha, beta });
      dst._shape(this.rows, this.cols, this._type);
    }
    delete() {
      if (this._deleted) throw new Error('double delete');
      this._deleted = true; alive.delete(this);
    }
    isDeleted() { return this._deleted; }
    static ones(rows, cols, type) {
      const m = new Mat(rows, cols, type); m.data.fill(1); calls.push({ fn: 'ones', rows, cols }); return m;
    }
  }
  class Size {
    constructor(w, h) { this.width = w; this.height = h; this._deleted = false; alive.add(this); created++; }
    delete() { if (this._deleted) throw new Error('double delete'); this._deleted = true; alive.delete(this); }
  }
  const sameAs = (src, dst, type) => { src._assertAlive(); dst._shape(src.rows, src.cols, type ?? src._type); };
  const req1 = (fn, m) => { if (m.channels() !== 1) throw new Error(`${fn} needs 1 channel, got ${m.channels()}`); };
  const cv = {
    ...C, Mat, Size,
    matFromImageData(img) {
      const m = new Mat(img.height, img.width, C.CV_8UC4); m.data.set(img.data); calls.push({ fn: 'matFromImageData' }); return m;
    },
    matFromArray(rows, cols, type, arr) {
      const m = new Mat(rows, cols, type); m.data.set(arr); calls.push({ fn: 'matFromArray', sum: arr.reduce((a, b) => a + b, 0) }); return m;
    },
    cvtColor(src, dst, code) {
      calls.push({ fn: 'cvtColor', code });
      if (code === C.COLOR_RGBA2GRAY) { if (src.channels() !== 4) throw new Error('RGBA2GRAY needs 4ch'); sameAs(src, dst, C.CV_8UC1); }
      else if (code === C.COLOR_GRAY2RGBA) { req1('GRAY2RGBA', src); sameAs(src, dst, C.CV_8UC4); }
      else throw new Error('unexpected code ' + code);
    },
    bitwise_not(src, dst) { calls.push({ fn: 'bitwise_not' }); sameAs(src, dst); },
    GaussianBlur(src, dst, ksize, sx, sy, border) {
      if (!(ksize instanceof Size) || ksize._deleted) throw new Error('GaussianBlur needs a live cv.Size');
      if (ksize.width % 2 !== 1 || ksize.height % 2 !== 1) throw new Error('GaussianBlur kernel must be odd');
      calls.push({ fn: 'GaussianBlur', k: ksize.width }); sameAs(src, dst);
    },
    medianBlur(src, dst, k) {
      if (k % 2 !== 1 || k <= 1) throw new Error('medianBlur ksize must be odd > 1');
      calls.push({ fn: 'medianBlur', k }); sameAs(src, dst);
    },
    divide(a, b, dst, scale, dtype) {
      if (!(b instanceof Mat)) throw new Error('divide needs two Mats in OpenCV.js');
      calls.push({ fn: 'divide', scale }); sameAs(a, dst);
    },
    Canny(src, dst, t1, t2) {
      req1('Canny', src);
      if (!(t1 > 0 && t2 >= t1)) throw new Error('bad Canny thresholds');
      calls.push({ fn: 'Canny', t1, t2 }); sameAs(src, dst, C.CV_8UC1);
    },
    adaptiveThreshold(src, dst, max, method, type, blockSize, Cc) {
      req1('adaptiveThreshold', src);
      if (blockSize % 2 !== 1 || blockSize < 3) throw new Error('blockSize must be odd >= 3');
      calls.push({ fn: 'adaptiveThreshold', blockSize, C: Cc }); sameAs(src, dst);
    },
    dilate(src, dst, kernel) {
      if (!(kernel instanceof Mat) || kernel._deleted) throw new Error('dilate needs a live kernel Mat');
      calls.push({ fn: 'dilate', k: kernel.rows }); sameAs(src, dst);
    },
    addWeighted(a, alpha, b, beta, gamma, dst) {
      if (a.rows !== b.rows || a.cols !== b.cols || a._type !== b._type) throw new Error('addWeighted size/type mismatch');
      calls.push({ fn: 'addWeighted', alpha, beta, gamma }); sameAs(a, dst);
    },
  };
  return { cv, alive, calls, created: () => created };
}
