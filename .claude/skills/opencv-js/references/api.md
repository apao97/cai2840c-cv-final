# OpenCV.js API reference (5.x)

From the official OpenCV.js tutorials (docs.opencv.org 4.13/5.0 js_tutorials) and runtime checks of the 5.0 build.

## Mat basics
```js
new cv.Mat();                                   // empty
new cv.Mat(rows, cols, cv.CV_8UC4);             // types: CV_8UC1/3/4, CV_32FC1, CV_32SC1, CV_64FC1 ...
new cv.Mat(rows, cols, cv.CV_8UC3, new cv.Scalar(255, 0, 0));
cv.Mat.zeros(rows, cols, type); cv.Mat.ones(...); cv.Mat.eye(...);
cv.matFromArray(2, 2, cv.CV_8UC1, [1, 2, 3, 4]);
cv.matFromImageData(ctx.getImageData(0, 0, w, h));   // RGBA
const dst = src.clone(); src.copyTo(dst, mask); src.convertTo(dst, cv.CV_32F, 1 / 255, 0);
m.rows, m.cols, m.size() /* {width,height} */, m.type(), m.depth(), m.channels(), m.isContinuous(), m.matSize /* N-D dims */
```
Pixel data views (no copy): `m.data` (Uint8Array), `m.data8S`, `m.data16U`, `m.data16S`, `m.data32S`, `m.data32F`, `m.data64F`.
Index for continuous Mats: `(row * cols + col) * channels + ch`.
Single value: `m.ucharAt(row, col * ch + c)`, `m.floatAt(...)`, `m.intAt(...)`. Row/pixel pointer: `m.ucharPtr(row, col)` → typed array of that pixel's channels.
ROI (shares memory): `const roi = src.roi(new cv.Rect(x, y, w, h));` (delete it too).
Channels: `const planes = new cv.MatVector(); cv.split(src, planes); const r = planes.get(0); cv.merge(planes, dst);`
Padding: `cv.copyMakeBorder(src, dst, top, bottom, left, right, cv.BORDER_CONSTANT, new cv.Scalar(0, 0, 0, 255))`.
`MatVector`: `push_back(mat)`, `get(i)`, `size()`, `delete()`.

## Canvas / image bridges
- `cv.imread(imgElement | canvasElement | "id")` → RGBA Mat (draws to a hidden canvas internally).
- `cv.imshow(canvasOrId, mat)` → draws a 1/3/4-channel 8-bit Mat (resizes the canvas).
- From `<video>`: `new cv.VideoCapture(video).read(rgbaMat)` (video `width`/`height` attributes must be set), or
  `ctx.drawImage(video, 0, 0, w, h); mat.data.set(ctx.getImageData(0, 0, w, h).data);`.
- Mat → ImageData: `new ImageData(new Uint8ClampedArray(rgba.data), rgba.cols, rgba.rows)`.
- Mat → PNG download: `cv.imshow(canvas, mat); canvas.toBlob(b => saveAs(b), "image/png")` (no `imencode` in the build).
- Tip: create canvases you read every frame with `getContext("2d", { willReadFrequently: true })`.

## Function catalog (all `cv.fn(src, dst, ...)` output-parameter style)
| Task | Functions |
|---|---|
| Color | `cvtColor` with `COLOR_RGBA2GRAY`, `COLOR_RGBA2RGB`, `COLOR_RGBA2BGR`, `COLOR_RGB2HSV`, `COLOR_GRAY2RGBA`; `inRange(src, lowMat, highMat, dst)` |
| Geometry | `resize(src, dst, dsize, fx, fy, interp)`, `flip`, `rotate(src, dst, cv.ROTATE_90_CLOCKWISE)`, `getRotationMatrix2D`, `warpAffine`, `getPerspectiveTransform(srcPts, dstPts)` (CV_32FC2 Mats via `matFromArray(4, 1, cv.CV_32FC2, [...])`), `warpPerspective` |
| Filters | `blur`, `GaussianBlur`, `medianBlur`, `bilateralFilter` (needs 1/3-channel), `filter2D`, `Sobel`, `Laplacian`, `Scharr` |
| Threshold | `threshold` (+ `THRESH_OTSU`), `adaptiveThreshold` |
| Edges | `Canny` |
| Morphology | `getStructuringElement(cv.MORPH_RECT, new cv.Size(5,5))`, `erode`, `dilate`, `morphologyEx` |
| Contours | `findContours`, `drawContours`, `contourArea`, `arcLength`, `approxPolyDP`, `boundingRect`, `minAreaRect` (+ `cv.RotatedRect.points`), `minEnclosingCircle`, `convexHull`, `moments`, `fitEllipse`, `matchShapes` |
| Histograms | `calcHist`, `equalizeHist`, `new cv.CLAHE(2.0, new cv.Size(8, 8))` → `clahe.apply(gray, dst)` (there is no `cv.createCLAHE` in JS; delete clahe) |
| Transforms | `distanceTransform`, `watershed`, `grabCut`, `connectedComponentsWithStats` |
| Templates / lines | `matchTemplate` + `minMaxLoc`, `HoughLines`, `HoughLinesP`, `HoughCircles` |
| Features | `new cv.ORB(500)`, `const kp = new cv.KeyPointVector(), desc = new cv.Mat(); orb.detectAndCompute(gray, new cv.Mat(), kp, desc)`, `new cv.BFMatcher(cv.NORM_HAMMING, true)` + `bf.match(d1, d2, matchesDMatchVector)` (`new cv.DMatchVector()`), `findHomography` |
| Video | `calcOpticalFlowPyrLK`, `calcOpticalFlowFarneback`, `new cv.BackgroundSubtractorMOG2(500, 16, true)` → `.apply(frame, fgmask)`, `CamShift`, `meanShift` |
| Detection | `new cv.QRCodeDetector()` → `.detectAndDecode(img, points)`, `cv.FaceDetectorYN`, `cv.readNet / readNetFromONNX`, `cv.blobFromImage` |
| Photo | `inpaint(src, mask, dst, 3, cv.INPAINT_TELEA)` |
| Drawing | `line`, `rectangle`, `circle`, `ellipse`, `polylines`, `fillPoly`, `putText(img, text, new cv.Point(x, y), cv.FONT_HERSHEY_SIMPLEX, 1, color, 2)` |

Not in the 5.x build: `CascadeClassifier`, `HOGDescriptor`, `NMSBoxes`, `SIFT`, `AKAZE`, `goodFeaturesToTrack`,
`fastNlMeansDenoising*`, `imencode/imdecode`. Probe anything with `typeof cv.name !== "undefined"`.
List everything: `Object.keys(cv).filter(k => /^[a-z]/.test(k))`.

## Errors
OpenCV throws numeric pointers: `catch (e) { console.error(typeof e === "number" ? cv.exceptionFromPtr(e).msg : e); }`.
Most frequent: wrong Mat type (e.g. passing RGBA to a function needing 1 or 3 channels) — check `m.type()`.

## Testing logic in Node (works in Claude's cloud workspace and Claude Code)
```bash
npm i @techstark/opencv-js
```
```js
// test.mjs
import cvModule from "@techstark/opencv-js";
const cv = cvModule instanceof Promise ? await cvModule
  : cvModule.Mat ? cvModule : await new Promise(r => (cvModule.onRuntimeInitialized = () => r(cvModule)));
const m = cv.matFromArray(4, 4, cv.CV_8UC1, Array.from({ length: 16 }, (_, i) => i * 16));
const t = new cv.Mat(); cv.threshold(m, t, 100, 255, cv.THRESH_BINARY);
console.log(Array.from(t.data)); m.delete(); t.delete();
```
For full page tests use Playwright with Chrome (`--use-fake-device-for-media-stream` gives a fake webcam).

## Caching big models in IndexedDB
```js
async function cachedFetch(url) {
  const db = await new Promise((res, rej) => { const r = indexedDB.open("models", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("files"); r.onsuccess = () => res(r.result); r.onerror = rej; });
  const get = await new Promise(res => { const q = db.transaction("files").objectStore("files").get(url); q.onsuccess = () => res(q.result); });
  if (get) return new Uint8Array(get);
  const buf = await (await fetch(url)).arrayBuffer();
  db.transaction("files", "readwrite").objectStore("files").put(buf, url);
  return new Uint8Array(buf);
}
```

## Performance rules
- Process at reduced resolution (`cv.resize` to ≤ 640 px wide) and scale results back.
- Reuse Mats in loops; never `cv.imread` a canvas every frame if `VideoCapture.read` into a preallocated Mat works.
- Use `requestAnimationFrame` for display; throttle heavy work (every Nth frame).
- Offload to a Web Worker for DNN.
