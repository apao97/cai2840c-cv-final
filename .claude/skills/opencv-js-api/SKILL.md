---
name: opencv-js-api
description: Exact OpenCV.js 4.13.0 function signatures, constants and type rules for the sketch app (cvtColor, GaussianBlur, medianBlur, bilateralFilter, bitwise_not, divide, Canny, adaptiveThreshold, threshold, convertTo, addWeighted, matFromImageData). Use when writing or reviewing any OpenCV.js call.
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

## Type checklist before every call
- Log `mat.type()` when something throws: most OpenCV.js errors are type mismatches.
- Gray work is `CV_8UC1`; canvas data is `CV_8UC4`.
- Force odd sizes: `k = n % 2 ? n : n + 1`.
- OpenCV C++ exceptions may arrive as a number; turn them into text with `cv.exceptionFromPtr(err).msg` when available.

## Copy-out rule
Return pixels as `new ImageData(new Uint8ClampedArray(rgba.data), rgba.cols, rgba.rows)` **before** deleting `rgba` (see skill `cv-mat-lifecycle`).
