# 01 · OpenCV.js: the functions the Sketch Studio needs, and how to load it

> Scope: which OpenCV.js calls produce the three styles (pencil, ink, charcoal), their exact signatures, and how to load `opencv.js` and know when it is ready.
> Target version: **OpenCV 4.13.0** (the version the project was told to read). Note: OpenCV **4.14.0** was released on 2026-07-19 and 5.x exists, but the `docs.opencv.org/4.x/` tutorial pages still render as 4.13.0, and a secondary source reports that `4.x/opencv.js` redirects to `4.13.0/opencv.js`. **Pin the version by number** (`4.13.0`), never `4.x`.

---

## 1. What OpenCV.js is

- OpenCV.js is OpenCV's C++ code compiled with **Emscripten** (an LLVM-to-JavaScript/WebAssembly compiler) so it runs directly in the browser. (OpenCV.js intro tutorial)
- The prebuilt file is published per version at `https://docs.opencv.org/{VERSION}/opencv.js` and inside each release's `opencv-{VERSION}-docs.zip`. You can also build your own. (Using OpenCV.js tutorial)
- By default the official build is **one JavaScript file with the WebAssembly binary embedded as base64**. A build flag (`--disable_single_file`) produces a separate `.wasm` file instead. (Build OpenCV.js tutorial) — see `04-netlify-deployment.md` for why this matters on Netlify.

## 2. Loading `opencv.js` and knowing when it is ready

### 2.1 Official pattern (classic `<script>`)

The official tutorial defines a global `Module` object with an `onRuntimeInitialized` callback **before** the script loads; Emscripten calls it once the WebAssembly runtime is ready. Loading can be synchronous or `async`.

```html
<p id="status">Loading OpenCV.js…</p>
<script>
  // Must exist BEFORE opencv.js executes.
  var Module = {
    onRuntimeInitialized() {
      document.getElementById('status').textContent = 'OpenCV.js is ready.';
      window.dispatchEvent(new Event('opencv-ready'));
    }
  };
</script>
<script async src="/vendor/opencv-4.13.0/opencv.js"></script>
```

### 2.2 Recommended wrapper: one `cvReady` promise

Make readiness a single promise the rest of the app awaits. It also handles builds that expose `cv` as a promise/thenable (the `@techstark/opencv-js` npm package exports a ready-promise for ≥ 4.11; older versions used `cv.onRuntimeInitialized`).

```js
// cv-loader.js  (main thread OR worker — see 02 for the worker version)
export function loadOpenCV(src, { timeoutMs = 30000 } = {}) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('OpenCV.js load timed out')), timeoutMs);
    const done = (cv) => { clearTimeout(timer); resolve(cv); };

    globalThis.Module = { onRuntimeInitialized: () => done(globalThis.cv) };

    const s = document.createElement('script');
    s.src = src;
    s.async = true;
    s.onerror = () => { clearTimeout(timer); reject(new Error('Failed to fetch ' + src)); };
    s.onload = () => {
      // Some builds are already initialised, or expose cv as a thenable.
      const cv = globalThis.cv;
      if (cv && cv.Mat) return done(cv);
      if (cv && typeof cv.then === 'function') {
        // Do NOT `await cv` directly — see warning below.
        cv.then?.((m) => done(m.Mat ? m : globalThis.cv));
      }
    };
    document.head.appendChild(s);
  });
}
```

**Warning (secondary source, not verified here):** a 2026 write-up that ran 4.14.0/5.0.0 reports that `await`-ing the official file's `cv` object never returns, while the npm build is designed to be awaited. Emscripten's Module objects historically expose a `then` method, which makes `await` behave unexpectedly. The safe rule: **wait on `onRuntimeInitialized` (or `cv.Mat` existing), never `await cv` from the official file.**

**Always add a timeout** (above). A 10 MB download that silently fails is the #1 "the app just hangs on Loading…" report — see `05-troubleshooting-hangs.md`.

### 2.3 Readiness checklist for the app
1. Show a visible "Loading OpenCV (≈ 3.5 MB compressed)…" state; disable Upload/Camera buttons.
2. Resolve `cvReady` → enable UI.
3. On timeout/error → show "Reload" + "Clear cached files" guidance.
4. In the worker architecture (recommended, doc 02) the worker loads OpenCV and posts `{type:'ready'}`; the page never loads OpenCV itself.

## 3. Core data type: `cv.Mat`

| Topic | What to know |
|---|---|
| Create | `new cv.Mat()`, `new cv.Mat(rows, cols, type)`, `cv.Mat.zeros/ones/eye(...)`, `cv.matFromArray(...)`, `cv.matFromImageData(imageData)` |
| Types | Depth + channels, e.g. `cv.CV_8UC1` (gray), `cv.CV_8UC4` (RGBA, what canvas gives you). Many OpenCV.js errors are type mismatches — log `mat.type()`. |
| Pixel access | `mat.data` is a flat typed array (valid when `isContinuous()`); index = `row*cols*channels + col*channels + c`. `ucharPtr(row,col)` returns a writable view. |
| Copy | Use `mat.mat_clone()` for a deep copy (the tutorial warns `clone()` may be shallow in OpenCV.js). `copyTo(dst, mask)` copies masked pixels. |
| Convert | `src.convertTo(dst, rtype, alpha=1, beta=0)` — `alpha` scales, `beta` offsets (useful for a contrast/brightness slider). |
| Free | **Every** `cv.Mat`, `cv.MatVector`, Mat returned by `MatVector.get()`, and helper objects such as `cv.Size`/`cv.Point` created with `new` must be `.delete()`d. Why: doc 02. |

## 4. The function list (signatures from the 4.x/4.13.0 JS tutorials)

| Function | Signature | Used for | Notes |
|---|---|---|---|
| `cv.imread` | `cv.imread(imgOrCanvasOrId)` → `Mat` (RGBA, `CV_8UC4`) | Read an `<img>`/`<canvas>` into a Mat | **DOM-only** (needs a canvas). In a Web Worker use `cv.matFromImageData(imageData)` instead. |
| `cv.imshow` | `cv.imshow(canvasOrId, mat)` | Draw result to a canvas | **DOM-only.** In a worker, convert to RGBA and return an `ImageData` / `ImageBitmap` (doc 02). |
| `cv.cvtColor` | `cv.cvtColor(src, dst, code, dstCn = 0)` | RGBA→gray (`cv.COLOR_RGBA2GRAY`), gray→RGBA (`cv.COLOR_GRAY2RGBA`) | `dstCn = 0` derives channel count automatically. |
| `cv.GaussianBlur` | `cv.GaussianBlur(src, dst, ksize, sigmaX, sigmaY = 0, borderType = cv.BORDER_DEFAULT)` | Pencil "dodge" blur; denoise before edges | `ksize` is a `cv.Size` (delete it!). Kernel sides must be **odd** (or 0 with sigma set). If both sigmas are 0 they are derived from `ksize`; the tutorial recommends giving all three explicitly. |
| `cv.medianBlur` | `cv.medianBlur(src, dst, ksize)` | Ink: remove speckle while keeping edges | `ksize` odd and > 1; sizes above 5 require 8-bit input. |
| `cv.bilateralFilter` | `cv.bilateralFilter(src, dst, d, sigmaColor, sigmaSpace, borderType)` | Edge-preserving smoothing for cleaner ink lines | 1 or 3 channels only (convert RGBA→RGB or gray first). Tutorial: `d=5` real-time, `d=9` offline heavy. Slow — keep in the worker. |
| `cv.bitwise_not` | `cv.bitwise_not(src, dst)` | Invert gray (pencil), flip Canny's white-on-black to black-on-white (ink) | The arithmetic tutorial lists bitwise ops but gives no JS signature; this 2-arg (+optional mask) form is the standard binding. |
| `cv.divide` | `cv.divide(src1, src2, dst, scale = 1, dtype = -1)` | Pencil "color dodge": `gray * 256 / (255 − blurredInverted)` | Not covered in the JS tutorials. Per the core docs `dst = saturate(src1*scale/src2)`. **The scalar-by-array overload (`divide(scale, src2, …)`) is not available in OpenCV.js** (noted in the `@techstark/opencv-js` typings). |
| `cv.Canny` | `cv.Canny(image, edges, threshold1, threshold2, apertureSize = 3, L2gradient = false)` | Ink outlines; charcoal strokes | 8-bit input; output is single-channel 8-bit, **white edges on black**. Stages: noise reduction (5×5 Gaussian) → gradients → non-maximum suppression → hysteresis with the two thresholds. `L2gradient=true` uses the more accurate L2 norm. |
| `cv.adaptiveThreshold` | `cv.adaptiveThreshold(src, dst, maxValue, adaptiveMethod, thresholdType, blockSize, C)` | Ink / comic-style lines that survive uneven lighting | `src` must be **8-bit single-channel**. `adaptiveMethod`: `cv.ADAPTIVE_THRESH_MEAN_C` or `cv.ADAPTIVE_THRESH_GAUSSIAN_C`. `thresholdType`: `THRESH_BINARY` or `THRESH_BINARY_INV`. `blockSize` odd (3, 5, 7…). `C` is subtracted from the local mean; may be 0 or negative. |
| `cv.threshold` | `cv.threshold(src, dst, thresh, maxval, type)` | Optional global cut; `THRESH_OTSU` for auto | OTSU/TRIANGLE need single-channel input. |
| `cv.convertTo` / `cv.addWeighted` | `src.convertTo(dst, -1, alpha, beta)`; `cv.addWeighted(a, α, b, β, γ, dst)` | Contrast slider; blend edges with tone (charcoal) | |

## 5. The three style recipes (worker-side, all Mats deleted)

All recipes start from `src` = RGBA `CV_8UC4` and end with an 8-bit single-channel `out`, which is converted to RGBA for display/storage.

### 5.1 Pencil sketch ("color dodge")
1. `gray = cvtColor(src, RGBA2GRAY)`
2. `inv = bitwise_not(gray)`
3. `blur = GaussianBlur(inv, Size(k,k), 0)` — **Detail slider → k** (small k = fine pencil, large k = soft, 5…51, forced odd)
4. `invBlur = bitwise_not(blur)`
5. `out = divide(gray, invBlur, scale=256)` — bright areas go white, edges stay grey
6. **Contrast slider →** `out.convertTo(out, -1, alpha, beta)` (alpha 1.0–2.5)

### 5.2 Ink outline
1. `gray` → `medianBlur(gray, 5)` (or `bilateralFilter` on RGB for cleaner lines)
2. Option A (lines): `edges = Canny(g, t1, t2)` → `out = bitwise_not(edges)`; **Detail slider → t1** (t2 = 2–3 × t1).
3. Option B (filled ink): `out = adaptiveThreshold(g, 255, ADAPTIVE_THRESH_MEAN_C, THRESH_BINARY, blockSize, C)`; **Detail → blockSize** (odd), **Contrast → C**.
4. Optional line weight: `cv.dilate`/`cv.erode` with a 2×2 kernel on the edge map before inverting.

### 5.3 Charcoal
1. `gray` → `GaussianBlur` (small k) → `edges = Canny` (low thresholds, thicker via dilate)
2. `tone` = gray darkened: `gray.convertTo(tone, -1, 0.6, 0)` (or `cv.equalizeHist` for punchier contrast)
3. `out = addWeighted(tone, 1.0, edges, -0.8, 0)` → dark smudgy strokes on a toned page
4. Optional paper grain: add a pre-generated noise Mat with low weight.

> These are standard non-photorealistic-rendering recipes, not code from the OpenCV tutorials; tune the constants with the sliders.

### 5.4 Reference implementation (pencil, worker)

```js
function pencil(cv, imageData, { detail = 21, contrast = 1.0 }) {
  const k = detail % 2 ? detail : detail + 1;           // must be odd
  const mats = [];
  const M = () => { const m = new cv.Mat(); mats.push(m); return m; };
  const size = new cv.Size(k, k);
  try {
    const src = cv.matFromImageData(imageData); mats.push(src);
    const gray = M(), inv = M(), blur = M(), invBlur = M(), out = M(), rgba = M();
    cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY);
    cv.bitwise_not(gray, inv);
    cv.GaussianBlur(inv, blur, size, 0, 0, cv.BORDER_DEFAULT);
    cv.bitwise_not(blur, invBlur);
    cv.divide(gray, invBlur, out, 256, -1);
    if (contrast !== 1) out.convertTo(out, -1, contrast, (1 - contrast) * 128);
    cv.cvtColor(out, rgba, cv.COLOR_GRAY2RGBA);
    // Copy pixels OUT of the wasm heap before deleting (see doc 02).
    return new ImageData(new Uint8ClampedArray(rgba.data), rgba.cols, rgba.rows);
  } finally {
    mats.forEach((m) => m.delete());
    size.delete();
  }
}
```

The `try/finally` + "track every Mat" pattern guarantees deletion even when OpenCV throws (e.g. an even kernel size).

## 6. Input handling (upload + webcam)
- **Upload:** `<input type="file" accept="image/*">` → `createImageBitmap(file)` → draw to an (Offscreen)canvas **downscaled to a max long edge (e.g. 2048 px)** → `getImageData` → send to worker. Downscaling is the single biggest protection against memory blow-ups (doc 05).
- **Webcam:** `navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 1280 } } })`. It only exists in **secure contexts** (HTTPS or localhost — Netlify serves HTTPS), always needs user permission, and can reject with `NotAllowedError`, `NotFoundError`, `NotReadableError`, `OverconstrainedError`. The promise may never settle if the user ignores the prompt — add UI that doesn't wait forever. Call `track.stop()` on every track when leaving camera mode. Capture a frame by drawing the `<video>` to a canvas.

## Sources
- OpenCV.js tutorial root (4.13.0): https://docs.opencv.org/4.13.0/d5/d10/tutorial_js_root.html — *could not be fetched from the research environment (site error); the equivalent `4.x` pages, which render as 4.13.0, were used.*
- Introduction to OpenCV.js: https://docs.opencv.org/4.13.0/df/d0a/tutorial_js_intro.html
- Using OpenCV.js: https://docs.opencv.org/4.x/d0/d84/tutorial_js_usage.html
- Build OpenCV.js: https://docs.opencv.org/4.x/d4/da1/tutorial_js_setup.html
- Basic operations on images (Mat): https://docs.opencv.org/4.x/de/d06/tutorial_js_basic_ops.html
- Arithmetic operations: https://docs.opencv.org/4.x/dd/d4d/tutorial_js_image_arithmetics.html
- Changing colorspaces: https://docs.opencv.org/4.x/db/d64/tutorial_js_colorspaces.html
- Smoothing images (filtering): https://docs.opencv.org/4.x/dd/d6a/tutorial_js_filtering.html
- Image thresholding: https://docs.opencv.org/4.x/d7/dd0/tutorial_js_thresholding.html
- Canny edge detection (JS): https://docs.opencv.org/5.x/d7/de1/tutorial_js_canny.html (4.x page failed to load; signature identical) and https://docs.opencv.org/4.x/da/d22/tutorial_py_canny.html
- `cv.divide` OpenCV.js limitation: https://github.com/TechStark/opencv-js/pull/100/files
- OpenCV releases (4.14.0, 5.1.0): https://github.com/opencv/opencv/releases
- Secondary (version redirect, `await cv` hang): https://www.issoh.co.jp/md/tech/3608
- MDN `getUserMedia()`: https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia
