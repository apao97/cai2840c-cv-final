# scikit-image recipes (0.26, current API only)

All imports: `import numpy as np; from scipy import ndimage as ndi; from skimage import ...`.
Images are RGB, (row, col) coordinates, float in [0, 1] unless noted.

## Separate touching objects — watershed
```python
from skimage import feature, measure, segmentation
dist = ndi.distance_transform_edt(mask)                       # mask: bool foreground
coords = feature.peak_local_max(dist, min_distance=7, labels=measure.label(mask))
markers = np.zeros(dist.shape, dtype=int)
markers[tuple(coords.T)] = np.arange(1, len(coords) + 1)
labels = segmentation.watershed(-dist, markers, mask=mask)
```
Tune `min_distance` to roughly the object radius. Gradient-based alternative: `watershed(filters.sobel(img), markers)`.

## Superpixels and region-based segmentation
- `segmentation.slic(img_rgb, n_segments=250, compactness=10, start_label=1)` — `channel_axis=None` for gray.
- `segmentation.felzenszwalb(img_rgb, scale=100, sigma=0.5, min_size=50)`
- `segmentation.quickshift(img_rgb, kernel_size=3, max_dist=6, ratio=0.5)`
- Boundaries overlay: `segmentation.mark_boundaries(img_rgb, labels)`
- Active contour (snake): `segmentation.active_contour(filters.gaussian(gray, 3), init_rc_points, alpha=0.015, beta=10, gamma=0.001)` — points are (row, col)
- Level sets: `segmentation.chan_vese(gray, mu=0.25)`, `segmentation.morphological_chan_vese(gray, num_iter=35)`
- Random walker (seeded): `segmentation.random_walker(data, markers, beta=10)`

## Thresholds (pick by image)
`filters.threshold_otsu` (bimodal) · `threshold_li` (low-contrast) · `threshold_yen` · `threshold_triangle` (one peak) ·
`threshold_local(img, block_size=35, offset=0.01)` (uneven lighting, returns an array) · `threshold_multiotsu(img, classes=3)` → `np.digitize(img, bins=thresholds)`.
Compare quickly: `filters.try_all_threshold(img)` returns a matplotlib figure.

## Edges, corners, blobs, lines, circles
```python
from skimage import feature, filters, transform
edges = feature.canny(gray, sigma=2, low_threshold=0.1, high_threshold=0.3)
mag = filters.sobel(gray)                                # also scharr, prewitt, roberts, farid
corners = feature.corner_peaks(feature.corner_harris(gray), min_distance=5, threshold_rel=0.02)
blobs = feature.blob_log(gray, max_sigma=30, num_sigma=10, threshold=0.1)   # rows: (r, c, sigma); radius ≈ sigma*sqrt(2)
# also blob_dog, blob_doh
h, angles, dists = transform.hough_line(edges)
for _, angle, dist in zip(*transform.hough_line_peaks(h, angles, dists)): ...
radii = np.arange(15, 40, 2)
hc = transform.hough_circle(edges, radii)
accums, cx, cy, rad = transform.hough_circle_peaks(hc, radii, total_num_peaks=5)
segs = transform.probabilistic_hough_line(edges, threshold=10, line_length=30, line_gap=3)
```

## Contours as polygons and shape measurement
`measure.find_contours(gray, level=0.5)` → list of (N, 2) (row, col) arrays.
`measure.approximate_polygon(contour, tolerance=2.5)`, `measure.subdivide_polygon`.
Region properties (current names): `area, area_bbox, area_convex, area_filled, axis_major_length, axis_minor_length,
bbox, centroid, centroid_weighted, eccentricity, equivalent_diameter_area, euler_number, extent, feret_diameter_max,
intensity_max, intensity_mean, intensity_median, intensity_min, intensity_std, label, moments_hu, orientation,
perimeter, perimeter_crofton, solidity`.
Custom property: `regionprops_table(labels, img, extra_properties=(my_fn,))` where `def my_fn(regionmask, intensity): ...`.
Physical units: `regionprops(labels, spacing=(0.5, 0.5))` (µm per pixel) scales area/length measurements.

## Morphology
Footprints: `morphology.disk(r)`, `diamond(r)`, `ellipse(w, h)`, `octagon(m, n)`, `star(a)`, `ball(r)` (3D),
`footprint_rectangle((rows, cols[, planes]))`.
Ops: `erosion, dilation, opening, closing, white_tophat, black_tophat` (bool or gray), `area_opening`, `area_closing`,
`reconstruction(seed, mask, method="dilation")`, `skeletonize(mask)`, `medial_axis(mask, return_distance=True)`,
`convex_hull_image(mask)`, `remove_small_objects(mask, max_size=N)`, `remove_small_holes(mask, max_size=N)`,
`remove_objects_by_distance(labels, min_distance)`, `flood_fill(img, seed_rc, new_value, tolerance=0.1)`.

## Exposure / contrast
`exposure.equalize_hist(img)`, `equalize_adapthist(img, clip_limit=0.03)` (CLAHE), `rescale_intensity(img, in_range=(p2, p98))`
with `p2, p98 = np.percentile(img, (2, 98))`, `adjust_gamma(img, 0.8)`, `adjust_log`, `adjust_sigmoid`,
`match_histograms(img, reference, channel_axis=-1)`, `exposure.is_low_contrast(img)`.

## Geometric transforms
```python
from skimage import transform
small = transform.resize(img, (h, w), anti_aliasing=True)      # float output
half = transform.rescale(img, 0.5, anti_aliasing=True, channel_axis=-1)
rot = transform.rotate(img, angle=30, resize=True, mode="edge")
tf = transform.ProjectiveTransform.from_estimate(src_xy, dst_xy)   # NOTE: transforms use (x, y) = (col, row)
if not tf: raise RuntimeError("estimation failed")
out = transform.warp(img, tf.inverse, output_shape=(H, W))
sim = transform.SimilarityTransform(scale=1.2, rotation=np.deg2rad(10), translation=(20, 5))  # keyword-only
swirl = transform.swirl(img, strength=5, radius=120)
pyr = list(transform.pyramid_gaussian(img, max_layer=3, channel_axis=-1))
```
Transforms and `warp` use **(x, y)** for point coordinates, unlike the (row, col) convention elsewhere — a classic bug source.

## Robust fitting (RANSAC)
```python
from skimage import measure
model, inliers = measure.ransac(points, measure.LineModelND, min_samples=2, residual_threshold=1, max_trials=1000)
model, inliers = measure.ransac(points, measure.CircleModel, min_samples=3, residual_threshold=2)
# results: model.origin/direction (line), model.center/radius (circle), model.center/ax_lens/theta (ellipse)
tf, inliers = measure.ransac((src, dst), transform.AffineTransform, min_samples=3, residual_threshold=2)
```

## Feature matching
```python
from skimage import feature
orb = feature.ORB(n_keypoints=500); orb.detect_and_extract(gray1); k1, d1 = orb.keypoints, orb.descriptors
orb.detect_and_extract(gray2); k2, d2 = orb.keypoints, orb.descriptors
matches = feature.match_descriptors(d1, d2, cross_check=True)
# feature.SIFT() works the same way; visualize with feature.plot_matched_features(...)
```
HOG for classic classifiers: `feature.hog(gray, orientations=9, pixels_per_cell=(8, 8), cells_per_block=(2, 2), visualize=False)`.
Texture: `feature.graycomatrix(img_u8, [1], [0, np.pi/4], levels=256)` + `feature.graycoprops(glcm, "contrast")`; `feature.local_binary_pattern(gray, P=8, R=1)`.
Template: `feature.match_template(image, template, pad_input=True)` → argmax for location.

## Restoration and denoising
`restoration.denoise_tv_chambolle(img, weight=0.1)`, `denoise_bilateral(img, sigma_color=0.05, sigma_spatial=15, channel_axis=-1)`,
`denoise_wavelet(img, channel_axis=-1, rescale_sigma=True)` (needs `pip install PyWavelets`), `denoise_nl_means(img, h=0.8*sigma, fast_mode=True, patch_size=5, patch_distance=6, channel_axis=-1)` with `sigma = restoration.estimate_sigma(img, channel_axis=-1, average_sigmas=True)`.
Deconvolution: `restoration.richardson_lucy(img, psf, num_iter=30)`, `restoration.wiener(img, psf, balance=0.1)`.
Inpainting: `restoration.inpaint_biharmonic(img, mask, channel_axis=-1)`.
Background: `background = restoration.rolling_ball(img, radius=50)`; `img - background`.

## Registration
`shift, error, phasediff = registration.phase_cross_correlation(ref, moving, upsample_factor=10)` → `ndi.shift(moving, shift)` aligns `moving` onto `ref` (shift is the correction, in (row, col)).
Dense flow: `v, u = registration.optical_flow_tvl1(ref, moving)` (or `optical_flow_ilk`).

## Quality metrics
`metrics.peak_signal_noise_ratio(ref, test, data_range=1.0)`, `metrics.structural_similarity(ref, test, data_range=1.0, channel_axis=-1)`,
`metrics.mean_squared_error(a, b)`, `metrics.adapted_rand_error(gt_labels, pred_labels)`, `metrics.variation_of_information`.
Always pass `data_range` for float images.

## Drawing into arrays (for masks and synthetic tests)
`rr, cc = draw.disk((r, c), radius, shape=img.shape); img[rr, cc] = 1` · `draw.rectangle(start, end=...)` · `draw.polygon(rows, cols)` ·
`draw.line(r0, c0, r1, c1)` · `draw.ellipse(r, c, r_rad, c_rad, rotation=...)`.

## 3D / volumes
Most functions are N-D: pass a (Z, Y, X) array. Use `morphology.ball(r)` and `footprint_rectangle((3,3,3))`; `measure.label`
and `regionprops` work in 3D (area = voxel count); `measure.marching_cubes(volume, level)` for surfaces. For anisotropic
voxels pass `spacing=(z, y, x)` where supported.
