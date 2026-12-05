## HANDOFF — netlify-static-deploy-expert — Wave A: Netlify config
Status: done (config); not deployed (orchestrator instruction: no deploy, no site creation)
Files changed: netlify.toml, _headers, scripts/fetch-opencv.sh, .gitignore
What I did:
- netlify.toml: publish ".", command "sh scripts/fetch-opencv.sh", OPENCV_VERSION=4.13.0. No functions, no secrets.
- fetch-opencv.sh: curl (wget fallback) with retries → vendor/opencv-4.13.0/opencv.js; fails if missing, < 1 MB or HTML; logs bytes, KiB, gzip -9 size; warns over 10 MB; skips download if a valid file exists.
- _headers: /vendor/* immutable 1-year cache + nosniff; /*.wasm application/wasm; /* Permissions-Policy camera=(self), Referrer-Policy, nosniff; page CSP on / and /index.html (self only).
- .gitignore: vendor/, node_modules, test output, .netlify.
How I checked it: sh -n; ran the script here: docs.opencv.org returned 403 through the sandbox proxy and the script exited 22 (build would fail loudly, as required). Success path not verified here.
Decisions made:
- CSP only on the page paths (not /*) so it can't be merged into the worker or vendor responses; includes 'unsafe-eval' and 'wasm-unsafe-eval' in case a browser applies the page policy to the worker (Emscripten/embind needs them). Unverified in a browser.
- No COOP/COEP (single-threaded build).
Needs from: none
Open questions for orchestrator: the stock 4.13.0 file size is unmeasured; if > 10 MB and Netlify's upload fails, switch to the slim split build (new folder name).
