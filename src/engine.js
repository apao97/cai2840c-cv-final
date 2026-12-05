// src/engine.js — page-side wrapper around the OpenCV worker (owner: webassembly-expert)
//
// Contract (CLAUDE.md "Shared contracts"):
//   const engine = new SketchEngine('/src/sketch.worker.js');
//   await engine.ready;                                       // rejects after 30 s
//   const out = await engine.render(style, params, imageData, { timeoutMs: 15000 });
//   engine.restart();                                         // terminate + respawn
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
//     message?}; 'heap' with detail {bytes}.

export const READY_TIMEOUT_MS = 30000;
export const RENDER_TIMEOUT_MS = 15000;

function namedError(name, message, extra) {
  const err = new Error(message);
  err.name = name;
  if (extra) Object.assign(err, extra);
  return err;
}

export const MESSAGES = {
  loadTimeout: "The sketch engine didn't load. Check your connection and reload the page.",
  timeout: 'That took too long, so we restarted the engine. Try a smaller photo.',
  crashed: 'The sketch engine stopped unexpectedly and was restarted. Please try again.',
  reset: 'The sketch engine was restarted.',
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
      if (!this._isReady) this._fail('The sketch engine could not start: ' + text);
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
          if (msg.heapBytes != null) this._heap(msg.heapBytes);
          if (job.stale) job.reject(namedError('StaleRenderError', 'Superseded by a newer render'));
          else job.resolve(msg.imageData);
          this._pump();
        } else if (msg.fatal) {
          job.reject(namedError('EngineCrashError', MESSAGES.crashed, { detail: msg.message }));
          this._crash(msg.message, { alreadyRejected: true });
        } else {
          job.reject(namedError('RenderError', msg.message || 'Could not render the sketch.'));
          this._pump();
        }
        break;
      }
      default:
        break;
    }
  }

  _heap(bytes) {
    this.lastHeapBytes = bytes;
    this.dispatchEvent(new CustomEvent('heap', { detail: { bytes } }));
  }

  /**
   * Render a sketch. Resolves with an ImageData (same size as the input).
   * @param {'pencil'|'ink'|'charcoal'} style
   * @param {{detail:number, contrast:number, mode?:'lines'|'fill'}} params
   * @param {ImageData} imageData
   * @param {{timeoutMs?:number, supersede?:boolean, transfer?:boolean}} [opts]
   */
  render(style, params, imageData, opts = {}) {
    const { timeoutMs = RENDER_TIMEOUT_MS, supersede = true, transfer = false } = opts;
    if (this.state === 'failed') {
      return Promise.reject(namedError('EngineLoadError', 'The sketch engine is not available. Use Repair → Restart engine.'));
    }
    const data = transfer ? imageData
      : new ImageData(new Uint8ClampedArray(imageData.data), imageData.width, imageData.height);
    return new Promise((resolve, reject) => {
      const job = {
        id: this._nextId++, style, params: { ...params }, imageData: data,
        timeoutMs, supersede, resolve, reject, stale: false, timer: null,
      };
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
    const msg = { type: 'render', id: job.id, style: job.style, params: job.params, imageData: job.imageData };
    try {
      this._worker.postMessage(msg, [job.imageData.data.buffer]);
    } catch (err) {
      clearTimeout(job.timer);
      this._current = null;
      job.reject(namedError('RenderError', 'Could not send the image to the engine: ' + err.message));
      this._pump();
    }
    job.imageData = null;                 // buffer is detached now
  }

  _onTimeout(job) {
    if (this._current !== job) return;
    this._current = null;
    job.reject(namedError('EngineTimeoutError', MESSAGES.timeout));
    this._respawn(namedError('EngineResetError', MESSAGES.reset));
  }

  _crash(detail, { alreadyRejected = false } = {}) {
    if (!alreadyRejected && this._current) {
      clearTimeout(this._current.timer);
      this._current.reject(namedError('EngineCrashError', MESSAGES.crashed, { detail }));
      this._current = null;
    }
    if (this._autoRestartUsed) {
      this._fail(MESSAGES.crashed + ' If it keeps happening, reload the page.');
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
