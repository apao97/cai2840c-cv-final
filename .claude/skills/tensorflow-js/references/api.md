# TensorFlow.js API essentials (4.22)

From tensorflow.org/js guides (platform & environment, save/load, conversion) and js.tensorflow.org/api/latest, verified 2026-12-05.

## Tensors
```js
tf.tensor([1, 2, 3]); tf.tensor2d([[1, 2], [3, 4]]); tf.scalar(3);
tf.zeros([2, 3]); tf.ones([2, 3]); tf.fill([2, 2], 7); tf.range(0, 10, 2); tf.linspace(0, 1, 5);
tf.randomNormal([3, 3]); tf.randomUniform([3, 3], 0, 1);
t.shape, t.dtype ("float32" | "int32" | "bool" | "string" | "complex64"), t.rank, t.size
t.reshape([..]), t.expandDims(0), t.squeeze(), t.transpose(), t.slice(begin, size), tf.concat([a, b], axis), tf.stack, tf.split
t.add/sub/mul/div/square/sqrt/exp/log/abs, t.matMul(u), t.sum/mean/max/min/argMax(axis), tf.softmax, tf.sigmoid, tf.relu
t.toFloat(), t.cast("int32"), t.clipByValue(0, 1)
await t.data()  // TypedArray, flat      await t.array()  // nested JS array
```
Tensors are immutable; every op returns a new tensor (and allocates memory on GPU backends).
Mutable state: `tf.variable(initialTensor)` → `v.assign(newTensor)`.

## Memory management
- `tf.tidy(fn)` disposes every tensor created inside `fn` except the returned one(s). `fn` must be **synchronous**.
- `t.dispose()` / `tf.dispose([a, b, c])` for tensors outside tidy (async code, kept results).
- `tf.keep(t)` inside tidy to keep a tensor alive.
- `tf.memory()` → `{numTensors, numBytes, numDataBuffers, unreliable}`. In a frame loop `numTensors` must not grow.
- `model.dispose()` when you replace a model.

## Images
```js
const img = tf.browser.fromPixels(imgOrVideoOrCanvasOrImageData);      // int32 [h, w, 3], RGB 0..255 (numChannels=4 for RGBA)
const resized = tf.image.resizeBilinear(img, [224, 224]);               // or resizeNearestNeighbor; alignCorners option
const crop = tf.image.cropAndResize(batch4d, boxesNorm, boxInd, [h, w]); // boxes [y1, x1, y2, x2] normalized
const flipped = tf.image.flipLeftRight(batch4d);
const gray = tf.image.rgbToGrayscale(img);
const nmsIdx = await tf.image.nonMaxSuppressionAsync(boxes2d /*[N,4] y1,x1,y2,x2*/, scores1d, maxOut, iou = 0.5, scoreThr = 0.3);
await tf.browser.toPixels(tensor3dFloat01orInt, canvas);                // draw a tensor to a canvas
```
`tf.browser.fromPixelsAsync` exists for ImageBitmap-friendly paths. For `<video>`, ensure `readyState >= 2`.

## Models
```js
const graph = await tf.loadGraphModel(url, { fromTFHub: false });   // GraphModel: inference only
graph.predict(x) / await graph.executeAsync(x)   // executeAsync is required for models with control flow (e.g. detection)
graph.inputs[0].shape, graph.outputs.map(o => o.name)

const layers = await tf.loadLayersModel(url);    // LayersModel: trainable
layers.summary(); layers.predict(x); layers.layers; layers.getLayer("name");
tf.model({ inputs, outputs })                     // functional API
tf.sequential({ layers: [...] })
```
Load sources: `https://.../model.json` (shards fetched relative to it), `indexeddb://name`, `localstorage://name`,
`tf.io.browserFiles([jsonFile, ...weightFiles])` (user upload), `tf.io.fromMemory(artifacts)`, `file://` (Node).

## Backends and flags (from the Platform & Environment guide)
| Backend | Package | Notes |
|---|---|---|
| `webgl` | included in `@tensorflow/tfjs` | Default in browsers, up to ~100× CPU. Async reads; explicit disposal; shader compile on first run |
| `webgpu` | `@tensorflow/tfjs-backend-webgpu` | Chrome ≥ 113 / Edge; `await tf.setBackend("webgpu")` |
| `wasm` | `@tensorflow/tfjs-backend-wasm` | XNNPACK CPU; 10–30× faster than `cpu`; beats WebGL on tiny models (e.g. BlazeFace); float32 everywhere; inference-focused; `setWasmPaths(dir)` for CDN/bundlers |
| `cpu` | included | Slowest, blocks UI; tests and fallback |
| `tensorflow` (Node) | `@tensorflow/tfjs-node` / `-gpu` | Native TF C library; same API, much faster than pure JS in Node; native install can be fragile — plain `@tensorflow/tfjs` works anywhere |

`tf.getBackend()`, `await tf.setBackend(name)` (returns false if it failed), `await tf.ready()`.
`tf.enableProdMode()` (skip checks, faster), `tf.enableDebugMode()` (logs every op — never in production).
`tf.ENV.getBool("WEBGL_RENDER_FLOAT32_CAPABLE")` → false means float16-only WebGL (mobile): values must stay within ±65504.
`tf.env().set("WEBGL_PACK", true)` etc. — leave defaults unless profiling says otherwise.
Profiling: `const info = await tf.profile(() => model.predict(x)); info.kernels`, `await tf.time(() => ...)`.

## Webcam helper
```js
async function startCamera(video, facingMode = "user") {
  video.srcObject = await navigator.mediaDevices.getUserMedia({ video: { facingMode, width: 640, height: 480 }, audio: false });
  await new Promise(r => (video.onloadeddata = r));
  await video.play();
  return video;
}
```
`tf.data.webcam(videoElement)` returns an iterator: `const cam = await tf.data.webcam(video); const frame = await cam.capture(); ... frame.dispose();`

## Node.js
`import * as tf from "@tensorflow/tfjs"` runs everywhere (pure JS). For speed use `@tensorflow/tfjs-node` (requires a
native TensorFlow build for your OS/arch). Images in Node: `tf.node.decodeImage(buffer, 3)` (tfjs-node only); with pure
tfjs, decode with another library (e.g. sharp) and build a tensor from raw pixels: `tf.tensor3d(uint8, [h, w, 3], "int32")`.
Run long work in worker threads — the Node backend blocks the event loop.
