// src/camera.js — webcam capture with getUserMedia (owner: web-platform-engineer)
// MDN: getUserMedia works only in secure contexts (https or localhost); the permission
// promise may never settle if the user ignores the prompt, so callers must not block on it.

import { makeCanvas } from './image-input.js';

export const MESSAGES = {
  waiting: 'Allow camera access to take a photo.',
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
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode, width: { ideal: 1280 }, height: { ideal: 720 } },
    audio: false,
  });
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

/** Copy the current video frame to a canvas. Never mirrored (only the on-screen preview is). */
export function captureFrame(video) {
  const w = video.videoWidth;
  const h = video.videoHeight;
  if (!w || !h) throw new Error('The camera has no picture yet. Try again in a moment.');
  const c = makeCanvas(w, h);
  c.getContext('2d').drawImage(video, 0, 0, w, h);
  return c;
}
