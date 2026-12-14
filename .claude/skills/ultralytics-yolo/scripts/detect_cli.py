#!/usr/bin/env python3
"""Run any YOLO model on an image, folder, video or webcam; save annotated output + a CSV of every detection.

Examples:
  python detect_cli.py street.jpg
  python detect_cli.py traffic.mp4 --classes 2 5 7 --track
  python detect_cli.py photos/ --model yolo26s-seg.pt --conf 0.4 --out results/
  python detect_cli.py 0 --max-frames 300            # webcam (Claude Code on a Mac only)
"""
import argparse
import csv
import os
from collections import Counter

import cv2

IMG_EXT = {".jpg", ".jpeg", ".png", ".bmp", ".webp", ".tif", ".tiff"}


def pick_device():
    import torch
    if torch.cuda.is_available():
        return "0"
    if torch.backends.mps.is_available():
        return "mps"
    return "cpu"


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("source")
    ap.add_argument("--model", default="yolo26n.pt")
    ap.add_argument("--conf", type=float, default=0.25)
    ap.add_argument("--classes", type=int, nargs="*")
    ap.add_argument("--imgsz", type=int, default=640)
    ap.add_argument("--track", action="store_true", help="assign persistent IDs (videos)")
    ap.add_argument("--out", default="yolo_out")
    ap.add_argument("--max-frames", type=int, default=0)
    a = ap.parse_args()

    from ultralytics import YOLO
    model = YOLO(a.model)
    os.makedirs(a.out, exist_ok=True)
    src = int(a.source) if a.source.isdigit() else a.source
    kw = dict(source=src, conf=a.conf, classes=a.classes, imgsz=a.imgsz, device=pick_device(),
              stream=True, verbose=False)
    gen = model.track(persist=True, **kw) if a.track else model.predict(**kw)

    rows, totals, writer = [], Counter(), None
    is_video = isinstance(src, int) or os.path.splitext(str(src))[1].lower() not in IMG_EXT and not os.path.isdir(str(src))
    for i, r in enumerate(gen):
        frame = r.plot()
        if is_video:
            if writer is None:
                h, w = frame.shape[:2]
                writer = cv2.VideoWriter(os.path.join(a.out, "annotated.mp4"), cv2.VideoWriter_fourcc(*"mp4v"), 30, (w, h))
            writer.write(frame)
        else:
            cv2.imwrite(os.path.join(a.out, os.path.basename(r.path) or f"img_{i}.jpg"), frame)
        b = r.boxes
        if b is not None and len(b):
            ids = b.id.int().tolist() if b.id is not None else [None] * len(b)
            for tid, (x1, y1, x2, y2), c, k in zip(ids, b.xyxy.tolist(), b.conf.tolist(), b.cls.tolist()):
                name = r.names[int(k)]
                totals[name] += 1
                rows.append([os.path.basename(r.path), i, tid, name, round(c, 4), *(round(v, 1) for v in (x1, y1, x2, y2))])
        if a.max_frames and i + 1 >= a.max_frames:
            break
    if writer:
        writer.release()
    csv_path = os.path.join(a.out, "detections.csv")
    with open(csv_path, "w", newline="") as f:
        cw = csv.writer(f)
        cw.writerow(["file", "frame", "track_id", "class", "conf", "x1", "y1", "x2", "y2"])
        cw.writerows(rows)
    print("detections per class:", dict(totals))
    if a.track:
        uniq = {(r[3], r[2]) for r in rows if r[2] is not None}
        print("unique tracked objects per class:", dict(Counter(k for k, _ in uniq)))
    print("saved:", os.path.abspath(a.out))


if __name__ == "__main__":
    main()
