---
name: tensorflow-js
description: Build in-browser (and Node) machine-learning and computer-vision apps with TensorFlow.js 4.22 - pretrained models (COCO-SSD objects, MobileNet classes, pose, hands, face landmarks, depth), webcam pipelines, custom CNN training and transfer learning in the browser, model conversion, backends (WebGL, WebGPU, WASM) and tensor memory management. Use for any web app that runs neural networks client-side.
---

> **In LensLab Studio:** TensorFlow.js is not part of the app (OpenCV.js + MediaPipe cover its models). Use this skill to compare approaches or if a future feature needs a TF.js model; any model must be self-hosted and MIT/Apache licensed.

# TensorFlow.js — verified against tensorflow.org/js and the tfjs GitHub repos

Verified 2026-12-05. Current release: **@tensorflow/tfjs 4.22.0** (npm `latest`; `next` = 4.23.0-rc.0). Converter:
**tensorflowjs 4.22.0** (PyPI). The project has had no stable release since Oct 2024 — it is stable but slow-moving,
so pin versions and do not expect new ops. Sources: `references/sources.md`.

Tested 2026-12-05: `scripts/starter.html` in headless Chrome (COCO-SSD found the person in `astronaut` and the cat in
`chelsea`, WebGL ~0.7 s first image, WASM and CPU backends switch correctly, tensor count stays flat = no leaks, webcam
loop runs); `scripts/node_check.mjs` in Node 22 (tidy, preprocessing, CNN training to 100 %, save/load, transfer learning).

## TF.js runs in the page (or Node), not in Claude's Python shell
- **Claude:** write the HTML, publish as an artifact / HTML file. Load libraries from `cdn.jsdelivr.net` (allowed in previews).
  Logic can be unit-tested headlessly with Node: `npm i @tensorflow/tfjs@4.22.0 && node scripts/node_check.mjs`.
- **Claude Code on the Mac:** `python3 -m http.server 8000` → `http://localhost:8000` (webcam needs https or localhost;
  model fetches fail from `file://`). Bundled apps: `npm i @tensorflow/tfjs` + Vite.

## Load it
```html
<script src="https://cdn.jsdelivr.net/npm/@tensorflow/tfjs@4.22.0/dist/tf.min.js"></script>
<!-- then any model package, e.g. -->
<script src="https://cdn.jsdelivr.net/npm/@tensorflow-models/coco-ssd@2.2.3/dist/coco-ssd.min.js"></script>
```
npm: `import * as tf from "@tensorflow/tfjs";` and `import * as cocoSsd from "@tensorflow-models/coco-ssd";`.
Always `await tf.ready()` before timing or switching backends.

## Pick the model (official tfjs-models, all run on `<img>`, `<video>`, `<canvas>`)
| Need | Package (pinned) | Call | Output |
|---|---|---|---|
| Find objects (80 COCO classes) | `@tensorflow-models/coco-ssd@2.2.3` | `m = await cocoSsd.load({base:"lite_mobilenet_v2"})`; `await m.detect(img, maxBoxes=20, minScore=0.5)` | `[{bbox:[x,y,w,h], class, score}]` |
| Classify the whole image (1000 ImageNet) | `@tensorflow-models/mobilenet@2.1.1` | `m = await mobilenet.load({version:2, alpha:1.0})`; `await m.classify(img)`; embeddings: `m.infer(img, true)` | `[{className, probability}]` |
| Body pose (17 or 33 keypoints) | `@tensorflow-models/pose-detection@2.1.3` | `d = await poseDetection.createDetector(poseDetection.SupportedModels.MoveNet)`; `await d.estimatePoses(video)` | `[{score, keypoints:[{x,y,score,name}]}]` |
| Hands (21 keypoints) | `@tensorflow-models/hand-pose-detection` | `createDetector(SupportedModels.MediaPipeHands, {runtime:"tfjs"})` | hands with keypoints, handedness |
| Face mesh (468 landmarks) | `@tensorflow-models/face-landmarks-detection` | `createDetector(SupportedModels.MediaPipeFaceMesh, {runtime:"tfjs"})` | faces with keypoints, box |
| Semantic segmentation | `@tensorflow-models/deeplab` | `load({base:"pascal"})` → `segment(img)` | per-pixel classes |
| Portrait depth | `@tensorflow-models/depth-estimation` | see package README | depth map |
| Few-shot custom classes | `@tensorflow-models/knn-classifier` + MobileNet embeddings | `addExample(emb, label)`, `predictClass(emb)` | label + confidences |

Weight hosting: COCO-SSD loads from `storage.googleapis.com` (reachable from Claude's workspace); MobileNet, MoveNet and
others load from `tfhub.dev`/Kaggle — fine in a user's browser, may be blocked in sandboxes. For offline/self-hosted
apps pass `modelUrl` to your own copy of `model.json` + shard files.
**YOLO / Ultralytics:** Ultralytics has no TF.js export. Use the `opencv-js` skill (tested YOLO26 ONNX in OpenCV.js) or
export `saved_model` and convert with `tensorflowjs_converter` (advanced; output decoding is on you).

## The 5 rules that keep TF.js apps fast and stable
1. **Free GPU memory.** Tensors on WebGL/WebGPU are never garbage-collected. Wrap work in `tf.tidy(() => ...)`
   (sync only), call `.dispose()` on tensors you keep, and watch `tf.memory().numTensors` — it must stay flat in a loop.
   Model packages (coco-ssd etc.) manage their own tensors when you pass DOM elements.
2. **Read results asynchronously.** Use `await t.data()` / `await t.array()`; `dataSync()`/`arraySync()` freeze the UI.
3. **Warm up** once after loading: run the model on `tf.zeros(shape)` before the user's first frame (first run compiles
   shaders and uploads weights — several times slower).
4. **Pick the backend deliberately.** `webgl` (default, fastest broadly), `webgpu` (fastest on modern Chrome/Edge;
   load `@tensorflow/tfjs-backend-webgpu` then `await tf.setBackend("webgpu")`), `wasm` (consistent float32 precision,
   good for small models and low-end devices; call `tf.wasm.setWasmPaths(cdnDir)` when loading from a CDN), `cpu` (tests only).
   Mobile WebGL may be float16 only → check `tf.ENV.getBool("WEBGL_RENDER_FLOAT32_CAPABLE")`.
5. **Match the model's preprocessing exactly:** input size, value range ([0,1], [-1,1] or 0–255), RGB order, batch dim.
   `tf.browser.fromPixels(el)` returns int32 `[h, w, 3]` RGB 0–255.

## Custom model patterns
```js
// Image → tensor ready for a 224×224 model in [-1, 1]
const x = tf.tidy(() => tf.image.resizeBilinear(tf.browser.fromPixels(video), [224, 224])
                          .toFloat().div(127.5).sub(1).expandDims(0));
const probs = model.predict(x); const top = (await probs.argMax(-1).data())[0]; tf.dispose([x, probs]);

// Load converted models
const graph = await tf.loadGraphModel("model/model.json");    // SavedModel/TF Hub conversions (inference only)
const layers = await tf.loadLayersModel("model/model.json");  // Keras conversions or tfjs-trained (trainable)

// Save a model trained in the browser
await model.save("indexeddb://my-model");   // also localstorage://, downloads://, http(s):// POST, file:// (Node)
```
Transfer learning in the browser (MobileNet features + small dense head), webcam data capture, training loop with
`model.fit`/`fitDataset`, and conversion commands: `references/training-and-conversion.md`.
Tensor API cheat sheet, image ops, backends/flags, Node usage: `references/api.md`.

## Common errors → fixes
| Symptom | Fix |
|---|---|
| Memory/`numTensors` keeps growing, tab crashes | `tf.tidy`, `dispose()`, don't create tensors in render loops without disposing |
| First prediction takes seconds | Warm up with `tf.zeros` input after load |
| `Backend 'webgpu' has not been registered` | Load the webgpu backend package before `setBackend` |
| WASM backend 404 for `.wasm` | `tf.wasm.setWasmPaths("https://cdn.jsdelivr.net/npm/@tensorflow/tfjs-backend-wasm@4.22.0/dist/")` |
| `The video element has not loaded data yet` | `await video.play()` and wait for `loadeddata` before predicting |
| CORS / tainted canvas on remote images | `img.crossOrigin = "anonymous"` and a server that sends CORS headers |
| Boxes misaligned over a resized `<img>`/`<video>` | Draw on a canvas sized to `naturalWidth/videoWidth` and scale it with CSS to the displayed size |
| Different results on mobile | float16 WebGL — try `wasm` backend |

## Files in this skill
- `scripts/starter.html` — tested object-detection app: image upload + webcam, overlay boxes, backend switcher, warm-up, leak-free.
- `scripts/node_check.mjs` — Node self test for tensors, memory, preprocessing, training, save/load, transfer learning.
- `references/api.md` — tensors, ops, image functions, memory, backends, flags, Node notes.
- `references/training-and-conversion.md` — transfer learning, webcam dataset capture, training, saving, `tensorflowjs_converter`.
- `references/sources.md` — official pages used.
