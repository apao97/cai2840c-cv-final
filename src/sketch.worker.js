/* src/sketch.worker.js — the one classic Web Worker that runs OpenCV.js (owner: webassembly-expert)
 *
 * Protocol (CLAUDE.md "Shared contracts"):
 *   worker -> page : {type:'ready', version, heapBytes} | {type:'fatal', message}
 *   page -> worker : {type:'render', id, style, params:{detail, contrast, mode?, stampText?}, imageData}
 *   params is passed to self.STYLES[style] exactly as received (no fields added or removed).
 *   page -> worker : {type:'renderStack', id, layers:[{style, params, strength}] (1-3), imageData, live?}
 *                    (Wave G; runs self.applyStack(cv, imageData, layers); Polaroid moved to top)
 *   page -> worker : {type:'renderScene', id, scene, imageData, live?, sessionId?, frameIndex?}
 *                    (Wave H; runs self.renderScene(cv, imageData, scene,
 *                     {sessionId, frameIndex, live, state}); state = per-session object, LRU of 4)
 *   page -> worker : {type:'resetSession', sessionId}            (no reply)
 *   worker -> page : {type:'result', id, imageData, ms, heapBytes, extras?} | {type:'error', id, message}
 *   page -> worker : {type:'loadModel', id, model} | {type:'cancelModel', model}
 *   worker -> page : {type:'progress', model, loaded, total}
 *                  | {type:'modelLoaded', id, model, path} | {type:'modelError', id, model, reason, message}
 * Extra fields (version, ms, heapBytes, fx) are additive; see docs/handoffs/decisions.md D-04.
 * The result buffer (and extras.trail's buffer, if any) is transferred (zero-copy).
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
var scriptsDone = false;                      // 'ready' is posted only after every script loaded
var readyPosted = false;

// Wave H feature modules (classic scripts, each registers on self.FX.<name>). All are
// optional: a missing (404) or broken file is recorded and its feature stays unavailable,
// so the existing styles keep working. Later checkpoints only need their file to exist.
var FX_SCRIPTS = [
  '/src/fx/models.js',     // H2 model loader (webassembly-expert)
  '/src/fx/views.js',      // H1 X-ray views
  '/src/fx/temporal.js',   // H2 ghost trails
  '/src/fx/segment.js',    // H2 person & background
  '/src/fx/greenscreen.js', // K green screen (after segment.js: it uses the person mask)
  '/src/fx/overlays.js',   // J procedural face overlays + motion particles
  '/src/fx/face.js',       // H2 face sparkle
  '/src/fx/palette.js',    // H3 palette
  '/src/fx/objects.js',    // O NanoDet-Plus objects (Things effects)
  '/src/fx/scene.js',      // H1 self.renderScene pipeline (last: it may look up the others)
];
var fxLoaded = [];                            // URLs that loaded
var fxFailed = {};                            // URL -> error text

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
  postReady();
}

function postReady() {
  if (!cvReady || !scriptsDone || readyPosted) return;
  readyPosted = true;
  self.postMessage({
    type: 'ready', version: OPENCV_VERSION, heapBytes: heapBytes(),
    fx: { loaded: fxLoaded.slice(), failed: fxFailed, renderScene: typeof self.renderScene === 'function' },
  });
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

self.FX = self.FX || {};
for (var fxi = 0; fxi < FX_SCRIPTS.length; fxi++) {
  try {
    importScripts(FX_SCRIPTS[fxi]);
    fxLoaded.push(FX_SCRIPTS[fxi]);
  } catch (e) {
    fxFailed[FX_SCRIPTS[fxi]] = String(e && e.message ? e.message : e);
    if (DEBUG) console.warn('[worker] optional script not loaded:', FX_SCRIPTS[fxi], e);
  }
}
scriptsDone = true;

// 3. Some builds are initialised synchronously or expose cv as a thenable.
//    Use .then(callback) only — never `await cv` (its thenable can resolve to itself forever).
markReady(null);
postReady();                                    // in case cv became ready while scripts loaded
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
    var returned = fn();
    var out = returned, extras;
    // renderScene may return {imageData, extras}; styles/applyStack return an ImageData.
    if (returned && returned.imageData && !returned.data) { out = returned.imageData; extras = returned.extras; }
    var reply = { type: 'result', id: id, imageData: out, ms: Date.now() - t0, heapBytes: heapBytes() };
    var transfer = [out.data.buffer];
    if (extras) {
      reply.extras = extras;
      // H-D11: the frozen Ghost trail (RGBA ImageData) goes back with the shutter render.
      // X-ray: extras.final is the un-viewed result when scene.view is 'edges' or 'luma'.
      var extraImages = [extras.trail, extras.final];
      for (var xi = 0; xi < extraImages.length; xi++) {
        var xbuf = extraImages[xi] && extraImages[xi].data && extraImages[xi].data.buffer;
        if (xbuf && transfer.indexOf(xbuf) < 0) transfer.push(xbuf);
      }
    }
    self.postMessage(reply, transfer);
  } catch (err) {
    var text = errorText(err);
    // An Emscripten abort / OOM leaves this OpenCV instance unusable: report fatal so the
    // engine terminates and respawns the worker (skill wasm-runtime-memory).
    var fatal = /abort|out of memory|cannot enlarge memory|OOM/i.test(text);
    self.postMessage({ type: 'error', id: id, message: text, fatal: fatal });
  }
}

// ---- Wave H: per-session state for renderScene (trails, smoothed masks, landmarks) ----
// Map keeps insertion order, so the first key is the least recently used one.
var MAX_SESSIONS = 4;
var sessions = new Map();                       // sessionId -> state object

// Free a state object. Stages keep their data under state.<stage> (fx/scene.js), so this
// walks plain objects and arrays up to 3 levels deep. An object with dispose() is asked to
// clean itself up; any value with .delete() (cv.Mat, MatVector, dnn_Net…) is deleted once
// (skill cv-mat-lifecycle). Errors are swallowed: cleanup must never break rendering.
function disposeState(value, depth) {
  depth = depth || 0;
  if (!value || typeof value !== 'object' || depth > 3) return;
  try {
    if (typeof value.delete === 'function') {
      if (!(typeof value.isDeleted === 'function' && value.isDeleted())) value.delete();
      return;
    }
    if (depth > 0 && typeof value.dispose === 'function') { value.dispose(); return; }
    if (depth === 0 && typeof value.dispose === 'function') value.dispose();
    if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer) return;
    var keys = Object.keys(value);
    for (var i = 0; i < keys.length; i++) disposeState(value[keys[i]], depth + 1);
  } catch (_) { /* ignore */ }
}

function sessionState(sessionId) {
  var state = sessions.get(sessionId);
  if (state) { sessions.delete(sessionId); sessions.set(sessionId, state); return state; }   // mark as recent
  state = {};
  sessions.set(sessionId, state);
  while (sessions.size > MAX_SESSIONS) {
    var oldest = sessions.keys().next().value;
    disposeState(sessions.get(oldest));
    sessions.delete(oldest);
  }
  return state;
}

function resetSession(sessionId) {
  if (!sessions.has(sessionId)) return;
  disposeState(sessions.get(sessionId));
  sessions.delete(sessionId);
}

// Light validation (H-contract §0, §2c): layers as for renderStack; split.subject (when
// split.on) has the same rules and may not contain Polaroid. Unknown keys pass through.
// Returns a shallow copy of the scene with validated layer arrays, or an error string.
function prepareScene(scene) {
  if (!scene || typeof scene !== 'object' || Array.isArray(scene)) return BAD_STACK;
  var layers = prepareLayers(scene.layers);
  if (typeof layers === 'string') return layers;
  var out = {};
  for (var k in scene) if (Object.prototype.hasOwnProperty.call(scene, k)) out[k] = scene[k];
  out.layers = layers;
  if (scene.split && scene.split.on) {
    var sub = scene.split.subject;
    if (Array.isArray(sub)) {
      for (var i = 0; i < sub.length; i++) if (sub[i] && TOP_ONLY_STYLES[sub[i].style]) return BAD_STACK;
    }
    var subject = prepareLayers(sub);
    if (typeof subject === 'string') return subject;
    var split = {};
    for (var s in scene.split) if (Object.prototype.hasOwnProperty.call(scene.split, s)) split[s] = scene.split[s];
    split.subject = subject;
    out.split = split;
  }
  return out;
}

// True when no Lab feature is on, so the scene is just a stack (fallback without fx/scene.js).
function isPlainScene(scene) {
  return !(scene.split && scene.split.on) && !(scene.trails && scene.trails.on) && !(scene.greenscreen && scene.greenscreen.on)
    && !(scene.overlays && scene.overlays.on) && !(scene.grain && scene.grain.living)
    && (scene.view == null || scene.view === 'final');
}

function devLayer(layers) {
  for (var i = 0; i < layers.length; i++) {
    if (Object.prototype.hasOwnProperty.call(DEV_STYLES, layers[i].style)) return layers[i];
  }
  return null;
}

function handleRenderScene(msg) {
  var id = msg.id;
  var scene = prepareScene(msg.scene);
  if (typeof scene === 'string') { self.postMessage({ type: 'error', id: id, message: scene }); return; }
  var dev = devLayer(scene.layers);
  if (dev) {
    runJob(id, msg.imageData, function () { return DEV_STYLES[dev.style](cvApi, msg.imageData, dev.params || {}); });
    return;
  }
  var frameIndex = (typeof msg.frameIndex === 'number' && isFinite(msg.frameIndex)) ? Math.max(0, Math.floor(msg.frameIndex)) : 0;
  var live = !!msg.live;
  var hasSession = msg.sessionId != null && msg.sessionId !== '';
  if (typeof self.renderScene === 'function') {
    var state = hasSession ? sessionState(String(msg.sessionId)) : {};
    try {
      runJob(id, msg.imageData, function () {
        return self.renderScene(cvApi, msg.imageData, scene,
          { sessionId: hasSession ? String(msg.sessionId) : null, frameIndex: frameIndex, live: live, state: state,
            background: msg.background || null });
      });
    } finally {
      if (!hasSession) disposeState(state);     // one-off photo render: nothing to keep
    }
    return;
  }
  if (isPlainScene(scene) && typeof self.applyStack === 'function') {
    runJob(id, msg.imageData, function () { return self.applyStack(cvApi, msg.imageData, scene.layers); });
    return;
  }
  self.postMessage({ type: 'error', id: id, message: "Lab effects aren't available in this version (self.renderScene is missing)." });
}

// ---- Wave H2: models (H-contract §2a, H-D7) ----
function handleLoadModel(msg) {
  var id = msg.id, model = msg.model;
  if (!self.FX.models || typeof self.FX.models.load !== 'function') {
    self.postMessage({ type: 'modelError', id: id, model: model, reason: 'engine', message: 'The model loader is not available.' });
    return;
  }
  self.FX.models.load(model, { cv: cvApi }).then(function (path) {
    self.postMessage({ type: 'modelLoaded', id: id, model: model, path: path });
  }, function (err) {
    self.postMessage({
      type: 'modelError', id: id, model: model,
      reason: (err && err.reason) || 'engine', message: String(err && err.message ? err.message : err),
    });
  });
}

// Fast mode (Wave I): YuNet landmarks only, no rendering. {type:'detectFaces', id, imageData}
// → {type:'result', id, faces:[{x,y,w,h,re,le,nose,score}] | null, ms}. null = finder not loaded.
function handleDetectFaces(msg) {
  if (!cvReady) {
    self.postMessage({ type: 'error', id: msg.id, message: 'The image engine is still loading.' });
    return;
  }
  var t0 = Date.now();
  try {
    var face = self.FX && self.FX.face;
    var faces = face && typeof face.detect === 'function' ? face.detect(cvApi, msg.imageData) : null;
    self.postMessage({ type: 'result', id: msg.id, faces: faces, ms: Date.now() - t0 });
  } catch (err) {
    self.postMessage({ type: 'error', id: msg.id, message: 'Face finding failed: ' + String(err && err.message ? err.message : err) });
  }
}

// Wave M: person probabilities for Fast mode's GPU green screen. {type:'personMask', id, imageData}
// → {type:'result', id, mask: Uint8Array(192*192) | null, size:192}. Nothing is kept.
function handlePersonMask(msg) {
  if (!cvReady) {
    self.postMessage({ type: 'error', id: msg.id, message: 'The image engine is still loading.' });
    return;
  }
  try {
    var seg = self.FX && self.FX.segment;
    var prob = seg && typeof seg.personMask === 'function' ? seg.personMask(cvApi, msg.imageData) : null;
    if (!prob) { self.postMessage({ type: 'result', id: msg.id, mask: null, size: 0 }); return; }
    var mask = new Uint8Array(prob.length);
    for (var i = 0; i < prob.length; i++) mask[i] = Math.round(prob[i] * 255);
    self.postMessage({ type: 'result', id: msg.id, mask: mask, size: Math.round(Math.sqrt(prob.length)) }, [mask.buffer]);
  } catch (err) {
    self.postMessage({ type: 'error', id: msg.id, message: 'Person finding failed: ' + String(err && err.message ? err.message : err) });
  }
}

// Wave O: objects for the Things effects. {type:'detectObjects', id, imageData}
// → {type:'result', id, objects:[{cls,label,score,x,y,w,h}] (normalized) | null, ms}. Nothing is kept.
function handleDetectObjects(msg) {
  if (!cvReady) {
    self.postMessage({ type: 'error', id: msg.id, message: 'The image engine is still loading.' });
    return;
  }
  var t0 = Date.now();
  try {
    var ob = self.FX && self.FX.objects;
    var objects = ob && typeof ob.detect === 'function' ? ob.detect(cvApi, msg.imageData) : null;
    self.postMessage({ type: 'result', id: msg.id, objects: objects, ms: Date.now() - t0 });
  } catch (err) {
    self.postMessage({ type: 'error', id: msg.id, message: 'Object finding failed: ' + String(err && err.message ? err.message : err) });
  }
}

// Non-render messages: resetSession, loadModel, cancelModel. Unknown types are ignored.
function handleControl(msg) {
  if (msg.type === 'detectFaces') { handleDetectFaces(msg); return; }
  if (msg.type === 'personMask') { handlePersonMask(msg); return; }
  if (msg.type === 'detectObjects') { handleDetectObjects(msg); return; }
  if (msg.type === 'resetSession') { resetSession(String(msg.sessionId)); return; }
  if (msg.type === 'cancelModel') { if (self.FX.models) self.FX.models.cancel(msg.model); return; }
  if (msg.type === 'loadModel') {
    if (!cvReady) {
      self.postMessage({ type: 'modelError', id: msg.id, model: msg.model, reason: 'engine', message: 'The image engine is still loading.' });
      return;
    }
    handleLoadModel(msg);
  }
}

self.onmessage = function (e) {
  var msg = e.data || {};
  if (msg.type !== 'render' && msg.type !== 'renderStack' && msg.type !== 'renderScene') {
    handleControl(msg);
    return;
  }
  var type = msg.type;
  var id = msg.id;
  if (!cvReady) {
    self.postMessage({ type: 'error', id: id, message: 'The image engine is still loading. Try again in a moment.' });
    return;
  }

  if (type === 'renderScene') { handleRenderScene(msg); return; }

  if (type === 'render') {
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
  var dev = devLayer(layers);
  if (dev) {
    runJob(id, msg.imageData, function () { return DEV_STYLES[dev.style](cvApi, msg.imageData, dev.params || {}); });
    return;
  }
  if (typeof self.applyStack !== 'function') {
    self.postMessage({ type: 'error', id: id, message: "Layered filters aren't available in this version (self.applyStack is missing)." });
    return;
  }
  runJob(id, msg.imageData, function () { return self.applyStack(cvApi, msg.imageData, layers); });
};
