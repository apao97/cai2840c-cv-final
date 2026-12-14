# Sources (official, verified 2026-12-05 with Firecrawl)

- Using OpenCV.js (5.0 docs; loading, `cv` as Promise, Module.onRuntimeInitialized, delete()): https://docs.opencv.org/5.0/js_tutorials/js_setup/js_usage/js_usage.html
- OpenCV.js tutorials root (5.1.0): https://docs.opencv.org/5.1.0/d5/d10/tutorial_js_root.html
- Prebuilt files: `https://docs.opencv.org/{VERSION}/opencv.js` (e.g. 5.1.0, 5.0.0; `5.x` = latest build)
- Basic operations on images (Mat construction, data views, ROI, MatVector): https://docs.opencv.org/4.13.0/de/d06/tutorial_js_basic_ops.html
- Getting started with videos (getUserMedia, cv.VideoCapture): https://docs.opencv.org/4.13.0/dd/d00/tutorial_js_video_display.html
- npm package @techstark/opencv-js 5.0.0-release.1 (2026-06-24; opencv.js from docs.opencv.org/5.0.0): https://github.com/TechStark/opencv-js
- OpenCV 4→5 migration (Haar/HOG to contrib): https://github.com/opencv/opencv/wiki/OpenCV-4-to-5-migration
- YuNet model files: https://github.com/opencv/opencv_zoo/tree/main/models/face_detection_yunet
- Ultralytics ONNX export output layouts: https://docs.ultralytics.com/modes/export

Runtime facts in this skill (which functions exist, YuNet and YOLO26 ONNX working) were checked against the npm 5.0.0
build in Node 22 and headless Chrome on 2026-12-05.
