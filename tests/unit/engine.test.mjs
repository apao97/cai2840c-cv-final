// Unit tests for src/engine.js with a fake Worker (qa-test-engineer):
// ready/timeout, latest-wins, watchdog terminate+respawn, auto-restart once, transfer copies.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installShims } from '../helpers/node-shims.mjs';
installShims();
const { SketchEngine, MESSAGES } = await import('../../src/engine.js');

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
function makeWorkerClass() {
  const workers = [];
  class FakeWorker {
    constructor(url) { this.url = url; this.sent = []; this.terminated = false; workers.push(this); }
    postMessage(msg, transfer) { this.sent.push({ msg, transfer }); }
    terminate() { this.terminated = true; }
    emit(data) { this.onmessage && this.onmessage({ data }); }
    ready() { this.emit({ type: 'ready', version: '4.13.0', heapBytes: 1000 }); }
    reply(i = this.sent.length - 1, extra = {}) {
      const { msg } = this.sent[i];
      this.emit({ type: 'result', id: msg.id, imageData: new ImageData(msg.imageData ? 1 : 1, 1), ms: 5, heapBytes: 2000, ...extra });
    }
  }
  return { FakeWorker, workers };
}
const img = () => new ImageData(new Uint8ClampedArray(4 * 4 * 4).fill(9), 4, 4);

test('ready resolves on {type:"ready"}; worker is created with the given URL', async () => {
  const { FakeWorker, workers } = makeWorkerClass();
  const e = new SketchEngine('/src/sketch.worker.js', { WorkerImpl: FakeWorker });
  assert.equal(workers[0].url, '/src/sketch.worker.js');
  workers[0].ready();
  await e.ready;
  assert.equal(e.state, 'ready');
  assert.equal(e.version, '4.13.0');
  assert.equal(e.debugHeap(), 1000);
});

test('ready rejects with a clear message after the load timeout', async () => {
  const { FakeWorker } = makeWorkerClass();
  const e = new SketchEngine('/w.js', { WorkerImpl: FakeWorker, readyTimeoutMs: 30 });
  await assert.rejects(e.ready, (err) => err.name === 'EngineLoadError' && err.message === MESSAGES.loadTimeout);
  assert.equal(e.state, 'failed');
});

test('fatal before ready rejects ready', async () => {
  const { FakeWorker, workers } = makeWorkerClass();
  const e = new SketchEngine('/w.js', { WorkerImpl: FakeWorker });
  workers[0].emit({ type: 'fatal', message: 'Could not load OpenCV' });
  await assert.rejects(e.ready, /Could not load OpenCV/);
});

test('render sends the contract message with a transferred COPY of the buffer', async () => {
  const { FakeWorker, workers } = makeWorkerClass();
  const e = new SketchEngine('/w.js', { WorkerImpl: FakeWorker });
  workers[0].ready(); await e.ready;
  const input = img();
  const p = e.render('pencil', { detail: 60, contrast: 40 }, input);
  await tick();
  const { msg, transfer } = workers[0].sent[0];
  assert.equal(msg.type, 'render');
  assert.equal(msg.style, 'pencil');
  assert.deepEqual(msg.params, { detail: 60, contrast: 40 });
  assert.equal(typeof msg.id, 'number');
  assert.equal(transfer[0], msg.imageData.data.buffer);
  assert.notEqual(msg.imageData.data.buffer, input.data.buffer, 'caller buffer must not be transferred by default');
  workers[0].reply(0);
  const out = await p;
  assert.ok(out instanceof ImageData);
  assert.equal(e.debugHeap(), 2000);
});

test('latest wins: older previews reject as StaleRenderError, only one job in flight', async () => {
  const { FakeWorker, workers } = makeWorkerClass();
  const e = new SketchEngine('/w.js', { WorkerImpl: FakeWorker });
  workers[0].ready(); await e.ready;
  const p1 = e.render('ink', { detail: 1, contrast: 1 }, img());
  const p2 = e.render('ink', { detail: 2, contrast: 2 }, img());
  const p1r = assert.rejects(p1, { name: 'StaleRenderError' });
  const p2r = assert.rejects(p2, { name: 'StaleRenderError' });
  const p3 = e.render('ink', { detail: 3, contrast: 3 }, img());
  await tick();
  assert.equal(workers[0].sent.length, 1, 'only one job is sent while the worker is busy');
  await p2r;
  workers[0].reply(0);                               // p1's result arrives, but p1 is stale
  await p1r;
  await tick();
  assert.equal(workers[0].sent.length, 2);
  assert.equal(workers[0].sent[1].msg.params.detail, 3);
  workers[0].reply(1);
  assert.ok((await p3) instanceof ImageData);
});

test('save renders ({supersede:false}) are never dropped by previews', async () => {
  const { FakeWorker, workers } = makeWorkerClass();
  const e = new SketchEngine('/w.js', { WorkerImpl: FakeWorker });
  workers[0].ready(); await e.ready;
  const save = e.render('charcoal', { detail: 50, contrast: 50 }, img(), { supersede: false });
  const prev = e.render('charcoal', { detail: 60, contrast: 50 }, img());
  await tick();
  workers[0].reply(0);
  assert.ok((await save) instanceof ImageData);
  await tick();
  workers[0].reply(1);
  assert.ok((await prev) instanceof ImageData);
});

test('watchdog: a stuck job terminates the worker, respawns, and the next render works', async () => {
  const { FakeWorker, workers } = makeWorkerClass();
  const e = new SketchEngine('/w.js', { WorkerImpl: FakeWorker });
  workers[0].ready(); await e.ready;
  const stuck = e.render('__hang', {}, img(), { timeoutMs: 40 });
  await assert.rejects(stuck, (err) => err.name === 'EngineTimeoutError' && err.message === MESSAGES.timeout);
  assert.equal(workers[0].terminated, true);
  assert.equal(workers.length, 2, 'a new worker was spawned');
  assert.equal(e.state, 'loading');
  workers[1].ready(); await e.ready;
  const ok = e.render('pencil', {}, img());
  await tick();
  workers[1].reply(0);
  assert.ok((await ok) instanceof ImageData);
  // a late reply from the dead worker is ignored
  workers[0].emit({ type: 'result', id: 1, imageData: new ImageData(1, 1) });
});

test('fatal error after ready restarts once automatically, then gives up', async () => {
  const { FakeWorker, workers } = makeWorkerClass();
  const e = new SketchEngine('/w.js', { WorkerImpl: FakeWorker });
  workers[0].ready(); await e.ready;
  const p = e.render('pencil', {}, img());
  await tick();
  workers[0].emit({ type: 'error', id: workers[0].sent[0].msg.id, message: 'Aborted(OOM)', fatal: true });
  await assert.rejects(p, { name: 'EngineCrashError' });
  assert.equal(workers.length, 2);
  workers[1].ready(); await e.ready;
  workers[1].onerror({ message: 'crash again', preventDefault() {} });
  assert.equal(e.state, 'failed');
  await assert.rejects(e.render('pencil', {}, img()), { name: 'EngineLoadError' });
  // Repair → Restart engine recovers
  const r = e.restart();
  workers[2].ready();
  await r;
  assert.equal(e.state, 'ready');
});

test('a normal render error rejects only that job', async () => {
  const { FakeWorker, workers } = makeWorkerClass();
  const e = new SketchEngine('/w.js', { WorkerImpl: FakeWorker });
  workers[0].ready(); await e.ready;
  const p = e.render('nope', {}, img());
  await tick();
  workers[0].emit({ type: 'error', id: workers[0].sent[0].msg.id, message: 'Unknown style: nope' });
  await assert.rejects(p, { name: 'RenderError', message: 'Unknown style: nope' });
  assert.equal(workers.length, 1);
  assert.equal(e.state, 'ready');
});

test('restart during loading settles the old ready promise', async () => {
  const { FakeWorker, workers } = makeWorkerClass();
  const e = new SketchEngine('/w.js', { WorkerImpl: FakeWorker });
  const oldReady = e.ready;
  e.restart();
  workers[1].ready();
  await oldReady;
  assert.equal(workers[0].terminated, true);
});
