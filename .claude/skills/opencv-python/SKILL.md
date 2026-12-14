---
name: opencv-python
description: Build computer vision code with OpenCV for Python (cv2), current 5.x line - image/video I/O, filtering, edges, contours, geometry, feature matching, DNN/ONNX inference, YuNet face detection. Use whenever Python code imports cv2 or a task needs classic CV in Python.
---

> **In LensLab Studio:** used by the Python recipe bridge (`python/lenslab_recipe.py`) and for offline checks of the web pipelines.

# OpenCV for Python (cv2) — verified against the official docs

Source of truth: docs.opencv.org/5.x and the OpenCV GitHub wiki (4→5 migration guide, 5.1 release notes).
Verified 2026-12-05. Current PyPI release: **opencv-python 5.1.0.95** (Nov 17, 2026); some platforms/Pythons still
resolve to 5.0.0.x wheels — the 5.0 vs 5.1 differences that matter are in the DNN section. See `references/sources.md`.
Tested 2026-12-05 in Claude's cloud workspace (cv2 5.0.0): `scripts/smoke_test.py` passes; YuNet found the face in
`skimage.data.astronaut()`; Ultralytics YOLO26 ONNX (both output layouts) ran in `cv2.dnn` and matched PyTorch boxes.

## Before you write any code

1. **Check what is installed** — run `python scripts/check_env.py`. It prints the cv2 version, which
   wheel is installed, and whether contrib modules (`cv2.CascadeClassifier`, `cv2.ml`, `cv2.xfeatures2d`) exist.
2. **Pick exactly ONE wheel.** Installing two of them breaks `import cv2`.

| Wheel | Use when |
|---|---|
| `opencv-python` | Desktop scripts that open windows (`cv2.imshow`) |
| `opencv-python-headless` | Servers, notebooks, Claude's cloud workspace, Docker, CI — no GUI |
| `opencv-contrib-python` | You need Haar cascades, HOG, `cv2.ml`, SURF/BRIEF/FREAK, xfeatures2d |
| `opencv-contrib-python-headless` | Contrib + no GUI |

Install: `pip install opencv-python-headless` (add `--break-system-packages` in Claude's cloud workspace).
Requires NumPy ≥ 2 on Python ≥ 3.9.

3. **Know where you are running.**
   - *Claude (cloud workspace):* no display, no GPU, no webcam. Use the headless wheel, never call `cv2.imshow`;
     save results with `cv2.imwrite` and send the file. Model downloads from arbitrary hosts may be blocked —
     ask the user to attach the `.onnx` file if a download fails.
   - *Claude Code on a Mac:* full GUI, webcam via `cv2.VideoCapture(0)` (macOS asks for camera permission
     for the terminal app on first use). DNN runs on CPU (CUDA backend is NVIDIA-only).

## OpenCV 5 changes that break 4.x-era code (do not write 4.x habits)

| 4.x habit | 5.x reality |
|---|---|
| `cv2.CascadeClassifier(...)` Haar faces | **Moved to contrib** (`xobjdetect`). Use `cv2.FaceDetectorYN` (YuNet ONNX) instead — faster and more accurate — or install `opencv-contrib-python` |
| `cv2.HOGDescriptor` people detector | Moved to contrib. Prefer a YOLO/ONNX detector |
| `cv2.ml.SVM`, `cv2.ml.KNearest`… | Moved to contrib. Use scikit-learn |
| `cv2.dnn.readNetFromCaffe / readNetFromDarknet` | **Removed (5.0).** Convert to ONNX, use `readNetFromONNX` |
| `cv2.dnn.readNetFromTensorflow` | **Removed (5.1).** Convert with tf2onnx |
| `engine=cv2.dnn.ENGINE_CLASSIC` | Removed in 5.1. Values are now `ENGINE_AUTO` (0, default), `ENGINE_OPENCV` (1), `ENGINE_ORT` (2) |
| SURF / BRIEF / FREAK in main | Moved to contrib. SIFT, ORB, FAST, MSER, goodFeaturesToTrack stay in main |
| `cap.get(prop) == 0` means unsupported | Unsupported properties now return **-1**; test `val < 0` |
| Hershey font look from `putText` | Legacy flags still work but render with the built-in Rubik TrueType font; new `cv2.FontFace` API supports UTF-8 and custom `.ttf` |
| int64 NumPy arrays silently became int32 | 5.1: become `CV_64S` unless all values fit in int32 |

Python import paths did **not** change — `calib3d`, `features2d`, and computational geometry moved to new C++ modules,
but everything is still `cv2.<function>`.

## Core rules (apply every time)

- **BGR, not RGB.** `cv2.imread` returns BGR `uint8` (H, W, 3). Convert with `cv2.cvtColor(img, cv2.COLOR_BGR2RGB)`
  before handing to Pillow, matplotlib, scikit-image, YOLO-from-RGB, or a web canvas.
- **`imread` returns `None` on failure** — it never raises. Always check: `if img is None: raise FileNotFoundError(path)`.
- **Shape is (rows, cols) = (height, width)**, but functions taking a size use **(width, height)**: `cv2.resize(img, (w, h))`.
- **Points are (x, y)**, NumPy indexing is `[y, x]`.
- **dtype matters.** Most functions want `uint8` or `float32`. Arithmetic on `uint8` NumPy arrays wraps; `cv2.add` saturates.
- **Slices are views.** `roi = img[y:y+h, x:x+w]` shares memory; use `.copy()` before drawing on it if you need the original.
- **Release resources:** `cap.release()`, `writer.release()`, `cv2.destroyAllWindows()`.

## Recipes (copy, then adapt)

Image I/O and conversions:
```python
import cv2, numpy as np
img = cv2.imread("in.jpg", cv2.IMREAD_COLOR)          # BGR uint8
if img is None: raise FileNotFoundError("in.jpg")
gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
small = cv2.resize(img, None, fx=0.5, fy=0.5, interpolation=cv2.INTER_AREA)  # AREA for shrink, CUBIC/LINEAR for enlarge
cv2.imwrite("out.png", small)                          # returns False on failure — check it
```

Edges and contours (the classic "find shapes" pipeline):
```python
blur = cv2.GaussianBlur(gray, (5, 5), 0)
edges = cv2.Canny(blur, 50, 150)
_, mask = cv2.threshold(blur, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
contours, hierarchy = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)  # 2 return values
for c in contours:
    if cv2.contourArea(c) < 100: continue
    x, y, w, h = cv2.boundingRect(c)
    cv2.rectangle(img, (x, y), (x + w, y + h), (0, 255, 0), 2)
```

Video frames (file or webcam) and writing video:
```python
cap = cv2.VideoCapture("in.mp4")            # or 0 for the default webcam
if not cap.isOpened(): raise RuntimeError("cannot open video")
fps = cap.get(cv2.CAP_PROP_FPS) or 30
w, h = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)), int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
out = cv2.VideoWriter("out.mp4", cv2.VideoWriter_fourcc(*"mp4v"), fps, (w, h))
while True:
    ok, frame = cap.read()
    if not ok: break
    out.write(frame)                         # frame size must equal (w, h)
cap.release(); out.release()
```

Face detection with YuNet (the OpenCV 5 replacement for Haar): see `references/dnn-and-faces.md`.
ONNX inference (YOLO exported from Ultralytics, classifiers): see `references/dnn-and-faces.md`.
Feature matching, homography, perspective warp: see `references/api-cheatsheet.md`.

## Building a real app (checklist)

1. Write the pipeline as plain functions that take and return NumPy arrays — easy to test, easy to call from Flask/FastAPI/Streamlit.
2. Validate inputs (None image, empty contours, zero-size ROI) before every OpenCV call.
3. Keep color space explicit in variable names (`frame_bgr`, `img_rgb`, `gray`).
4. For speed: resize first, convert to gray early, use `INTER_AREA` to shrink, reuse output buffers in loops, set `cv2.setNumThreads(n)` if competing with other work.
5. Test with `scripts/smoke_test.py` pattern — synthesize an image with known shapes, assert the pipeline finds them.
6. In Claude's cloud workspace, deliver annotated images/videos as files; in Claude Code, `cv2.imshow` + `cv2.waitKey(1)` loops are fine.

## When NOT to use this skill alone
- Object detection/segmentation/pose with modern accuracy → `ultralytics-yolo` skill (it uses OpenCV for I/O).
- Scientific measurement, region properties, morphology on labeled images → `scikit-image` skill.
- Format conversion, EXIF, thumbnails, drawing text for graphics → `pillow-imaging` skill.
- Running CV in a web page → `opencv-js` or `tensorflow-js` skills.

## Files in this skill
- `references/api-cheatsheet.md` — verified function signatures by task (filtering, morphology, geometry, features, drawing, color spaces).
- `references/dnn-and-faces.md` — 5.x DNN engine, ONNX loading, YuNet face detection, YOLO ONNX post-processing.
- `references/sources.md` — official URLs this skill was built from.
- `scripts/check_env.py` — environment and wheel check.
- `scripts/smoke_test.py` — self-contained test that exercises the core pipeline (runs headless).
