# Train, export, track, solutions (ultralytics 8.4.x)

From docs.ultralytics.com: modes/train, modes/export, modes/track, datasets/detect, guides/object-counting (verified 2026-12-05).

## Dataset layout (detection)
```
my_dataset/
  data.yaml
  images/train/*.jpg   labels/train/*.txt
  images/val/*.jpg     labels/val/*.txt
```
`data.yaml`:
```yaml
path: my_dataset          # root (absolute or relative to where you run)
train: images/train       # dir, image list .txt, or list of dirs
val: images/val
test:                     # optional
names:
  0: helmet
  1: no_helmet
```
Labels live in a `labels/` folder that mirrors `images/` (same filename, `.txt`). Images with no objects need no label file.

Label rows (all coordinates normalized 0–1 to image width/height, after EXIF rotation; class ids start at 0):
| Task | Row format |
|---|---|
| Detect | `class x_center y_center width height` |
| Segment | `class x1 y1 x2 y2 x3 y3 ...` (polygon) |
| Pose | `class xc yc w h px1 py1 v1 px2 py2 v2 ...` (v = visibility 0/1/2); YAML adds `kpt_shape: [17, 3]` and `flip_idx` |
| OBB | `class x1 y1 x2 y2 x3 y3 x4 y4` (4 corners) |
| Classify | No label files: `train/<class_name>/*.jpg`, `val/<class_name>/*.jpg`; pass the folder as `data` |

Pixel → YOLO box: `xc = (x1+x2)/2/W, yc = (y1+y2)/2/H, w = (x2-x1)/W, h = (y2-y1)/H`.
Annotation tools that export YOLO format: CVAT, Label Studio, Roboflow, Ultralytics Platform.

## Train
```python
from ultralytics import YOLO
model = YOLO("yolo26n.pt")                     # pretrained (recommended). YOLO("yolo26n.yaml") = from scratch
results = model.train(data="data.yaml", epochs=100, imgsz=640, batch=16, device="mps",
                      patience=50, workers=8, project="runs", name="helmet_v1")
model.train(resume=True)                       # continue an interrupted run from last.pt
```
CLI: `yolo detect train data=data.yaml model=yolo26n.pt epochs=100 imgsz=640 device=mps`

Most-used args (defaults): `epochs=100`, `time=None` (hours, overrides epochs), `patience=100`, `batch=16`
(`-1` = auto 60% GPU memory, `0.70` = fraction), `imgsz=640`, `cache=False` (`"ram"`/`"disk"`), `device=None`
(`0`, `[0,1]`, `"cpu"`, `"mps"`), `workers=8`, `pretrained=True`, `optimizer="auto"` (picks AdamW or MuSGD;
`lr0` ignored unless you name an optimizer), `seed=0`, `single_cls=False`, `classes=None`, `rect=False`,
`multi_scale=0.0`, `cos_lr=False`, `close_mosaic=10`, `amp=True` (`"bf16"` on supported CUDA), `fraction=1.0`
(train on a subset), `freeze=None` (int N or layer list), `quantize=None` (`8` = INT8 quantization-aware training),
`distill_model=None` (teacher checkpoint for distillation), `save_period=-1`, `exist_ok=False`.

Outputs: `runs/detect/<name>/weights/best.pt` and `last.pt`, `results.csv`, `results.png`, confusion matrix, PR curves.

Validate: `metrics = YOLO("best.pt").val(data="data.yaml")` → `metrics.box.map` (mAP50-95), `metrics.box.map50`,
`metrics.box.mp` (precision), `metrics.box.mr` (recall).

Practical guidance:
- Small dataset (<500 images)? Start from pretrained, `epochs=100–300`, keep `patience` high, consider `freeze=10`.
- Adding new classes to an existing model: retrain on a dataset containing old + new classes (YOLO cannot just append classes).
- Only need a subset of COCO classes? Don't retrain — filter at inference with `classes=[...]`.
- CPU training (Claude cloud) is for smoke tests only (`data="coco8.yaml", epochs=1`). Real training: Mac MPS or GPU.

## Export
```python
model = YOLO("best.pt")
model.export(format="onnx", imgsz=640, dynamic=False, simplify=True)   # opset default 18
model.export(format="onnx", nms=False)          # YOLO26 NMS-free: output (1, 300, 6) = x1,y1,x2,y2,conf,cls
model.export(format="coreml", nms=True)         # Apple; embedded NMS for detect/segment/pose
model.export(format="litert", quantize=8, data="data.yaml")   # TFLite INT8 with calibration data
onnx_model = YOLO("best.onnx"); onnx_model("img.jpg")         # exported models predict the same way
```
Output tensors (ONNX detect, 640, 80 classes): default `(1, 84, 8400)` raw → needs NMS; `nms=False` → `(1, 300, 6)`.

Formats (`format=`): `torchscript`, `onnx`, `openvino`, `engine` (TensorRT), `coreml`, `coreai`, `saved_model`, `pb`,
`edgetpu`, `litert` (TFLite), `nxp`, `paddle`, `mnn`, `ncnn`, `imx`, `rknn`, `executorch`, `axelera`, `deepx`, `qnn`,
`hailo`, `ascend`, `xilinx`, `stedgeai`.
**No TensorFlow.js format.** Browser route: ONNX → ONNX Runtime Web, or ONNX → OpenCV.js `cv.dnn`.

Export args: `imgsz`, `quantize` (`16`, `8`), `dynamic`, `simplify=True`, `opset`, `workspace` (TensorRT GiB),
`nms`, `conf`, `iou=0.5`, `max_det=300`, `agnostic_nms`, `batch=1`, `device`, `data` (INT8 calibration), `fraction`.
Install `onnx`, `onnxslim`, `onnxruntime` yourself in sandboxed environments.

## Track
```python
results = model.track("video.mp4", stream=True, persist=True, tracker="bytetrack.yaml", conf=0.3, classes=[0])
for r in results:
    if r.boxes.id is None: continue
    for tid, xyxy in zip(r.boxes.id.int().tolist(), r.boxes.xyxy.tolist()): ...
```
Trackers: `tracktrack.yaml` (default), `botsort.yaml` (Kalman + camera motion compensation, optional ReID),
`bytetrack.yaml` (two-stage low-confidence rescue, no ReID), `ocsort.yaml`, `deepocsort.yaml`, `fasttrack.yaml`.
Custom config: copy a YAML, edit (`track_high_thresh`, `track_buffer`, `match_thresh`, `with_reid`...), pass its path.
Track history for trails: keep `dict[id] -> list[(cx, cy)]` and draw with `cv2.polylines`.

## Solutions (ready-made analytics)
```python
import cv2
from ultralytics import solutions
counter = solutions.ObjectCounter(model="yolo26n.pt", region=[(20, 400), (1080, 400)], classes=[0, 2], show=False)
cap = cv2.VideoCapture("in.mp4")
while cap.isOpened():
    ok, frame = cap.read()
    if not ok: break
    res = counter(frame)            # res.plot_im (annotated frame), res.in_count, res.out_count, res.classwise_count
```
`region`: 2 points = counting line; 3+ points = polygon. Solutions use `tracker="tracktrack.yaml"` by default and accept
`conf`, `iou`, `classes`, `device`, `imgsz`, `quantize`, `show`, `line_width`.
CLI: `yolo solutions count source=video.mp4 region="[(20,400),(1080,400)]"`.
Other solutions in the same module (see docs.ultralytics.com/solutions): heatmaps, region counting, speed estimation,
distance calculation, queue management, parking management, analytics charts, object blurring/cropping, workouts monitoring.
