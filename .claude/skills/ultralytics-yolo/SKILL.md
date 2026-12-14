---
name: ultralytics-yolo
description: Detect, segment, classify, track, estimate pose/depth, train and export with Ultralytics YOLO (YOLO26, ultralytics 8.4.x) in Python or the yolo CLI. Use for "find every person/car in this photo or video", custom object training, counting, tracking IDs, or exporting YOLO to ONNX/CoreML/TFLite.
---

> **In LensLab Studio:** Ultralytics YOLO is **AGPL-3.0**, so YOLO code and weights are never shipped in the app (the project allows MIT/Apache only). Use it offline only, e.g. to compare detections with the in-app NanoDet-Plus (Apache-2.0) on test photos.

# Ultralytics YOLO — verified against docs.ultralytics.com

Verified 2026-12-05. Current package: **ultralytics 8.4.227** (PyPI, 2026-12-04). Current released model family:
**YOLO26** (YOLO27 is announced as "coming soon" — do not use it until it ships). Sources in `references/sources.md`.

## Setup (do this first, every time)

```bash
pip install ultralytics                       # add --break-system-packages in Claude's cloud workspace
pip install "onnx>=1.12,<2" "onnxslim>=0.1.82" onnxruntime   # only if you will export to ONNX
pip install "lap>=0.5.12" shapely            # only if you will track (model.track) or use solutions (counting, heatmaps)
python -c "import ultralytics; ultralytics.checks()"           # prints versions, device, RAM
```
- Ultralytics tries to auto-install missing export deps; **in Claude's cloud workspace the auto-update is
  skipped ("offline"): export fails with `No module named 'onnx'` and tracking fails with `No module named 'lap'`** — install the extras yourself first.
- Weights download automatically on first use from `github.com/ultralytics/assets/releases` (works in Claude's
  workspace and on a Mac). If a download is blocked, ask the user to attach the `.pt` file.
- **Device:** Claude cloud = CPU only (fine for inference on images and short clips, slow for training).
  Claude Code on Apple Silicon = `device="mps"`. NVIDIA = `device=0`.
- **License:** Ultralytics is **AGPL-3.0**. Closed-source/commercial products need an Ultralytics Enterprise
  license. Mention this when the user is building something they will sell.

Run `python scripts/yolo_smoke_test.py` to prove the install end-to-end (predict → results → ONNX export → OpenCV DNN).

## Pick the model (name = family + size + task suffix)

Sizes: `n` (fastest) → `s` → `m` → `l` → `x` (most accurate). Start with `n` on CPU, `s`/`m` on GPU/MPS.

| Task | Weights | Result field |
|---|---|---|
| Detect boxes (80 COCO classes) | `yolo26n.pt` | `r.boxes` |
| Instance segmentation | `yolo26n-seg.pt` | `r.masks` + `r.boxes` |
| Semantic segmentation (class per pixel) | `yolo26n-sem.pt` | `r.semantic_mask` |
| Depth estimation (meters per pixel) | `yolo26n-depth.pt` | `r.depth` |
| Classification (ImageNet) | `yolo26n-cls.pt` | `r.probs` |
| Pose (17 COCO keypoints) | `yolo26n-pose.pt` | `r.keypoints` + `r.boxes` |
| Oriented boxes (aerial, DOTAv1) | `yolo26n-obb.pt` | `r.obb` |

COCO class IDs worth remembering: 0 person, 1 bicycle, 2 car, 3 motorcycle, 5 bus, 7 truck, 15 cat, 16 dog.
`model.names` gives the full id→name dict.

## Predict (images, folders, video, webcam, URL, numpy, PIL)

```python
from ultralytics import YOLO
model = YOLO("yolo26n.pt")
results = model.predict("photo.jpg", conf=0.25, classes=[0, 2], verbose=False)   # list[Results]
r = results[0]
for xyxy, conf, cls in zip(r.boxes.xyxy.tolist(), r.boxes.conf.tolist(), r.boxes.cls.tolist()):
    print(r.names[int(cls)], round(conf, 2), [round(v) for v in xyxy])
annotated_bgr = r.plot()            # numpy BGR image with boxes drawn -> cv2.imwrite("out.jpg", annotated_bgr)
rows = r.summary()                  # list of dicts: name, class, confidence, box{x1,y1,x2,y2}
df = r.to_df()                      # Polars DataFrame (also r.to_json(), r.to_csv())
```
Rules:
- **Long videos / streams / many files: always `stream=True`** → returns a generator; otherwise every frame's
  results are kept in memory.
- Sources accepted: path, URL, glob (`"dir/*.jpg"`), directory, `.txt`/`.csv` list, `0` (webcam), YouTube URL,
  `"screen"`, `PIL.Image`, NumPy **BGR** HWC uint8 (what `cv2.imread` returns), torch BCHW float 0–1.
- `cls` is a float tensor — cast with `int()` before indexing `names`.
- Tensors live on the inference device; use `.tolist()`, or `r.cpu().numpy()` for NumPy.
- `save=True` defaults to **False in Python** (True in CLI). Outputs go to `runs/<task>/predict*`.
- Precision flag is now **`quantize=16`** (or `"fp16"`); the old `half=True` flag is deprecated.
- Only want one class without retraining? `classes=[0]`. Smaller/faster? Use a smaller model, lower `imgsz`.
- Huge images with tiny objects: `tile=True` (tiled inference, results in original coordinates).

Key predict args (defaults): `conf=0.25`, `iou=0.5`, `imgsz=640`, `max_det=300`, `device=None` (auto),
`vid_stride=1`, `stream=False`, `classes=None`, `agnostic_nms=False`, `retina_masks=False`, `rect=True`,
`nms=None` (set `False` for YOLO26's NMS-free head). Full table: `references/predict-results.md`.

## Track objects across video frames (IDs that persist)

```python
import cv2
from ultralytics import YOLO
model = YOLO("yolo26n.pt")
for r in model.track("traffic.mp4", stream=True, persist=True, tracker="bytetrack.yaml", classes=[2]):
    ids = r.boxes.id.int().tolist() if r.boxes.id is not None else []   # id is None when nothing is tracked
```
- Trackers: `tracktrack.yaml` (**default** in 8.4.x), `botsort.yaml`, `bytetrack.yaml` (fast, simple), `ocsort.yaml`,
  `deepocsort.yaml`, `fasttrack.yaml`. ReID is off by default (`with_reid: True` in a custom tracker YAML).
- Frame-by-frame loop (OpenCV reading frames yourself): call `model.track(frame, persist=True)` on each frame.
  Use `persist=True` only for consecutive frames of the same stream.
- Counting/line-crossing/heatmaps: see `references/train-export-track.md` (Solutions).

## Train on your own data

```python
model = YOLO("yolo26n.pt")                  # start from pretrained weights (transfer learning)
model.train(data="data.yaml", epochs=100, imgsz=640, batch=16, device="mps", patience=50)
metrics = model.val()                        # metrics.box.map, metrics.box.map50
best = YOLO("runs/detect/train/weights/best.pt")
```
Dataset format (YOLO): one `.txt` per image, one row per object `class x_center y_center width height`,
all **normalized 0–1**, class ids start at 0. `data.yaml`: `path`, `train`, `val`, `names: {0: name, ...}`.
Details, augmentation, resume, freeze, batch=-1 auto, MuSGD optimizer: `references/train-export-track.md`.
Practice dataset: `data="coco8.yaml"` (8 images, auto-downloads).

## Export for deployment

```python
YOLO("best.pt").export(format="onnx")                 # raw output (1, 4+nc, N) → you do NMS
YOLO("best.pt").export(format="onnx", nms=False)      # YOLO26 end-to-end: (1, 300, 6) = x1,y1,x2,y2,conf,cls
```
Formats: `onnx`, `openvino`, `engine` (TensorRT), `coreml` (Mac/iOS), `coreai`, `litert` (TFLite), `saved_model`,
`edgetpu`, `ncnn`, `mnn`, `paddle`, `executorch`, `rknn`, `torchscript`, and more.
**There is no `tfjs` export format.** For a browser app: export ONNX and run it with ONNX Runtime Web, or load
the ONNX in OpenCV.js `cv.dnn` (see the `opencv-js` skill). Exported models load back with `YOLO("model.onnx")`.

## Common errors → fixes
| Symptom | Fix |
|---|---|
| `No module named 'onnx'` on export | `pip install "onnx>=1.12,<2" onnxslim onnxruntime` (auto-update is off in sandboxes) |
| `No module named 'lap'` or `'shapely'` on track/solutions | `pip install "lap>=0.5.12" shapely` |
| Memory climbs on a long video | `stream=True` |
| `AttributeError: 'NoneType' ... id` while tracking | Check `r.boxes.id is not None` |
| Labels show `class0, class1` on an exported model | Pass `data="data.yaml"` to predict |
| Boxes off on a model you run in OpenCV/JS | Undo letterbox/resize scaling; check RGB vs BGR (`swapRB=True`) |
| Training extremely slow in Claude's cloud | Expected (CPU). Train in Claude Code on the Mac (`device="mps"`) or a GPU box |
| Two OpenCV wheels after install | Ultralytics pulls `opencv-python`; uninstall the extra wheel, keep one |

## Files in this skill
- `references/predict-results.md` — every predict argument and the full Results/Boxes/Masks/Keypoints/OBB API.
- `references/train-export-track.md` — dataset YAML, label formats per task, train args, export args/formats, trackers, solutions.
- `references/sources.md` — official pages used.
- `scripts/yolo_smoke_test.py` — end-to-end self test (works headless on CPU).
- `scripts/detect_cli.py` — ready tool: `python detect_cli.py SOURCE --model yolo26n.pt --classes 0 2 --out out/` writes annotated media + CSV of detections.
