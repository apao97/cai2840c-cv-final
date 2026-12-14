# Predict arguments and the Results API (ultralytics 8.4.x, YOLO26)

From https://docs.ultralytics.com/modes/predict (verified 2026-12-05).

## Inference arguments
| Arg | Default | Meaning |
|---|---|---|
| `source` | None | Image/video path, dir, glob, URL, YouTube, `0` webcam, `"screen"`, PIL, NumPy (BGR HWC uint8), torch BCHW 0–1, `.txt`/`.csv` list |
| `conf` | 0.25 | Minimum confidence |
| `iou` | 0.5 | NMS IoU threshold (lower = fewer overlapping boxes) |
| `imgsz` | 640 | int = square, tuple = (h, w) letterbox target |
| `rect` | True | Minimum-rectangle padding when possible; `False` forces full `imgsz` |
| `quantize` | None | `16`/`"fp16"` or `32`. **Replaces deprecated `half`** |
| `device` | None | `cpu`, `0`/`cuda:0`, `mps`, `xpu`, `npu` |
| `dnn` | False | Use OpenCV DNN instead of ONNX Runtime for ONNX models |
| `data` | None | Dataset YAML used only for class names of models without metadata |
| `batch` | 1 | Batch size for dir/video/.txt sources |
| `tile`, `tile_overlap` | False, 0.2 | Tiled inference for very large images |
| `max_det` | 300 | Max detections per image |
| `vid_stride` | 1 | Process every Nth video frame |
| `stream_buffer` | False | Queue frames for streams (True = no drops, more latency) |
| `visualize` | False | Save class-activation heatmaps (PyTorch only) |
| `augment` | False | Test-time augmentation |
| `agnostic_nms` | False | NMS across classes |
| `classes` | None | Keep only these class ids |
| `retina_masks` | False | Masks at original image resolution |
| `embed` | None | Return feature vectors from given layers (`model.embed(src)` shortcut) |
| `project`, `name` | None | Output folder: `runs/<task>/<name>` |
| `stream` | False | Return a generator (use for video/many files) |
| `verbose` | True | Per-image log lines |
| `compile` | False | `torch.compile` (`True`, `"reduce-overhead"`, ...) |
| `nms` | None | `False` = YOLO26 NMS-free one-to-one head |

Visualization args: `show`, `save` (False in Python, True in CLI), `save_frames`, `save_txt`, `save_conf`, `save_crop`,
`show_labels`, `show_conf`, `show_boxes`, `line_width`.

## Results object (one per image/frame)
Attributes: `orig_img` (BGR ndarray), `orig_shape` (h, w), `boxes`, `masks`, `probs`, `keypoints`, `obb`,
`semantic_mask`, `depth`, `speed` (ms dict), `names` (id→name), `path`, `save_dir`.

Methods: `plot()` → annotated BGR ndarray; `show()`; `save(filename)`; `save_txt(path)`; `save_crop(dir)`;
`verbose()`; `summary()` → list[dict]; `to_df()` (Polars); `to_csv()`; `to_json()`; `cpu()`; `numpy()`; `cuda()`; `to()`; `new()`; `update()`.

### Boxes (`r.boxes`) — detect, segment, pose
`xyxy` (N,4) pixels · `xywh` (center) · `xyxyn` / `xywhn` normalized · `conf` (N,) · `cls` (N,) float → `int()` · `id` (N,) track IDs or **None** · `data` (N,6 or 7) = `[x1,y1,x2,y2,(id),conf,cls]`-style raw rows.

### Masks (`r.masks`) — instance segmentation
`data` uint8 (N,H,W) 0/1 at inference size (use `retina_masks=True` for original size) · `xy` list of pixel polygons (P,2) · `xyn` normalized polygons.

### SemanticMask (`r.semantic_mask`) — `yolo26*-sem.pt`
`data` (H,W) class-id map (uint8/int16/int32 by class count) · `shape`. No boxes or instance masks.

### DepthMap (`r.depth`) — `yolo26*-depth.pt`
`data` (H,W) float depth **in meters** → `r.depth.data.cpu().numpy()`. Depth models stretch input to full `imgsz` (768 for depth models), ignoring `rect`.

### Probs (`r.probs`) — classification
`top1` int · `top1conf` · `top5` list[int] · `top5conf` · `data` (C,) probabilities.

### Keypoints (`r.keypoints`) — pose (17 COCO keypoints)
`xy` (N,17,2) pixels · `xyn` normalized · `conf` (N,17) or None · `data` (N,17,3).
COCO order: 0 nose, 1 L-eye, 2 R-eye, 3 L-ear, 4 R-ear, 5 L-shoulder, 6 R-shoulder, 7 L-elbow, 8 R-elbow,
9 L-wrist, 10 R-wrist, 11 L-hip, 12 R-hip, 13 L-knee, 14 R-knee, 15 L-ankle, 16 R-ankle.

### OBB (`r.obb`) — oriented boxes
`xywhr` (N,5) center, size, rotation (radians) · `xyxyxyxy` (N,4,2) corners · `xyxyxyxyn` · `xyxy` axis-aligned hull · `conf` · `cls` · `id`.

## Practical snippets
```python
# Count objects per class in one image
from collections import Counter
r = model("street.jpg", verbose=False)[0]
counts = Counter(r.names[int(c)] for c in r.boxes.cls.tolist())

# Crop every detection with OpenCV
import cv2
for i, (x1, y1, x2, y2) in enumerate(r.boxes.xyxy.int().tolist()):
    cv2.imwrite(f"crop_{i}.jpg", r.orig_img[y1:y2, x1:x2])

# Mask area in pixels (instance segmentation)
areas = r.masks.data.sum(dim=(1, 2)).tolist() if r.masks is not None else []

# Video → annotated video, memory-safe
import cv2
writer = None
for r in model.predict("in.mp4", stream=True, verbose=False):
    frame = r.plot()
    if writer is None:
        h, w = frame.shape[:2]
        writer = cv2.VideoWriter("out.mp4", cv2.VideoWriter_fourcc(*"mp4v"), 30, (w, h))
    writer.write(frame)
if writer: writer.release()
```
