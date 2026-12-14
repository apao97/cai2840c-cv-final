# Sources (official, verified 2026-12-05 with Firecrawl)

- PyPI scikit-image — 0.26.0 (2025-12-20), Python ≥ 3.11, deps numpy ≥ 1.24, scipy ≥ 1.11.4, pillow ≥ 10.1, imageio ≥ 2.33: https://pypi.org/project/scikit-image/
- 0.26.0 release notes (max_size, from_estimate, binary_* deprecations, intensity_median): https://scikit-image.org/docs/stable/release_notes/release_0.26.html
- 0.25 release notes (footprint_rectangle, io plugin and io.imshow deprecations, skeletonize_3d removed): https://scikit-image.org/docs/stable/release_notes/release_0.25.html
- API reference: https://scikit-image.org/docs/stable/api/api.html
- User guide (data types, coordinate conventions): https://scikit-image.org/docs/stable/user_guide.html
- Gallery of examples: https://scikit-image.org/docs/stable/auto_examples/

Tested in Claude's cloud workspace on 2026-12-05 with skimage 0.26.0 / SciPy 1.18.1: `scripts/smoke_test.py`
passes with skimage DeprecationWarnings treated as errors.
