---
name: pillow-imaging
description: Open, convert, resize, crop, fix EXIF rotation, draw text and shapes, composite, and save images with Pillow (PIL, version 13) in Python. Use for image format conversion, thumbnails, watermarks, annotations, GIFs, preparing images for CV/ML models, and bridging images between Pillow, NumPy and OpenCV.
---

> **In LensLab Studio:** used by the Python bridge for folders of phone photos (EXIF rotation) and contact sheets.

# Pillow (PIL fork) — verified against pillow.readthedocs.io

Verified 2026-12-05. Current release: **Pillow 13.0.0** (Oct 16, 2026). Requires **Python ≥ 3.11**
(3.10 dropped in 13.0). Sources: `references/sources.md`.

Install: `pip install pillow` (add `--break-system-packages` in Claude's cloud workspace). Import is `from PIL import Image`.
Prove the install and every recipe: `python scripts/smoke_test.py` (fails on any Pillow DeprecationWarning).
Check codecs: `python -c "from PIL import features; features.pilinfo()"` (JPEG, PNG, WebP, AVIF, TIFF, FreeType…).

## Mental model
- `Image.open()` is **lazy**: it reads the header; pixels decode on first access. Use `with Image.open(p) as im:` and
  call `im.load()` (or make a copy) if you need the pixels after the file closes.
- Every image has a **mode**: `RGB`, `RGBA`, `L` (8-bit gray), `1` (bitmap), `P` (palette), `CMYK`, `I;16`, `I`, `F`, `LA`, `YCbCr`.
  Convert with `im.convert("RGB")` — **never assign `im.mode`** (AttributeError).
- **Size is (width, height)**; NumPy shape is (height, width, channels). Coordinates are (x, y) from top-left.
- Most methods return a **new image**; `thumbnail()`, `paste()`, `alpha_composite()`, `putpixel()` modify in place.
- Color order is **RGB**. OpenCV is BGR — reverse channels when crossing over.

## Current-API rules (do not write removed/deprecated forms)
| Old | Write this |
|---|---|
| `Image.ANTIALIAS`, `Image.LINEAR`, `Image.CUBIC` | `Image.Resampling.LANCZOS`, `.BILINEAR`, `.BICUBIC` (also `.NEAREST`, `.BOX`, `.HAMMING`, new `.MKS2013`, `.MKS2021`) |
| `draw.textsize(text, font)`, `font.getsize(text)` | `draw.textbbox((x, y), text, font=font)` → (l, t, r, b); `font.getbbox(text)`; `font.getlength(text)` |
| `im.getdata()` (deprecated 12.1) | `im.get_flattened_data()` (tuple) — or better, `np.asarray(im)` |
| `ImageMath.eval(...)` (removed 12) | `ImageMath.lambda_eval(lambda args: ..., a=im)` (or `unsafe_eval` for trusted strings) |
| `Image.fromarray(arr, mode="L")` to change dtype | Omit `mode`; Pillow infers it from shape/dtype. Convert dtype in NumPy first |
| Saving `I` (32-bit) mode as PNG | Convert first: `im.convert("I;16").save("x.png")` (13.0 no longer clips silently) |
| `im.mode = "RGBA"` | `im = im.convert("RGBA")` |
| `ExifTags.IFD.Makernote` | `ExifTags.IFD.MakerNote` |
| `Image._show` | `im.show()` (desktop only) |

## Recipes

Open safely, fix phone-photo rotation, normalize mode:
```python
from PIL import Image, ImageOps
with Image.open("photo.jpg") as im:
    im = ImageOps.exif_transpose(im)        # apply EXIF Orientation — phone photos are often stored sideways
    im = im.convert("RGB")                  # drop alpha/palette/CMYK before JPEG or most CV models
```
Always do `exif_transpose` before sending phone photos to a detector — otherwise boxes come back rotated.

Resize the right way:
```python
im.thumbnail((800, 800), Image.Resampling.LANCZOS)                # fit inside, keep aspect, in place (never upsizes)
small = im.resize((640, 480), Image.Resampling.BICUBIC)            # exact size, may distort
square = ImageOps.fit(im, (224, 224), Image.Resampling.LANCZOS)    # crop-to-fill (center) — classifier inputs
letterbox = ImageOps.pad(im, (640, 640), color=(114, 114, 114))    # keep aspect, pad — detector inputs
crop = im.crop((left, top, right, bottom))                         # box is (x0, y0, x1, y1), right/bottom exclusive
```

Draw boxes and labels (e.g., detections from YOLO):
```python
from PIL import ImageDraw, ImageFont
draw = ImageDraw.Draw(im)
font = ImageFont.load_default(size=20)              # or ImageFont.truetype("Arial.ttf", 20) / a path-like (13.0)
for (x1, y1, x2, y2), label in detections:
    draw.rectangle((x1, y1, x2, y2), outline=(0, 200, 0), width=3)
    l, t, r, b = draw.textbbox((x1, y1), label, font=font)
    draw.rectangle((l - 2, t - 2, r + 2, b + 2), fill=(0, 200, 0))
    draw.text((x1, y1), label, fill="white", font=font)
```
Font files: macOS `/System/Library/Fonts/Supplemental/Arial.ttf` (Claude Code); in Claude's cloud workspace use
`ImageFont.load_default(size=...)` or a `.ttf` the user provides (DejaVu is often at `/usr/share/fonts/truetype/dejavu/`).

Watermark / overlay with transparency:
```python
base = im.convert("RGBA")
logo = Image.open("logo.png").convert("RGBA")
logo.thumbnail((base.width // 5, base.height // 5))
base.alpha_composite(logo, dest=(base.width - logo.width - 16, base.height - logo.height - 16))
base.convert("RGB").save("out.jpg", quality=90)
```

NumPy / OpenCV / scikit-image bridge:
```python
import numpy as np
arr = np.asarray(im)                         # (H, W, 3) uint8 RGB — read-only view; use np.array(im) to get a writable copy
im2 = Image.fromarray(arr)                   # uint8 HxW → "L", HxWx3 → "RGB", HxWx4 → "RGBA"; float arrays → "F"
bgr = arr[:, :, ::-1].copy()                 # → OpenCV
im3 = Image.fromarray(cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB))   # ← OpenCV
im4 = Image.fromarray((sk_float_img * 255).clip(0, 255).astype(np.uint8))   # ← skimage float [0,1]
```

Save with the right options:
```python
im.save("out.jpg", quality=90, optimize=True, progressive=True)     # JPEG: RGB/L only (convert RGBA first)
im.save("out.png", optimize=True)                                    # lossless, keeps alpha
im.save("out.webp", quality=80)                                      # or lossless=True
im.save("out.avif", quality=60)                                      # native AVIF (check features first)
im.save("out.jpg", exif=im.getexif())                                # keep metadata (or strip by omitting)
frames[0].save("anim.gif", save_all=True, append_images=frames[1:], duration=80, loop=0)
im.save(buffer, format="PNG")                                        # to io.BytesIO for web responses
```

More (filters, enhance, channels, EXIF/GPS reading, ImageChops, ImageStat, histograms, palettes, multi-page TIFF,
animated frames, security limits): `references/cookbook.md`.

## Gotchas checklist
- `OSError: cannot write mode RGBA as JPEG` → `convert("RGB")` (optionally paste onto a white background first).
- Huge images: Pillow raises `DecompressionBombWarning`/`Error` above ~89M / 179M pixels. For trusted large images set
  `Image.MAX_IMAGE_PIXELS = None`; for user uploads keep the limit (it is a security guard).
- Truncated downloads: `ImageFile.LOAD_TRUNCATED_IMAGES = True` only if you accept partial images.
- `P`-mode PNG/GIF with transparency → `convert("RGBA")`, not `RGB`, or the transparent color turns solid.
- 16-bit PNG/TIFF open as `I;16`/`I` — scale before `convert("L")` (e.g. via NumPy) or you get clipping.
- `im.show()` needs a desktop viewer; in Claude's cloud workspace save the file and send it instead.

## Files in this skill
- `references/cookbook.md` — filters, enhancements, EXIF/GPS, channel ops, ImageChops/ImageStat/ImageOps catalog, GIF/TIFF frames, color management, performance.
- `references/sources.md` — official pages used.
- `scripts/smoke_test.py` — exercises every recipe with Pillow deprecation warnings set to errors.
- `scripts/batch_images.py` — ready tool: batch fix-orientation + resize + convert + optional watermark for a folder.
