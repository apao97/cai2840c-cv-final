/* src/sketch.worker.js — the one classic Web Worker that runs OpenCV.js (owner: webassembly-expert)
 *
 * Protocol (CLAUDE.md "Shared contracts"):
 *   worker -> page : {type:'ready', version, heapBytes} | {type:'fatal', message}
 *   page -> worker : {type:'render', id, style, params:{detail, contrast, mode?, stampText?}, imageData}
 *   params is passed to self.STYLES[style] exactly as received (no fields added or removed).
 *   page -> worker : {type:'renderStack', id, layers:[{style, params, strength}] (1-3), imageData, live?}
 *                    (Wave G; runs self.applyStack(cv, imageData, layers); Polaroid moved to top)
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
  self.postMessage({ type: 'fatal', message: 'Could not load the image styles: ' + (e && e.message) });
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

function findStyle(id) {
  if (self.STYLES && Object.prototype.hasOwnProperty.call(self.STYLES, id)) return self.STYLES[id];
  if (Object.prototype.hasOwnProperty.call(DEV_STYLES, id)) return DEV_STYLES[id];
  return null;
}

function unknownStyleText(id) {
  var known = self.STYLES ? Object.keys(self.STYLES).join(', ') : '(none loaded)';
  return 'Unknown style "' + String(id) + '". Known styles: ' + known + '.';
}

var MAX_LAYERS = 3;
// Same text as MESSAGES.badStack in engine.js (Wren, Wave G); kept in sync by hand.
var BAD_STACK = "These filters can't be combined. Remove one and try again.";
var TOP_ONLY_STYLES = { polaroid: true };       // size-changing styles go last (G-contract §2)

// Validate a stack and return the layers to run (Polaroid moved to the top), or an error string.
// Layer objects and their params are passed through unchanged; only the order may change.
function prepareLayers(layers) {
  if (!Array.isArray(layers) || layers.length < 1 || layers.length > MAX_LAYERS) {
    return BAD_STACK;
  }
  var body = [], top = [], seen = {};
  for (var i = 0; i < layers.length; i++) {
    var l = layers[i];
    if (!l || typeof findStyle(l.style) !== 'function') return unknownStyleText(l && l.style);
    if (Object.prototype.hasOwnProperty.call(seen, l.style)) return BAD_STACK;   // G-contract §9 G-D4
    seen[l.style] = true;
    (TOP_ONLY_STYLES[l.style] ? top : body).push(l);
  }
  return body.concat(top);
}

// Run fn() and post the result (transferred) or an error. Shared by render and renderStack.
function runJob(id, img, fn) {
  if (!img || !img.width || !img.height || img.width * img.height > MAX_PIXELS) {
    self.postMessage({ type: 'error', id: id, message: 'Image is missing or larger than 2048 px.' });
    return;
  }
  var t0 = Date.now();
  try {
    var out = fn();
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
}

self.onmessage = function (e) {
  var msg = e.data || {};
  if (msg.type !== 'render' && msg.type !== 'renderStack') return;
  var id = msg.id;
  if (!cvReady) {
    self.postMessage({ type: 'error', id: id, message: 'The image engine is still loading. Try again in a moment.' });
    return;
  }

  if (msg.type === 'render') {
    var fn = findStyle(msg.style);
    if (typeof fn !== 'function') {
      self.postMessage({ type: 'error', id: id, message: unknownStyleText(msg.style) });
      return;
    }
    runJob(id, msg.imageData, function () { return fn(cvApi, msg.imageData, msg.params || {}); });
    return;
  }

  // renderStack (Wave G): {type:'renderStack', id, layers, imageData, live?}
  var layers = prepareLayers(msg.layers);
  if (typeof layers === 'string') {
    self.postMessage({ type: 'error', id: id, message: layers });
    return;
  }
  // Dev-only: a stack whose layer is a DEV_STYLES id (?debug=1) runs that function directly,
  // so QA can force a hang/throw on the live path without touching styles.js.
  for (var i = 0; i < layers.length; i++) {
    if (Object.prototype.hasOwnProperty.call(DEV_STYLES, layers[i].style)) {
      var dev = DEV_STYLES[layers[i].style];
      runJob(id, msg.imageData, function () { return dev(cvApi, msg.imageData, layers[i].params || {}); });
      return;
    }
  }
  if (typeof self.applyStack !== 'function') {
    self.postMessage({ type: 'error', id: id, message: "Layered filters aren't available in this version (self.applyStack is missing)." });
    return;
  }
  runJob(id, msg.imageData, function () { return self.applyStack(cvApi, msg.imageData, layers); });
};
