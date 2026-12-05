---
name: browser-performance
description: Keep the sketch studio fast and smooth — debounced sliders, low-res preview vs full-size save, no OpenCV on the main thread, object-URL hygiene, and measuring with the Chrome Performance panel. Use when building interactive UI, reviewing jank, or setting performance budgets.
---

# Browser performance (S19)

Owner: web-platform-engineer · Also used by: opencv-js-expert, webassembly-expert, Wren, qa-test-engineer

## Budgets
| Metric | Target |
|---|---|
| Slider drag | UI stays at 60 fps; preview updates ≤ 250 ms after release |
| Preview render (800 px) | ≤ 150 ms on a mid laptop |
| Final render (2048 px) | ≤ 1.5 s |
| Main-thread long tasks while editing | none > 50 ms |
| Repeat visit start | OpenCV from disk cache (immutable header) |

## Techniques
- Debounce slider input 100–150 ms; render the **latest** request only (engine drops stale ids).
- Preview at ≤ 800 px; full size only on Save.
- Reuse working Mats per image size in the worker (see `cv-mat-lifecycle`).
- Use `createImageBitmap` for decoding; `toBlob` for encoding.
- Gallery: thumbs only, lazy-load images (`loading="lazy"`), revoke object URLs.
- Avoid layout thrash from glass: limit `backdrop-filter` to a few fixed panels.

## Measure
Chrome DevTools → Performance: record a slider drag; Main thread should show no OpenCV work and no long tasks; the worker thread carries the filter time.
