// src/output.js — LensLab Output window (Wave K).
// Shows the Live picture from the LensLab window that opened it (same origin, same device) so OBS
// Studio can capture this window and send it to Zoom or Discord through its Virtual Camera.
// It reads window.opener.lenslabOutput: {stream() → MediaStream|null, live() → boolean}.
const video = document.getElementById('out');
const note = document.getElementById('note');
const noteText = document.getElementById('note-text');

function show(text) { noteText.textContent = text; note.hidden = false; }

function tick() {
  let api = null;
  try { api = window.opener && !window.opener.closed ? window.opener.lenslabOutput : null; } catch (_) { api = null; }
  if (!api) {
    video.srcObject = null;
    show('LensLab is closed. Open LensLab, go Live and press Output Window again.');
    return;
  }
  if (!api.live()) {
    show('LensLab Live is off. Go Live in LensLab to show the camera here.');
    return;
  }
  const stream = api.stream();
  if (stream && video.srcObject !== stream) {
    video.srcObject = stream;
    video.play().catch(() => {});
  }
  note.hidden = !!stream;
  if (!stream) show('Waiting for LensLab Live…');
}
tick();
setInterval(tick, 500);
