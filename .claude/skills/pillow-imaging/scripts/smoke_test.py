#!/usr/bin/env python3
"""Pillow self test using only current (Pillow 13) APIs; PIL DeprecationWarnings are errors.

Run: python smoke_test.py [--out DIR]
"""
import argparse
import io
import os
import sys
import tempfile
import warnings

warnings.filterwarnings("error", category=DeprecationWarning, module=r"PIL.*")

import numpy as np  # noqa: E402
from PIL import (Image, ImageChops, ImageDraw, ImageEnhance, ImageFilter, ImageFont,  # noqa: E402
                 ImageOps, ImageSequence, ImageStat, features)
from PIL.ExifTags import Base, IFD  # noqa: E402


def check(name, cond):
    print(f"  {'ok ' if cond else 'FAIL'} {name}")
    if not cond:
        raise AssertionError(name)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=tempfile.mkdtemp(prefix="pil_smoke_"))
    out = ap.parse_args().out
    os.makedirs(out, exist_ok=True)
    print("Pillow", Image.__version__ if hasattr(Image, "__version__") else __import__("PIL").__version__)
    print("  codecs: jpg", features.check("jpg"), "| webp", features.check("webp"), "| avif",
          features.check_module("avif") if "avif" in features.modules else "n/a",
          "| freetype", features.check("freetype2"))

    # create + draw (textbbox replaces removed textsize)
    im = Image.new("RGB", (640, 400), "white")
    d = ImageDraw.Draw(im)
    d.rounded_rectangle((20, 20, 300, 180), radius=20, fill="#1E88E5", outline="black", width=3)
    d.ellipse((340, 40, 600, 300), fill=(255, 112, 67))
    font = ImageFont.load_default(size=36)                    # scalable built-in font (needs FreeType)
    text = "Hello Vision"
    l, t, r, b = d.textbbox((0, 0), text, font=font)
    d.text(((640 - (r - l)) / 2, 320), text, fill="black", font=font)
    check("textbbox width > 0", r - l > 50)
    check("font.getlength", font.getlength(text) > 50)

    # EXIF orientation: write a rotated JPEG with Orientation=6, then fix with exif_transpose
    exif = Image.Exif()
    exif[Base.Orientation] = 6
    exif[Base.Make] = "TestCam"
    buf = io.BytesIO()
    im.save(buf, "JPEG", quality=90, exif=exif)
    buf.seek(0)
    with Image.open(buf) as j:
        check("lazy open size", j.size == (640, 400))
        check("EXIF orientation read", j.getexif().get(Base.Orientation) == 6)
        upright = ImageOps.exif_transpose(j)
    check("exif_transpose rotates", upright.size == (400, 640))

    # resize / thumbnail / fit / pad
    th = im.copy()
    th.thumbnail((200, 200), Image.Resampling.LANCZOS)           # in place, keeps aspect
    check("thumbnail keeps aspect", th.size == (200, 125))
    sq = ImageOps.fit(im, (256, 256), Image.Resampling.LANCZOS)  # crop-to-fill
    check("ImageOps.fit", sq.size == (256, 256))
    pad = ImageOps.pad(im, (256, 256), color="black")            # letterbox
    check("ImageOps.pad", pad.size == (256, 256))
    mks = im.resize((320, 200), Image.Resampling.MKS2021)        # new in Pillow 13
    check("MKS2021 resample (13.0)", mks.size == (320, 200))

    # filters / enhance / ops
    blur = im.filter(ImageFilter.GaussianBlur(radius=3))
    sharp = im.filter(ImageFilter.UnsharpMask(radius=2, percent=150, threshold=3))
    edges = im.convert("L").filter(ImageFilter.FIND_EDGES)
    bright = ImageEnhance.Brightness(im).enhance(1.3)
    check("filters", blur.size == sharp.size == edges.size == bright.size)
    gray = ImageOps.grayscale(im)
    check("grayscale mode L", gray.mode == "L")
    auto = ImageOps.autocontrast(gray, cutoff=1)
    check("autocontrast", auto.mode == "L")
    diff = ImageChops.difference(im, blur)
    check("ImageChops.difference bbox", diff.getbbox() is not None)
    st = ImageStat.Stat(gray)
    check("ImageStat mean", 0 < st.mean[0] < 255)

    # pixels: get_flattened_data replaces deprecated getdata (12.1)
    px = gray.get_flattened_data()
    check("get_flattened_data", len(px) == 640 * 400)

    # NumPy round trip (fromarray without mode)
    arr = np.asarray(im)
    check("asarray shape HWC RGB", arr.shape == (400, 640, 3) and arr.dtype == np.uint8)
    back = Image.fromarray(arr[:, :, ::-1])                       # e.g. from OpenCV BGR -> must reverse to RGB
    check("fromarray auto mode", back.mode == "RGB")

    # alpha compositing + watermark
    logo = Image.new("RGBA", (120, 60), (0, 0, 0, 0))
    ImageDraw.Draw(logo).text((5, 10), "LOGO", fill=(255, 255, 255, 180), font=ImageFont.load_default(size=30))
    base = im.convert("RGBA")
    base.alpha_composite(logo, dest=(640 - 130, 400 - 70))
    check("alpha_composite", base.mode == "RGBA")

    # save formats
    for ext, kw in [(".png", {"optimize": True}), (".jpg", {"quality": 85}), (".webp", {"quality": 80})]:
        p = os.path.join(out, "scene" + ext)
        (base.convert("RGB") if ext == ".jpg" else base).save(p, **kw)
        with Image.open(p) as chk:
            check(f"saved+reopened {ext}", chk.size == (640, 400))

    # animated GIF write + iterate frames
    frames = [im.rotate(a, fillcolor="white") for a in range(0, 360, 45)]
    gp = os.path.join(out, "spin.gif")
    frames[0].save(gp, save_all=True, append_images=frames[1:], duration=80, loop=0)
    with Image.open(gp) as g:
        n = sum(1 for _ in ImageSequence.Iterator(g))
    check("animated GIF frames", n == 8)

    print("ALL CHECKS PASSED ->", out)


if __name__ == "__main__":
    try:
        main()
    except (AssertionError, Warning) as e:
        print("FAILED:", type(e).__name__, e)
        sys.exit(1)
