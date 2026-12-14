---
name: scikit-image
description: Scientific image analysis in Python with scikit-image (skimage 0.26) - segmentation, thresholding, morphology, labeling and measuring regions, edges, features, geometric transforms, restoration, and image quality metrics. Use for counting/measuring objects, cleanup and analysis pipelines on NumPy images.
---

> **In LensLab Studio:** used by the Python bridge's `--compare` (SSIM/PSNR between the web app's output and Python's).

# scikit-image (skimage) — verified against scikit-image.org

Verified 2026-12-05. Current release: **scikit-image 0.26.0** (Dec 20, 2025). Requires **Python ≥ 3.11**, NumPy ≥ 1.24,
SciPy ≥ 1.11.4, Pillow ≥ 10.1, imageio ≥ 2.33. Sources: `references/sources.md`.

Install: `pip install scikit-image` (add `--break-system-packages` in Claude's cloud workspace). Import name is `skimage`.
Optional extras: `PyWavelets` (needed by `restoration.estimate_sigma` / `denoise_wavelet`), `pooch` (large sample datasets),
`matplotlib` (plots), `pandas` (tables from `regionprops_table`). Install them when a recipe needs them.
Prove the install and every recipe below: `python scripts/smoke_test.py` (fails on any skimage deprecation warning).

## When to choose skimage (vs OpenCV / Pillow)
- **skimage**: measurement and analysis — label objects, measure area/eccentricity/intensity, watershed, superpixels,
  robust model fitting (RANSAC), restoration, SSIM/PSNR. Clean, NumPy-native, works on 2D, 3D and N-D arrays.
- **OpenCV**: speed, video, camera, DNN, real-time. **Pillow**: file formats, EXIF, thumbnails, drawing graphics.
- They interoperate: all three use NumPy arrays. Watch the color order (OpenCV = BGR) and dtype ranges (below).

## The 4 conventions that cause 90% of skimage bugs
1. **Color order is RGB** (OpenCV is BGR). From OpenCV: `img_rgb = img_bgr[..., ::-1]` or `cv2.cvtColor(..., cv2.COLOR_BGR2RGB)`.
2. **Coordinates are (row, col)** = (y, x). `regionprops` centroid is `(row, col)`; `peak_local_max` returns `[[row, col], ...]`.
3. **dtype ranges:** float images are expected in **[0, 1]** (or [-1, 1]); uint8 in [0, 255]. Many functions return
   float64 even when given uint8 (`gaussian`, `rgb2gray`, `resize`, `rotate`, `equalize_adapthist`).
   Convert explicitly: `util.img_as_float(x)`, `util.img_as_ubyte(x)` (clips + rescales; errors on out-of-range floats).
   Never `astype(np.uint8)` a [0,1] float — you get an all-black image.
4. **Channels:** functions that accept color take `channel_axis=-1` (the old `multichannel=` argument is gone).

## Current-API rules (0.25/0.26 deprecations — do not write the old form)
| Old (deprecated) | Write this |
|---|---|
| `morphology.binary_erosion/dilation/opening/closing` | `morphology.erosion/dilation/opening/closing` (work on bool) |
| `remove_small_objects(mask, min_size=64)` | `remove_small_objects(mask, max_size=64)` — removes objects **≤** max_size |
| `remove_small_holes(mask, area_threshold=64)` | `remove_small_holes(mask, max_size=64)` |
| `morphology.square(5)`, `rectangle(3,5)`, `cube(3)` | `morphology.footprint_rectangle((5, 5))` / `((3, 5))` / `((3, 3, 3))` |
| `tf = AffineTransform(); tf.estimate(src, dst)` | `tf = transform.AffineTransform.from_estimate(src, dst)`; `if not tf: ...` (falsy on failure) |
| `CircleModel(); m.estimate(pts); m.params` | `m = CircleModel.from_estimate(pts)`; use `m.center`, `m.radius` (Ellipse: `center, ax_lens, theta`; Line: `origin, direction`) |
| Positional args to transform constructors | Keyword-only: `AffineTransform(scale=..., rotation=..., translation=...)` |
| `io.imshow`, `io.show` | matplotlib `plt.imshow` (or save the file) |
| `io.use_plugin(...)` | Plugin system is deprecated; just use `io.imread` / `io.imsave` (imageio backend) or `imageio.v3` |
| `feature.plot_matches` | `feature.plot_matched_features` |
| `morphology.skeletonize_3d` | `morphology.skeletonize` (handles 3D) |
| `rolling_ball(num_threads=)`, `cycle_spin(num_workers=)` | `workers=` |
| Old regionprops names (`'area_bbox'` style aliases like `filled_area`, `max_intensity`) | Current names: `area`, `area_filled`, `intensity_max`, `intensity_mean`, `intensity_median` (new in 0.26), `axis_major_length` |

Known noise: with SciPy ≥ 1.18, `measure.ransac`/`CircleModel` emit a SciPy `minkowski_distance` DeprecationWarning
from inside skimage. Harmless; if a future SciPy 1.20 breaks it, pin `scipy<1.20` until skimage updates.

## The core pipeline: segment → label → measure
```python
import numpy as np
from skimage import io, color, filters, morphology, measure, segmentation, util

img = io.imread("cells.png")                       # RGB/RGBA/gray uint8
if img.ndim == 3:
    img = color.rgb2gray(img[..., :3])            # drop alpha first; result float in [0, 1]
smooth = filters.gaussian(img, sigma=1)
mask = smooth > filters.threshold_otsu(smooth)    # or threshold_li / threshold_local(img, block_size=35)
mask = morphology.opening(mask, morphology.disk(2))
mask = morphology.remove_small_objects(mask, max_size=50)
mask = segmentation.clear_border(mask)
labels = measure.label(mask, connectivity=2)
table = measure.regionprops_table(labels, intensity_image=img,
        properties=("label", "area", "centroid", "eccentricity", "perimeter", "intensity_mean", "bbox"))
# pandas.DataFrame(table) for a tidy table; labels.max() is the object count
overlay = color.label2rgb(labels, image=img, bg_label=0, alpha=0.3)   # float RGB for visualization
io.imsave("overlay.png", util.img_as_ubyte(overlay))
```
Touching objects (coins, cells): distance transform + `feature.peak_local_max` markers + `segmentation.watershed`
— full recipe in `references/recipes.md`.

## Where things live (module map)
`io` read/write · `color` conversions, `label2rgb` · `exposure` histogram/contrast · `filters` smoothing, edges, thresholds ·
`feature` canny, corners, blobs, HOG, ORB/SIFT, template matching · `morphology` footprints, open/close, skeleton,
remove_small_* · `segmentation` watershed, slic, felzenszwalb, chan_vese, random_walker, active_contour ·
`measure` label, regionprops, find_contours, ransac, models · `transform` resize/rescale/rotate/warp, Hough, pyramids ·
`restoration` denoise, deconvolution, inpaint, rolling_ball · `registration` phase_cross_correlation, optical_flow_tvl1 ·
`metrics` PSNR, SSIM, MSE · `util` dtype conversion, noise, crop, montage · `draw` shapes into arrays · `data` sample images.

## Environment notes
- **Claude (cloud):** works fully (CPU only, no display). Save plots/overlays to files and send them. Sample images
  (`data.coins()`, `data.astronaut()`) ship with the package; a few large datasets download via `pooch` and may be blocked.
- **Claude Code on the Mac:** same code; use matplotlib windows or napari for interactive viewing.
- Big images: work on `transform.rescale(img, 0.5, anti_aliasing=True)` first; most functions are N-D and scale with pixel count.

## Files in this skill
- `references/recipes.md` — watershed, superpixels, edges/corners/blobs, Hough lines/circles, registration, denoising, HOG features, RANSAC fitting, 3D tips.
- `references/sources.md` — official pages used.
- `scripts/smoke_test.py` — exercises every recipe with deprecation warnings set to errors.
