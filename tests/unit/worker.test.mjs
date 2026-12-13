// Runs the real src/sketch.worker.js (classic worker script) in a Node vm context with the
// test OpenCV stub, behind the real SketchEngine (qa-test-engineer, Wave F).
// Proves: unknown style id → {type:'error'} → engine rejects with RenderError "Unknown style …",
// the worker is NOT restarted; params (mode, stampText) arrive unchanged; Polaroid comes back larger.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { installShims } from '../helpers/node-shims.mjs';
installShims();
const { SketchEngine } = await import('../../src/engine.js');

const root = new URL('../../', import.meta.url);
const FILES = {
  '/vendor/opencv-4.13.0/opencv.js': readFileSync(new URL('tests/fixtures/opencv-stub.js', root), 'utf8'),
  '/src/styles.js': readFileSync(new URL('src/styles.js', root), 'utf8'),
};
const WORKER_SRC = readFileSync(new URL('src/sketch.worker.js', root), 'utf8');

/** A Worker look-alike: one vm context per instance, messages structured-cloned both ways. */
function makeVmWorkerClass(log) {
  return class VmWorker {
    constructor(url) {
      this.url = url; this.terminated = false;
      const self = {
        location: { search: url.includes('?') ? url.slice(url.indexOf('?')) : '' },
        postMessage: (data) => { if (!this.terminated) setTimeout(() => this.onmessage && this.onmessage({ data }), 0); },
        importScripts: (u) => { if (!(u in FILES)) throw new Error('404 ' + u); vm.runInContext(FILES[u], this.ctx, { filename: u }); },
        console, setTimeout, clearTimeout, ImageData, Uint8Array, Uint8ClampedArray, Int8Array, Float32Array, Int32Array, Math, Date,
      };
      self.self = self;
      this.ctx = vm.createContext(self);
      vm.runInContext(WORKER_SRC, this.ctx, { filename: 'sketch.worker.js' });
    }
    postMessage(msg) {
      log.push(structuredClone({ ...msg, imageData: undefined }));
      const data = { ...msg, imageData: msg.imageData && new ImageData(new Uint8ClampedArray(msg.imageData.data), msg.imageData.width, msg.imageData.height) };
      setTimeout(() => { if (!this.terminated) this.ctx.onmessage({ data }); }, 0);
    }
    terminate() { this.terminated = true; }
  };
}
const img = (w = 40, h = 30) => new ImageData(new Uint8ClampedArray(w * h * 4).fill(128), w, h);

test('worker + engine: unknown style id → RenderError "Unknown style", engine stays ready', async () => {
  const log = [];
  const e = new SketchEngine('/src/sketch.worker.js', { WorkerImpl: makeVmWorkerClass(log) });
  await e.ready;
  await assert.rejects(e.render('lomo-2030', { detail: 50, contrast: 50 }, img()), (err) => {
    assert.equal(err.name, 'RenderError');
    assert.match(err.message, /^Unknown style "lomo-2030"\. Known styles: /);
    for (const id of ['pencil', 'digicam', 'noir']) assert.ok(err.message.includes(id), id);
    return true;
  });
  assert.equal(e.state, 'ready');
  const ok = await e.render('vhs', { detail: 50, contrast: 50 }, img());   // the next render still works
  assert.equal(ok.width, 40);
});

test('worker + engine: all 19 catalog styles render through the real worker; Polaroid output is larger', async () => {
  const log = [];
  const e = new SketchEngine('/src/sketch.worker.js', { WorkerImpl: makeVmWorkerClass(log) });
  await e.ready;
  const cat = await import('../../src/style-catalog.js');
  for (const s of cat.STYLES) {
    const out = await e.render(s.id, { detail: 50, contrast: 50, ...(s.modes ? { mode: s.modes[0].value } : {}) }, img(80, 60), { supersede: false });
    if (s.id === 'polaroid') { assert.equal(out.width, 80 + 2 * 4); assert.equal(out.height, 60 + 4 + 14); }
    else { assert.equal(out.width, 80, s.id); assert.equal(out.height, 60, s.id); }
  }
});

test('worker + engine: params (mode, stampText) reach the worker unchanged', async () => {
  const log = [];
  const e = new SketchEngine('/src/sketch.worker.js', { WorkerImpl: makeVmWorkerClass(log) });
  await e.ready;
  const params = { detail: 61, contrast: 39, mode: 'stamp', stampText: "'26 12 05" };
  await e.render('digicam', params, img(320, 240));
  assert.deepEqual(log.at(-1).params, params);
  assert.equal(log.at(-1).style, 'digicam');
});

// ---------- Wave G: renderStack through the real worker (G-contract §3, G-D4) ----------
const { MESSAGES } = await import('../../src/engine.js');
const L = (style, strength = 100) => ({ style, params: { detail: 50, contrast: 50 }, strength });

test('worker + engine: renderStack works; Polaroid given first is moved to the top (framed output)', async () => {
  const e = new SketchEngine('/src/sketch.worker.js', { WorkerImpl: makeVmWorkerClass([]) });
  await e.ready;
  const a = await e.renderStack([L('vhs', 70), L('glow', 100)], img(80, 60));
  assert.deepEqual([a.width, a.height], [80, 60]);
  const b = await e.renderStack([L('polaroid', 100), L('noir', 50)], img(80, 60));
  assert.deepEqual([b.width, b.height], [88, 78]);
});

test('worker: the same style twice → error whose message equals MESSAGES.badStack (engine RenderError, still ready)', async () => {
  const e = new SketchEngine('/src/sketch.worker.js', { WorkerImpl: makeVmWorkerClass([]) });
  await e.ready;
  for (const layers of [[L('vhs'), L('vhs', 50)], [L('glow'), L('noir'), L('glow')]]) {
    for (const live of [false, true]) {
      await assert.rejects(e.renderStack(layers, img(), { live }), (err) => {
        assert.equal(err.name, 'RenderError');
        assert.equal(err.message, MESSAGES.badStack);
        assert.equal(err.live, live);
        return true;
      });
    }
  }
  assert.equal(e.state, 'ready');
  assert.equal((await e.renderStack([L('vhs')], img())).width, 40);
});

test('worker: unknown style in a stack → "Unknown style" error; render() keeps working afterwards', async () => {
  const e = new SketchEngine('/src/sketch.worker.js', { WorkerImpl: makeVmWorkerClass([]) });
  await e.ready;
  await assert.rejects(e.renderStack([L('vhs'), L('lomo-2030')], img()), (err) => /Unknown style "lomo-2030"/.test(err.message) && err.name === 'RenderError');
  assert.equal((await e.render('pencil', { detail: 50, contrast: 50 }, img())).width, 40);
});

test('worker: the wire message for a live frame carries live:true and the layers unchanged', async () => {
  const log = [];
  const e = new SketchEngine('/src/sketch.worker.js', { WorkerImpl: makeVmWorkerClass(log) });
  await e.ready;
  const layers = [L('digicam', 80), L('polaroid', 40)];
  layers[0].params = { detail: 61, contrast: 39, mode: 'stamp', stampText: "'26 12 05" };
  await e.renderStack(layers, img(320, 240), { live: true });
  const m = log.at(-1);
  assert.equal(m.type, 'renderStack');
  assert.equal(m.live, true);
  assert.deepEqual(m.layers, layers);
});

test('worker: BAD_STACK text in the worker equals engine MESSAGES.badStack (kept in sync by hand)', () => {
  const w = readFileSync(new URL('src/sketch.worker.js', root), 'utf8');
  const m = w.match(/var BAD_STACK = "([^"]+)";/);
  assert.ok(m, 'BAD_STACK constant present');
  assert.equal(m[1], MESSAGES.badStack);
});
