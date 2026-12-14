// TensorFlow.js self test in Node (pure-JS CPU backend; no native build needed).
// Proves: tensor math, tf.tidy/dispose leak-free, image preprocessing math, a tiny CNN that trains,
// model save/load round trip in memory, and a GraphModel-style execute path via the Layers model.
// Run:  npm i @tensorflow/tfjs@4.22.0  &&  node node_check.mjs
import * as tf from "@tensorflow/tfjs";

const ok = (name, cond) => { console.log(`  ${cond ? "ok " : "FAIL"} ${name}`); if (!cond) process.exit(1); };

await tf.setBackend("cpu"); await tf.ready();
console.log("tfjs", tf.version.tfjs, "| backend", tf.getBackend());

// 1. tensors + tidy
const before = tf.memory().numTensors;
const y = tf.tidy(() => tf.tensor2d([[1, 2], [3, 4]]).square().sum());   // intermediates freed
ok("tidy result", (await y.data())[0] === 30);
y.dispose();
ok("no leaked tensors", tf.memory().numTensors === before);

// 2. image preprocessing math (what you do after tf.browser.fromPixels in the browser)
const fakeImg = tf.randomUniform([480, 640, 3], 0, 255, "int32");       // stands in for fromPixels(video)
const input = tf.tidy(() => tf.image.resizeBilinear(fakeImg, [224, 224]).toFloat().div(127.5).sub(1).expandDims(0));
ok("preprocessed shape [1,224,224,3]", input.shape.join() === "1,224,224,3");
const mn = (await input.min().data())[0], mx = (await input.max().data())[0];
ok("scaled to [-1, 1]", mn >= -1.0001 && mx <= 1.0001);
fakeImg.dispose(); input.dispose();

// 3. tiny CNN learns "bright vs dark" 16x16 images
const N = 200;
const xs = tf.tidy(() => {
  const bright = tf.randomUniform([N / 2, 16, 16, 1], 0.6, 1);
  const dark = tf.randomUniform([N / 2, 16, 16, 1], 0, 0.4);
  return tf.concat([bright, dark]);
});
const ys = tf.tidy(() => tf.concat([tf.ones([N / 2, 1]), tf.zeros([N / 2, 1])]));
const model = tf.sequential({ layers: [
  tf.layers.conv2d({ inputShape: [16, 16, 1], filters: 4, kernelSize: 3, activation: "relu" }),
  tf.layers.maxPooling2d({ poolSize: 2 }),
  tf.layers.flatten(),
  tf.layers.dense({ units: 1, activation: "sigmoid" }),
]});
model.compile({ optimizer: tf.train.adam(0.01), loss: "binaryCrossentropy", metrics: ["accuracy"] });
const h = await model.fit(xs, ys, { epochs: 8, batchSize: 32, shuffle: true, verbose: 0 });
const acc = h.history.acc ? h.history.acc.at(-1) : h.history.accuracy.at(-1);
console.log("    final train accuracy", acc.toFixed(3));
ok("CNN trains (acc > 0.9)", acc > 0.9);

// 4. save → load round trip without a filesystem (same artifacts as downloads:// or indexeddb://)
let artifacts;
await model.save(tf.io.withSaveHandler(async (a) => { artifacts = a; return { modelArtifactsInfo: { dateSaved: new Date(), modelTopologyType: "JSON" } }; }));
const loaded = await tf.loadLayersModel(tf.io.fromMemory(artifacts));
const probe = tf.ones([1, 16, 16, 1]);
const p1 = (await model.predict(probe).data())[0], p2 = (await loaded.predict(probe).data())[0];
ok("save/load round trip gives same prediction", Math.abs(p1 - p2) < 1e-6);
console.log("    P(bright | all-ones image) =", p1.toFixed(3));

// 5. transfer-learning shape: freeze a base, add a new head
const base = tf.model({ inputs: model.inputs, outputs: model.layers[2].output });   // up to flatten
base.trainable = false;
const head = tf.sequential({ layers: [tf.layers.dense({ inputShape: base.outputs[0].shape.slice(1), units: 3, activation: "softmax" })] });
const feats = base.predict(xs.slice([0], [8]));
ok("frozen base -> features", feats.shape[0] === 8);
ok("new head output 3 classes", head.predict(feats).shape[1] === 3);

tf.dispose([xs, ys, probe, feats]);
console.log("tensors still allocated (model weights):", tf.memory().numTensors);
console.log("ALL CHECKS PASSED");
