// src/engine.js — page-side wrapper around the OpenCV worker (owner: webassembly-expert)
//
// Contract (CLAUDE.md "Shared contracts"):
//   const engine = new SketchEngine('/src/sketch.worker.js');
//   await engine.ready;                                       // rejects after 30 s
//   const out = await engine.render(style, params, imageData, { timeoutMs: 15000 });
//   engine.restart();                                         // terminate + respawn
//   // Wave G (docs/handoffs/G-contract.md §3): layered filters and live camera frames
//   const out = await engine.renderStack(layers, imageData, { timeoutMs, live });
//   engine.stats;          // { lastRenderMs, lastLiveMs, liveFps, droppedFrames, liveTimeouts }
//   engine.resetLiveStats();
//
// Behaviour:
//   - Latest wins: a new "preview" render supersedes any older preview that is queued or
//     in flight; superseded promises reject with err.name === 'StaleRenderError' (UI ignores).
//     Pass { supersede: false } for renders that must not be dropped (the full-size Save).
//   - One job in flight at a time; the worker never builds a backlog during slider drags.
//   - Watchdog: a job that exceeds timeoutMs terminates the worker, spawns a fresh one and
//     rejects with err.name === 'EngineTimeoutError'.
//   - A fatal worker error (OOM/abort, crash) restarts the worker automatically once.
//   - The input ImageData is copied before transfer unless { transfer: true } is passed,
//     so callers can keep using their ImageData.
//   - Events (EventTarget): 'status' with detail {state:'loading'|'ready'|'failed'|'restarting',
//     message?}; 'heap' with detail {bytes}; 'live' with detail
//     {state:'ok'|'error'|'timeout', message?, ms?, fps?, consecutive?} (live frames only).
//   - Live frames (renderStack with { live: true }): at most one job in flight. A live frame
//     that arrives while the engine is busy or not ready is DROPPED at once (rejects with
//     StaleRenderError, err.live = true, err.dropped = true). Live watchdog is 4 s: on timeout
//     the worker is restarted, the frame rejects with EngineTimeoutError (err.live = true,
//     err.consecutive = timeouts in a row) and the next frame after 'ready' goes through.
//     Every error from a live frame carries err.live = true so the UI shows a status line,
//     never a modal or toast.

export const READY_TIMEOUT_MS = 30000;
export const RENDER_TIMEOUT_MS = 15000;
export const LIVE_TIMEOUT_MS = 4000;
export const MAX_LAYERS = 3;

function copyImage(imageData, transfer) {
  return transfer ? imageData
    : new ImageData(new Uint8ClampedArray(imageData.data), imageData.width, imageData.height);
}

function namedError(name, message, extra) {
  const err = new Error(message);
  err.name = name;
  if (extra) Object.assign(err, extra);
  return err;
}

export const MESSAGES = {
  loadTimeout: "The image engine didn't load. Check your connection and reload the page.",   // flows.md engine.failed
  timeout: 'That took too long, so we restarted the engine. Try a smaller photo or fewer filters.', // flows.md §4 engine.timeout
  crashed: "The image engine stopped unexpectedly and was restarted. Please try again.",
  failedTwice: 'The image engine stopped. Restart it in Repair or reload the page.',        // flows.md §3 banner
  startFailed: "The image engine couldn't start: ",
  renderFail: "Couldn't update the preview.",
  unavailable: "The image engine isn't available. Restart it in Repair or reload the page.",
  reset: 'The image engine was restarted.',
  liveTimeout: 'The preview got stuck, so it restarted.',                                  // Wren, Wave G
  liveFail: 'A filter hit a problem. Still trying…',                                         // Wren, Wave G
  badStack: "These filters can't be combined. Remove one and try again.",                   // Wren, Wave G
};

export class SketchEngine extends EventTarget {
  constructor(workerUrl = '/src/sketch.worker.js', { WorkerImpl, readyTimeoutMs = READY_TIMEOUT_MS } = {}) {
    super();
    this.workerUrl = workerUrl;
    this.WorkerImpl = WorkerImpl || globalThis.Worker;
    this.readyTimeoutMs = readyTimeoutMs;
    this.state = 'loading';
    this.version = null;
    this.lastHeapBytes = null;
    this.lastRenderMs = null;
    this.stats = { lastRenderMs: null, lastLiveMs: null, liveFps: null, droppedFrames: 0, liveTimeouts: 0 };
    this._lastLiveDoneAt = null;
    this._liveConsecutiveTimeouts = 0;
    this._nextId = 1;
    this._queue = [];          // jobs waiting to be sent
    this._current = null;      // job in flight
    this._autoRestartUsed = false;
    this._spawn();
  }

  /** Dev/test helper: Wasm heap size reported with the last result (bytes) or null. */
  debugHeap() { return this.lastHeapBytes; }

  _setState(state, message) {
    this.state = state;
    this.dispatchEvent(new CustomEvent('status', { detail: { state, message } }));
  }

  _spawn() {
    this._setState('loading');
    // If a previous ready promise never settled (restart during loading), settle it with
    // the new one so nobody awaiting the old promise waits forever.
    const pending = this._resolveReady && !this._isReady
      ? { res: this._resolveReady, rej: this._rejectReady } : null;
    let resolveReady, rejectReady;
    this.ready = new Promise((res, rej) => { resolveReady = res; rejectReady = rej; });
    this.ready.catch(() => {});            // avoid unhandled-rejection noise; callers still see it
    if (pending) this.ready.then(pending.res, pending.rej);
    this._resolveReady = resolveReady;
    this._rejectReady = rejectReady;
    this._isReady = false;

    const worker = new this.WorkerImpl(this.workerUrl);   // classic worker (importScripts)
    this._worker = worker;
    this._readyTimer = setTimeout(() => {
      if (this._worker !== worker || this._isReady) return;
      this._fail(MESSAGES.loadTimeout);
    }, this.readyTimeoutMs);

    worker.onmessage = (e) => { if (this._worker === worker) this._onMessage(e.data || {}); };
    worker.onerror = (e) => {
      if (this._worker !== worker) return;
      if (e && typeof e.preventDefault === 'function') e.preventDefault();
      const text = (e && e.message) || 'Worker error';
      if (!this._isReady) this._fail(MESSAGES.startFailed + text);
      else this._crash(text);
    };
  }

  _fail(message) {
    clearTimeout(this._readyTimer);
    this._setState('failed', message);
    this._rejectReady(namedError('EngineLoadError', message));
    this._rejectAll(namedError('EngineLoadError', message));
    try { this._worker && this._worker.terminate(); } catch (_) { /* ignore */ }
  }

  _onMessage(msg) {
    switch (msg.type) {
      case 'ready':
        clearTimeout(this._readyTimer);
        this._isReady = true;
        this.version = msg.version || null;
        if (msg.heapBytes != null) this._heap(msg.heapBytes);
        this._setState('ready');
        this._resolveReady();
        this._pump();
        break;
      case 'fatal':
        if (!this._isReady) this._fail(msg.message || 'OpenCV failed to load.');
        else this._crash(msg.message);
        break;
      case 'result':
      case 'error': {
        const job = this._current;
        if (!job || job.id !== msg.id) return;            // stale id from before a restart
        clearTimeout(job.timer);
        this._current = null;
        if (msg.type === 'result') {
          this._autoRestartUsed = false;
          this.lastRenderMs = msg.ms != null ? msg.ms : null;
          this.stats.lastRenderMs = this.lastRenderMs;
          if (msg.heapBytes != null) this._heap(msg.heapBytes);
          if (job.live) this._liveDone(msg.ms);
          if (job.stale) job.reject(namedError('StaleRenderError', 'Superseded by a newer render'));
          else job.resolve(msg.imageData);
          this._pump();
        } else if (msg.fatal) {
          job.reject(namedError('EngineCrashError', MESSAGES.crashed, { detail: msg.message, live: !!job.live }));
          if (job.live) this._liveEvent({ state: 'error', message: MESSAGES.crashed });
          this._crash(msg.message, { alreadyRejected: true });
        } else {
          job.reject(namedError('RenderError', msg.message || MESSAGES.renderFail, { live: !!job.live }));
          if (job.live) this._liveEvent({ state: 'error', message: MESSAGES.liveFail });
          this._pump();
        }
        break;
      }
      default:
        break;
    }
  }

  _liveEvent(detail) {
    this.dispatchEvent(new CustomEvent('live', { detail }));
  }

  _liveDone(ms) {
    const now = Date.now();
    this._liveConsecutiveTimeouts = 0;
    this.stats.lastLiveMs = ms != null ? ms : null;
    if (this._lastLiveDoneAt != null) {
      const dt = now - this._lastLiveDoneAt;
      // Gaps over 2 s mean the loop paused (tab hidden, restart): don't count them.
      if (dt > 0 && dt <= 2000) {
        const inst = 1000 / dt;
        this.stats.liveFps = this.stats.liveFps == null ? inst : this.stats.liveFps * 0.8 + inst * 0.2;
      }
    }
    this._lastLiveDoneAt = now;
    this._liveEvent({ state: 'ok', ms: this.stats.lastLiveMs, fps: this.stats.liveFps });
  }

  /** Clear live counters (call when entering or leaving Live mode). */
  resetLiveStats() {
    Object.assign(this.stats, { lastLiveMs: null, liveFps: null, droppedFrames: 0, liveTimeouts: 0 });
    this._lastLiveDoneAt = null;
    this._liveConsecutiveTimeouts = 0;
  }

  _heap(bytes) {
    this.lastHeapBytes = bytes;
    this.dispatchEvent(new CustomEvent('heap', { detail: { bytes } }));
  }

  /**
   * Render a style preview or final image. Resolves with an ImageData (usually the input
   * size; some styles, e.g. Polaroid, return a larger frame).
   * @param {string} style  any id in self.STYLES (15 styles, docs/handoffs/F-contract.md)
   * @param {{detail:number, contrast:number, mode?:string, stampText?:string}} params
   *        passed to the style function as given (shallow copy, then structured clone)
   * @param {ImageData} imageData
   * @param {{timeoutMs?:number, supersede?:boolean, transfer?:boolean}} [opts]
   */
  render(style, params, imageData, opts = {}) {
    const { timeoutMs = RENDER_TIMEOUT_MS, supersede = true, transfer = false } = opts;
    if (this.state === 'failed') {
      return Promise.reject(namedError('EngineLoadError', MESSAGES.unavailable));
    }
    return this._enqueue({
      kind: 'render', style, params: { ...params }, live: false,
      imageData: copyImage(imageData, transfer), timeoutMs, supersede,
    });
  }

  /**
   * Render a stack of 1–3 layers, bottom (index 0) to top (G-contract §1–3).
   * Resolves with an ImageData (larger than the input when Polaroid is the top layer).
   * @param {Array<{style:string, params:{detail:number, contrast:number, mode?:string,
   *        stampText?:string}, strength:number}>} layers  passed to self.applyStack as given
   *        (each layer and its params shallow-copied, then structured-cloned)
   * @param {ImageData} imageData
   * @param {{timeoutMs?:number, live?:boolean, supersede?:boolean, transfer?:boolean}} [opts]
   *        live defaults to false; timeoutMs defaults to 4000 when live, else 15000.
   */
  renderStack(layers, imageData, opts = {}) {
    const { live = false, supersede = true, transfer = false } = opts;
    const timeoutMs = opts.timeoutMs != null ? opts.timeoutMs : (live ? LIVE_TIMEOUT_MS : RENDER_TIMEOUT_MS);
    if (this.state === 'failed') {
      return Promise.reject(namedError('EngineLoadError', MESSAGES.unavailable, { live }));
    }
    if (!Array.isArray(layers) || layers.length < 1 || layers.length > MAX_LAYERS) {
      return Promise.reject(namedError('RenderError', MESSAGES.badStack, { live }));
    }
    if (live && (!this._isReady || this._current || this._queue.length > 0)) {
      // One live frame in flight at most; drop newer frames instead of building a backlog.
      this.stats.droppedFrames++;
      return Promise.reject(namedError('StaleRenderError', 'Live frame dropped: the engine is busy',
        { live: true, dropped: true }));
    }
    const copied = layers.map((l) => ({ ...l, params: { ...((l && l.params) || {}) } }));
    return this._enqueue({
      kind: 'renderStack', layers: copied, live,
      imageData: copyImage(imageData, transfer), timeoutMs, supersede,
    });
  }

  _enqueue(fields) {
    return new Promise((resolve, reject) => {
      const job = { id: this._nextId++, ...fields, resolve, reject, stale: false, timer: null };
      const supersede = job.supersede;
      if (supersede) {
        // Latest wins: drop queued previews and mark the in-flight preview stale.
        this._queue = this._queue.filter((j) => {
          if (!j.supersede) return true;
          j.reject(namedError('StaleRenderError', 'Superseded by a newer render'));
          return false;
        });
        if (this._current && this._current.supersede) this._current.stale = true;
      }
      this._queue.push(job);
      this._pump();
    });
  }

  _pump() {
    if (!this._isReady || this._current || this._queue.length === 0) return;
    const job = this._queue.shift();
    this._current = job;
    job.timer = setTimeout(() => this._onTimeout(job), job.timeoutMs);
    const msg = job.kind === 'renderStack'
      ? { type: 'renderStack', id: job.id, layers: job.layers, imageData: job.imageData, live: job.live }
      : { type: 'render', id: job.id, style: job.style, params: job.params, imageData: job.imageData };
    try {
      this._worker.postMessage(msg, [job.imageData.data.buffer]);
    } catch (err) {
      clearTimeout(job.timer);
      this._current = null;
      job.reject(namedError('RenderError', 'Could not send the image to the engine: ' + err.message, { live: !!job.live }));
      this._pump();
    }
    job.imageData = null;                 // buffer is detached now
  }

  _onTimeout(job) {
    if (this._current !== job) return;
    this._current = null;
    if (job.live) {
      // Live watchdog (4 s): restart the worker; the UI loop keeps calling renderStack and
      // frames are dropped until the new worker posts 'ready', then they flow again.
      this.stats.liveTimeouts++;
      const consecutive = ++this._liveConsecutiveTimeouts;
      this._lastLiveDoneAt = null;
      job.reject(namedError('EngineTimeoutError', MESSAGES.liveTimeout, { live: true, consecutive }));
      this._liveEvent({ state: 'timeout', message: MESSAGES.liveTimeout, consecutive });
    } else {
      job.reject(namedError('EngineTimeoutError', MESSAGES.timeout));
    }
    this._respawn(namedError('EngineResetError', MESSAGES.reset));
  }

  _crash(detail, { alreadyRejected = false } = {}) {
    if (!alreadyRejected && this._current) {
      clearTimeout(this._current.timer);
      this._current.reject(namedError('EngineCrashError', MESSAGES.crashed, { detail, live: !!this._current.live }));
      this._current = null;
    }
    if (this._autoRestartUsed) {
      this._fail(MESSAGES.failedTwice);
      return;
    }
    this._autoRestartUsed = true;
    this._respawn(namedError('EngineResetError', MESSAGES.reset));
  }

  _rejectAll(err) {
    if (this._current) {
      clearTimeout(this._current.timer);
      this._current.reject(err);
      this._current = null;
    }
    for (const j of this._queue) j.reject(err);
    this._queue = [];
  }

  _respawn(err) {
    clearTimeout(this._readyTimer);
    try { this._worker && this._worker.terminate(); } catch (_) { /* ignore */ }
    this._worker = null;
    this._rejectAll(err);
    this._setState('restarting');
    this._spawn();
  }

  /** Terminate the worker (kills any running job and frees the Wasm heap) and start a new one. */
  restart() {
    this._autoRestartUsed = false;
    this._respawn(namedError('EngineResetError', MESSAGES.reset));
    return this.ready;
  }
}
