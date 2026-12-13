## HANDOFF — netlify-static-deploy-expert — Wave H §2a: vendor the ONNX models at build time
Status: done (local only; no deploy, the Netlify site was not touched, no commit)
Files changed: `scripts/fetch-models.sh` (new), `netlify.toml`, `_headers`, `.gitignore` (comment only; `vendor/` was already ignored)

What I did:
- Added `scripts/fetch-models.sh`. It downloads both models from opencv_zoo into `vendor/models/` and checks each file's exact size and SHA-256. Any mismatch fails the build, and the size error names the Git LFS pointer case. The script logs each file's size and hash. Already-verified files are skipped, and a bad local file is downloaded again.
  | File | Bytes (measured 2026-12-12) | SHA-256 | Licence |
  |---|---|---|---|
  | `face_detection_yunet_2023mar.onnx` | 232,589 | `8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4` | MIT |
  | `human_segmentation_pphumanseg_2023mar.onnx` | 6,163,938 | `552d8a984054e59b5d773d24b9b12022b22046ceb2bbc4c9aaeaceb36a9ddf24` | Apache-2.0 |
- The script writes `vendor/LICENSES-models.txt` (moved out of `vendor/models/` on the orchestrator's instruction; see Decisions). It holds a header that lists each model with its size, hash, licence and download URL, then both full LICENSE texts. Each text comes from `https://raw.githubusercontent.com/opencv/opencv_zoo/main/models/<dir>/LICENSE`, with its source URL, the time it was retrieved and its SHA-256. Measured today: YuNet LICENSE `c83b8120…a958` (1,085 B, MIT, © 2020 Shiqi Yu); PP-HumanSeg LICENSE `d9cf3b54…1363` (11,437 B, Apache 2.0, © 2021 PaddlePaddle Authors).
  This file deviates from H-contract §2a, which put the licences at `vendor/models/LICENSES.txt`.
- `netlify.toml` build command is now `sh scripts/fetch-opencv.sh && sh scripts/fetch-models.sh`.
- `_headers`: new `/vendor/models/*` rule with `Content-Type: application/octet-stream`. The immutable 1-year `Cache-Control` and `nosniff` come from the existing `/vendor/*` rule. All other rules are unchanged (no COOP/COEP).

How I checked it:
- `sh -n` syntax check. Fresh run: both files verified, exit 0. Second run: both skipped as already verified. After I appended a byte to the YuNet file, the script downloaded it again and it verified.
- Failure tests on a copy in a scratch directory: a wrong SHA-256 gave exit 1 with "SHA-256 mismatch", and a wrong size gave exit 1 with "size mismatch". Neither left a partial file in `vendor/models/`.
- `node tests/serve.mjs` + `curl -I`. Both `.onnx` files returned `200`, `Content-Type: application/octet-stream`, `Cache-Control: public, max-age=31536000, immutable` and `X-Content-Type-Options: nosniff`. `/` still returned `max-age=0, must-revalidate` and the Permissions-Policy.
- After moving the licence file, I ran the script again: exit 0, and it wrote `vendor/LICENSES-models.txt` (14,143 B) next to `vendor/models/`. Local `curl -I` returned `200`, `immutable` and `nosniff` for it. Its local `Content-Type` was `application/octet-stream`, which is the fallback in `tests/serve.mjs` (no `.txt` entry), not a `_headers` rule. No rule sets a `Content-Type` for this path.
- I deleted the downloaded files afterwards; `vendor/` no longer exists in the working tree.
- Not yet checked on Netlify. After the next deploy, run `curl -I` on the live URLs for the two `.onnx` files.

Decisions made:
- I did **not** repeat `Cache-Control` or `nosniff` in `/vendor/models/*`. Netlify's headers docs (https://docs.netlify.com/manage/routing/headers/) describe comma-joining repeated headers only *within one rule*; they say nothing about overlapping rules. If Netlify joins them, `max-age` would appear twice, and RFC 9111 §4.2.1 lets a cache then treat the response as stale. The effective headers still meet the contract (shown locally). Unverified: Netlify's exact cross-rule merge behaviour, so the live check above settles it.
- The script verifies the models by hash, but not the LICENSE files. Those come from `main` and can legitimately change, so the script only checks that each is non-empty and not HTML, and records its hash in `LICENSES-models.txt`.
- The model URLs point at `main`, but the SHA-256 check pins the exact bytes. If upstream ever replaces a file, the build fails loudly rather than shipping a different model.
- Licence file location (orchestrator decision, follow-up to the first hand-off): the licences must be readable in a browser, not downloaded. A `text/plain` rule for `/vendor/models/LICENSES.txt` would overlap the `/vendor/models/*` octet-stream rule. If Netlify comma-joins `Content-Type` across rules, the result would be invalid, and with `nosniff` the file would be unusable. So `fetch-models.sh` now writes `vendor/LICENSES-models.txt` instead. Only `/vendor/*` (cache + `nosniff`) and `/*` match it, and neither sets `Content-Type`, so Netlify picks the type from the `.txt` extension. Expected: `text/plain` — unverified until the next deploy's `curl -I` check, which also confirms whether a charset is included. No other `_headers` rule changed; I only added a comment saying why the file sits outside `/vendor/models/`.
- Trade-off: `/vendor/LICENSES-models.txt` inherits the 1-year immutable cache from `/vendor/*`, although its name has no version. Its contents change only when a model changes, and a model change means new model file names. If that happens, rename this file too (for example `LICENSES-models-<date>.txt`).
- The total added to the deploy is about 6.4 MB. Each file is under Netlify's 10 MB upload note.

Needs from:
- webassembly-expert — `src/fx/models.js` can rely on `/vendor/models/face_detection_yunet_2023mar.onnx` and `/vendor/models/human_segmentation_pphumanseg_2023mar.onnx` (served as `application/octet-stream`, immutable). For progress, the expected `total` bytes are 232,589 and 6,163,938, which you can use if `Content-Length` is missing under compression. If you ever change a model, it must get a new file name, because of immutable caching.
- qa-test-engineer — after the next deploy (which needs the user's go-ahead), add to the deploy checklist: `curl -I` on both `.onnx` URLs shows `200` and `Content-Type: application/octet-stream`, `Cache-Control` contains `immutable` exactly once, and `X-Content-Type-Options: nosniff` is present. Also confirm the Netlify build log shows two `sha256 … OK` lines from `[fetch-models]`. Check that `curl -I` on `/vendor/LICENSES-models.txt` shows `200` with a `text/plain` Content-Type, exactly one value (no comma-joined `application/octet-stream`), and that the file opens as text in the browser. Separately, `tests/serve.mjs` has no `.txt` entry in its MIME map, so locally that file is served as `application/octet-stream` (seen in my local check). Please add `'.txt': 'text/plain; charset=utf-8'` so local runs match Netlify.
- orchestrator — `README.md` and `docs/final-report.md` should credit YuNet (MIT) and PP-HumanSeg (Apache-2.0) and point to `/vendor/LICENSES-models.txt`. H-contract §2a still says `vendor/models/LICENSES.txt`; please update it (you own the contract), and record the decision in `docs/handoffs/decisions.md`. The CLAUDE.md file-ownership row and the `plain-web-stack` skill layout should add `scripts/fetch-models.sh` and `vendor/models/` under netlify-static-deploy-expert (meta-agent owns those).

Open questions for orchestrator: none
