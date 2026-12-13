// Worker sessions (LRU of 4 + recursive dispose, resetSession) and the ONNX model loader
// (src/fx/models.js; engine.loadModel / cancelModel / progress) — qa-test-engineer, Wave H1.
// The real src/sketch.worker.js runs in a Node vm with the OpenCV stub, styles.js and every
// existing src/fx/*.js file (missing H2 files 404, as in a real deploy before H2), behind the real
// SketchEngine. fetch, Cache Storage and cv.FS_createDataFile are fakes we control.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import vm from 'node:vm';
import { installShims } from '../helpers/node-shims.mjs';
installShims();
const { SketchEngine } = await import('../../src/engine.js');

const root = new URL('../../', import.meta.url);
const FILES = {
  '/vendor/opencv-4.13.0/opencv.js': readFileSync(new URL('tests/fixtures/opencv-stub.js', root), 'utf8'),
  '/src/styles.js': readFileSync(new URL('src/styles.js', root), 'utf8'),
};
for (const f of ['models', 'views', 'temporal', 'segment', 'face', 'palette', 'scene']) {
  const u = new URL(`src/fx/${f}.js`, root);
  if (existsSync(u)) FILES[`/src/fx/${f}.js`] = readFileSync(u, 'utf8');
}
const WORKER_SRC = readFileSync(new URL('src/sketch.worker.js', root), 'utf8');
const MODEL = { yunet: { file: 'face_detection_yunet_2023mar.onnx', bytes: 232589 }, pphumanseg: { file: 'human_segmentation_pphumanseg_2023mar.onnx', bytes: 6163938 } };

/** Fake network + cache + FS shared by every worker made from one harness (= one browser profile). */
function makeEnv({ sizes = {}, failFetch = false, status = 200, chunk = 16384, slow = 0 } = {}) {
  const env = { fetches: [], cache: new Map(), fsFiles: [], fsFail: null };
  env.fetch = async (url, opts = {}) => {
    env.fetches.push(url);
    if (failFetch) throw new TypeError('Failed to fetch');
    const file = url.split('/').pop();
    const m = Object.values(MODEL).find((x) => x.file === file);
    if (!m || status !== 200) return new Response('nope', { status: m ? status : 404 });
    const n = sizes[file] ?? m.bytes;
    let sent = 0;
    const body = new ReadableStream({
      async pull(ctrl) {
        if (opts.signal && opts.signal.aborted) { ctrl.error(new DOMException('aborted', 'AbortError')); return; }
        if (slow) await new Promise((r) => setTimeout(r, slow));
        if (sent >= n) { ctrl.close(); return; }
        const k = Math.min(chunk, n - sent); sent += k; ctrl.enqueue(new Uint8Array(k).fill(7));
      },
    });
    return new Response(body, { headers: { 'content-length': String(Math.round(n / 3)) } });   // "compressed" length
  };
  env.caches = {
    open: async (name) => {
      env.cacheName = name;
      return {
        match: async (url) => (env.cache.has(url) ? new Response(env.cache.get(url)) : undefined),
        put: async (url, res) => { env.cache.set(url, new Uint8Array(await res.arrayBuffer())); },
        delete: async (url) => env.cache.delete(url),
      };
    },
  };
  return env;
}

function makeVmWorkerClass(env, workers = []) {
  return class VmWorker {
    constructor(url) {
      this.url = url; this.terminated = false; workers.push(this);
      const self = {
        location: { search: url.includes('?') ? url.slice(url.indexOf('?')) : '' },
        postMessage: (data) => { if (!this.terminated) setTimeout(() => this.onmessage && this.onmessage({ data }), 0); },
        importScripts: (u) => { if (!(u in FILES)) throw new Error('404 ' + u); vm.runInContext(FILES[u], this.ctx, { filename: u }); },
        fetch: env.fetch, caches: env.caches, Response, AbortController, DOMException, ReadableStream,
        console, setTimeout, clearTimeout, ImageData, Uint8Array, Uint8ClampedArray, Int8Array, Int32Array, Float32Array, Math, Date, Map, Set, Promise, Error, TypeError, Object, Array, JSON, Number, String, Boolean,
      };
      self.self = self;
      this.ctx = vm.createContext(self);
      vm.runInContext(WORKER_SRC, this.ctx, { filename: 'sketch.worker.js' });
      // OpenCV's virtual FS (the stub has none): record writes; env.fsFail makes it throw.
      const cvObj = () => self.cv;
      const install = () => {
        const c = cvObj();
        if (!c || c.FS_createDataFile) return;
        c.FS_createDataFile = (dir, file, bytes) => {
          if (env.fsFail) throw env.fsFail;
          env.fsFiles.push({ dir, file, n: bytes.length });
        };
      };
      install(); setTimeout(install, 0); setTimeout(install, 60);
    }
    postMessage(msg) {
      const data = { ...msg, imageData: msg.imageData && new ImageData(new Uint8ClampedArray(msg.imageData.data), msg.imageData.width, msg.imageData.height) };
      setTimeout(() => { if (!this.terminated) this.ctx.onmessage({ data: structuredClone(data) }); }, 0);
    }
    terminate() { this.terminated = true; }
  };
}
async function newEngine(env = makeEnv()) {
  const workers = [];
  const e = new SketchEngine('/src/sketch.worker.js', { WorkerImpl: makeVmWorkerClass(env, workers) });
  await e.ready;
  await new Promise((r) => setTimeout(r, 80));                 // FS fake installed after the stub's init
  return { e, workers, env };
}
const img = (w = 40, h = 30) => new ImageData(new Uint8ClampedArray(w * h * 4).fill(128), w, h);
const L = (style, strength = 100) => ({ style, params: { detail: 50, contrast: 50 }, strength });

// ---------- renderScene + fx loading ----------
test('worker reports fx scripts in ready (loaded vs 404 for H2 files not built yet); renderScene resolves {imageData, extras}', async () => {
  const { e } = await newEngine();
  assert.equal(e.fx.renderScene, true);
  assert.ok(e.fx.loaded.some((u) => u.endsWith('/fx/scene.js')) && e.fx.loaded.some((u) => u.endsWith('/fx/views.js')));
  const r = await e.renderScene({ layers: [L('vhs', 70), L('noir')] }, img());
  assert.deepEqual(Object.keys(r).sort(), ['extras', 'imageData']);
  assert.equal(r.extras, null);
  const plain = await e.renderStack([L('vhs', 70), L('noir')], img());
  assert.deepEqual(Buffer.from(r.imageData.data), Buffer.from(plain.data), 'plain scene = renderStack bytes');
  const x = await e.renderScene({ layers: [L('vhs')], view: 'edges' }, img());
  assert.ok(x.extras && x.extras.final, 'extras.final arrives through the worker');
  assert.equal(x.extras.final.width, 40);
});

test('renderScene validation: empty / > 3 / duplicate / Polaroid in subject → RenderError; unknown keys pass through', async () => {
  const { e } = await newEngine();
  const { MESSAGES } = await import('../../src/engine.js');
  for (const sc of [{ layers: [] }, { layers: [L('a'), L('b'), L('c'), L('d')] }, { layers: [L('vhs'), L('vhs')] },
    { layers: [L('vhs')], split: { on: true, subject: [L('polaroid')] } }, { layers: [L('vhs')], split: { on: true, subject: [L('noir'), L('noir')] } }]) {
    await assert.rejects(e.renderScene(sc, img()), (err) => err.name === 'RenderError' && err.message === MESSAGES.badStack, JSON.stringify(sc));
  }
  await assert.rejects(e.renderScene({ layers: [L('lomo')] }, img()), /Unknown style "lomo"/);
  const ok = await e.renderScene({ layers: [L('vhs')], futureThing: { a: 1 } }, img());
  assert.equal(ok.imageData.width, 40);
});

// ---------- sessions ----------
/** Inject an H2-style stage hook that keeps a deletable object in ctx.state, per session. */
function installHook(worker, log) {
  const ctx = worker.ctx;
  vm.runInContext('self.FX = self.FX || {};', ctx);
  ctx.FX.temporal = {
    sceneStage(cv, image, scene, c) {
      if (!c.state.temporal) {
        const mat = { sid: c.sessionId ?? 'none', deleted: 0, delete() { this.deleted++; log.deleted.push(this.sid); } };
        c.state.temporal = { frames: 0, nested: { mat } };   // state.temporal.nested.mat = depth 3 (the worker walks 3 levels)
        log.created.push(mat.sid);
      }
      c.state.temporal.frames++;
      log.frames.push([c.sessionId ?? 'none', c.state.temporal.frames]);
      return image;
    },
  };
}
const trailScene = { layers: [L('vhs')], trails: { on: true, kind: 'ghost', decay: 60, strength: 70 } };

test('sessions: state persists per sessionId; LRU keeps 4 and disposes the least recent (.delete() at depth 3)', async () => {
  const { e, workers } = await newEngine();
  const log = { created: [], deleted: [], frames: [] };
  installHook(workers[0], log);
  for (const sid of ['s1', 's2', 's1', 's3', 's4']) await e.renderScene(trailScene, img(), { sessionId: sid });
  assert.deepEqual(log.frames.filter(([s]) => s === 's1').map(([, n]) => n), [1, 2], 'state kept between frames of s1');
  assert.deepEqual(log.deleted, []);
  await e.renderScene(trailScene, img(), { sessionId: 's5' });       // 5 sessions → evict least recent = s2
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(log.deleted, ['s2'], 'least-recently used session disposed (depth-3 .delete())');
  await e.renderScene(trailScene, img(), { sessionId: 's2' });        // comes back fresh
  assert.equal(log.frames.at(-1)[1], 1, 's2 restarted from empty state');
});

test('resetSession disposes that session only; calls without a sessionId get a temporary state disposed after the job', async () => {
  const { e, workers } = await newEngine();
  const log = { created: [], deleted: [], frames: [] };
  installHook(workers[0], log);
  await e.renderScene(trailScene, img(), { sessionId: 'a' });
  await e.renderScene(trailScene, img(), { sessionId: 'b' });
  e.resetSession('a');
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(log.deleted, ['a']);
  await e.renderScene(trailScene, img(), { sessionId: 'b' });
  assert.equal(log.frames.at(-1)[1], 2, 'b untouched');
  await e.renderScene(trailScene, img());
  await e.renderScene(trailScene, img());
  assert.deepEqual(log.frames.filter(([s]) => s === 'none').map(([, n]) => n), [1, 1], 'no sessionId → fresh state each time');
  assert.deepEqual(log.deleted.filter((s) => s === 'none').length, 2, '…and it is disposed after each job');
  e.resetSession('never-existed');                                   // harmless
});

test('a worker restart clears every session (new worker = empty state)', async () => {
  // Note: the dev __hang style can't be used here: a vm "worker" shares Node's thread, so its for(;;)
  // would block the test process. The live-timeout → restart path is covered by engine-stack.test
  // (fake Worker) and e2e/watchdog.spec (real Chrome worker); this checks that a restart drops state.
  const env = makeEnv();
  const workers = [];
  const e = new SketchEngine('/src/sketch.worker.js', { WorkerImpl: makeVmWorkerClass(env, workers) });
  await e.ready;
  const log = { created: [], deleted: [], frames: [] };
  installHook(workers[0], log);
  await e.renderScene(trailScene, img(), { sessionId: 'x' });
  await e.renderScene(trailScene, img(), { sessionId: 'x' });
  assert.equal(log.frames.at(-1)[1], 2);
  e.restart();
  await e.ready;
  assert.equal(workers.length, 2);
  assert.equal(workers[0].terminated, true);
  installHook(workers[1], log);
  await e.renderScene(trailScene, img(), { sessionId: 'x' });
  assert.equal(log.frames.at(-1)[1], 1, 'new worker: session x starts empty');
});

// ---------- models ----------
test('loadModel: progress (bytes, known total, final = total), FS write once, Cache Storage put; 2nd worker loads from cache', async () => {
  const env = makeEnv();
  const { e } = await newEngine(env);
  const prog = [];
  e.addEventListener('progress', (ev) => prog.push(ev.detail));
  const r = await e.loadModel('yunet');
  assert.equal(r.path, '/face_detection_yunet_2023mar.onnx');
  assert.deepEqual(env.fetches, ['/vendor/models/face_detection_yunet_2023mar.onnx']);
  assert.ok(prog.length >= 2, `progress events (${prog.length})`);
  assert.ok(prog.every((p) => p.model === 'yunet' && p.total === 232589), 'total = known size, not content-length');
  assert.deepEqual(prog.at(-1), { model: 'yunet', loaded: 232589, total: 232589 });
  assert.ok(prog.every((p, i) => !i || p.loaded >= prog[i - 1].loaded), 'monotonic');
  assert.deepEqual(env.fsFiles, [{ dir: '/', file: 'face_detection_yunet_2023mar.onnx', n: 232589 }]);
  assert.equal(env.cacheName, 'lenslab-models-v1');
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(env.cache.get('/vendor/models/face_detection_yunet_2023mar.onnx').length, 232589);
  // The engine echoes the name it was given ({model} = the alias here); the path is what matters.
  assert.equal((await e.loadModel('face_detection_yunet_2023mar.onnx')).path, r.path, 'file-name alias, already loaded');
  assert.equal(env.fetches.length, 1, 'no second download in the same worker');
  const { e: e2 } = await newEngine(env);                            // same profile, new worker
  await e2.loadModel('yunet');
  assert.equal(env.fetches.length, 1, 'second worker loads from Cache Storage');
});

test('loadModel failures: network error / HTTP 500 / wrong size → ModelLoadError network; unknown name / FS failure → engine', async () => {
  for (const [opts, reason] of [[{ failFetch: true }, 'network'], [{ status: 500 }, 'network'], [{ sizes: { 'face_detection_yunet_2023mar.onnx': 1000 } }, 'network']]) {
    const { e } = await newEngine(makeEnv(opts));
    await assert.rejects(e.loadModel('yunet'), (err) => err.name === 'ModelLoadError' && err.reason === reason, JSON.stringify(opts));
  }
  const { e } = await newEngine();
  await assert.rejects(e.loadModel('yolo'), (err) => err.name === 'ModelLoadError' && err.reason === 'engine');
  const env = makeEnv(); env.fsFail = new Error('ENOSPC');
  const { e: e3 } = await newEngine(env);
  await assert.rejects(e3.loadModel('yunet'), (err) => err.reason === 'engine');
  const env4 = makeEnv(); env4.fsFail = new Error('File exists (EEXIST)');
  const { e: e4 } = await newEngine(env4);
  assert.equal((await e4.loadModel('yunet')).path, '/face_detection_yunet_2023mar.onnx', 'EEXIST counts as already written');
});

test('loadModel: a truncated cache entry is dropped and downloaded again', async () => {
  const env = makeEnv();
  env.cache.set('/vendor/models/face_detection_yunet_2023mar.onnx', new Uint8Array(10));
  const { e } = await newEngine(env);
  await e.loadModel('yunet');
  assert.equal(env.fetches.length, 1);
  assert.equal(env.fsFiles[0].n, 232589);
});

test('cancelModel: an in-flight download rejects AbortError reason cancelled; a quick re-load starts fresh and succeeds; renders keep working meanwhile', async () => {
  const env = makeEnv({ slow: 5, chunk: 65536 });
  const { e } = await newEngine(env);
  const p = e.loadModel('pphumanseg');
  const same = e.loadModel('pphumanseg');
  await new Promise((r) => setTimeout(r, 15));
  const render = await e.renderScene({ layers: [L('vhs')] }, img());   // not blocked by the download
  assert.equal(render.imageData.width, 40);
  assert.equal(e.cancelModel('pphumanseg'), true);
  await assert.rejects(p, (err) => err.name === 'AbortError' && err.reason === 'cancelled');
  await assert.rejects(same, (err) => err.reason === 'cancelled', 'the joined promise is cancelled too');
  assert.equal(e.cancelModel('pphumanseg'), false, 'nothing pending any more');
  const env2 = makeEnv();
  const { e: e2 } = await newEngine(env2);
  const q = e2.loadModel('yunet');
  e2.cancelModel('yunet');
  await assert.rejects(q, { name: 'AbortError' });
  assert.equal((await e2.loadModel('yunet')).model, 'yunet', 'cancel then reload does not join the aborting load');
});
