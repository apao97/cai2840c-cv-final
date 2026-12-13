"""Tests for lenslab_recipe.py: every supported style runs, strength blends, examples load."""
import json
import tempfile
import unittest
from pathlib import Path

import cv2
import numpy as np

import lenslab_recipe as L

ROOT = Path(__file__).resolve().parent.parent


def photo():
    img = np.zeros((120, 160, 3), np.uint8)
    img[:] = (200, 170, 120)
    cv2.rectangle(img, (40, 40), (110, 100), (60, 80, 170), -1)
    cv2.circle(img, (130, 30), 15, (120, 230, 255), -1)
    return img


class Styles(unittest.TestCase):
    def test_every_supported_style(self):
        for st in L.SUPPORTED:
            out = L.apply_recipe({"layers": [{"style": st, "params": {"detail": 50, "contrast": 50}}]}, photo(), warn=lambda m: None)
            self.assertEqual(out.shape, (120, 160, 3), st)
            self.assertEqual(out.dtype, np.uint8, st)
            self.assertGreater(float(out.std()), 1.0, f"{st} produced a flat image")

    def test_strength_zero_keeps_the_photo(self):
        img = photo()
        out = L.apply_recipe({"layers": [{"style": "noir", "strength": 0}]}, img, warn=lambda m: None)
        self.assertTrue(np.array_equal(out, img))

    def test_unsupported_style_warns_and_is_skipped(self):
        warnings = []
        img = photo()
        out = L.apply_recipe({"layers": [{"style": "vhs"}]}, img, warn=warnings.append)
        self.assertTrue(np.array_equal(out, img))
        self.assertIn("vhs", warnings[0])

    def test_ink_fill_mode(self):
        out = L.apply_recipe({"layers": [{"style": "ink", "params": {"mode": "fill"}}]}, photo(), warn=lambda m: None)
        self.assertTrue(set(np.unique(out)).issubset({0, 255}))


class Recipes(unittest.TestCase):
    def test_examples_load(self):
        files = sorted((ROOT / "recipes").glob("*.lenslab.json"))
        self.assertGreaterEqual(len(files), 3)
        for f in files:
            self.assertIn("layers", L.load_recipe(f))

    def test_newer_version_is_refused(self):
        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / "r.json"
            p.write_text(json.dumps({"v": 2, "layers": [{"style": "noir"}]}))
            with self.assertRaises(ValueError):
                L.load_recipe(p)

    def test_cli_writes_an_image(self):
        with tempfile.TemporaryDirectory() as d:
            src, dst = Path(d) / "in.png", Path(d) / "out.png"
            cv2.imwrite(str(src), photo())
            code = L.main([str(ROOT / "recipes" / "architect-blueprint.lenslab.json"), str(src), str(dst)])
            self.assertEqual(code, 0)
            self.assertIsNotNone(cv2.imread(str(dst)))


if __name__ == "__main__":
    unittest.main()
