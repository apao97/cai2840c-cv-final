#!/usr/bin/env python3
"""Headless smoke test for an OpenCV install and the skill's core recipes.

Builds a synthetic image with known shapes, then checks: color conversion, blur, Otsu threshold,
contours + shape classification, Canny, ORB matching + homography, video write/read round trip.
Exits non-zero on the first failure. Run: python smoke_test.py [--out DIR]
"""
import argparse
import os
import sys
import tempfile

import cv2
import numpy as np


def make_scene(w=640, h=480):
    img = np.full((h, w, 3), 255, np.uint8)
    cv2.rectangle(img, (40, 40), (200, 160), (0, 0, 255), -1)          # red rectangle
    cv2.circle(img, (400, 120), 70, (0, 200, 0), -1)                    # green circle
    tri = np.array([[300, 420], [420, 260], [540, 420]], np.int32)
    cv2.fillPoly(img, [tri], (255, 0, 0))                               # blue triangle
    rng = np.random.default_rng(0)
    for _ in range(300):                                                # texture for ORB
        x, y = rng.integers(0, w), rng.integers(0, h)
        cv2.circle(img, (int(x), int(y)), 2, tuple(int(c) for c in rng.integers(0, 255, 3)), -1)
    return img


def classify(c):
    approx = cv2.approxPolyDP(c, 0.03 * cv2.arcLength(c, True), True)
    return {3: "triangle", 4: "rectangle"}.get(len(approx), "circle" if len(approx) > 6 else f"{len(approx)}-gon")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=tempfile.mkdtemp(prefix="cv_smoke_"))
    out = ap.parse_args().out
    os.makedirs(out, exist_ok=True)
    print("OpenCV", cv2.__version__)

    img = make_scene()
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    blur = cv2.GaussianBlur(gray, (5, 5), 0)
    _, mask = cv2.threshold(blur, 0, 255, cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU)
    mask = cv2.morphologyEx(mask, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7)))
    contours, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    big = [c for c in contours if cv2.contourArea(c) > 2000]
    shapes = sorted(classify(c) for c in big)
    print("shapes found:", shapes)
    assert shapes == ["circle", "rectangle", "triangle"], shapes

    edges = cv2.Canny(blur, 50, 150)
    assert edges.any(), "Canny found no edges"

    # ORB + homography: warp the scene, recover the transform
    M = cv2.getRotationMatrix2D((320, 240), 15, 0.9)
    warped = cv2.warpAffine(img, M, (640, 480))
    orb = cv2.ORB_create(1500)
    k1, d1 = orb.detectAndCompute(gray, None)
    k2, d2 = orb.detectAndCompute(cv2.cvtColor(warped, cv2.COLOR_BGR2GRAY), None)
    matches = sorted(cv2.BFMatcher(cv2.NORM_HAMMING, crossCheck=True).match(d1, d2), key=lambda m: m.distance)[:200]
    src = np.float32([k1[m.queryIdx].pt for m in matches]).reshape(-1, 1, 2)
    dst = np.float32([k2[m.trainIdx].pt for m in matches]).reshape(-1, 1, 2)
    H, inl = cv2.findHomography(src, dst, cv2.RANSAC, 5.0)
    print("homography inliers:", int(inl.sum()))
    assert H is not None and inl.sum() > 30

    # annotate + save
    for c in big:
        x, y, w, h = cv2.boundingRect(c)
        cv2.rectangle(img, (x, y), (x + w, y + h), (0, 0, 0), 2)
        cv2.putText(img, classify(c), (x, max(15, y - 5)), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (0, 0, 0), 2)
    p = os.path.join(out, "annotated.png")
    assert cv2.imwrite(p, img), "imwrite failed"

    # video round trip
    vp = os.path.join(out, "clip.mp4")
    vw = cv2.VideoWriter(vp, cv2.VideoWriter_fourcc(*"mp4v"), 10, (640, 480))
    for i in range(10):
        vw.write(cv2.warpAffine(img, cv2.getRotationMatrix2D((320, 240), i * 3, 1.0), (640, 480)))
    vw.release()
    cap = cv2.VideoCapture(vp)
    n = 0
    while True:
        ok, _ = cap.read()
        if not ok:
            break
        n += 1
    cap.release()
    print("video frames read back:", n)
    assert n == 10, n

    print("ALL CHECKS PASSED ->", out)


if __name__ == "__main__":
    try:
        main()
    except AssertionError as e:
        print("FAILED:", e)
        sys.exit(1)
