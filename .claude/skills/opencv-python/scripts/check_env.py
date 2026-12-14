#!/usr/bin/env python3
"""Report the OpenCV setup: version, installed wheel(s), contrib availability, GUI, DNN engines.

Run: python check_env.py
"""
import importlib.metadata as md
import sys

WHEELS = ["opencv-python", "opencv-python-headless", "opencv-contrib-python", "opencv-contrib-python-headless"]


def main() -> int:
    installed = []
    for w in WHEELS:
        try:
            installed.append(f"{w}=={md.version(w)}")
        except md.PackageNotFoundError:
            pass
    print("Installed OpenCV wheels:", installed or "none")
    if len(installed) > 1:
        print("WARNING: more than one OpenCV wheel is installed. Uninstall all and keep exactly one.")

    try:
        import cv2
    except ImportError as e:
        print("cv2 import failed:", e)
        print("Fix: pip install opencv-python-headless   (add --break-system-packages in a managed Python)")
        return 1

    import numpy as np
    print("cv2 version:", cv2.__version__, "| numpy:", np.__version__, "| python:", sys.version.split()[0])
    major = int(cv2.__version__.split(".")[0])
    if major < 5:
        print("NOTE: this is OpenCV 4.x. The skill's 5.x notes (removed loaders, YuNet default) still help, "
              "but Haar cascades and cv2.ml are available here.")

    checks = {
        "contrib: CascadeClassifier (Haar)": hasattr(cv2, "CascadeClassifier"),
        "contrib: cv2.ml": hasattr(cv2, "ml"),
        "contrib: cv2.xfeatures2d": hasattr(cv2, "xfeatures2d"),
        "main: FaceDetectorYN (YuNet)": hasattr(cv2, "FaceDetectorYN"),
        "main: SIFT_create": hasattr(cv2, "SIFT_create"),
        "main: FontFace (5.x text)": hasattr(cv2, "FontFace"),
        "dnn: ENGINE_ORT": hasattr(cv2.dnn, "ENGINE_ORT"),
        "dnn: readNetFromCaffe (removed in 5.0)": hasattr(cv2.dnn, "readNetFromCaffe"),
        "dnn: readNetFromTensorflow (removed in 5.1)": hasattr(cv2.dnn, "readNetFromTensorflow"),
    }
    for k, v in checks.items():
        print(f"  {'yes' if v else 'no ':3}  {k}")

    info = cv2.getBuildInformation()
    gui = "GUI:" in info and ("COCOA" in info or "GTK" in info or "WIN32UI" in info or "QT" in info)
    print("GUI windows (cv2.imshow) available:", "probably yes" if gui else "no (headless) - save files instead")
    print("CUDA devices visible to cv2:", cv2.cuda.getCudaEnabledDeviceCount() if hasattr(cv2, "cuda") else 0)
    return 0


if __name__ == "__main__":
    sys.exit(main())
