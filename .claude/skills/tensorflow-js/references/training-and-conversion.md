# Training in the browser, transfer learning, saving, converting (TF.js 4.22)

## A. Transfer learning from webcam examples (the "Teachable Machine" pattern)
Freeze a pretrained feature extractor, train only a small head on a few dozen examples per class.
```js
// 1. Feature extractor: MobileNet embeddings
const net = await mobilenet.load({ version: 2, alpha: 1.0 });
const embed = (el) => tf.tidy(() => net.infer(el, true));            // [1, 1280] embedding

// 2. Collect examples (button press per class)
const xs = [], ys = [];
function addExample(video, classIdx) { xs.push(embed(video)); ys.push(classIdx); }

// 3. Small head
const NUM_CLASSES = 3;
const head = tf.sequential({ layers: [
  tf.layers.dense({ inputShape: [1280], units: 64, activation: "relu" }),
  tf.layers.dropout({ rate: 0.2 }),
  tf.layers.dense({ units: NUM_CLASSES, activation: "softmax" }),
]});
head.compile({ optimizer: tf.train.adam(1e-3), loss: "categoricalCrossentropy", metrics: ["accuracy"] });

// 4. Train
const X = tf.concat(xs), Y = tf.oneHot(tf.tensor1d(ys, "int32"), NUM_CLASSES);
await head.fit(X, Y, { epochs: 20, batchSize: 16, shuffle: true, validationSplit: 0.2,
  callbacks: { onEpochEnd: (e, logs) => console.log(e, logs.loss.toFixed(3), logs.acc) } });
tf.dispose([X, Y]);

// 5. Predict live
const p = tf.tidy(() => head.predict(embed(video)));
const cls = (await p.argMax(-1).data())[0]; p.dispose();
```
Simpler, no training loop: `@tensorflow-models/knn-classifier` with the same embeddings (`addExample`, `predictClass`).
Generic version with any LayersModel base: truncate with `tf.model({inputs: base.inputs, outputs: base.getLayer(name).output})`,
set `base.trainable = false`, stack a new head (tested in `scripts/node_check.mjs`).

## B. Training a CNN from scratch in the browser
```js
const model = tf.sequential({ layers: [
  tf.layers.conv2d({ inputShape: [64, 64, 3], filters: 16, kernelSize: 3, activation: "relu" }),
  tf.layers.maxPooling2d({ poolSize: 2 }),
  tf.layers.conv2d({ filters: 32, kernelSize: 3, activation: "relu" }),
  tf.layers.maxPooling2d({ poolSize: 2 }),
  tf.layers.flatten(),
  tf.layers.dense({ units: 64, activation: "relu" }),
  tf.layers.dense({ units: numClasses, activation: "softmax" }),
]});
model.compile({ optimizer: "adam", loss: "categoricalCrossentropy", metrics: ["accuracy"] });
await model.fit(xs, ys, { epochs: 10, batchSize: 32, validationSplit: 0.15 });
```
- Large datasets: `tf.data.generator(fn)` / `tf.data.array(...)` + `model.fitDataset(ds.batch(32), { epochs })` so you
  never hold every image tensor in memory.
- Augmentation: `tf.image.flipLeftRight`, random crops with `tf.image.cropAndResize`, brightness via `.mul(scalar)`.
- Visualize training: `@tensorflow/tfjs-vis` (`tfvis.show.fitCallbacks(container, ["loss", "acc"])`).
- Browser training is fine for small models/datasets. Heavy training → Python (Keras/PyTorch, or the `ultralytics-yolo`
  skill for detection), then convert.

## C. Save and load (guide: tensorflow.org/js/guide/save_load)
| Scheme | Where | Notes |
|---|---|---|
| `localstorage://name` | Browser | Small models, size-limited per origin |
| `indexeddb://name` | Browser | Larger limits; best for caching |
| `downloads://name` | Browser | Downloads `name.json` + `name.weights.bin` (keep in the same folder) |
| `http(s)://server/upload` | Browser → your server | multipart POST `model.json` + `model.weights.bin`; customize via `tf.io.browserHTTPRequest(url, {method, headers})` |
| `file:///path` | Node (tfjs-node) | Writes `model.json` + `weights.bin` |
Load back with `tf.loadLayersModel(sameUrl)` (Node `file://` path points at `model.json`). Custom: `tf.io.withSaveHandler`, `tf.io.fromMemory`, `tf.io.browserFiles`.
Inventory: `await tf.io.listModels()`, `tf.io.removeModel(url)`.

## D. Converting Python models (guide: tensorflow.org/js/guide/conversion)
Install in an isolated environment (it pins TensorFlow 2.x and old helper packages):
```bash
python3 -m venv tfjs-conv && source tfjs-conv/bin/activate
pip install tensorflowjs==4.22.0            # pulls tensorflow<3, tf-keras, jax, flax...
tensorflowjs_converter --input_format=keras model.h5 web_model/                          # → loadLayersModel
tensorflowjs_converter --input_format=tf_saved_model saved_model_dir web_model/          # → loadGraphModel
tensorflowjs_converter --input_format=tf_hub "https://tfhub.dev/..." web_model/
tensorflowjs_converter --input_format=tf_saved_model --quantize_uint8 saved_model_dir web_model_q/   # ~4× smaller
```
- Output: `model.json` + weight shards (~4 MB each, browser-cacheable).
- Unsupported ops fail at conversion time with the op name.
- Keras 3 `.keras` files: export to SavedModel first (`model.export("saved_model_dir")`) and convert that.
- Benchmark after conversion: https://tensorflow.github.io/tfjs/e2e/benchmarks/local-benchmark/index.html (discard the warm-up run).
- PyTorch / Ultralytics models: there is no direct path; use ONNX in the browser (see `opencv-js` skill), or
  Ultralytics `saved_model` export → `tensorflowjs_converter --input_format=tf_saved_model`.
- This converter needs TensorFlow, which is heavy: do conversions in Claude Code on the Mac, not in Claude's sandbox.
