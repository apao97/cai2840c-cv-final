#!/usr/bin/env python3
"""End-to-end Ultralytics self test (CPU-safe, headless).

1. ultralytics + torch import, device report
2. download yolo26n.pt, predict on a test image (person expected)
3. Results API: boxes, summary(), plot()
4. tracking on a short synthetic video (persist IDs)
5. ONNX export (raw and NMS-free) and inference through OpenCV DNN
Run: python yolo_smoke_test.py [--image path] [--skip-export]
"""
import argparse
import os
import sys
import tempfile


def test_image(path):
    if path:
        return path
    import cv2
    try:
        from skimage import data
        img = cv2.cvtColor(data.astronaut(), cv2.COLOR_RGB2BGR)   # contains one person
    except ImportError:
        import numpy as np
        img = np.full((512, 512, 3), 127, np.uint8)
        print("scikit-image not installed; using a blank image (no detections expected)")
    p = os.path.join(tempfile.gettempdir(), "yolo_smoke.jpg")
    cv2.imwrite(p, img)
    return p


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--image")
    ap.add_argument("--skip-export", action="store_true")
    a = ap.parse_args()

    import cv2
    import numpy as np
    import torch
    import ultralytics
    from ultralytics import YOLO

    dev = "mps" if torch.backends.mps.is_available() else ("0" if torch.cuda.is_available() else "cpu")
    print(f"ultralytics {ultralytics.__version__} | torch {torch.__version__} | cv2 {cv2.__version__} | device {dev}")

    img_path = test_image(a.image)
    model = YOLO("yolo26n.pt")
    r = model.predict(img_path, conf=0.25, device=dev, verbose=False)[0]
    names = [r.names[int(c)] for c in r.boxes.cls.tolist()]
    print("detections:", list(zip(names, [round(c, 2) for c in r.boxes.conf.tolist()])))
    if not a.image:
        assert "person" in names, "expected a person in the astronaut test image"
    assert isinstance(r.summary(), list)
    out = r.plot()
    assert out.shape == r.orig_img.shape
    workdir = tempfile.mkdtemp(prefix="yolo_smoke_")
    cv2.imwrite(os.path.join(workdir, "annotated.jpg"), out)

    # Tracking: slide the image across 8 frames
    base = cv2.imread(img_path)
    vp = os.path.join(workdir, "pan.mp4")
    h, w = base.shape[:2]
    vw = cv2.VideoWriter(vp, cv2.VideoWriter_fourcc(*"mp4v"), 10, (w, h))
    for i in range(8):
        vw.write(np.roll(base, i * 6, axis=1))
    vw.release()
    ids = set()
    for fr in model.track(vp, stream=True, persist=True, tracker="bytetrack.yaml", device=dev, verbose=False):
        if fr.boxes.id is not None:
            ids.update(fr.boxes.id.int().tolist())
    print("track ids seen:", sorted(ids))

    if not a.skip_export:
        try:
            import onnx  # noqa: F401
        except ImportError:
            print("SKIP export: pip install 'onnx>=1.12,<2' onnxslim onnxruntime")
        else:
            raw = model.export(format="onnx", imgsz=640)
            raw_path = os.path.join(workdir, "raw.onnx")
            os.replace(raw, raw_path)
            e2e = model.export(format="onnx", imgsz=640, nms=False)
            for p in (raw_path, e2e):
                net = cv2.dnn.readNetFromONNX(p)
                net.setInput(cv2.dnn.blobFromImage(base, 1 / 255.0, (640, 640), swapRB=True))
                o = net.forward()
                print(os.path.basename(p), "->", o.shape)
            print("export + OpenCV DNN: OK")

    print("ALL CHECKS PASSED ->", workdir)


if __name__ == "__main__":
    try:
        main()
    except AssertionError as e:
        print("FAILED:", e)
        sys.exit(1)
