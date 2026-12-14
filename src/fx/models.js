/* src/fx/models.js — lazy ONNX model loader for the worker (owner: webassembly-expert, Wave H2)
 *
 * Classic script, loaded by src/sketch.worker.js with importScripts after styles.js.
 * Registers self.FX.models:
 *
 *   FX.models.MODELS                      { name: {file, bytes, licence} }
 *   FX.models.load(name, {signal?, onProgress?, cv?}) → Promise<path>   path in OpenCV's virtual FS
 *     names: 'yunet' | 'pphumanseg' | 'nanodet' (or the .onnx file name). cv defaults to self.cv / self.Module.
 *   FX.models.path(name)                  → path string if loaded in this worker, else null
 *   FX.models.isLoaded(name)              → boolean
 *   FX.models.cancel(name)                → aborts an in-flight load (rejects with reason 'cancelled')
 *
 * Steps (H-contract §2a, H-D7):
 *   1. Cache Storage 'lenslab-models-v1' (if available and the cached size is right),
 *      otherwise fetch('/vendor/models/<file>') and stream it with progress.
 *   2. Check the byte count against MODELS[name].bytes (catches truncated downloads).
 *   3. Put a network copy into Cache Storage (best effort; quota errors are ignored).
 *   4. cv.FS_createDataFile('/', file, bytes, true, false, false), once per worker.
 * Errors are Error objects with err.reason:
 *   'network'   fetch failed, HTTP error, or wrong size (the user can retry)
 *   'engine'    OpenCV not ready, unknown model name, or the FS write failed
 *   'cancelled' the load was aborted (switch turned off); not a failure to show
 * Progress: onProgress({model, loaded, total}) — default posts {type:'progress', model, loaded,
 * total} to the page. Throttled to one message per 64 KiB or 100 ms, plus a final one.
 */
/* eslint-env worker */
(function (root) {
  'use strict';

  var CACHE_NAME = 'lenslab-models-v1';
  var BASE_URL = '/vendor/models/';
  var MODELS = {
    yunet: { file: 'face_detection_yunet_2023mar.onnx', bytes: 232589, licence: 'MIT' },
    pphumanseg: { file: 'human_segmentation_pphumanseg_2023mar.onnx', bytes: 6163938, licence: 'Apache-2.0' },
    nanodet: { file: 'object_detection_nanodet_2022nov.onnx', bytes: 3800954, licence: 'Apache-2.0' },   // Wave O: objects
  };
  // Also accept the file name itself as the model name.
  var ALIASES = {
    'face_detection_yunet_2023mar.onnx': 'yunet',
    'human_segmentation_pphumanseg_2023mar.onnx': 'pphumanseg',
    'object_detection_nanodet_2022nov.onnx': 'nanodet',
  };

  var loaded = {};     // name -> FS path (this worker only)
  var inflight = {};   // name -> { promise, controller }

  function canonical(name) { return MODELS[name] ? name : (ALIASES[name] || null); }

  function fail(reason, message, cause) {
    var err = new Error(message);
    err.name = reason === 'cancelled' ? 'AbortError' : 'ModelLoadError';
    err.reason = reason;
    if (cause) err.cause = cause;
    return err;
  }

  function isAbort(err, signal) {
    return (signal && signal.aborted) || (err && err.name === 'AbortError');
  }

  function cvApi(given) {
    if (given && given.FS_createDataFile) return given;
    var c = root.cv && root.cv.FS_createDataFile ? root.cv
          : root.Module && root.Module.FS_createDataFile ? root.Module : null;
    return c;
  }

  function defaultProgress(p) {
    root.postMessage({ type: 'progress', model: p.model, loaded: p.loaded, total: p.total });
  }

  function openCache() {
    try {
      if (!root.caches || typeof root.caches.open !== 'function') return Promise.resolve(null);
      return root.caches.open(CACHE_NAME).catch(function () { return null; });
    } catch (_) { return Promise.resolve(null); }
  }

  // Stream a Response body into one Uint8Array, reporting progress.
  function readBody(response, name, total, signal, onProgress) {
    if (!response.body || typeof response.body.getReader !== 'function') {
      return response.arrayBuffer().then(function (buf) {
        var bytes = new Uint8Array(buf);
        onProgress({ model: name, loaded: bytes.length, total: total });
        return bytes;
      });
    }
    var reader = response.body.getReader();
    var chunks = [], got = 0, lastAt = 0, lastBytes = 0;
    function pump() {
      if (signal && signal.aborted) {
        try { reader.cancel(); } catch (_) { /* ignore */ }
        return Promise.reject(fail('cancelled', 'Model download cancelled.'));
      }
      return reader.read().then(function (r) {
        if (r.done) {
          var out = new Uint8Array(got), off = 0;
          for (var i = 0; i < chunks.length; i++) { out.set(chunks[i], off); off += chunks[i].length; }
          onProgress({ model: name, loaded: got, total: total });
          return out;
        }
        chunks.push(r.value);
        got += r.value.length;
        var now = Date.now();
        if (got - lastBytes >= 65536 || now - lastAt >= 100) {
          lastAt = now; lastBytes = got;
          onProgress({ model: name, loaded: got, total: total });
        }
        return pump();
      });
    }
    return pump();
  }

  function fromCache(cache, url, info, name, signal, onProgress) {
    if (!cache) return Promise.resolve(null);
    return cache.match(url).then(function (res) {
      if (!res) return null;
      return readBody(res, name, info.bytes, signal, onProgress).then(function (bytes) {
        if (bytes.length === info.bytes) return bytes;
        // Bad cache entry: drop it and download again.
        return cache.delete(url).catch(function () {}).then(function () { return null; });
      });
    }).catch(function (err) {
      if (isAbort(err, signal)) throw fail('cancelled', 'Model download cancelled.');
      return null;                                   // cache trouble is never fatal
    });
  }

  function fromNetwork(cache, url, info, name, signal, onProgress) {
    if (typeof root.fetch !== 'function') return Promise.reject(fail('network', 'fetch is not available.'));
    var opts = signal ? { signal: signal } : {};
    return root.fetch(url, opts).then(function (res) {
      if (!res.ok) throw fail('network', 'Download failed: HTTP ' + res.status + ' for ' + url);
      var len = Number(res.headers && res.headers.get && res.headers.get('content-length'));
      // Prefer the known size: with Brotli/gzip, content-length is the compressed size.
      var total = info.bytes || (len > 0 ? len : 0);
      return readBody(res, name, total, signal, onProgress);
    }).then(function (bytes) {
      if (bytes.length !== info.bytes) {
        throw fail('network', 'Download incomplete: got ' + bytes.length + ' of ' + info.bytes + ' bytes.');
      }
      if (cache) {
        try {
          var headers = { 'Content-Type': 'application/octet-stream', 'Content-Length': String(bytes.length) };
          cache.put(url, new root.Response(bytes, { headers: headers })).catch(function () {});
        } catch (_) { /* quota or no Response: skip caching */ }
      }
      return bytes;
    }, function (err) {
      if (isAbort(err, signal)) throw fail('cancelled', 'Model download cancelled.', err);
      if (err && err.reason) throw err;
      throw fail('network', 'Download failed: ' + (err && err.message ? err.message : err), err);
    });
  }

  function writeFile(name, info, bytes, givenCv) {
    var cv = cvApi(givenCv);
    if (!cv) throw fail('engine', 'OpenCV is not ready, so the model could not be stored.');
    var path = '/' + info.file;
    try {
      cv.FS_createDataFile('/', info.file, bytes, true, false, false);
    } catch (err) {
      var text = String(err && (err.message || err.code || err.errno) || err);
      // EEXIST (17 / 20 in some Emscripten versions) means an earlier load already wrote it.
      if (!/exist|EEXIST|\b17\b|\b20\b/i.test(text)) {
        throw fail('engine', 'Could not store the model in the engine: ' + text, err);
      }
    }
    loaded[name] = path;
    return path;
  }

  function load(nameIn, opts) {
    opts = opts || {};
    var name = canonical(nameIn);
    if (!name) return Promise.reject(fail('engine', 'Unknown model "' + String(nameIn) + '".'));
    if (loaded[name]) return Promise.resolve(loaded[name]);
    if (inflight[name]) return inflight[name].promise;

    var info = MODELS[name];
    var url = BASE_URL + info.file;
    var onProgress = typeof opts.onProgress === 'function' ? opts.onProgress : defaultProgress;
    var Ctrl = root.AbortController;
    var controller = Ctrl ? new Ctrl() : null;
    var signal = controller ? controller.signal : null;
    if (opts.signal && controller) {
      if (opts.signal.aborted) controller.abort();
      else opts.signal.addEventListener('abort', function () { controller.abort(); });
    }

    var cacheRef = null;
    var promise = openCache().then(function (cache) {
      cacheRef = cache;
      return fromCache(cache, url, info, name, signal, onProgress);
    }).then(function (bytes) {
      if (signal && signal.aborted) throw fail('cancelled', 'Model download cancelled.');
      return bytes || fromNetwork(cacheRef, url, info, name, signal, onProgress);
    }).then(function (bytes) {
      if (signal && signal.aborted) throw fail('cancelled', 'Model download cancelled.');
      return writeFile(name, info, bytes, opts.cv);
    });
    var entry = { promise: promise, controller: controller };
    inflight[name] = entry;
    function done() { if (inflight[name] === entry) delete inflight[name]; }
    promise.then(done, done);
    return promise;
  }

  function cancel(nameIn) {
    var name = canonical(nameIn);
    var entry = name && inflight[name];
    if (!entry) return false;
    // Forget it now, so a quick off → on starts a fresh load instead of joining the one that
    // is still aborting. The aborted load checks its signal before writing to the FS.
    delete inflight[name];
    if (entry.controller) entry.controller.abort();
    return true;
  }

  root.FX = root.FX || {};
  root.FX.models = {
    MODELS: MODELS,
    CACHE_NAME: CACHE_NAME,
    load: load,
    cancel: cancel,
    path: function (n) { var c = canonical(n); return (c && loaded[c]) || null; },
    isLoaded: function (n) { var c = canonical(n); return !!(c && loaded[c]); },
  };
})(self);
