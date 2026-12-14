# DNN, ONNX and face detection in OpenCV 5.x

Built from the OpenCV 4→5 migration guide, the OpenCV 5.1 release notes, and the opencv_zoo YuNet README (all verified 2026-12-05).

## What changed in the DNN module

- **5.0** shipped a new inference engine. `cv2.dnn.readNet()` tries it first.
- **5.1** removed the classic engine entirely. The new engine runs on CPU and (new in 5.1) NVIDIA CUDA.
- Engine enum in 5.1: `cv2.dnn.ENGINE_AUTO` (0, default), `cv2.dnn.ENGINE_OPENCV` (1), `cv2.dnn.ENGINE_ORT` (2 = ONNX Runtime).
  `ENGINE_CLASSIC` / `ENGINE_NEW` no longer exist.
- Environment override: `OPENCV_FORCE_DNN_ENGINE=1` (OpenCV engine) or `=2` (ONNX Runtime) in 5.1.
  (In 5.0 the numbers were different: 1 classic, 2 new, 3 auto, 4 ORT. Check `cv2.__version__` before setting it.)
- **Supported model formats: ONNX and TFLite only.** Caffe and Darknet loaders were removed in 5.0; the TensorFlow importer in 5.1.
- `Net.forward()` now keeps the model's declared output dtype (FP16/BF16 models return FP16/BF16 arrays). Call `.astype(np.float32)` if you need floats.
- `blobFromImage` gained an `interpolation` option in 5.1.

### Loading and running an ONNX model (unchanged call site)
```python
import cv2, numpy as np
net = cv2.dnn.readNetFromONNX("model.onnx")              # or cv2.dnn.readNet("model.onnx")
blob = cv2.dnn.blobFromImage(img_bgr, scalefactor=1/255.0, size=(640, 640), swapRB=True, crop=False)
net.setInput(blob)
out = net.forward()                                       # numpy array, shape depends on the model
```
- `swapRB=True` turns OpenCV's BGR into RGB (most PyTorch/YOLO models were trained on RGB).
- `blobFromImage` returns NCHW float32.

## Face detection: YuNet via cv2.FaceDetectorYN (main module, no contrib)

Haar cascades (`cv2.CascadeClassifier`) are in contrib in OpenCV 5. The official replacement is YuNet.

Model files (opencv_zoo, MIT license):
- `face_detection_yunet_2026may.onnx` — **default for OpenCV 5.x**, dynamic input shape, works with any image size.
- `face_detection_yunet_2023mar.onnx` — fixed input shape (fine on 4.x; on 5.x ORT engine needs `setInputSize` to match).
- Download: `https://media.githubusercontent.com/media/opencv/opencv_zoo/main/models/face_detection_yunet/face_detection_yunet_2026may.onnx` (Git LFS file: the plain `raw/` URL can return a tiny pointer file instead of the model — check the size is ~230 KB).
  If the download is blocked, ask the user to attach the file. Tested 2026-12-05: detects the face in `skimage.data.astronaut()` with score 0.93.
- Detects faces from roughly 10×10 to 300×300 pixels. For large faces in big photos, downscale the image first.

```python
import cv2
img = cv2.imread("people.jpg")
h, w = img.shape[:2]
det = cv2.FaceDetectorYN.create("face_detection_yunet_2026may.onnx", "", (w, h),
                                score_threshold=0.8, nms_threshold=0.3, top_k=5000)
det.setInputSize((w, h))           # must match the image you pass to detect(); call again if size changes
_, faces = det.detect(img)         # faces is None when nothing is found
for f in (faces if faces is not None else []):
    x, y, bw, bh = map(int, f[:4])                    # box
    # f[4:14] = 5 landmarks (right eye, left eye, nose tip, right mouth corner, left mouth corner) as x,y pairs
    score = float(f[14])
    cv2.rectangle(img, (x, y), (x + bw, y + bh), (0, 255, 0), 2)
```

Face recognition pairs with SFace (`cv2.FaceRecognizerSF.create(model, "")`, `alignCrop`, `feature`, `match`) — same opencv_zoo repo.

## Running an Ultralytics YOLO model with OpenCV DNN

Export in Python with Ultralytics: `YOLO("yolo26n.pt").export(format="onnx")`.
Output layouts (from the Ultralytics export docs):
- Default export (`nms` unset): raw tensor `(1, 4 + num_classes, N)` — you must transpose, filter by score, and run NMS yourself.
- `nms=False` on YOLO26 (NMS-free end-to-end head): `(1, 300, 6)` rows of `x1, y1, x2, y2, conf, cls` — no NMS needed.

Raw-output post-processing:
```python
pred = net.forward()[0].T                     # (N, 4 + nc)
boxes_xywh, scores = pred[:, :4], pred[:, 4:]
cls = scores.argmax(1); conf = scores.max(1)
keep = conf > 0.25
b = boxes_xywh[keep]; c = conf[keep]; k = cls[keep]
# convert center-x, center-y, w, h (in 640x640 input space) to top-left x, y, w, h
xywh = np.column_stack([b[:, 0] - b[:, 2] / 2, b[:, 1] - b[:, 3] / 2, b[:, 2], b[:, 3]])
idx = cv2.dnn.NMSBoxes(xywh.tolist(), c.tolist(), 0.25, 0.45)
# then scale boxes from 640x640 back to the original image (account for letterbox padding if you used it)
```
If you letterboxed the input (keep aspect ratio + pad), undo the pad and scale; if you plain-resized, scale x by w/640 and y by h/640.

For anything beyond "run one exported model", prefer the `ultralytics-yolo` skill — it handles pre/post-processing for you.
