#!/usr/bin/env python3
"""Apply a LensLab Studio recipe to a photo with OpenCV for Python (H-contract §3d).

    python lenslab_recipe.py recipe.lenslab.json in.jpg out.png [--max-edge 2048]

A recipe is the JSON the browser app downloads ("Download File" / "Copy Link"): the filter layers,
bottom to top, each with Detail and Contrast sliders (0-100) and a Strength (0-100 %). This script
re-implements the eight required styles with cv2 + numpy using the same slider mapping as
src/styles.js:

    pencil, ink, charcoal, sepia, noir, pixel, blueprint, linework

Other styles, and the Lab effects that need the browser (Person & background, Face sparkle, Ghost
trails, Living grain), are skipped with a warning. The output is close to the web app, not
bit-exact: noise is seeded differently and OpenCV builds differ slightly.

If the `jsonschema` package is installed the recipe is validated against
recipes/recipe.schema.json first.
"""
from __future__ import annotations

import argparse
import json
import math
import sys
from pathlib import Path

import cv2
import numpy as np

SUPPORTED = ("pencil", "ink", "charcoal", "sepia", "noir", "pixel", "blueprint", "linework")
SCHEMA = Path(__file__).resolve().parent.parent / "recipes" / "recipe.schema.json"


# ---------------------------------------------------------------- helpers (as in src/styles.js)
def slider(v, default=50.0) -> float:
    try:
        n = float(v)
    except (TypeError, ValueError):
        return default
    return default if math.isnan(n) else min(100.0, max(0.0, n))


def lerp100(t: float, a: float, b: float) -> float:
    return a + (b - a) * (t / 100.0)


def odd(n: float, minimum: int = 1) -> int:
    k = int(round(n))
    if k % 2 == 0:
        k += 1
    return max(minimum, k)


def scale_of(w: int, h: int) -> float:
    """Sizes are given in 800-px units, like the web app."""
    return max(w, h) / 800.0


def gray_of(rgb: np.ndarray) -> np.ndarray:
    return cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)


def gray_to_rgb(g: np.ndarray) -> np.ndarray:
    return cv2.cvtColor(np.clip(g, 0, 255).astype(np.uint8), cv2.COLOR_GRAY2RGB)


def gauss(img: np.ndarray, sigma: float) -> np.ndarray:
    k = odd(sigma * 6 + 1, 3)
    return cv2.GaussianBlur(img, (k, k), sigma)


def radial(w: int, h: int) -> np.ndarray:
    """(dx^2 + dy^2) / 2 with dx, dy in -1..1: 0 at the centre, 1 in the corners."""
    x = np.linspace(-1, 1, w, dtype=np.float32) if w > 1 else np.zeros(1, np.float32)
    y = np.linspace(-1, 1, h, dtype=np.float32) if h > 1 else np.zeros(1, np.float32)
    return (x[None, :] ** 2) / 2 + (y[:, None] ** 2) / 2


def luma(rgb: np.ndarray) -> np.ndarray:
    r, g, b = (rgb[..., i].astype(np.int32) for i in range(3))
    return (77 * r + 150 * g + 29 * b) >> 8


def tri(rng: np.random.Generator, shape) -> np.ndarray:
    """Triangular noise in -1..1 (sum of two uniforms), like the web app's tri()."""
    return rng.random(shape, dtype=np.float32) + rng.random(shape, dtype=np.float32) - 1


# ---------------------------------------------------------------- styles: (rgb uint8, params) -> rgb uint8
def pencil(rgb, p):
    blur_k = odd(lerp100(p["detail"], 51, 5), 3)
    c = p["contrast"]
    alpha = lerp100(c * 2, 0.6, 1.2) if c <= 50 else lerp100((c - 50) * 2, 1.2, 2.5)
    gray = gray_of(rgb)
    inv_blur = 255 - cv2.GaussianBlur(255 - gray, (blur_k, blur_k), 0)
    dodge = cv2.divide(gray, inv_blur, scale=256)
    out = dodge.astype(np.float32) * alpha + 255 * (1 - alpha)
    return gray_to_rgb(out)


def ink(rgb, p):
    smooth = cv2.medianBlur(gray_of(rgb), 5)
    if p.get("mode") == "fill":
        block = odd(lerp100(p["detail"], 31, 5), 3)
        C = lerp100(p["contrast"], 2, 12)
        return gray_to_rgb(cv2.adaptiveThreshold(smooth, 255, cv2.ADAPTIVE_THRESH_MEAN_C, cv2.THRESH_BINARY, block, C))
    t1 = lerp100(p["detail"], 150, 20)
    edges = cv2.Canny(smooth, t1, 2.5 * t1)
    lw = 1 if p["contrast"] < 34 else 2 if p["contrast"] < 67 else 3
    if lw > 1:
        edges = cv2.dilate(edges, np.ones((lw, lw), np.uint8))
    return gray_to_rgb(255 - edges)


def charcoal(rgb, p, rng):
    t1 = lerp100(p["detail"], 120, 15)
    stroke_k = 2 if p["detail"] > 70 else 3
    beta = lerp100(p["contrast"], 0.4, 1.0)
    tone_beta = lerp100(p["contrast"], 70, 100)
    gray = gray_of(rgb)
    g = cv2.GaussianBlur(gray, (3, 3), 0)
    thick = cv2.dilate(cv2.Canny(g, t1, 2 * t1), np.ones((stroke_k, stroke_k), np.uint8))
    smudge = cv2.GaussianBlur(thick, (3, 3), 0).astype(np.float32)
    tone = np.clip(gray.astype(np.float32) * 0.6 + tone_beta, 0, 255)
    drawn = np.clip(tone - beta * smudge, 0, 255)
    grain = 128 + np.round((rng.random(gray.shape, dtype=np.float32) - 0.5) * 96)
    return gray_to_rgb(drawn + (grain - 128) * 0.12)


def sepia(rgb, p, rng):
    age = lerp100(p["detail"], 0, 1)
    grain, lift, vignette = 4 + 24 * age, 10 + 30 * age, 0.2 + 0.4 * age
    tone = lerp100(p["contrast"], 0.3, 1.0)
    h, w = rgb.shape[:2]
    S = scale_of(w, h)
    px = gauss(rgb, max(0.5, (0.5 + 0.8 * age) * S))
    L = luma(px)
    stops = np.array([[20, 12, 6], [150, 108, 66], [250, 238, 212]], np.float32)
    t = np.arange(256, dtype=np.float32) / 255
    lo = t < 0.5
    u = np.where(lo, t * 2, (t - 0.5) * 2)[:, None]
    lut = np.where(lo[:, None], stops[0] + (stops[1] - stops[0]) * u, stops[1] + (stops[2] - stops[1]) * u)  # 256x3
    col = L[..., None].astype(np.float32) * (1 - tone) + lut[L] * tone
    v = 1 - vignette * radial(w, h)
    n = tri(rng, (h, w)) * grain
    out = (lift + col * (1 - lift / 255)) * v[..., None] + n[..., None]
    out = np.clip(out, 0, 255)
    # scratches and dust, as in the web app (positions differ: different RNG)
    for _ in range(round(14 * age)):
        x = rng.random() * w
        y0, length = int(rng.random() * h * 0.6), int((0.2 + 0.8 * rng.random()) * h)
        drift, a, add = (rng.random() - 0.5) * 0.02, 0.25 + 0.5 * rng.random(), 60 + 50 * rng.random()
        for y in range(y0, min(h, y0 + length)):
            xi = int(x)
            if 0 <= xi < w:
                out[y, xi:xi + max(1, round(S))] += add * a
            x += drift
    for _ in range(round(60 * age)):
        cx, cy, r = rng.random() * w, rng.random() * h, (0.5 + rng.random() * 1.5) * S
        dark, a = rng.random() < 0.6, 0.4 + 0.5 * rng.random()
        x0, x1 = max(0, int(cx - r)), min(w, int(math.ceil(cx + r)) + 1)
        y0, y1 = max(0, int(cy - r)), min(h, int(math.ceil(cy + r)) + 1)
        if x0 >= x1 or y0 >= y1:
            continue
        yy, xx = np.mgrid[y0:y1, x0:x1]
        m = ((xx - cx) ** 2 + (yy - cy) ** 2 <= r * r)[..., None]
        patch = out[y0:y1, x0:x1]
        target = patch * 0.3 if dark else np.full_like(patch, 240)
        out[y0:y1, x0:x1] = np.where(m, patch + (target - patch) * a, patch)
    return np.clip(out, 0, 255).astype(np.uint8)


def noir(rgb, p, rng):
    grain_amt, gain, vignette = lerp100(p["detail"], 0, 1), lerp100(p["contrast"], 1, 12), 0.5
    h, w = rgb.shape[:2]
    S = scale_of(w, h)
    sg = lambda t: 1 / (1 + np.exp(-gain * (t - 0.5)))
    t = np.arange(256, dtype=np.float32) / 255
    curve = np.clip(((sg(t) - sg(0)) / (sg(1) - sg(0)) - 0.04) / 0.96, 0, 1) * 255
    v = curve[gray_of(rgb)] * (1 - vignette * radial(w, h))
    if grain_amt > 0:
        noise = (128 + np.round(tri(rng, (h, w)) * 60 * grain_amt)).astype(np.uint8)
        g = gauss(noise, max(0.5, 0.6 * S)).astype(np.float32)
        tt = v / 255
        v = v + (g - 128) * 0.9 * (4 * tt * (1 - tt) + 0.3)
    return gray_to_rgb(v)


def pixel(rgb, p):
    block = lerp100(p["detail"], 2, 24)
    levels = max(2, round(16 * (2 / 16) ** (p["contrast"] / 100)))
    h, w = rgb.shape[:2]
    b = max(1.0, block * scale_of(w, h))
    sw, sh = max(1, round(w / b)), max(1, round(h / b))
    small = cv2.resize(rgb, (sw, sh), interpolation=cv2.INTER_AREA).astype(np.float32)
    L = luma(small.astype(np.uint8))[..., None].astype(np.float32)
    sat = np.clip(np.round(L + (small - L) * 1.2), 0, 255).astype(np.int32)
    t = np.arange(256, dtype=np.float32) / 255
    q = np.round(np.round(np.clip((t - 0.5) * 1.05 + 0.5, 0, 1) * (levels - 1)) / (levels - 1) * 255)
    return cv2.resize(q[sat].astype(np.uint8), (w, h), interpolation=cv2.INTER_NEAREST)


def blueprint(rgb, p, rng):
    blk, C, t1 = lerp100(p["detail"], 31, 7), lerp100(p["detail"], 14, 4), lerp100(p["detail"], 140, 30)
    grid_on, spacing = p["contrast"] > 0, lerp100(p["contrast"], 80, 12)
    h, w = rgb.shape[:2]
    S = scale_of(w, h)
    smooth = cv2.medianBlur(gray_of(rgb), 5)
    fill = cv2.adaptiveThreshold(smooth, 255, cv2.ADAPTIVE_THRESH_MEAN_C, cv2.THRESH_BINARY_INV, odd(max(3, blk * max(1, S)), 3), C)
    edges = cv2.Canny(smooth, t1, 2.5 * t1)
    lines = np.maximum(edges.astype(np.float32), fill.astype(np.float32) * 0.55).astype(np.uint8)
    soft = gauss(lines, max(0.5, 0.6 * S)).astype(np.float32) / 255
    mw, mh = max(2, round(w / (40 * S))), max(2, round(h / (40 * S)))
    coarse = (128 + np.round(tri(rng, (mh, mw)) * 100)).astype(np.uint8)
    mott = cv2.resize(coarse, (w, h), interpolation=cv2.INTER_LINEAR).astype(np.float32)
    grid = np.zeros((h, w), np.float32)
    if grid_on:
        sp, half = max(4.0, spacing * S), max(0.5, 0.45 * S)

        def marks(n):
            x = np.arange(n, dtype=np.float32)
            i = np.round(x / sp)
            on = np.abs(x - i * sp) < half
            return np.where(on, np.where(i % 5 == 0, 0.26, 0.14), 0.0).astype(np.float32)
        grid = np.maximum(marks(w)[None, :], marks(h)[:, None])
    base, ink_c = np.array([18, 56, 104], np.float32), np.array([232, 242, 250], np.float32)
    mo = (1 + (mott - 128) / 128 * 0.15)[..., None]
    a = np.maximum(soft * 0.95, grid)[..., None]
    out = base * mo + (ink_c - base * mo) * a + tri(rng, (h, w))[..., None] * 4
    return np.clip(out, 0, 255).astype(np.uint8)


def linework(rgb, p):
    t1, min_len = lerp100(p["detail"], 120, 25), lerp100(p["detail"], 140, 14)
    weight = lerp100(p["contrast"], 1.2, 5)
    h, w = rgb.shape[:2]
    S = scale_of(w, h)
    smooth = cv2.bilateralFilter(gray_of(rgb), 5, 60, 5)
    joined = cv2.dilate(cv2.Canny(smooth, t1, 2.5 * t1), np.ones((2, 2), np.uint8))
    kc = odd(7 * S, 3)
    closed = cv2.erode(cv2.dilate(joined, np.ones((kc, kc), np.uint8)), np.ones((kc, kc), np.uint8))
    canvas = np.full((h, w), 255, np.uint8)
    outer_t = max(1, round(weight * S))
    inner_t = max(1, round(outer_t * 0.4))
    min_pts = min_len * S
    for src, mode, minimum, thick in ((joined, cv2.RETR_LIST, min_pts, inner_t), (closed, cv2.RETR_EXTERNAL, min_pts * 2, outer_t)):
        contours, _ = cv2.findContours(src, mode, cv2.CHAIN_APPROX_NONE)
        for c in contours:
            if len(c) >= minimum:
                cv2.drawContours(canvas, [c], -1, 0, thick, cv2.LINE_AA)
    return gray_to_rgb(canvas)


def apply_style(style, rgb, params, rng):
    p = {"detail": slider(params.get("detail")), "contrast": slider(params.get("contrast")), "mode": params.get("mode")}
    if style == "pencil":
        return pencil(rgb, p)
    if style == "ink":
        return ink(rgb, p)
    if style == "charcoal":
        return charcoal(rgb, p, rng)
    if style == "sepia":
        return sepia(rgb, p, rng)
    if style == "noir":
        return noir(rgb, p, rng)
    if style == "pixel":
        return pixel(rgb, p)
    if style == "blueprint":
        return blueprint(rgb, p, rng)
    if style == "linework":
        return linework(rgb, p)
    raise KeyError(style)


# ---------------------------------------------------------------- recipe handling
def load_recipe(path: Path) -> dict:
    data = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(data, dict) or not isinstance(data.get("layers"), list) or not 1 <= len(data["layers"]) <= 3:
        raise ValueError("That isn't a LensLab recipe (it needs 1-3 layers).")
    if isinstance(data.get("v"), int) and data["v"] > 1:
        raise ValueError("This recipe was made with a newer version of LensLab Studio.")
    try:
        import jsonschema  # optional
    except ImportError:
        jsonschema = None
    if jsonschema is not None and SCHEMA.exists():
        jsonschema.validate(data, json.loads(SCHEMA.read_text(encoding="utf-8")))
    return data


def apply_recipe(recipe: dict, bgr: np.ndarray, warn=lambda m: print(f"warning: {m}", file=sys.stderr)) -> np.ndarray:
    """Return the filtered BGR image. Layers are applied bottom to top, each blended by strength."""
    rng = np.random.default_rng(0x5EED1234)
    for key, label in (("split", "Person & background"), ("overlays", "Face sparkle"), ("trails", "Ghost trails")):
        if isinstance(recipe.get(key), dict) and recipe[key].get("on"):
            warn(f"{label} needs the browser app; skipped (filters still applied to the whole photo).")
    if isinstance(recipe.get("grain"), dict) and recipe["grain"].get("living"):
        warn("Living grain only moves in Live and videos; a still photo is unchanged.")
    cur = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)
    for layer in recipe["layers"]:
        style = layer.get("style")
        if style == "none":                      # No filter (Wave M): the photo as it is
            continue
        if style not in SUPPORTED:
            warn(f"style '{style}' is not in the Python bridge yet ({', '.join(SUPPORTED)}); skipped.")
            continue
        strength = slider(layer.get("strength", 100), 100) / 100
        filtered = apply_style(style, cur, layer.get("params") or {}, rng)
        cur = filtered if strength >= 1 else cv2.addWeighted(cur, 1 - strength, filtered, strength, 0)
    return cv2.cvtColor(cur, cv2.COLOR_RGB2BGR)


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="Apply a LensLab Studio recipe with OpenCV for Python.")
    ap.add_argument("recipe", type=Path, help="recipe file (.lenslab.json)")
    ap.add_argument("input", type=Path, help="input image")
    ap.add_argument("output", type=Path, help="output image (.png or .jpg)")
    ap.add_argument("--max-edge", type=int, default=2048, help="downscale so the long edge is at most this (default 2048, like the app)")
    a = ap.parse_args(argv)
    try:
        recipe = load_recipe(a.recipe)
    except Exception as e:  # noqa: BLE001 - message for the user
        print(f"error: {e}", file=sys.stderr)
        return 2
    img = cv2.imread(str(a.input), cv2.IMREAD_COLOR)
    if img is None:
        print(f"error: couldn't read image {a.input}", file=sys.stderr)
        return 2
    h, w = img.shape[:2]
    s = min(1.0, a.max_edge / max(h, w))
    if s < 1:
        img = cv2.resize(img, (round(w * s), round(h * s)), interpolation=cv2.INTER_AREA)
    out = apply_recipe(recipe, img)
    if not cv2.imwrite(str(a.output), out):
        print(f"error: couldn't write {a.output}", file=sys.stderr)
        return 2
    names = " + ".join(l.get("style", "?") for l in recipe["layers"])
    print(f"{recipe.get('name') or 'recipe'} ({names}) -> {a.output}  [{out.shape[1]}x{out.shape[0]}]")
    return 0


if __name__ == "__main__":
    sys.exit(main())
