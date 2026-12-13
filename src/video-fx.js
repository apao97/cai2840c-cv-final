// src/video-fx.js — Boomerang & Speed (H-contract §3c, flows §7.12)
// Re-encodes a clip on the device; the original Blob is never changed.
//
//   videoFxSupported()                      requestVideoFrameCallback + MediaRecorder + canvas.captureStream
//   makeClip(blob, {boomerang, speed, onProgress, signal}) → {blob, mimeType, durationMs, hasAudio:false,
//                                                            width, height, boomerang, speed}
//
// Speed only: the clip plays muted at playbackRate = speed and every presented frame is drawn onto a
//   canvas that MediaRecorder records, so the result lasts duration / speed. Memory stays flat.
// Boomerang: the first ≤ 6 s are copied into ≤ 480 px canvases (a synchronous copy per presented
//   frame; ≤ 120 frames kept, evenly sampled),
//   then drawn forward and backward at the clip's frame rate × speed.
// Sound is always dropped (flows §7.12 says so on screen). Rejects with AbortError on cancel.

import { pickMimeType } from './recorder.js';

export const BOOMERANG_MAX_S = 6;
export const MAX_FRAMES = 120;
export const MAX_EDGE = 480;
export const SPEEDS = Object.freeze([0.5, 1, 2]);

export function videoFxSupported() {
  return typeof HTMLVideoElement !== 'undefined' && 'requestVideoFrameCallback' in HTMLVideoElement.prototype
    && typeof MediaRecorder === 'function' && typeof HTMLCanvasElement !== 'undefined'
    && typeof HTMLCanvasElement.prototype.captureStream === 'function' && !!pickMimeType();
}

const abortError = () => Object.assign(new Error('Cancelled'), { name: 'AbortError' });

function loadVideo(url) {
  const v = document.createElement('video');
  v.muted = true;
  v.playsInline = true;
  v.preload = 'auto';
  v.src = url;
  return new Promise((resolve, reject) => {
    v.addEventListener('loadedmetadata', async () => {
      // MediaRecorder WebM often reports Infinity until the end is seeked once
      if (!Number.isFinite(v.duration)) {
        await new Promise((r) => { v.addEventListener('durationchange', r, { once: true }); v.currentTime = 1e7; setTimeout(r, 1500); });
        v.currentTime = 0;
        await new Promise((r) => { v.addEventListener('seeked', r, { once: true }); setTimeout(r, 500); });
      }
      resolve(v);
    }, { once: true });
    v.addEventListener('error', () => reject(new Error('Video could not be read')), { once: true });
  });
}

function sizeFor(v) {
  const s = Math.min(1, MAX_EDGE / Math.max(v.videoWidth || 1, v.videoHeight || 1));
  return { w: Math.max(2, Math.round((v.videoWidth * s) / 2) * 2), h: Math.max(2, Math.round((v.videoHeight * s) / 2) * 2) };
}

function startRecorder(canvas, fps) {
  const mimeType = pickMimeType();
  const stream = canvas.captureStream(fps);
  const rec = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 2_500_000 });
  const chunks = [];
  rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
  rec.start(500);
  const t0 = performance.now();
  return {
    stop: () => new Promise((resolve) => {
      const type = (mimeType.split(';')[0]) || 'video/webm';
      const done = () => { for (const t of stream.getTracks()) t.stop(); resolve({ blob: new Blob(chunks, { type }), mimeType: type, durationMs: Math.round(performance.now() - t0) }); };
      if (rec.state === 'inactive') done();
      else { rec.addEventListener('stop', done, { once: true }); rec.stop(); }
    }),
  };
}

/** Play the video muted and call onFrame(video, mediaTime) for every presented frame until `until` s. */
function eachFrame(v, { rate = 1, until = Infinity, signal, onFrame }) {
  return new Promise((resolve, reject) => {
    let id = 0;
    const end = () => { v.pause(); if (id) v.cancelVideoFrameCallback(id); resolve(); };
    const onAbort = () => { v.pause(); if (id) v.cancelVideoFrameCallback(id); reject(abortError()); };
    if (signal) { if (signal.aborted) return onAbort(); signal.addEventListener('abort', onAbort, { once: true }); }
    const step = (_now, meta) => {
      onFrame(v, meta.mediaTime);
      if (meta.mediaTime >= until) { end(); return; }
      id = v.requestVideoFrameCallback(step);
    };
    v.addEventListener('ended', end, { once: true });
    v.playbackRate = rate;
    id = v.requestVideoFrameCallback(step);
    v.play().catch(reject);
  });
}

const sleepUntil = (t, signal) => new Promise((resolve, reject) => {
  if (signal && signal.aborted) { reject(abortError()); return; }
  setTimeout(resolve, Math.max(0, t - performance.now()));
});

export async function makeClip(blob, { boomerang = false, speed = 1, onProgress = () => {}, signal } = {}) {
  if (!SPEEDS.includes(speed)) throw new RangeError('speed must be 0.5, 1 or 2');
  if (!boomerang && speed === 1) throw new RangeError('Choose Boomerang or a speed first');
  const url = URL.createObjectURL(blob);
  try {
    const v = await loadVideo(url);
    const { w, h } = sizeFor(v);
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d');
    const duration = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 60;

    if (!boomerang) {
      // ---- Speed: re-record while playing at the new rate ----
      const rec = startRecorder(canvas, 30);
      await eachFrame(v, { rate: speed, signal, onFrame: (vid, t) => {
        ctx.drawImage(vid, 0, 0, w, h);
        onProgress(Math.min(0.99, t / duration));
      } });
      const out = await rec.stop();
      onProgress(1);
      return { ...out, hasAudio: false, width: w, height: h, boomerang: false, speed };
    }

    // ---- Boomerang: collect frames, then forward + backward ----
    const span = Math.min(BOOMERANG_MAX_S, duration);
    const frames = [];
    try {
      await eachFrame(v, { rate: 1, until: span, signal, onFrame: (vid, t) => {
        if (t > span) return;
        const c = document.createElement('canvas');          // sync copy; ImageBitmap creation is async
        c.width = w; c.height = h;
        c.getContext('2d').drawImage(vid, 0, 0, w, h);
        frames.push({ t, c });
        onProgress(0.5 * Math.min(1, t / span));
      } });
      if (frames.length < 2) throw new Error('Too few frames');
      // even sampling down to MAX_FRAMES
      const pick = frames.length <= MAX_FRAMES ? frames
        : Array.from({ length: MAX_FRAMES }, (_, i) => frames[Math.round((i * (frames.length - 1)) / (MAX_FRAMES - 1))]);
      const fps = Math.max(5, Math.min(60, (pick.length - 1) / Math.max(0.1, pick[pick.length - 1].t - pick[0].t)));
      const interval = 1000 / (fps * speed);
      const order = [...pick, ...pick.slice(1, -1).reverse(), pick[0]];
      const rec = startRecorder(canvas, Math.round(fps * speed));
      let next = performance.now();
      for (let i = 0; i < order.length; i++) {
        if (signal && signal.aborted) { await rec.stop(); throw abortError(); }
        ctx.drawImage(order[i].c, 0, 0);
        onProgress(0.5 + 0.5 * (i / order.length));
        next += interval;
        await sleepUntil(next, signal);
      }
      const out = await rec.stop();
      onProgress(1);
      return { ...out, hasAudio: false, width: w, height: h, boomerang: true, speed };
    } finally {
      for (const f of frames) { f.c.width = 0; f.c.height = 0; }   // free canvas memory now
    }
  } finally {
    URL.revokeObjectURL(url);
  }
}
