#!/usr/bin/env python3
"""scikit-image self test using only current (non-deprecated) APIs.

Every DeprecationWarning / FutureWarning raised by skimage is turned into an error, so this
script also proves the skill's recipes are deprecation-free on the installed version.
Run: python smoke_test.py
"""
import sys
import warnings

import numpy as np

warnings.filterwarnings("error", category=DeprecationWarning, module=r"skimage.*")
warnings.filterwarnings("error", category=FutureWarning, module=r"skimage.*")
# SciPy deprecations triggered inside skimage internals are not something calling code can fix:
warnings.filterwarnings("ignore", message=r".*SciPy.*")

import skimage as ski  # noqa: E402
from skimage import (color, data, exposure, feature, filters, measure,  # noqa: E402
                     morphology, restoration, segmentation, transform, util)


def check(name, cond):
    print(f"  {'ok ' if cond else 'FAIL'} {name}")
    if not cond:
        raise AssertionError(name)


def main():
    print("scikit-image", ski.__version__)

    # dtype conventions
    coins = data.coins()                                   # uint8 gray
    f = util.img_as_float(coins)
    check("img_as_float -> float in [0,1]", f.dtype == np.float64 and 0 <= f.min() and f.max() <= 1)
    check("img_as_ubyte round trip", util.img_as_ubyte(f).dtype == np.uint8)

    # color
    astro = data.astronaut()                               # RGB uint8 (H, W, 3)
    gray = color.rgb2gray(astro)
    check("rgb2gray -> float 2D", gray.ndim == 2 and gray.dtype.kind == "f")
    hsv = color.rgb2hsv(astro)
    check("rgb2hsv shape", hsv.shape == astro.shape)

    # filters + threshold + morphology + labeling (the classic counting pipeline)
    smooth = filters.gaussian(coins, sigma=1, preserve_range=False)
    t = filters.threshold_otsu(smooth)
    mask = smooth > t
    mask = morphology.opening(mask, morphology.disk(2))     # binary_opening is deprecated in 0.26
    mask = morphology.remove_small_objects(mask, max_size=100)   # max_size replaces min_size in 0.26
    mask = morphology.remove_small_holes(mask, max_size=100)     # max_size replaces area_threshold in 0.26
    mask = segmentation.clear_border(mask)
    labels = measure.label(mask)
    props = measure.regionprops_table(labels, intensity_image=coins,
                                      properties=("label", "area", "centroid", "eccentricity",
                                                  "intensity_mean", "intensity_median"))
    n = labels.max()
    print("    coins found:", n)
    check("coins counted (expect ~20)", 15 <= n <= 30)
    check("regionprops_table has intensity_median (0.26)", "intensity_median" in props)

    # footprints (square/rectangle/cube deprecated in 0.25)
    fp = morphology.footprint_rectangle((5, 5))
    check("footprint_rectangle", fp.shape == (5, 5))

    # edges / features
    edges = feature.canny(gray, sigma=2)
    check("canny edges", edges.any())
    sob = filters.sobel(gray)
    check("sobel", sob.shape == gray.shape)
    pk = feature.peak_local_max(filters.gaussian(gray, 3), min_distance=20, num_peaks=5)
    check("peak_local_max", len(pk) > 0)

    # watershed on touching objects
    from scipy import ndimage as ndi
    dist = ndi.distance_transform_edt(mask)
    coords = feature.peak_local_max(dist, min_distance=7, labels=labels)
    markers = np.zeros(dist.shape, dtype=int)
    markers[tuple(coords.T)] = np.arange(1, len(coords) + 1)
    ws = segmentation.watershed(-dist, markers, mask=mask)
    check("watershed", ws.max() >= n)

    # superpixels
    sp = segmentation.slic(astro, n_segments=200, compactness=10, start_label=1)
    check("slic superpixels", sp.max() > 50)

    # exposure
    eq = exposure.equalize_adapthist(coins, clip_limit=0.03)
    check("CLAHE", eq.dtype.kind == "f")

    # transforms + new from_estimate API (0.26)
    rot = transform.rotate(astro, 30, resize=True)
    check("rotate", rot.ndim == 3)
    small = transform.resize(astro, (256, 256), anti_aliasing=True)
    check("resize", small.shape[:2] == (256, 256))
    src = np.array([[0, 0], [100, 0], [100, 100], [0, 100]], float)
    dst = src @ np.array([[0.9, 0.1], [-0.1, 0.9]]) + [20, 5]
    tf = transform.AffineTransform.from_estimate(src, dst)     # replaces AffineTransform(); tf.estimate()
    check("AffineTransform.from_estimate", bool(tf) and np.allclose(tf(src), dst, atol=1e-6))
    warped = transform.warp(astro, tf.inverse)
    check("warp with inverse", warped.shape == astro.shape)

    # robust model fitting with RANSAC
    rng = np.random.default_rng(0)
    t_ = np.linspace(0, 2 * np.pi, 100)
    pts = np.column_stack([50 + 20 * np.cos(t_), 40 + 20 * np.sin(t_)]) + rng.normal(0, 0.3, (100, 2))
    pts[::10] += rng.uniform(-30, 30, (10, 2))                    # outliers
    model, inliers = measure.ransac(pts, measure.CircleModel, min_samples=3, residual_threshold=1.5)
    check("RANSAC CircleModel center ~ (50,40), r ~ 20",
          np.allclose(model.center, (50, 40), atol=1.5) and abs(model.radius - 20) < 1.5)

    # restoration
    noisy = util.random_noise(util.img_as_float(coins), var=0.01, rng=0)
    den = restoration.denoise_tv_chambolle(noisy, weight=0.1)
    check("denoise_tv_chambolle", den.shape == coins.shape)

    # comparison metrics
    from skimage.metrics import peak_signal_noise_ratio, structural_similarity
    psnr = peak_signal_noise_ratio(util.img_as_float(coins), den, data_range=1.0)
    ssim = structural_similarity(util.img_as_float(coins), den, data_range=1.0)
    print(f"    denoise PSNR {psnr:.1f} dB, SSIM {ssim:.3f}")
    check("metrics", psnr > 20 and 0 < ssim <= 1)

    # HOG features
    hog_vec = feature.hog(gray, orientations=9, pixels_per_cell=(16, 16), cells_per_block=(2, 2))
    check("HOG vector", hog_vec.ndim == 1 and hog_vec.size > 0)

    print("ALL CHECKS PASSED")


if __name__ == "__main__":
    try:
        main()
    except (AssertionError, Warning) as e:
        print("FAILED:", type(e).__name__, e)
        sys.exit(1)
