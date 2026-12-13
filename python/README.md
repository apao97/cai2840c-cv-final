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

## Test

```sh
python -m unittest test_lenslab_recipe.py
```

The recipe format is described by [`../recipes/recipe.schema.json`](../recipes/recipe.schema.json)
(JSON Schema 2020-12); [`../recipes/`](../recipes/) has examples.
