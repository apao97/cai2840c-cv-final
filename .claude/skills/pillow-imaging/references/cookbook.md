# Pillow 13 cookbook

Verified against pillow.readthedocs.io (13.0.0 docs, deprecations page, 13.0 release notes), 2026-12-05.

## Modules at a glance
`Image` core · `ImageOps` ready-made ops · `ImageFilter` convolution filters · `ImageEnhance` brightness/contrast/color/sharpness ·
`ImageDraw` shapes and text · `ImageFont` fonts · `ImageChops` channel math · `ImageStat` statistics · `ImageSequence` frames ·
`ImageColor` color parsing · `ImageCms` ICC color management · `ExifTags` tag enums · `ImageMath` per-pixel expressions ·
`ImageGrab` screenshots (macOS/Windows) · `features` codec checks.

## ImageOps catalog
`exif_transpose(im)` · `grayscale(im)` · `invert(im)` · `mirror(im)` (left-right) · `flip(im)` (top-bottom) ·
`autocontrast(im, cutoff=1)` · `equalize(im)` · `posterize(im, bits)` · `solarize(im, threshold)` (13.0: also on P images) ·
`colorize(gray, black="navy", white="yellow")` · `contain(im, size)` (fit inside) · `cover(im, size)` (fill, no crop) ·
`fit(im, size, method)` (fill + center crop) · `pad(im, size, color=...)` (letterbox; 13.0 preserves transparency) ·
`expand(im, border=10, fill="white")` · `crop(im, border=10)` · `scale(im, factor)`.

## Filters (`im.filter(...)`)
`GaussianBlur(radius)` (radius can be (x, y)) · `BoxBlur(radius)` · `UnsharpMask(radius=2, percent=150, threshold=3)` ·
`MedianFilter(size=3)` · `MinFilter`/`MaxFilter` (erode/dilate-like) · `ModeFilter` · `RankFilter(size, rank)` ·
`FIND_EDGES`, `EDGE_ENHANCE`, `EDGE_ENHANCE_MORE`, `EMBOSS`, `CONTOUR`, `DETAIL`, `SHARPEN`, `SMOOTH`, `SMOOTH_MORE`, `BLUR` ·
custom: `Kernel((3, 3), [0,-1,0,-1,5,-1,0,-1,0])`.

## Enhance
```python
from PIL import ImageEnhance
im = ImageEnhance.Brightness(im).enhance(1.2)   # 1.0 = original
im = ImageEnhance.Contrast(im).enhance(1.3)
im = ImageEnhance.Color(im).enhance(0.0)        # 0 = grayscale look, >1 = more saturated
im = ImageEnhance.Sharpness(im).enhance(2.0)
```

## Channels and pixels
`r, g, b = im.split()` · `Image.merge("RGB", (b, g, r))` · `im.getchannel("A")` · `im.putalpha(mask_L)` ·
`im.point(lambda v: 255 if v > 128 else 0)` (per-pixel LUT, fast) · `im.getpixel((x, y))` / `putpixel` (slow — use NumPy for bulk) ·
`im.getbbox()` (bounding box of non-zero region — trims borders) · `im.histogram()` · `im.getextrema()` · `im.getcolors(maxcolors)` ·
`im.quantize(colors=16)` (palette reduction) · `im.reduce(2)` (fast integer downscale) · `im.get_flattened_data()` (replaces getdata).
`ImageMath.lambda_eval(lambda a: a["x"] * 2 + 10, x=im_L)`.

## ImageChops (channel math, same-size images)
`difference(a, b)` (change detection: `.getbbox()` is None when identical) · `add(a, b, scale, offset)` · `subtract` ·
`multiply` · `screen` · `lighter` · `darker` · `blend(a, b, alpha)` (also `Image.blend`) · `composite(a, b, mask)` (also `Image.composite`) ·
`offset(im, dx, dy)` · `logical_and/or/xor` (mode "1").

## ImageStat
```python
from PIL import ImageStat
s = ImageStat.Stat(im)     # per band: s.mean, s.median, s.stddev, s.var, s.extrema, s.count, s.sum, s.rms
```
Quick "is this photo too dark?": `ImageStat.Stat(im.convert("L")).mean[0] < 60`.

## EXIF, GPS and metadata
```python
from PIL import Image
from PIL.ExifTags import Base, IFD, GPS
with Image.open("photo.jpg") as im:
    exif = im.getexif()
    make, model = exif.get(Base.Make), exif.get(Base.Model)
    orientation = exif.get(Base.Orientation)            # 1 normal, 3 = 180°, 6 = 90° CW, 8 = 90° CCW
    sub = exif.get_ifd(IFD.Exif)                          # DateTimeOriginal, exposure, ISO, lens...
    taken = sub.get(Base.DateTimeOriginal)
    gps = exif.get_ifd(IFD.GPSInfo)                       # GPS.GPSLatitude etc. as rational tuples
    xmp = im.getxmp()                                     # needs defusedxml; 13.0 adds strip_namespaces=...
    icc = im.info.get("icc_profile")
```
GPS to decimal: `deg + min/60 + sec/3600`, negative if ref is "S" or "W".
Strip metadata for privacy: re-save without `exif=` and without `icc_profile=`.
To edit: `exif[Base.Artist] = "Name"; im.save(path, exif=exif)`.

## Multi-frame files (GIF, APNG, WebP, TIFF)
```python
from PIL import ImageSequence
with Image.open("anim.gif") as im:
    frames = [f.convert("RGBA").copy() for f in ImageSequence.Iterator(im)]
    durations = [f.info.get("duration", 100) for f in ImageSequence.Iterator(im)]
# multi-page TIFF / PDF output
pages[0].save("doc.pdf", save_all=True, append_images=pages[1:])
pages[0].save("stack.tiff", save_all=True, append_images=pages[1:], compression="tiff_lzw")
```
`im.n_frames`, `im.is_animated`, `im.seek(i)`, `im.tell()`.

## Drawing reference (`ImageDraw.Draw(im)`)
`line(xy, fill, width)` · `rectangle(box, fill, outline, width)` · `rounded_rectangle(box, radius, ...)` · `ellipse(box, ...)` ·
`circle((cx, cy), r, ...)` · `polygon(points, ...)` · `regular_polygon((cx, cy, r), n_sides, rotation)` · `arc`/`chord`/`pieslice` ·
`point(xy, fill)` · `text(xy, text, fill, font, anchor="la", align, stroke_width, stroke_fill)` · `multiline_text` ·
`textbbox(xy, text, font)` / `multiline_textbbox` · `textlength(text, font)`.
Translucent drawing on RGB: draw on a separate `RGBA` layer, then `alpha_composite`.
Text anchors: `anchor="mm"` centers text on xy (FreeType fonts). Emoji/complex scripts: Raqm layout (`features.check("raqm")`).

## Color management
```python
from PIL import ImageCms
srgb = ImageCms.createProfile("sRGB")
src = ImageCms.ImageCmsProfile(io.BytesIO(im.info["icc_profile"]))
im_srgb = ImageCms.profileToProfile(im, src, srgb, renderingIntent=ImageCms.Intent.PERCEPTUAL, outputMode="RGB")
```
CMYK JPEGs from print workflows: `im.convert("RGB")` works, profile-based conversion is more accurate.

## Performance and safety
- `im.draft("RGB", (w, h))` before loading a JPEG decodes at reduced scale — very fast thumbnails.
- Bulk pixel math: `np.asarray` → NumPy → `Image.fromarray`; avoid Python loops over `getpixel`.
- `Image.MAX_IMAGE_PIXELS` guards against decompression bombs (keep it for untrusted uploads).
- 13.0: thread-safe on free-threaded Python; faster import; HarfBuzz hinting in wheels; better 16-bit filter accuracy.

## Model input prep (classifier / detector)
```python
from PIL import Image, ImageOps
import numpy as np
im = ImageOps.exif_transpose(Image.open(p)).convert("RGB")
x = np.asarray(ImageOps.fit(im, (224, 224), Image.Resampling.BICUBIC), dtype=np.float32) / 255.0
x = (x - [0.485, 0.456, 0.406]) / [0.229, 0.224, 0.225]      # ImageNet normalization
x = x.transpose(2, 0, 1)[None]                               # NCHW for PyTorch/ONNX
```
