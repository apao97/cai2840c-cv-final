---
name: opencv-js-api
description: Exact OpenCV.js 4.13.0 function signatures, constants and type rules for the app's styles (cvtColor, GaussianBlur, medianBlur, bilateralFilter, bitwise_not, divide, Canny, adaptiveThreshold, threshold, convertTo, addWeighted, matFromImageData, plus resize, copyMakeBorder, putText, Mat.zeros for the Y2K/Retro filters). Use when writing or reviewing any OpenCV.js call.
---

# OpenCV.js API (S4)

Owner: opencv-js-expert · Also used by: webassembly-expert, qa-test-engineer
Full research: `docs/01-opencv-js-functions-and-loading.md`

| Call | Signature | Rules |
|---|---|---|
| `cv.matFromImageData` | `(imageData)` → `Mat` CV_8UC4 | Use in the worker (no DOM). |
| `cv.imread` / `cv.imshow` | `(imgOrCanvas)` / `(canvas, mat)` | **DOM only**: never in the worker. |
| `cv.cvtColor` | `(src, dst, code, dstCn = 0)` | `cv.COLOR_RGBA2GRAY`, `cv.COLOR_GRAY2RGBA`, `cv.COLOR_RGBA2RGB`. |
| `cv.GaussianBlur` | `(src, dst, ksize: cv.Size, sigmaX, sigmaY = 0, border = cv.BORDER_DEFAULT)` | Kernel sides **odd** (or 0 with sigma). Delete the `cv.Size`. |
| `cv.medianBlur` | `(src, dst, ksize)` | `ksize` odd and > 1; > 5 needs 8-bit input. |
| `cv.bilateralFilter` | `(src, dst, d, sigmaColor, sigmaSpace, border)` | 1 or 3 channels only (drop alpha first). Slow: d = 5 live, 9 final. |
| `cv.bitwise_not` | `(src, dst)` | Invert gray; flip Canny's white-on-black. |
| `cv.divide` | `(src1, src2, dst, scale = 1, dtype = -1)` | `dst = saturate(src1*scale/src2)`. **No scalar-by-array overload in OpenCV.js.** |
| `cv.Canny` | `(image, edges, t1, t2, apertureSize = 3, L2gradient = false)` | 8-bit input; output single-channel, **white edges on black**. Hysteresis: t2 ≈ 2–3 × t1. |
| `cv.adaptiveThreshold` | `(src, dst, maxValue, method, type, blockSize, C)` | `src` 8-bit **single-channel**; method `cv.ADAPTIVE_THRESH_MEAN_C`/`GAUSSIAN_C`; type `THRESH_BINARY`/`_INV`; `blockSize` odd ≥ 3. |
| `cv.threshold` | `(src, dst, thresh, maxval, type)` | OTSU/TRIANGLE need single-channel. |
| `mat.convertTo` | `(dst, rtype = -1, alpha = 1, beta = 0)` | Contrast/brightness: `alpha` scale, `beta` offset. |
| `cv.addWeighted` | `(a, alpha, b, beta, gamma, dst)` | Blend tone + edges (charcoal). |
| `cv.dilate` / `cv.erode` | `(src, dst, kernel)` | Line weight. Delete the kernel Mat. |

## Calls added for the Y2K/Retro styles and layer stacks (unverified on 4.13.0)
Used by `src/styles.js` since Waves F and G. They follow the documented OpenCV.js API but **have not yet been confirmed on a real 4.13.0 build**; QA's real-OpenCV run (`tests/e2e/opencv-api.spec.mjs`) must confirm they exist. Per-style usage: `docs/handoffs/F-opencv-js-expert.md`; stack usage: `docs/handoffs/G-opencv-js-expert.md`.

| Call | Signature | Rules |
|---|---|---|
| `cv.resize` | `(src, dst, dsize: cv.Size, fx = 0, fy = 0, interpolation)` | `INTER_AREA` to shrink, `INTER_LINEAR` to grow, `INTER_NEAREST` for blocky pixel/webcam looks. Works on CV_8UC1 and CV_8UC4. |
| `cv.copyMakeBorder` | `(src, dst, top, bottom, left, right, borderType, value)` | Polaroid frame with `BORDER_CONSTANT` and a 4-element scalar; dst grows by the margins. |
| `cv.putText` | `(img, text, {x,y}, fontFace, fontScale, color, thickness, lineType, bottomLeftOrigin)` | Digicam stamp. Hershey fonts: printable ASCII only. **Optional**: skip the stamp if missing; never throw. |
| `cv.Mat.zeros` / `cv.Mat.ones` | `(rows, cols, type)` | Blank stamp canvas / dilate kernel. Track and delete like any Mat. |
| `cv.matFromArray` | `(rows, cols, type, array)` | Back from JS pixel loops into a Mat. |
| `cv.addWeighted` on RGBA | `(a, s, b, 1 − s, 0, dst)` | `applyStack` per-layer strength blend (G-contract §1). Both Mats CV_8UC4, same size. |

- Constant fallbacks if missing on `cv`: `INTER_NEAREST` 0, `INTER_LINEAR` 1, `INTER_AREA` 3, `BORDER_CONSTANT` 0, `FONT_HERSHEY_SIMPLEX` 0, `LINE_AA` 16.
- Style ids, slider labels and the `applyStack` contract live in `docs/handoffs/F-contract.md` and `docs/handoffs/G-contract.md`; see skill `sketch-style-algorithms`.

## Type checklist before every call
- Log `mat.type()` when something throws: most OpenCV.js errors are type mismatches.
- Gray work is `CV_8UC1`; canvas data is `CV_8UC4`.
- Force odd sizes: `k = n % 2 ? n : n + 1`.
- OpenCV C++ exceptions may arrive as a number; turn them into text with `cv.exceptionFromPtr(err).msg` when available.

## Copy-out rule
Return pixels as `new ImageData(new Uint8ClampedArray(rgba.data), rgba.cols, rgba.rows)` **before** deleting `rgba` (see skill `cv-mat-lifecycle`).
