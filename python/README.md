# LensLab recipes in Python

The browser app saves a look as a **recipe**: a small JSON file with the filter layers and their
sliders (Lab › Share › Recipes › More › **Download File**). `lenslab_recipe.py` applies the same
recipe to any photo with OpenCV for Python. Use it to batch-process a folder, or to compare the
web (OpenCV.js) and Python (cv2) versions of an algorithm.

## Install

```sh
pip install opencv-python numpy          # required
pip install jsonschema                   # optional: validates recipes against ../recipes/recipe.schema.json
```

## Use

```sh
python lenslab_recipe.py recipe.lenslab.json in.jpg out.png
python lenslab_recipe.py ../recipes/architect-blueprint.lenslab.json photo.jpg blueprint.png --max-edge 1200
```

Batch a folder:

```sh
for f in photos/*.jpg; do python lenslab_recipe.py my-look.lenslab.json "$f" "out/$(basename "${f%.*}").png"; done
```

## What it supports

| Supported in Python | Skipped with a warning |
|---|---|
| pencil, ink (lines and fill), charcoal, sepia, noir, pixel (8-bit), blueprint, linework | the other styles (Y2K, Retro, Comic dots, Crosshatch, Stipple), Person & background, Face sparkle, Ghost trails, Living grain |

- Layers are applied bottom to top, and each one is blended by its **Strength**, exactly like the app.
- The slider mapping (Detail and Contrast, 0–100) is the same as `src/styles.js`.
- The output is **close to the web app, not bit-exact**: random grain is seeded differently, and
  OpenCV.js 4.13 and cv2 differ slightly in a few filters.
- Like the app, photos are downscaled to at most 2048 px on the long edge (`--max-edge`).

## Batch a folder, find things, compare with the app (`lenslab_batch.py`, Wave O)

```sh
pip install pillow scikit-image                       # on top of the install above
sh ../scripts/fetch-models.sh                         # only for --things (gets the same NanoDet-Plus model the app uses)

python lenslab_batch.py my-look.lenslab.json photos/ out/ --sheet            # every photo + contact-sheet.png
python lenslab_batch.py my-look.lenslab.json photos/ out/ --things --format jpg
python lenslab_batch.py --compare web-export.png out/photo.png --diff diff.png
```

- **Pillow** opens each photo, turns phone photos the right way up from their EXIF Orientation
  (like the browser), fits them inside `--max-edge` with LANCZOS, saves them, and draws the
  before / after **contact sheet** and the Things name tags.
- **OpenCV for Python** applies the recipe (same code as `lenslab_recipe.py`). With `--things` it runs
  NanoDet-Plus (Apache-2.0, 80 everyday objects) through `cv2.dnn` with the same decoding as the app's
  `src/fx/objects.js`, adds name tags like Effects › Things › Name tags, and lists what it found in
  `batch-report.json`.
- **scikit-image** `--compare` measures how close a Python output is to the web app's export of the
  same photo: **SSIM** (1.0 = identical structure) and **PSNR** in dB (higher = closer; `inf` =
  identical), and can write a difference heat map. Sizes that differ are matched first.

Ultralytics YOLO is deliberately not used: its AGPL-3.0 licence doesn't fit this MIT/Apache project.

## Test

```sh
python -m unittest test_lenslab_recipe test_lenslab_batch
```

The recipe format is described by [`../recipes/recipe.schema.json`](../recipes/recipe.schema.json)
(JSON Schema 2020-12); [`../recipes/`](../recipes/) has examples.
