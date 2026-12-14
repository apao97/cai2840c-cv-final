---
name: opencv-js
description: Build browser computer-vision apps with OpenCV.js (OpenCV compiled to WebAssembly, 5.x) - load it correctly, process images, canvas and webcam frames, find contours, run ONNX models (YuNet faces, YOLO26) with cv.dnn, manage Mat memory, and deploy as a static site. Use for any web page or front-end that needs OpenCV.
---

> **In LensLab Studio:** the app pins **OpenCV.js 4.13.0** in one classic worker (skills `opencv-js-loading`, `opencv-js-api`). Use this skill for general OpenCV.js and `cv.dnn` know-how (YuNet, PP-HumanSeg, NanoDet), not to change the pinned version or the jsDelivr loading shown below (the app serves everything from its own origin).

# OpenCV.js — verified against docs.opencv.org (5.x) and a real headless-browser test

Verified 2026-12-05. Official builds: `https://docs.opencv.org/{VERSION}/opencv.js` (latest stable **5.1.0**; `5.x` = latest
dev build). npm mirror: **`@techstark/opencv-js@5.0.0-release.1`** (OpenCV 5.0.0, includes TypeScript types).
Sources: `references/sources.md`. The starter in `scripts/starter.html` was tested in headless Chrome on 2026-12-05:
image load, contours, Canny, YuNet face detection and webcam all pass.

## OpenCV.js runs in the page, not in Claude's shell
Write the HTML/JS, then: in **Claude** publish it as an artifact or HTML file (previews allow scripts from
`cdn.jsdelivr.net`, so use the jsDelivr URL below); in **Claude Code** serve it locally (`python3 -m http.server 8000`)
and open `http://localhost:8000` — `file://` breaks model fetches, and the webcam needs `https://` or `localhost`.
To test logic headlessly, Node can run the npm build (`node test.mjs`, see `references/api.md`).

## Load it (the #1 source of bugs)
```html
<script async src="https://cdn.jsdelivr.net/npm/@techstark/opencv-js@5.0.0-release.1/dist/opencv.js"></script>
<!-- or the official file: https://docs.opencv.org/5.1.0/opencv.js  (pin a version; never hotlink 5.x in production) -->
```
The global `cv` may be a **Promise** (newer builds) or a module that fires `onRuntimeInitialized`. Always wait:
```js
async function getCv() {
  while (typeof cv === "undefined") await new Promise(r => setTimeout(r, 50));
  if (cv instanceof Promise) cv = await cv;
  else if (!cv.Mat) await new Promise(r => (cv.onRuntimeInitialized = r));
  return cv;
}
```
Bundlers (Vite/webpack/React): `npm i @techstark/opencv-js`, `import cvModule from "@techstark/opencv-js"`, await it the
same way; webpack needs `resolve.fallback: { fs: false, path: false, crypto: false }`. The file is ~10–13 MB with the
WASM embedded — show a loading state, and load it once (not per component render).

## Memory: every Mat you create, you `.delete()`
OpenCV.js objects live in the WebAssembly heap; the garbage collector **never frees them**. Leaks crash long-running
pages (webcam loops) within minutes.
- Delete: `Mat`, `MatVector`, Mats returned by `MatVector.get(i)`, `cv.imread` results, `net`, `blob`, detectors, `VideoCapture` frames.
- Pattern: create in `try`, delete in `finally`. In loops, allocate once outside the loop and reuse.
- Small value types (`cv.Size`, `cv.Point`, `cv.Scalar`, `cv.Rect`) are plain JS objects — no delete needed.

## Core recipes
```js
const src = cv.imread(imgOrCanvasElementOrId);   // always RGBA, CV_8UC4
const gray = new cv.Mat(), edges = new cv.Mat();
try {
  cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY);     // RGBA, not BGR, in the browser
  cv.GaussianBlur(gray, gray, new cv.Size(5, 5), 0);
  cv.Canny(gray, edges, 50, 150);
  cv.imshow("canvasOutput", edges);               // canvas id or element; accepts 1, 3 or 4 channels
} finally { src.delete(); gray.delete(); edges.delete(); }
```
Contours (note the output-parameter style — results are written into Mats you pass in):
```js
const contours = new cv.MatVector(), hierarchy = new cv.Mat();
cv.findContours(binary, contours, hierarchy, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE);
for (let i = 0; i < contours.size(); i++) {
  const c = contours.get(i);
  const r = cv.boundingRect(c);                    // {x, y, width, height}
  cv.rectangle(dst, new cv.Point(r.x, r.y), new cv.Point(r.x + r.width, r.y + r.height), new cv.Scalar(0, 255, 0, 255), 2);
  c.delete();
}
contours.delete(); hierarchy.delete();
```
Colors in `cv.Scalar` are in the Mat's channel order — **RGBA** for images from `cv.imread`.

Webcam (needs `<video>` with `width`/`height` attributes set to the stream size):
```js
const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480 } });
video.srcObject = stream; await video.play();
video.width = video.videoWidth; video.height = video.videoHeight;
const cap = new cv.VideoCapture(video);
const frame = new cv.Mat(video.height, video.width, cv.CV_8UC4), out = new cv.Mat();
function loop() { cap.read(frame); /* process frame → out */ cv.imshow("canvasOutput", out); requestAnimationFrame(loop); }
```

## Deep learning in the browser with cv.dnn (ONNX)
Models must be written into Emscripten's in-memory file system first:
```js
const bytes = new Uint8Array(await (await fetch("models/face_detection_yunet_2026may.onnx")).arrayBuffer());
cv.FS_createDataFile("/", "yunet.onnx", bytes, true, false, false);
const det = new cv.FaceDetectorYN("yunet.onnx", "", new cv.Size(w, h), 0.8, 0.3, 5000);
const faces = new cv.Mat(); det.detect(bgrMat, faces);   // rows = faces; 15 floats each: x,y,w,h, 5 landmarks, score
```
YOLO26 from Ultralytics: export `yolo export model=yolo26n.pt format=onnx nms=False` → output `(1, 300, 6)` =
`x1, y1, x2, y2, conf, cls` in 640×640 input space — **no NMS needed** (OpenCV.js has no `NMSBoxes`). Tested:
`cv.readNetFromONNX` + `cv.blobFromImage(rgb, 1/255, new cv.Size(640, 640), new cv.Scalar(0,0,0), false, false)` +
`net.forward()` works in the 5.0 build. Full code: `references/dnn.md`.

## What the 5.x build includes / lacks (checked against the npm 5.0 build)
Included: core, imgproc, features (ORB, BFMatcher, findHomography), video (optical flow, MOG2, CamShift), objdetect
(QRCodeDetector, **FaceDetectorYN**), dnn (readNet, readNetFromONNX, blobFromImage), photo (inpaint), calib, geometry,
`cv.FontFace`. **Not included:** `CascadeClassifier` / Haar and `HOGDescriptor` (moved to contrib in OpenCV 5 — old
tutorials that use them fail), `NMSBoxes`, `SIFT`, `AKAZE`, `goodFeaturesToTrack`, `fastNlMeansDenoising`, `imencode`/`imdecode`,
highgui/imgcodecs/videoio (the browser does image decoding and video). Check anything else at runtime: `typeof cv.X`.
If you need Haar cascades, either use YuNet (better) or a 4.x build (`https://docs.opencv.org/4.13.0/opencv.js`).

## Deploying (Netlify, GitHub Pages, any static host)
- Static files only: `index.html`, `opencv.js` (or CDN), `models/*.onnx`. No server code needed.
- Serve over HTTPS (camera permission). Large models: keep ONNX files small (YOLO26n ≈ 9.5 MB) and cache them
  (IndexedDB) after the first fetch — see `references/api.md`.
- Errors thrown from WASM are numbers: print with `cv.exceptionFromPtr(err).msg`.

## Files in this skill
- `scripts/starter.html` — tested single-page app: image upload, 5 operations, YuNet faces via user-loaded ONNX, webcam loop, correct memory handling.
- `references/api.md` — Mat API (construct, types, pixel access, ROI, MatVector), function catalog by task, canvas/ImageData bridges, Node testing, IndexedDB model cache, performance.
- `references/dnn.md` — YuNet faces, YOLO26 ONNX (end-to-end and raw outputs with a JS NMS), letterboxing, coordinate scaling, workers.
- `references/sources.md` — official pages used.
