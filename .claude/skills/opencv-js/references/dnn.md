# OpenCV.js dnn: faces and YOLO in the browser

Tested 2026-12-05 in Node and headless Chrome with `@techstark/opencv-js@5.0.0-release.1` (OpenCV 5.0.0):
YuNet found the face in `skimage.data.astronaut()` (score 0.93) and YOLO26n ONNX returned the person box.

## 1. Getting a model into OpenCV.js
OpenCV.js reads files from Emscripten's virtual file system, not from URLs:
```js
async function loadModelToFS(url, name) {
  const buf = new Uint8Array(await (await fetch(url)).arrayBuffer());
  try { cv.FS_unlink("/" + name); } catch (_) {}        // replace if reloaded
  cv.FS_createDataFile("/", name, buf, true, false, false);
  return name;
}
```
`fetch` needs http(s) (not `file://`) and CORS headers if the model is on another domain.
User-selected files: `new Uint8Array(await file.arrayBuffer())` from an `<input type="file">`.

## 2. Face detection — YuNet (`cv.FaceDetectorYN`)
Model: `face_detection_yunet_2026may.onnx` (dynamic input, recommended for OpenCV 5.x), from
`https://media.githubusercontent.com/media/opencv/opencv_zoo/main/models/face_detection_yunet/face_detection_yunet_2026may.onnx`
(Git LFS; ~230 KB). Copy it into your site's `models/` folder.
```js
await loadModelToFS("models/face_detection_yunet_2026may.onnx", "yunet.onnx");
const src = cv.imread(img);                               // RGBA
const bgr = new cv.Mat(); cv.cvtColor(src, bgr, cv.COLOR_RGBA2BGR);
const size = new cv.Size(src.cols, src.rows);
const det = new cv.FaceDetectorYN("yunet.onnx", "", size, 0.8 /*score*/, 0.3 /*nms*/, 5000 /*topK*/);
det.setInputSize(size);                                   // call again whenever the frame size changes
const faces = new cv.Mat();
det.detect(bgr, faces);
const d = faces.data32F;                                  // faces.rows × 15
for (let i = 0; i < faces.rows; i++) {
  const o = i * 15;
  const box = { x: d[o], y: d[o + 1], w: d[o + 2], h: d[o + 3] };
  const landmarks = [0, 1, 2, 3, 4].map(k => ({ x: d[o + 4 + 2 * k], y: d[o + 5 + 2 * k] })); // R-eye, L-eye, nose, R-mouth, L-mouth
  const score = d[o + 14];
}
src.delete(); bgr.delete(); faces.delete();               // keep `det` for the next frame; det.delete() when done
```
YuNet detects faces ~10–300 px; for large photos downscale first (e.g. to 640 px wide) and scale boxes back up.

## 3. YOLO26 object detection (ONNX from Ultralytics)
Export in Python: `YOLO("yolo26n.pt").export(format="onnx", nms=False)` → `yolo26n.onnx`, output **(1, 300, 6)**.
```js
await loadModelToFS("models/yolo26n.onnx", "yolo.onnx");
const net = cv.readNetFromONNX("yolo.onnx");              // create once, reuse
const COCO = ["person","bicycle","car","motorcycle","airplane","bus","train","truck","boat","traffic light", /* … 80 */];

function detect(src /* RGBA Mat */, confThr = 0.35) {
  const rgb = new cv.Mat(); cv.cvtColor(src, rgb, cv.COLOR_RGBA2RGB);
  const blob = cv.blobFromImage(rgb, 1 / 255, new cv.Size(640, 640), new cv.Scalar(0, 0, 0), false, false);
  net.setInput(blob);
  const out = net.forward();                              // out.matSize -> [1, 300, 6]
  const d = out.data32F, sx = src.cols / 640, sy = src.rows / 640, dets = [];
  for (let i = 0; i < 300; i++) {
    const o = i * 6, conf = d[o + 4];
    if (conf < confThr) continue;
    dets.push({ x1: d[o] * sx, y1: d[o + 1] * sy, x2: d[o + 2] * sx, y2: d[o + 3] * sy, conf, cls: d[o + 5] | 0 });
  }
  rgb.delete(); blob.delete(); out.delete();
  return dets;
}
```
- `blobFromImage(image, scalefactor, size, mean, swapRB, crop)` — we convert to RGB ourselves, so `swapRB=false`.
- This plain-resize version stretches non-square images; boxes are scaled back with `sx, sy`. For best accuracy use a
  letterbox (below) — Ultralytics trains with letterboxed inputs.
- Raw export (no `nms=False`) gives `(1, 84, 8400)`: you then need your own NMS because OpenCV.js has no `NMSBoxes`:
```js
function nms(boxes, iouThr = 0.45) {                     // boxes: [{x1,y1,x2,y2,conf,cls}]
  boxes.sort((a, b) => b.conf - a.conf);
  const keep = [];
  const iou = (a, b) => {
    const w = Math.max(0, Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1));
    const h = Math.max(0, Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1));
    const inter = w * h, u = (a.x2 - a.x1) * (a.y2 - a.y1) + (b.x2 - b.x1) * (b.y2 - b.y1) - inter;
    return u > 0 ? inter / u : 0;
  };
  for (const b of boxes) if (keep.every(k => k.cls !== b.cls || iou(k, b) < iouThr)) keep.push(b);
  return keep;
}
// raw parse: for anchor j, cx=d[j], cy=d[8400+j], w=d[2*8400+j], h=d[3*8400+j], class scores at d[(4+c)*8400+j]
```
Prefer `nms=False` export for YOLO26 — less code, faster.

### Letterbox (keep aspect ratio, pad to 640)
```js
function letterbox(src, size = 640) {
  const r = Math.min(size / src.cols, size / src.rows);
  const nw = Math.round(src.cols * r), nh = Math.round(src.rows * r);
  const resized = new cv.Mat(); cv.resize(src, resized, new cv.Size(nw, nh), 0, 0, cv.INTER_LINEAR);
  const padX = Math.floor((size - nw) / 2), padY = Math.floor((size - nh) / 2);
  const out = new cv.Mat();
  cv.copyMakeBorder(resized, out, padY, size - nh - padY, padX, size - nw - padX, cv.BORDER_CONSTANT, new cv.Scalar(114, 114, 114, 255));
  resized.delete();
  return { mat: out, r, padX, padY };   // map back: x = (xModel - padX) / r, y = (yModel - padY) / r
}
```

## 4. Performance
- Create `net` / detectors once. Reuse Mats across frames.
- YOLO26n on CPU-WASM is roughly a few FPS at 640; use `imgsz=320` exports for real-time webcam, or skip frames.
- Move inference to a **Web Worker** (`importScripts(".../opencv.js")` in the worker, then await `cv` the same way),
  transfer `ImageData` to it, send boxes back — keeps the UI smooth.
- For heavier models, ONNX Runtime Web (WebGPU/WebGL) or TensorFlow.js may be faster than OpenCV.js dnn;
  OpenCV.js remains the simplest single-file option.
