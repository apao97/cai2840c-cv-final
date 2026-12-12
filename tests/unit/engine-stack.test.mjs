// Unit tests for engine.renderStack and live frames (qa-test-engineer, Wave G; G-contract §3).
// Fake Worker as in engine.test.mjs. Covers: message shape, layer copies, stack-size checks,
// live dropping (one frame in flight), live 4 s watchdog → restart → resume, err.live on every
// live error, stats/live events, and that the old render() still sends type 'render'.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installShims } from '../helpers/node-shims.mjs';
installShims();
const { SketchEngine, MESSAGES, LIVE_TIMEOUT_MS, RENDER_TIMEOUT_MS, MAX_LAYERS } = await import('../../src/engine.js');

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
function makeWorkerClass() {
  const workers = [];
  class FakeWorker {
    constructor(url) { this.url = url; this.sent = []; this.terminated = false; workers.push(this); }
    postMessage(msg, transfer) { this.sent.push({ msg, transfer }); }
    terminate() { this.terminated = true; }
    emit(data) { this.onmessage && this.onmessage({ data }); }
    ready() { this.emit({ type: 'ready', version: '4.13.0', heapBytes: 1000 }); }
    last() { return this.sent[this.sent.length - 1].msg; }
    reply(extra = {}) { const m = this.last(); this.emit({ type: 'result', id: m.id, imageData: new ImageData(2, 2), ms: 12, heapBytes: 2000, ...extra }); }
  }
  return { FakeWorker, workers };
}
const img = () => new ImageData(new Uint8ClampedArray(4 * 4 * 4).fill(9), 4, 4);
const L = (style, strength = 100, params = { detail: 50, contrast: 50 }) => ({ style, params, strength });
async function readyEngine() {
  const { FakeWorker, workers } = makeWorkerClass();
  const e = new SketchEngine('/w.js', { WorkerImpl: FakeWorker });
  workers[0].ready(); await e.ready;
  return { e, workers };
}
/** Catch a rejection now (no unhandled rejection) and hand it back later. */
const settled = (p) => p.then((v) => ({ v }), (err) => ({ err }));

test('constants: live watchdog 4 s, normal 15 s, max 3 layers', () => {
  assert.equal(LIVE_TIMEOUT_MS, 4000);
  assert.equal(RENDER_TIMEOUT_MS, 15000);
  assert.equal(MAX_LAYERS, 3);
  assert.equal(MESSAGES.badStack, "These filters can't be combined. Remove one and try again.");
  assert.equal(MESSAGES.liveTimeout, 'The preview got stuck, so it restarted.');
  assert.equal(MESSAGES.liveFail, 'A filter hit a problem. Still trying…');
});

test('renderStack sends {type:"renderStack", id, layers, imageData, live} with copied layers and a transferred copy', async () => {
  const { e, workers } = await readyEngine();
  const layers = [L('vhs', 70), L('digicam', 100, { detail: 60, contrast: 40, mode: 'stamp', stampText: "'26 12 05" })];
  const input = img();
  const p = e.renderStack(layers, input);
  await tick();
  const { msg, transfer } = workers[0].sent[0];
  assert.equal(msg.type, 'renderStack');
  assert.equal(msg.live, false);
  assert.deepEqual(msg.layers, layers);
  assert.notEqual(msg.layers[1].params, layers[1].params, 'params are copied');
  assert.equal(transfer[0], msg.imageData.data.buffer);
  assert.notEqual(msg.imageData.data.buffer, input.data.buffer, 'the caller keeps its buffer by default');
  layers[0].strength = 1;                                             // later caller mutation
  assert.equal(msg.layers[0].strength, 70);
  workers[0].reply();
  assert.equal((await p).width, 2);
});

test('old render() still sends type "render" (a stack of 1 at 100 % through the old path)', async () => {
  const { e, workers } = await readyEngine();
  const p = e.render('pencil', { detail: 50, contrast: 50 }, img());
  await tick();
  assert.equal(workers[0].last().type, 'render');
  assert.equal(workers[0].last().style, 'pencil');
  workers[0].reply();
  await p;
});

test('stack size: 0 or > 3 layers or a non-array → RenderError badStack, nothing sent', async () => {
  const { e, workers } = await readyEngine();
  for (const layers of [[], [L('a'), L('b'), L('c'), L('d')], 'vhs', null]) {
    for (const live of [false, true]) {
      const { err } = await settled(e.renderStack(layers, img(), { live }));
      assert.equal(err.name, 'RenderError');
      assert.equal(err.message, MESSAGES.badStack);
      assert.equal(err.live, live);
    }
  }
  assert.equal(workers[0].sent.length, 0);
});

test('live: one frame in flight; frames sent while busy are dropped with StaleRenderError {live, dropped}', async () => {
  const { e, workers } = await readyEngine();
  e.resetLiveStats();
  const a = e.renderStack([L('vhs')], img(), { live: true });
  await tick();
  const dropped = await Promise.all([1, 2, 3].map(() => settled(e.renderStack([L('vhs')], img(), { live: true }))));
  for (const { err } of dropped) {
    assert.equal(err.name, 'StaleRenderError');
    assert.equal(err.live, true);
    assert.equal(err.dropped, true);
  }
  assert.equal(workers[0].sent.length, 1, 'only the first live frame reached the worker');
  assert.equal(e.stats.droppedFrames, 3);
  workers[0].reply();
  await a;
  // after it finished, the next frame goes through
  const b = e.renderStack([L('vhs')], img(), { live: true });
  await tick();
  assert.equal(workers[0].sent.length, 2);
  assert.equal(workers[0].last().live, true);
  workers[0].reply();
  await b;
});

test('live frames are also dropped while a normal render is queued or in flight (no backlog)', async () => {
  const { e, workers } = await readyEngine();
  const save = e.renderStack([L('vhs')], img(), { supersede: false });
  await tick();
  const { err } = await settled(e.renderStack([L('vhs')], img(), { live: true }));
  assert.equal(err.dropped, true);
  workers[0].reply();
  await save;
});

test('live watchdog: a frame over the timeout → EngineTimeoutError {live, consecutive}, worker restarted, frames dropped until ready, then resume', async () => {
  const { e, workers } = await readyEngine();
  const events = [];
  e.addEventListener('live', (ev) => events.push(ev.detail));
  const stuck = settled(e.renderStack([L('vhs')], img(), { live: true, timeoutMs: 30 }));
  const { err } = await stuck;
  assert.equal(err.name, 'EngineTimeoutError');
  assert.equal(err.message, MESSAGES.liveTimeout);
  assert.equal(err.live, true);
  assert.equal(err.consecutive, 1);
  assert.equal(workers[0].terminated, true);
  assert.equal(workers.length, 2, 'a new worker was spawned');
  assert.equal(e.stats.liveTimeouts, 1);
  assert.deepEqual(events.at(-1), { state: 'timeout', message: MESSAGES.liveTimeout, consecutive: 1 });
  // while the new worker loads, live frames are dropped
  const early = await settled(e.renderStack([L('vhs')], img(), { live: true }));
  assert.equal(early.err.dropped, true);
  // second consecutive timeout counts up; a successful frame resets the count
  workers[1].ready(); await e.ready;
  const again = await settled(e.renderStack([L('vhs')], img(), { live: true, timeoutMs: 30 }));
  assert.equal(again.err.consecutive, 2);
  workers[2].ready(); await e.ready;
  const ok = e.renderStack([L('vhs')], img(), { live: true });
  await tick();
  workers[2].reply();
  assert.equal((await ok).width, 2);
  const third = await settled(e.renderStack([L('vhs')], img(), { live: true, timeoutMs: 30 }));
  assert.equal(third.err.consecutive, 1, 'a good frame resets the consecutive count');
  assert.equal(e.state === 'failed', false, 'live timeouts never fail the engine');
});

test('live timeouts do not use up the crash auto-restart (a later crash still restarts once)', async () => {
  const { e, workers } = await readyEngine();
  await settled(e.renderStack([L('vhs')], img(), { live: true, timeoutMs: 20 }));
  workers[1].ready(); await e.ready;
  const p = settled(e.renderStack([L('vhs')], img()));
  await tick();
  workers[1].emit({ type: 'fatal', message: 'abort(OOM)' });
  const { err } = await p;
  assert.equal(err.name, 'EngineCrashError');
  assert.equal(workers.length, 3, 'crash restarted the worker');
  assert.notEqual(e.state, 'failed');
});

test('normal (non-live) stack timeout uses the 15 s message, not the live one', async () => {
  const { e } = await readyEngine();
  const { err } = await settled(e.renderStack([L('vhs')], img(), { timeoutMs: 20 }));
  assert.equal(err.name, 'EngineTimeoutError');
  assert.equal(err.message, MESSAGES.timeout);
  assert.ok(!err.live);
});

test('every live error carries err.live = true: RenderError from the worker, crash; and emits a live event', async () => {
  const { e, workers } = await readyEngine();
  const events = [];
  e.addEventListener('live', (ev) => events.push(ev.detail));
  const p = settled(e.renderStack([L('vhs')], img(), { live: true }));
  await tick();
  workers[0].emit({ type: 'error', id: workers[0].last().id, message: MESSAGES.badStack });
  const { err } = await p;
  assert.equal(err.name, 'RenderError');
  assert.equal(err.live, true);
  assert.equal(err.message, MESSAGES.badStack);
  assert.deepEqual(events.at(-1), { state: 'error', message: MESSAGES.liveFail });
  const c = settled(e.renderStack([L('vhs')], img(), { live: true }));
  await tick();
  workers[0].emit({ type: 'error', id: workers[0].last().id, message: 'abort', fatal: true });
  const crash = await c;
  assert.equal(crash.err.name, 'EngineCrashError');
  assert.equal(crash.err.live, true);
  // non-live errors do not get live = true
  workers[1].ready(); await e.ready;
  const n = settled(e.renderStack([L('vhs')], img()));
  await tick();
  workers[1].emit({ type: 'error', id: workers[1].last().id, message: 'x' });
  assert.equal((await n).err.live, false);
});

test('live stats: ok events with ms; fps averaged; resetLiveStats clears counters', async () => {
  const { e, workers } = await readyEngine();
  const events = [];
  e.addEventListener('live', (ev) => events.push(ev.detail));
  for (let i = 0; i < 3; i++) {
    const p = e.renderStack([L('vhs')], img(), { live: true });
    await tick(20);
    workers[0].reply({ ms: 7 });
    await p;
  }
  assert.equal(e.stats.lastLiveMs, 7);
  assert.ok(e.stats.liveFps > 0 && e.stats.liveFps < 200, `fps ${e.stats.liveFps}`);
  assert.equal(events.filter((d) => d.state === 'ok').length, 3);
  e.resetLiveStats();
  assert.deepEqual({ ...e.stats, lastRenderMs: null }, { lastRenderMs: null, lastLiveMs: null, liveFps: null, droppedFrames: 0, liveTimeouts: 0 });
});

test('failed engine: renderStack rejects EngineLoadError at once (live flag kept)', async () => {
  const { FakeWorker, workers } = makeWorkerClass();
  const e = new SketchEngine('/w.js', { WorkerImpl: FakeWorker, readyTimeoutMs: 20 });
  await assert.rejects(e.ready);
  const { err } = await settled(e.renderStack([L('vhs')], img(), { live: true }));
  assert.equal(err.name, 'EngineLoadError');
  assert.equal(err.live, true);
  assert.equal(workers[0].sent.length, 0);
});
