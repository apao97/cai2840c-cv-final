"""Tests for lenslab_batch.py: EXIF orientation, batch + contact sheet, Things decode/NMS, SSIM/PSNR compare."""
import json
import tempfile
import unittest
from pathlib import Path

import numpy as np
from PIL import Image

import lenslab_batch as B

ROOT = Path(__file__).resolve().parent.parent
RECIPE = ROOT / "recipes" / "architect-blueprint.lenslab.json"


def photo(w=160, h=120):
    a = np.zeros((h, w, 3), np.uint8)
    a[:] = (120, 170, 200)
    a[30:90, 40:110] = (170, 80, 60)
    return Image.fromarray(a)


class Batch(unittest.TestCase):
    def test_exif_orientation_and_max_edge(self):
        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / "sideways.jpg"
            im = photo(160, 120).rotate(90, expand=True)          # stored 120 x 160
            ex = im.getexif(); ex[0x0112] = 6                      # "rotate 90° clockwise to view"
            im.save(p, exif=ex)
            out = B.open_photo(p, 80)
            self.assertEqual(out.size, (80, 60))                   # upright again, fitted inside 80
            self.assertEqual(out.mode, "RGB")

    def test_batch_writes_outputs_sheet_and_report(self):
        with tempfile.TemporaryDirectory() as d:
            src, dst = Path(d) / "in", Path(d) / "out"
            src.mkdir()
            photo().save(src / "a.png"); photo(200, 100).save(src / "b.jpg")
            (src / "notes.txt").write_text("skip me")
            self.assertEqual(B.main([str(RECIPE), str(src), str(dst), "--sheet", "--format", "jpg"]), 0)
            self.assertTrue((dst / "a.jpg").exists() and (dst / "b.jpg").exists())
            self.assertTrue((dst / "contact-sheet.png").exists())
            report = json.loads((dst / "batch-report.json").read_text())
            self.assertEqual([r["file"] for r in report], ["a.png", "b.jpg"])
            self.assertNotEqual(np.asarray(Image.open(dst / "a.jpg")).std(), 0)

    def test_empty_folder_is_an_error(self):
        with tempfile.TemporaryDirectory() as d:
            self.assertEqual(B.main([str(RECIPE), d, str(Path(d) / "out")]), 2)


class Things(unittest.TestCase):
    def test_decode_and_nms_match_the_app(self):
        outs = []
        for n in (52, 26, 13):
            cls = np.zeros((1, n * n, 80), np.float32)
            reg = np.full((1, n * n, 32), -10, np.float32)
            reg[0, :, ::8] = 10
            outs += [cls, reg]
        i = 10 * 26 + 12                                           # stride 16, row 10, col 12
        outs[2][0, i, 41] = 0.8
        outs[3][0, i, :] = -10
        outs[3][0, i, 3::8] = 10                                   # every side 3 bins = 48 px
        dets = B.decode(outs)
        self.assertEqual(len(dets), 1)
        d = dets[0]
        self.assertEqual(d["label"], "cup")
        self.assertAlmostEqual(d["x"], 12 * 16 + 7.5 - 48, places=1)
        self.assertAlmostEqual(d["w"], 96, places=1)
        a = {"cls": 15, "score": 0.9, "x": 10, "y": 10, "w": 100, "h": 100}
        b = {**a, "score": 0.6, "x": 15}
        c = {**b, "cls": 41, "score": 0.5}
        self.assertEqual([k["score"] for k in B.nms([b, c, a])], [0.9, 0.5])

    @unittest.skipUnless(B.NANODET.exists(), "run sh scripts/fetch-models.sh for the NanoDet model")
    def test_real_model_finds_a_cup(self):
        try:
            from skimage import data
        except ImportError:
            self.skipTest("scikit-image not installed")
        bgr = np.ascontiguousarray(data.coffee()[:, :, ::-1])
        labels = [t["label"] for t in B.Things().find(bgr)]
        self.assertIn("cup", labels)
        tagged = B.draw_things(Image.fromarray(data.coffee()), B.Things().find(bgr))
        self.assertEqual(tagged.size, (600, 400))


class Compare(unittest.TestCase):
    def test_ssim_psnr(self):
        try:
            import skimage  # noqa: F401
        except ImportError:
            self.skipTest("scikit-image not installed")
        with tempfile.TemporaryDirectory() as d:
            a, b, diff = Path(d) / "web.png", Path(d) / "py.png", Path(d) / "diff.png"
            photo().save(a); photo().save(b)
            same = B.compare(a, b, diff)
            self.assertEqual(same["ssim"], 1.0)
            self.assertEqual(same["psnr_db"], float("inf"))
            self.assertTrue(diff.exists())
            noisy = np.asarray(photo()).astype(int) + np.random.default_rng(1).integers(-20, 21, (120, 160, 3))
            Image.fromarray(noisy.clip(0, 255).astype(np.uint8)).resize((80, 60)).save(b)   # different size too
            r = B.compare(a, b)
            self.assertLess(r["ssim"], 1.0)
            self.assertGreater(r["psnr_db"], 10)
            self.assertEqual(r["size"], [160, 120])


if __name__ == "__main__":
    unittest.main()
