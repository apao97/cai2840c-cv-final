#!/usr/bin/env python3
"""Batch-process a folder of images: fix EXIF rotation, resize, convert format, optional watermark text/logo.

Examples:
  python batch_images.py photos/ out/ --max 1600 --format webp
  python batch_images.py photos/ out/ --square 224 --format png            # model-ready crops
  python batch_images.py photos/ out/ --max 1200 --text "DrLee.ai" --strip-exif
  python batch_images.py photos/ out/ --logo logo.png --format jpg --quality 88
"""
import argparse
import os
import sys

from PIL import Image, ImageDraw, ImageFont, ImageOps

EXTS = {".jpg", ".jpeg", ".png", ".webp", ".bmp", ".tif", ".tiff", ".gif", ".heic", ".avif"}


def watermark_text(im, text):
    layer = Image.new("RGBA", im.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    font = ImageFont.load_default(size=max(14, im.width // 30))
    l, t, r, b = d.textbbox((0, 0), text, font=font)
    pad = max(8, im.width // 100)
    d.text((im.width - (r - l) - pad, im.height - (b - t) - pad * 2), text, font=font,
           fill=(255, 255, 255, 170), stroke_width=2, stroke_fill=(0, 0, 0, 120))
    out = im.convert("RGBA")
    out.alpha_composite(layer)
    return out


def watermark_logo(im, logo_path):
    logo = Image.open(logo_path).convert("RGBA")
    logo.thumbnail((im.width // 5, im.height // 5), Image.Resampling.LANCZOS)
    out = im.convert("RGBA")
    pad = max(8, im.width // 100)
    out.alpha_composite(logo, dest=(im.width - logo.width - pad, im.height - logo.height - pad))
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("src")
    ap.add_argument("dst")
    ap.add_argument("--max", type=int, help="longest side in px (keeps aspect)")
    ap.add_argument("--square", type=int, help="center-crop to N x N")
    ap.add_argument("--format", default="jpg", choices=["jpg", "png", "webp", "avif"])
    ap.add_argument("--quality", type=int, default=88)
    ap.add_argument("--text")
    ap.add_argument("--logo")
    ap.add_argument("--strip-exif", action="store_true")
    a = ap.parse_args()
    os.makedirs(a.dst, exist_ok=True)

    files = [f for f in sorted(os.listdir(a.src)) if os.path.splitext(f)[1].lower() in EXTS]
    if not files:
        sys.exit(f"no images found in {a.src}")
    ok = 0
    for name in files:
        try:
            with Image.open(os.path.join(a.src, name)) as im:
                exif = im.getexif()
                im = ImageOps.exif_transpose(im)
                if a.square:
                    im = ImageOps.fit(im, (a.square, a.square), Image.Resampling.LANCZOS)
                elif a.max:
                    im.thumbnail((a.max, a.max), Image.Resampling.LANCZOS)
                if a.text:
                    im = watermark_text(im, a.text)
                if a.logo:
                    im = watermark_logo(im, a.logo)
                fmt = a.format
                if fmt == "jpg" and im.mode not in ("RGB", "L"):
                    bg = Image.new("RGB", im.size, "white")
                    rgba = im.convert("RGBA")
                    bg.paste(rgba, mask=rgba.getchannel("A"))
                    im = bg
                kw = {"quality": a.quality} if fmt in ("jpg", "webp", "avif") else {"optimize": True}
                if not a.strip_exif and fmt in ("jpg", "webp", "png"):
                    exif[0x0112] = 1                     # orientation already applied
                    kw["exif"] = exif
                stem, ext = os.path.splitext(name)
                out = os.path.join(a.dst, stem + "." + fmt)
                if os.path.exists(out) and ext.lower().lstrip(".") != fmt:
                    out = os.path.join(a.dst, f"{stem}_{ext.lower().lstrip('.')}.{fmt}")   # avoid a.png/a.jpg collisions
                im.save(out, "JPEG" if fmt == "jpg" else fmt.upper(), **kw)
                ok += 1
        except Exception as e:  # keep going on a bad file, report it
            print(f"skip {name}: {e}")
    print(f"processed {ok}/{len(files)} -> {os.path.abspath(a.dst)}")


if __name__ == "__main__":
    main()
