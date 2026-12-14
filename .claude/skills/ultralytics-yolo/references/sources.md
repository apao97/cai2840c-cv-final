# Sources (official, verified 2026-12-05 with Firecrawl)

- PyPI ultralytics — 8.4.227 (2026-12-04), requires Python ≥ 3.8, torch ≥ 1.8, opencv-python ≥ 4.7: https://pypi.org/project/ultralytics/
- Docs home (YOLO26 current, YOLO27 "coming soon"): https://docs.ultralytics.com/
- Predict mode + Results API: https://docs.ultralytics.com/modes/predict
- Train mode: https://docs.ultralytics.com/modes/train
- Export mode + formats + output tensors: https://docs.ultralytics.com/modes/export
- Track mode + trackers: https://docs.ultralytics.com/modes/track
- Tasks overview (detect, segment, semantic, depth, classify, pose, OBB): https://docs.ultralytics.com/tasks
- Depth estimation task: https://docs.ultralytics.com/tasks/depth
- Detection dataset format: https://docs.ultralytics.com/datasets/detect
- Object counting solution: https://docs.ultralytics.com/guides/object-counting
- End-to-end (NMS-free) detection guide: https://docs.ultralytics.com/guides/end2end-detection
- License (AGPL-3.0 / Enterprise): https://ultralytics.com/license

Tested in Claude's cloud workspace on 2026-12-05: yolo26n.pt download, predict, summary/to_df, ONNX export in both
layouts, and loading both ONNX files in OpenCV 5 `cv2.dnn` (results matched PyTorch within 1–2 px).
