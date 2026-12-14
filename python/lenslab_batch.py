#!/usr/bin/env python3
"""Batch a folder through a LensLab recipe, make a contact sheet, find things, and compare with the app (Wave O).

    python lenslab_batch.py RECIPE IN_DIR OUT_DIR [--max-edge 2048] [--sheet] [--things] [--format png|jpg]
    python lenslab_batch.py --compare WEB.png PY.png [--diff diff.png]

Built from three skills the team added in Wave O:
  * Pillow (pillow-imaging): opens every photo, turns phone photos the right way up from their EXIF
    Orientation (ImageOps.exif_transpose) like the browser does, downsizes with LANCZOS, saves, and
    draws the contact sheet and the Things name tags.
  * OpenCV for Python (opencv-python): applies the recipe (lenslab_recipe.apply_recipe) and, with
    --things, runs the same NanoDet-Plus model the app uses (vendor/models/, Apache-2.0) with cv2.dnn
    and the same decode as src/fx/objects.js.
  * scikit-image (scikit-image): --compare measures how close the Python output is to the web app's
    export of the same photo: SSIM (structural similarity, 1 = identical) and PSNR in dB, plus an
    optional difference heat map.

Everything runs on this computer; nothing is uploaded.
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageOps

import lenslab_recipe as L

ROOT = Path(__file__).resolve().parent.parent
NANODET = ROOT / "vendor" / "models" / "object_detection_nanodet_2022nov.onnx"
EXTS = {".jpg", ".jpeg", ".png", ".webp", ".bmp", ".tif", ".tiff"}

# ---------------------------------------------------------------- Pillow I/O
def open_photo(path: Path, max_edge: int) -> Image.Image:
    """Open, apply EXIF orientation, convert to RGB and fit inside max_edge (never upsizes)."""
    with Image.open(path) as im:
        im = ImageOps.exif_transpose(im)
        im = im.convert("RGB")
        im.thumbnail((max_edge, max_edge), Image.Resampling.LANCZOS)
        im.load()
        return im


def to_bgr(im: Image.Image) -> np.ndarray:
    return cv2.cvtColor(np.asarray(im), cv2.COLOR_RGB2BGR)


def to_pil(bgr: np.ndarray) -> Image.Image:
    return Image.fromarray(cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB))


def font(size: int) -> ImageFont.ImageFont:
    return ImageFont.load_default(size=size)


# ---------------------------------------------------------------- Things (NanoDet-Plus, as src/fx/objects.js)
SIZE, STRIDES, REG = 416, (8, 16, 32), 8
MEAN = np.array([103.53, 116.28, 123.675], np.float32)
STD = np.array([57.375, 57.12, 58.395], np.float32)
LABELS = ["person", "bicycle", "car", "motorcycle", "airplane", "bus", "train", "truck", "boat", "traffic light",
          "fire hydrant", "stop sign", "parking meter", "bench", "bird", "cat", "dog", "horse", "sheep", "cow", "elephant",
          "bear", "zebra", "giraffe", "backpack", "umbrella", "handbag", "tie", "suitcase", "frisbee", "skis", "snowboard",
          "sports ball", "kite", "baseball bat", "baseball glove", "skateboard", "surfboard", "tennis racket", "bottle",
          "wine glass", "cup", "fork", "knife", "spoon", "bowl", "banana", "apple", "sandwich", "orange", "broccoli",
          "carrot", "hot dog", "pizza", "donut", "cake", "chair", "couch", "potted plant", "bed", "dining table", "toilet",
          "tv", "laptop", "mouse", "remote", "keyboard", "cell phone", "microwave", "oven", "toaster", "sink",
          "refrigerator", "book", "clock", "vase", "scissors", "teddy bear", "hair drier", "toothbrush"]


def decode(outputs: list[np.ndarray], threshold: float = 0.35) -> list[dict]:
    """NanoDet-Plus outputs (3 class maps N x 80, 3 box maps N x 32, any order) -> boxes in 416-px space."""
    flat = [o.reshape(o.shape[-2], o.shape[-1]) for o in outputs]
    cls = sorted([o for o in flat if o.shape[1] == 80], key=lambda o: -o.shape[0])
    reg = sorted([o for o in flat if o.shape[1] == 4 * REG], key=lambda o: -o.shape[0])
    dets = []
    for stride, c, r in zip(STRIDES, cls, reg):
        n = round(c.shape[0] ** 0.5)
        best, score = c.argmax(1), c.max(1)
        for i in np.nonzero(score >= threshold)[0]:
            bins = r[i].reshape(4, REG)
            e = np.exp(bins - bins.max(1, keepdims=True))
            dist = (e / e.sum(1, keepdims=True)) @ np.arange(REG) * stride
            cx, cy = (i % n) * stride + 0.5 * (stride - 1), (i // n) * stride + 0.5 * (stride - 1)
            x1, y1 = max(0.0, cx - dist[0]), max(0.0, cy - dist[1])
            x2, y2 = min(SIZE, cx + dist[2]), min(SIZE, cy + dist[3])
            if x2 - x1 >= 2 and y2 - y1 >= 2:
                dets.append({"cls": int(best[i]), "label": LABELS[best[i]], "score": float(score[i]),
                             "x": x1, "y": y1, "w": x2 - x1, "h": y2 - y1})
    return dets


def iou(a: dict, b: dict) -> float:
    x1, y1 = max(a["x"], b["x"]), max(a["y"], b["y"])
    x2, y2 = min(a["x"] + a["w"], b["x"] + b["w"]), min(a["y"] + a["h"], b["y"] + b["h"])
    inter = max(0.0, x2 - x1) * max(0.0, y2 - y1)
    u = a["w"] * a["h"] + b["w"] * b["h"] - inter
    return inter / u if u > 0 else 0.0


def nms(dets: list[dict], thr: float = 0.6) -> list[dict]:
    out: list[dict] = []
    for d in sorted(dets, key=lambda d: -d["score"]):
        if all(o["cls"] != d["cls"] or iou(o, d) <= thr for o in out):
            out.append(d)
    return out


class Things:
    def __init__(self, model: Path = NANODET):
        if not model.exists():
            raise FileNotFoundError(f"{model} is missing; run sh scripts/fetch-models.sh first")
        self.net = cv2.dnn.readNetFromONNX(str(model))

    def find(self, bgr: np.ndarray) -> list[dict]:
        """Objects in a BGR photo, boxes normalized 0..1 (like the app's worker)."""
        small = cv2.resize(bgr, (SIZE, SIZE), interpolation=cv2.INTER_AREA).astype(np.float32)
        blob = cv2.dnn.blobFromImage((small - MEAN) / STD)
        self.net.setInput(blob)
        outs = self.net.forward(self.net.getUnconnectedOutLayersNames())
        dets = nms(decode(list(outs)))[:12]
        return [{**d, "x": d["x"] / SIZE, "y": d["y"] / SIZE, "w": d["w"] / SIZE, "h": d["h"] / SIZE} for d in dets]


def draw_things(im: Image.Image, things: list[dict]) -> Image.Image:
    """Name tags and corner brackets (the app's "Name tags" look), people left alone."""
    im = im.copy()
    d = ImageDraw.Draw(im)
    W, H = im.size
    fs = max(12, min(28, round(min(W, H) * 0.035)))
    f = font(fs)
    for t in things:
        if t["label"] == "person":
            continue
        x1, y1, x2, y2 = t["x"] * W, t["y"] * H, (t["x"] + t["w"]) * W, (t["y"] + t["h"]) * H
        c = min(x2 - x1, y2 - y1) * 0.18
        for cx, cy, dx, dy in ((x1, y1, 1, 1), (x2, y1, -1, 1), (x1, y2, 1, -1), (x2, y2, -1, -1)):
            d.line([(cx + dx * c, cy), (cx, cy), (cx, cy + dy * c)], fill="white", width=max(2, fs // 7), joint="curve")
        l, top, r, b = d.textbbox((0, 0), t["label"], font=f)
        pw, ph = r - l + fs * 1.4, b - top + fs * 0.8
        px = min(max(4, (x1 + x2) / 2 - pw / 2), W - pw - 4)
        py = max(4, y1 - ph - fs * 0.4)
        d.rounded_rectangle((px, py, px + pw, py + ph), radius=ph / 2, fill=(255, 111, 174), outline="white", width=max(1, fs // 8))
        d.text((px + fs * 0.7 - l, py + fs * 0.4 - top), t["label"], fill="white", font=f)
    return im


# ---------------------------------------------------------------- contact sheet (Pillow)
def contact_sheet(rows: list[tuple[str, Image.Image, Image.Image]], title: str, cell: int = 320) -> Image.Image:
    pad, head, cap = 16, 48, 28
    sheet = Image.new("RGB", (pad * 3 + cell * 2, head + len(rows) * (cell + cap + pad) + pad), (245, 245, 247))
    d = ImageDraw.Draw(sheet)
    d.text((pad, 14), title, fill=(29, 29, 31), font=font(20))
    for i, (name, before, after) in enumerate(rows):
        y = head + i * (cell + cap + pad)
        for j, im in enumerate((before, after)):
            fit = ImageOps.pad(im, (cell, cell), Image.Resampling.LANCZOS, color=(232, 232, 237))
            sheet.paste(fit, (pad + j * (cell + pad), y))
        d.text((pad, y + cell + 6), f"{name} · before / after", fill=(80, 80, 85), font=font(14))
    return sheet


# ---------------------------------------------------------------- compare (scikit-image)
def compare(web: Path, py: Path, diff_path: Path | None = None) -> dict:
    """SSIM and PSNR between the web app's export and the Python output of the same photo."""
    from skimage.metrics import peak_signal_noise_ratio, structural_similarity
    from skimage.transform import resize

    a = np.asarray(Image.open(web).convert("RGB"))
    b = np.asarray(Image.open(py).convert("RGB"))
    if a.shape != b.shape:                       # e.g. different max edges: bring Python's to the web size
        b = (resize(b, a.shape, anti_aliasing=True, preserve_range=True)).round().clip(0, 255).astype(np.uint8)
    ssim, full = structural_similarity(a, b, channel_axis=2, data_range=255, full=True)
    psnr = peak_signal_noise_ratio(a, b, data_range=255)
    if diff_path is not None:
        heat = ((1 - full.mean(axis=2)).clip(0, 1) * 255).astype(np.uint8)
        Image.fromarray(cv2.applyColorMap(heat, cv2.COLORMAP_MAGMA)[:, :, ::-1]).save(diff_path)
    return {"ssim": round(float(ssim), 4), "psnr_db": round(float(psnr), 2) if np.isfinite(psnr) else float("inf"),
            "size": [int(a.shape[1]), int(a.shape[0])]}


# ---------------------------------------------------------------- CLI
def run_batch(a) -> int:
    recipe = L.load_recipe(a.recipe)
    files = sorted(p for p in a.input.iterdir() if p.suffix.lower() in EXTS)
    if not files:
        print(f"error: no photos in {a.input}", file=sys.stderr)
        return 2
    a.output.mkdir(parents=True, exist_ok=True)
    finder = Things() if a.things else None
    rows, report = [], []
    for f in files:
        im = open_photo(f, a.max_edge)
        out = to_pil(L.apply_recipe(recipe, to_bgr(im), warn=lambda m: None))
        entry = {"file": f.name, "size": list(out.size)}
        if finder:
            things = finder.find(to_bgr(im))
            out = draw_things(out, things)
            entry["things"] = [{"label": t["label"], "score": round(t["score"], 2)} for t in things]
        dest = a.output / f"{f.stem}.{a.format}"
        if a.format == "jpg":
            out.save(dest, quality=90, optimize=True, progressive=True)
        else:
            out.save(dest)
        rows.append((f.name, im, out))
        report.append(entry)
        extra = f"  things: {', '.join(t['label'] for t in entry.get('things', [])) or '-'}" if finder else ""
        print(f"{f.name} -> {dest.name} [{out.size[0]}x{out.size[1]}]{extra}")
    if a.sheet:
        names = " + ".join(l.get("style", "?") for l in recipe["layers"])
        contact_sheet(rows, f"LensLab Studio · {recipe.get('name') or 'recipe'} ({names})").save(a.output / "contact-sheet.png")
        print(f"contact sheet -> {a.output / 'contact-sheet.png'}")
    (a.output / "batch-report.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    return 0


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="Batch photos through a LensLab recipe (Pillow + OpenCV + scikit-image).")
    ap.add_argument("recipe", nargs="?", type=Path, help="recipe file (.lenslab.json)")
    ap.add_argument("input", nargs="?", type=Path, help="folder of photos")
    ap.add_argument("output", nargs="?", type=Path, help="folder for the results")
    ap.add_argument("--max-edge", type=int, default=2048, help="fit photos inside this many pixels (default 2048, like the app)")
    ap.add_argument("--format", choices=("png", "jpg"), default="png")
    ap.add_argument("--sheet", action="store_true", help="also write contact-sheet.png (before / after)")
    ap.add_argument("--things", action="store_true", help="find objects with NanoDet-Plus and add name tags, like the app's Things")
    ap.add_argument("--compare", nargs=2, type=Path, metavar=("WEB", "PY"), help="SSIM / PSNR between the app's export and a Python output")
    ap.add_argument("--diff", type=Path, help="with --compare: write a difference heat map")
    a = ap.parse_args(argv)
    try:
        if a.compare:
            print(json.dumps(compare(a.compare[0], a.compare[1], a.diff)))
            return 0
        if not (a.recipe and a.input and a.output):
            ap.error("give RECIPE IN_DIR OUT_DIR, or --compare WEB PY")
        return run_batch(a)
    except (OSError, ValueError) as e:
        print(f"error: {e}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
