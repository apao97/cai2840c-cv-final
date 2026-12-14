// src/recorder.js — Live video recording (owner: web-platform-engineer)
// G-contract §8 · flows.md §2.12. Records the filtered Live canvas (never CSS-mirrored content:
// captureStream() takes the canvas pixels, which are unmirrored; the on-screen mirror is a CSS
// transform only) with MediaRecorder, optionally plus a microphone track.
//
// MDN: HTMLCanvasElement.captureStream(), MediaRecorder, MediaRecorder.isTypeSupported().
// Nothing here leaves the device: chunks stay in memory and become one Blob.

export const MAX_DURATION_MS = 60_000;     // contract §8: max 60 s, then stop by itself
export const MIN_DURATION_MS = 1_000;      // G-D4: clips under 1 s are discarded
export const WARN_AT_MS = 50_000;          // flows.md §2.12: "10 seconds left." at 50 s

/** Contract §8 order: first supported wins. */
export const MIME_CANDIDATES = Object.freeze([
  'video/mp4;codecs=avc1',
  'video/webm;codecs=vp9',
  'video/webm;codecs=vp8',
  'video/webm',
]);

export function pickMimeType() {
  const MR = globalThis.MediaRecorder;
  if (!MR || typeof MR.isTypeSupported !== 'function') return '';
  return MIME_CANDIDATES.find((t) => { try { return MR.isTypeSupported(t); } catch (_) { return false; } }) || '';
}

/** True when this browser can record a canvas (MediaRecorder + captureStream + a known type). */
export function recordingSupported(canvas) {
  return Boolean(globalThis.MediaRecorder && canvas && typeof canvas.captureStream === 'function' && pickMimeType());
}

/** "00:12" for the on-screen timer. */
export function fmtTimer(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}
/** "0:12" for cards and info lines. */
export function fmtDuration(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
/** "12 seconds", "1 minute", "1 minute 5 seconds" for screen readers (flows.md §4.5 {secs}). */
export function spokenDuration(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(s / 60);
  const r = s % 60;
  const sec = (n) => `${n} second${n === 1 ? '' : 's'}`;
  if (!m) return sec(r);
  const min = `${m} minute${m === 1 ? '' : 's'}`;
  return r ? `${min} ${sec(r)}` : min;
}

/** Ask for the microphone (Sound switch). Throws the getUserMedia error; callers map it with micErrorKey. */
export async function requestMic() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    const e = new Error('No microphone API');
    e.name = 'NotFoundError';
    throw e;
  }
  return navigator.mediaDevices.getUserMedia({ audio: true, video: false });
}

/** Copy-deck key for a microphone error: 'denied' | 'none' | 'busy'. */
export function micErrorKey(err) {
  switch (err && err.name) {
    case 'NotAllowedError':
    case 'SecurityError': return 'denied';
    case 'NotReadableError':
    case 'AbortError': return 'busy';
    default: return 'none';
  }
}

/**
 * One recording of a canvas. Usage:
 *   const rec = new CanvasRecorder(canvas, { audioTrack, fps: 30 });
 *   rec.start();  …  const { blob, durationMs, mimeType, hasAudio, error } = await rec.stop();
 * `onerror(err)` fires if MediaRecorder reports an error mid-recording (the caller then stops).
 */
/**
 * Wave M: video bitrate for the canvas size, so clips aren't blocky. Browsers default to about
 * 2.5 Mbit/s whatever the size; this gives ~0.12 bit per pixel per frame, 2.5–10 Mbit/s.
 */
export function videoBitrate(w, h, fps = 30) {
  const bps = Math.round(w * h * fps * 0.12);
  return Math.max(2_500_000, Math.min(10_000_000, bps || 0));
}

export class CanvasRecorder {
  constructor(canvas, { audioTrack = null, fps = 30, onerror = null } = {}) {
    this.mimeType = pickMimeType();
    if (!this.mimeType) throw Object.assign(new Error('Recording is not supported'), { name: 'NotSupportedError' });
    this._canvasStream = canvas.captureStream(fps);
    const tracks = [...this._canvasStream.getVideoTracks()];
    this.hasAudio = Boolean(audioTrack && audioTrack.readyState === 'live');
    if (this.hasAudio) tracks.push(audioTrack);
    this._stream = new MediaStream(tracks);
    this._chunks = [];
    this._error = null;
    this._onerror = onerror;
    const opts = { mimeType: this.mimeType, videoBitsPerSecond: videoBitrate(canvas.width, canvas.height, fps) };
    if (this.hasAudio) opts.audioBitsPerSecond = 128_000;
    this._rec = new MediaRecorder(this._stream, opts);
    this._rec.ondataavailable = (e) => { if (e.data && e.data.size) this._chunks.push(e.data); };
    this._rec.onerror = (e) => {
      this._error = (e && e.error) || new Error('Recorder error');
      if (this._onerror) this._onerror(this._error);
    };
    this.startedAt = 0;
    this.stoppedAt = 0;
  }

  get recording() { return this._rec.state === 'recording'; }
  get elapsedMs() { return this.startedAt ? (this.stoppedAt || performance.now()) - this.startedAt : 0; }

  start() {
    this._rec.start(1000);                    // 1 s chunks: a crash still leaves most of the clip
    this.startedAt = performance.now();
  }

  /** Stop and assemble the clip. Never rejects: check `error` and `blob.size`. */
  stop() {
    if (this._stopping) return this._stopping;
    this._stopping = new Promise((resolve) => {
      const finish = () => {
        this.stoppedAt = this.stoppedAt || performance.now();
        // Stop only the canvas track; the microphone track belongs to the caller (Sound switch).
        for (const t of this._canvasStream.getTracks()) t.stop();
        const type = (this.mimeType.split(';')[0]) || 'video/webm';
        resolve({
          blob: new Blob(this._chunks, { type }),
          durationMs: Math.round(this.stoppedAt - this.startedAt),
          mimeType: type,
          hasAudio: this.hasAudio,
          error: this._error,
        });
      };
      if (this._rec.state === 'inactive') { finish(); return; }
      this.stoppedAt = performance.now();
      this._rec.addEventListener('stop', finish, { once: true });
      try { this._rec.stop(); } catch (_) { finish(); }
    });
    return this._stopping;
  }
}
