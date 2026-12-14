# Sources (official, verified 2026-12-05 with Firecrawl)

- PyPI pillow — 13.0.0 (2026-10-16), Python ≥ 3.11: https://pypi.org/project/pillow/
- Pillow 13.0.0 release notes (breaking changes, MKS2013/MKS2021 filters, path-like fonts): https://pillow.readthedocs.io/en/stable/releasenotes/13.0.0.html
- Deprecations and removals (getdata → get_flattened_data, ImageMath.eval removed, constants): https://pillow.readthedocs.io/en/stable/deprecations.html
- Handbook / tutorial: https://pillow.readthedocs.io/en/stable/handbook/tutorial.html
- Image module reference: https://pillow.readthedocs.io/en/stable/reference/Image.html
- Image file formats (save options per format): https://pillow.readthedocs.io/en/stable/handbook/image-file-formats.html
- Concepts (modes, coordinates): https://pillow.readthedocs.io/en/stable/handbook/concepts.html

Tested in Claude's cloud workspace on 2026-12-05 with Pillow 13.0.0: `scripts/smoke_test.py` passes with PIL
DeprecationWarnings treated as errors (JPEG, PNG, WebP, AVIF and FreeType available).
