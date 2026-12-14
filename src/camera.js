// src/camera.js — webcam for Live mode (owner: web-platform-engineer)
// Wave G: the old Take Photo sheet is retired (G-D1); Live (src/app.js) uses these helpers.
// MDN: getUserMedia works only in secure contexts (https or localhost); the permission
// promise may never settle if the user ignores the prompt, so callers must not block on it.

import { makeCanvas } from './image-input.js';
import { CAMERA_STEPS, cameraConstraints, retryableCameraError } from './live-quality.js';

// Copy: flows.md §2.3 / §4.4 (Wren, Wave G).
export const MESSAGES = {
  waiting: 'Allow camera access to see filters live.',
  starting: 'Starting camera…',
  switching: 'Switching camera…',
  ended: 'The camera stopped. Tap Resume to try again.',
  paused: 'Camera paused while you were away.',
  denied: 'Camera is blocked. Use Choose Photo, or allow the camera in site settings.',
  notFound: 'No camera was found. Use Choose Photo instead.',
  busy: 'The camera is busy in another app. Close it and try again.',
  insecure: 'The camera needs a secure (https) page. Use Choose Photo instead.',
  generic: "The camera couldn't start. Use Choose Photo instead.",
};

export function cameraSupported() {
  return Boolean(globalThis.isSecureContext && navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
}

export function cameraErrorMessage(err) {
  switch (err && err.name) {
    case 'NotAllowedError':
    case 'SecurityError': return MESSAGES.denied;
    case 'NotFoundError':
    case 'OverconstrainedError': return MESSAGES.notFound;
    case 'NotReadableError':
    case 'AbortError': return MESSAGES.busy;
    case 'InsecureError': return MESSAGES.insecure;
    default: return MESSAGES.generic;
  }
}

/** Start the camera into a <video>. Resolves with the MediaStream once frames are playing. */
export async function startCamera(video, { facingMode = 'user' } = {}) {
  if (!cameraSupported()) {
    const e = new Error(MESSAGES.insecure);
    e.name = 'InsecureError';
    throw e;
  }
  // Wave L: ask for Full HD at 30 fps first, then 720p, then 640×480, then any camera. Every value is
  // "ideal", so most cameras just pick their closest mode; the steps catch cameras that refuse a size.
  const tries = [...CAMERA_STEPS.map((st) => cameraConstraints(st, facingMode)), { video: { facingMode }, audio: false }];
  let stream = null;
  let firstErr = null;
  for (const c of tries) {
    try {
      stream = await navigator.mediaDevices.getUserMedia(c);
      break;
    } catch (err) {
      if (!firstErr) firstErr = err;
      if (!retryableCameraError(err)) throw err;          // blocked / no camera: don't ask again
    }
  }
  if (!stream) throw firstErr;
  try {
    video.srcObject = stream;
    video.muted = true;
    video.playsInline = true;
    await video.play();
  } catch (e) {
    stopStream(stream);
    throw e;
  }
  return stream;
}

export function stopStream(stream) {
  if (!stream) return;
  for (const t of stream.getTracks()) t.stop();
}

/** How many video inputs exist (labels need permission; counting does not). */
export async function countCameras() {
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices.filter((d) => d.kind === 'videoinput').length;
  } catch (_) {
    return 0;
  }
}

/** Which buttons a camera error offers (flows.md §2.3 table). */
export function cameraErrorActions(err) {
  switch (err && err.name) {
    case 'NotAllowedError':
    case 'SecurityError': return ['choose', 'retry'];
    case 'NotReadableError':
    case 'AbortError': return ['retry'];
    default: return ['choose'];          // not found, insecure, unknown
  }
}

/** What the camera actually delivers: { width, height, frameRate } (0 when unknown). */
export function cameraSettings(stream) {
  const t = stream && stream.getVideoTracks()[0];
  const s = t && typeof t.getSettings === 'function' ? t.getSettings() : {};
  return { width: s.width || 0, height: s.height || 0, frameRate: s.frameRate || 0 };
}

/** Facing of the live track if the browser reports it: 'user' | 'environment' | ''. */
export function trackFacing(stream) {
  const t = stream && stream.getVideoTracks()[0];
  const s = t && typeof t.getSettings === 'function' ? t.getSettings() : null;
  return (s && s.facingMode) || '';
}

/**
 * Draw the current video frame scaled so its long edge is ≤ maxEdge into `canvas` (reused between
 * frames) and return its ImageData. Unmirrored: mirroring is a CSS transform on the preview only.
 */
export function grabFrame(video, canvas, maxEdge) {
  const w = video.videoWidth;
  const h = video.videoHeight;
  if (!w || !h) return null;
  const s = Math.min(1, maxEdge / Math.max(w, h));
  const cw = Math.max(1, Math.round(w * s));
  const ch = Math.max(1, Math.round(h * s));
  if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; }
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'medium';                 // clean downscale from 1080p (mipmapped, still cheap)
  ctx.drawImage(video, 0, 0, cw, ch);
  return ctx.getImageData(0, 0, cw, ch);
}

/** Copy the current video frame to a canvas. Never mirrored (only the on-screen preview is). */
export function captureFrame(video) {
  const w = video.videoWidth;
  const h = video.videoHeight;
  if (!w || !h) throw new Error('The camera has no picture yet. Try again in a moment.');
  const c = makeCanvas(w, h);
  c.getContext('2d').drawImage(video, 0, 0, w, h);
  return c;
}
