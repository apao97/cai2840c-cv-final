/* src/fx/objects.js — object finding for the "Things" effects (owner: opencv-js-expert, Wave O)
 *
 * NanoDet-Plus (opencv_zoo object_detection_nanodet_2022nov.onnx, Apache-2.0, 80 COCO classes)
 * through cv.dnn in the worker, on the device. Pipeline, as in the opencv_zoo reference:
 *   RGBA frame -> BGR -> resize 416 x 416 -> (pixel - mean) / std -> blob
 *   -> 6 outputs: class scores (N x 80) and box distributions (N x 32 = 4 sides x 8 bins)
 *      for strides 8, 16, 32 (52², 26², 13² cells)
 *   -> per cell: softmax over 8 bins -> expected distance x stride from the cell centre
 *      ((x + 0.5) * stride - 0.5) -> box; best class and its score
 *   -> keep score >= 0.35 -> non-maximum suppression per class (IoU 0.6) -> top 12.
 * Boxes come back normalized to the frame (0..1). Nothing is kept between calls.
 *
 *   FX.objects.detect(cv, imageData) -> [{cls, label, score, x, y, w, h}] | null (model not loaded)
 *   FX.objects.decode(outputs, opts) / nms(dets, iou)  (pure, for tests)
 */
(function (root) {
  'use strict';
  var SIZE = 416, STRIDES = [8, 16, 32], REG = 8;
  var MEAN = [103.53, 116.28, 123.675], STD = [57.375, 57.12, 58.395];   // BGR order
  var LABELS = ['person', 'bicycle', 'car', 'motorcycle', 'airplane', 'bus', 'train', 'truck', 'boat', 'traffic light',
    'fire hydrant', 'stop sign', 'parking meter', 'bench', 'bird', 'cat', 'dog', 'horse', 'sheep', 'cow', 'elephant',
    'bear', 'zebra', 'giraffe', 'backpack', 'umbrella', 'handbag', 'tie', 'suitcase', 'frisbee', 'skis', 'snowboard',
    'sports ball', 'kite', 'baseball bat', 'baseball glove', 'skateboard', 'surfboard', 'tennis racket', 'bottle',
    'wine glass', 'cup', 'fork', 'knife', 'spoon', 'bowl', 'banana', 'apple', 'sandwich', 'orange', 'broccoli',
    'carrot', 'hot dog', 'pizza', 'donut', 'cake', 'chair', 'couch', 'potted plant', 'bed', 'dining table', 'toilet',
    'tv', 'laptop', 'mouse', 'remote', 'keyboard', 'cell phone', 'microwave', 'oven', 'toaster', 'sink',
    'refrigerator', 'book', 'clock', 'vase', 'scissors', 'teddy bear', 'hair drier', 'toothbrush'];

  var net = null, netPath = null;

  function modelPath() {
    var m = root.FX && root.FX.models;
    return m && typeof m.path === 'function' ? m.path('nanodet') : null;
  }
  function getNet(cv) {
    var p = modelPath();
    if (!p) return null;
    if (!net || netPath !== p) {
      if (net) { try { net['delete'](); } catch (_) { /* ignore */ } }
      net = cv.readNetFromONNX(p);
      netPath = p;
    }
    return net;
  }

  function iou(a, b) {
    var x1 = Math.max(a.x, b.x), y1 = Math.max(a.y, b.y);
    var x2 = Math.min(a.x + a.w, b.x + b.w), y2 = Math.min(a.y + a.h, b.y + b.h);
    var inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
    var u = a.w * a.h + b.w * b.h - inter;
    return u > 0 ? inter / u : 0;
  }
  /** Greedy non-maximum suppression within each class. */
  function nms(dets, thr) {
    var out = [];
    dets.slice().sort(function (a, b) { return b.score - a.score; }).forEach(function (d) {
      for (var i = 0; i < out.length; i++) if (out[i].cls === d.cls && iou(out[i], d) > thr) return;
      out.push(d);
    });
    return out;
  }

  /**
   * outputs = [{rows, cols, data: Float32Array}] for the 3 class maps (cols 80) and 3 box maps (cols 32),
   * any order. Returns detections in 416-px input space, before NMS.
   */
  function decode(outputs, opts) {
    var thr = (opts && opts.threshold) || 0.35;
    var cls = outputs.filter(function (o) { return o.cols === 80; }).sort(function (a, b) { return b.rows - a.rows; });
    var reg = outputs.filter(function (o) { return o.cols === 4 * REG; }).sort(function (a, b) { return b.rows - a.rows; });
    var dets = [];
    for (var s = 0; s < STRIDES.length && s < cls.length && s < reg.length; s++) {
      var stride = STRIDES[s], n = Math.round(Math.sqrt(cls[s].rows)), C = cls[s].data, R = reg[s].data;
      for (var i = 0; i < cls[s].rows; i++) {
        var best = 0, bi = 0;
        for (var k = 0; k < 80; k++) { var v = C[i * 80 + k]; if (v > best) { best = v; bi = k; } }
        if (best < thr) continue;
        var cx = (i % n) * stride + 0.5 * (stride - 1), cy = Math.floor(i / n) * stride + 0.5 * (stride - 1);
        var d = [0, 0, 0, 0];
        for (var side = 0; side < 4; side++) {
          var base = i * 32 + side * REG, mx = -Infinity, sum = 0, acc = 0, j;
          for (j = 0; j < REG; j++) mx = Math.max(mx, R[base + j]);
          for (j = 0; j < REG; j++) { var e = Math.exp(R[base + j] - mx); sum += e; acc += e * j; }
          d[side] = (acc / sum) * stride;
        }
        var x1 = Math.max(0, cx - d[0]), y1 = Math.max(0, cy - d[1]);
        var x2 = Math.min(SIZE, cx + d[2]), y2 = Math.min(SIZE, cy + d[3]);
        if (x2 - x1 < 2 || y2 - y1 < 2) continue;
        dets.push({ cls: bi, label: LABELS[bi], score: best, x: x1, y: y1, w: x2 - x1, h: y2 - y1 });
      }
    }
    return dets;
  }

  function detect(cv, imageData) {
    var n = getNet(cv);
    if (!n) return null;
    var owned = [];
    function t(m) { owned.push(m); return m; }
    try {
      var src = t(cv.matFromImageData(imageData));
      var bgr = t(new cv.Mat());
      cv.cvtColor(src, bgr, cv.COLOR_RGBA2BGR);
      var small = t(new cv.Mat());
      cv.resize(bgr, small, new cv.Size(SIZE, SIZE), 0, 0, cv.INTER_AREA);
      var f = t(new cv.Mat());
      small.convertTo(f, cv.CV_32FC3);
      var mean = t(new cv.Mat(SIZE, SIZE, cv.CV_32FC3, new cv.Scalar(MEAN[0], MEAN[1], MEAN[2], 0)));
      var std = t(new cv.Mat(SIZE, SIZE, cv.CV_32FC3, new cv.Scalar(STD[0], STD[1], STD[2], 0)));
      cv.subtract(f, mean, f);
      cv.divide(f, std, f);
      var blob = t(cv.blobFromImage(f, 1, new cv.Size(SIZE, SIZE), new cv.Scalar(0, 0, 0, 0), false, false));
      n.setInput(blob);
      // Output names as a plain array: forward2 takes a JS array of strings (a StringVector fails in 4.12)
      var raw = n.getUnconnectedOutLayersNames(), names = [];
      if (Array.isArray(raw)) names = raw.slice();
      else { for (var q = 0; q < raw.size(); q++) names.push(raw.get(q)); if (typeof raw['delete'] === 'function') raw['delete'](); }
      var outs = t(new cv.MatVector());
      n.forward2(outs, names);
      var list = [];
      for (var i = 0; i < outs.size(); i++) {
        var m = t(outs.get(i));
        var sz = m.matSize;                                  // [1, rows, cols]
        list.push({ rows: sz[sz.length - 2], cols: sz[sz.length - 1], data: new Float32Array(m.data32F) });
      }
      var dets = nms(decode(list, { threshold: 0.35 }), 0.6).slice(0, 12);
      return dets.map(function (d) {
        return { cls: d.cls, label: d.label, score: Math.round(d.score * 100) / 100,
          x: d.x / SIZE, y: d.y / SIZE, w: d.w / SIZE, h: d.h / SIZE };
      });
    } finally {
      for (var k = owned.length - 1; k >= 0; k--) { try { owned[k]['delete'](); } catch (_) { /* ignore */ } }
    }
  }

  root.FX = root.FX || {};
  root.FX.objects = { detect: detect, decode: decode, nms: nms, iou: iou, LABELS: LABELS, SIZE: SIZE };
})(typeof self !== 'undefined' ? self : globalThis);
