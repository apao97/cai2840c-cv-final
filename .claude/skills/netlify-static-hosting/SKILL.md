---
name: netlify-static-hosting
description: Deploy the app to Netlify as a static site — netlify.toml, publish directory, the build command that fetches opencv.js, _headers rules, deploy previews and cache invalidation on deploy. Use when configuring, deploying or debugging the Netlify site.
---

# Netlify static hosting (S20)

Owner: netlify-static-deploy-expert · Also used by: orchestrator, webassembly-expert, qa-test-engineer
Full research: `docs/04-netlify-deployment.md`

## Decisions
- Static site only: **no Netlify Functions, no Edge Functions, no environment secrets**.
- Repo `apao97/cai2840c-cv-final`, branch `main`, Netlify team `apao97`. Each push to `main` deploys; pull requests get deploy previews.
- `opencv.js` is **not committed**; a tiny build step downloads the pinned file (keeps the ~11 MB file out of Git). Fallback if Netlify refuses the file: slim split build (see `asset-delivery`).

## netlify.toml (contract)
```toml
[build]
  publish = "."
  command = "sh scripts/fetch-opencv.sh"

[build.environment]
  OPENCV_VERSION = "4.13.0"
```
`scripts/fetch-opencv.sh`: download `https://docs.opencv.org/${OPENCV_VERSION}/opencv.js` into `vendor/opencv-${OPENCV_VERSION}/opencv.js`, fail the build if the file is missing or < 1 MB, and print its size. Add `vendor/` to `.gitignore`.

## Facts
- Custom headers (`_headers` or `[[headers]]`) apply only to static files Netlify serves itself.
- Netlify ignores `Content-Length` and `Content-Encoding` you set; it compresses text assets (incl. JS) with Brotli/gzip automatically.
- Default static caching: browsers get `public, max-age=0, must-revalidate`; Netlify's CDN caches up to a year and **invalidates on every deploy**.
- Netlify notes files > **10 MB** may fail to upload and fail the deploy.
- Sites are HTTPS, so the camera works on the live URL.

## Deploy checklist
See `acceptance-signoff` → Deploy. After each deploy, check headers in DevTools → Network for `/`, `/src/app.js` and `/vendor/opencv-4.13.0/opencv.js`.
