# Sources (official, verified 2026-12-05 with Firecrawl)

- PyPI opencv-python — latest 5.1.0.95 (2026-11-17), requires NumPy ≥ 2 on Python ≥ 3.9: https://pypi.org/project/opencv-python/
- OpenCV 4 → 5 migration guide (breaking changes, Python notes): https://github.com/opencv/opencv/wiki/OpenCV-4-to-5-migration
- What's new in OpenCV 5.1 (DNN engine cleanup, TF importer removed, CUDA backend, Oklab, HarfBuzz text): https://github.com/opencv/opencv/wiki/OpenCV-5.1
- OpenCV 5.x documentation (tutorials + API): https://docs.opencv.org/5.x
- OpenCV-Python tutorials (4.x tree still valid for unchanged APIs): https://docs.opencv.org/4.x/d6/d00/tutorial_py_root.html
- YuNet face detector models (opencv_zoo): https://github.com/opencv/opencv_zoo/tree/main/models/face_detection_yunet
- Ultralytics export output layouts (for running YOLO ONNX in cv2.dnn): https://docs.ultralytics.com/modes/export

When something here disagrees with the live docs, the live docs win. Re-verify version-specific
facts (engine enum values, removed loaders) if `cv2.__version__` is not 5.1.x.
