/* src/sketch.worker.js — the one classic Web Worker that runs OpenCV.js (owner: webassembly-expert)
 *
 * Protocol (CLAUDE.md "Shared contracts"):
 *   worker -> page : {type:'ready', version, heapBytes} | {type:'fatal', message}
 *   page -> worker : {type:'render', id, style, params:{detail, contrast, mode?}, imageData}
 *   worker -> page : {type:'result', id, imageData, ms, heapBytes} | {type:'error', id, message}
 * Extra fields (version, ms, heapBytes) are additive; see docs/handoffs/decisions.md D-04.
 * The result buffer is transferred (zero-copy).
 *
 * Loading rules (skill opencv-js-loading): Module is defined BEFORE importScripts,
 * readiness = onRuntimeInitialized (or cv.Mat already present), never `await cv`.
 */
/* eslint-env worker */
'use strict';

var OPENCV_VERSION = '4.13.0';
var OPENCV_URL = '/vendor/opencv-' + OPENCV_VERSION + '/opencv.js';
var MAX_PIXELS = 2048 * 2048;                 // page downscales to <= 2048 px long edge
var DEBUG = /[?&]debug=1\b/.test(self.location.search);

var cvReady = false;
var cvApi = null;

function heapBytes() {
  try {
    if (cvApi && cvApi.HEAP8) return cvApi.HEAP8.length;
    if (cvApi && cvApi.wasmMemory) return cvApi.wasmMemory.buffer.byteLength;
  } catch (_) { /* ignore */ }
  return null;
}

function markReady(candidate) {
  if (cvReady) return;
  var c = (candidate && candidate.Mat) ? candidate
        : (self.cv && self.cv.Mat) ? self.cv
        : (self.Module && self.Module.Mat) ? self.Module
        : null;
  if (!c) return;                              // not initialised yet; wait for the callback
  cvApi = c;
  cvReady = true;
  self.postMessage({ type: 'ready', version: OPENCV_VERSION, heapBytes: heapBytes() });
}

// 1. Module must exist before opencv.js runs.
self.Module = {
  onRuntimeInitialized: function () { markReady(this && this.Mat ? this : null); },
  onAbort: function (what) {
    self.postMessage({ type: 'fatal', message: 'OpenCV stopped: ' + String(what) });
  },
  print: function () {},
  printErr: function (t) { if (DEBUG) console.warn('[opencv]', t); },
};

// 2. Load OpenCV and the style functions (both classic scripts, same origin).
try {
  importScripts(OPENCV_URL);
} catch (e) {
  self.postMessage({
    type: 'fatal',
    message: 'Could not load OpenCV (' + OPENCV_URL + '): ' + (e && e.message ? e.message : e),
  });
  throw e;                                      // stop here; engine.js shows the message
}
try {
  importScripts('/src/styles.js');
} catch (e) {
  self.postMessage({ type: 'fatal', message: 'Could not load the sketch styles: ' + (e && e.message) });
  throw e;
}

// 3. Some builds are initialised synchronously or expose cv as a thenable.
//    Use .then(callback) only — never `await cv` (its thenable can resolve to itself forever).
markReady(null);
if (!cvReady && self.cv && typeof self.cv.then === 'function') {
  try { self.cv.then(function (m) { markReady(m); }); } catch (_) { /* ignore */ }
}

// Dev-only style used by the watchdog test (enabled with ?debug=1 on the page).
var DEV_STYLES = DEBUG ? {
  __hang: function () { for (;;) { /* never returns: the watchdog must terminate us */ } },
  __throw: function () { throw new Error('Forced test error'); },
} : {};

function errorText(err) {
  if (typeof err === 'number' && cvApi && typeof cvApi.exceptionFromPtr === 'function') {
    try { return cvApi.exceptionFromPtr(err).msg; } catch (_) { /* fall through */ }
  }
  if (err && err.message) return err.message;
  return String(err);
}

self.onmessage = function (e) {
  var msg = e.data || {};
  if (msg.type !== 'render') return;
  var id = msg.id;
  if (!cvReady) {
    self.postMessage({ type: 'error', id: id, message: 'The sketch engine is still loading.' });
    return;
  }
  var fn = (self.STYLES && Object.prototype.hasOwnProperty.call(self.STYLES, msg.style))
    ? self.STYLES[msg.style] : DEV_STYLES[msg.style];
  if (typeof fn !== 'function') {
    self.postMessage({ type: 'error', id: id, message: 'Unknown style: ' + msg.style });
    return;
  }
  var img = msg.imageData;
  if (!img || !img.width || !img.height || img.width * img.height > MAX_PIXELS) {
    self.postMessage({ type: 'error', id: id, message: 'Image is missing or larger than 2048 px.' });
    return;
  }
  var t0 = Date.now();
  try {
    var out = fn(cvApi, img, msg.params || {});
    self.postMessage(
      { type: 'result', id: id, imageData: out, ms: Date.now() - t0, heapBytes: heapBytes() },
      [out.data.buffer]
    );
  } catch (err) {
    var text = errorText(err);
    // An Emscripten abort / OOM leaves this OpenCV instance unusable: report fatal so the
    // engine terminates and respawns the worker (skill wasm-runtime-memory).
    var fatal = /abort|out of memory|cannot enlarge memory|OOM/i.test(text);
    self.postMessage({ type: 'error', id: id, message: text, fatal: fatal });
  }
};
