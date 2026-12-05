// src/app.js — UI wiring and state for Sketch Studio (owner: web-platform-engineer)
// No OpenCV on this thread: all image processing goes through engine.js → sketch.worker.js.
// Flows, states and copy: docs/design/flows.md. Classes: docs/design/visual-spec.md.

import { SketchEngine } from './engine.js';
import * as db from './db.js';
import { loadPhoto, toBlob, imageDataToCanvas, thumbCanvas, canvasImageData, MAX_SAVE_EDGE } from './image-input.js';
import { startCamera, stopStream, captureFrame, cameraErrorMessage, cameraSupported, countCameras, MESSAGES as CAM } from './camera.js';
import { createZip, safeName } from './zip.js';

// ---------- constants & copy ----------
const DEBUG = new URLSearchParams(location.search).get('debug') === '1';
const DEBOUNCE_MS = 120;
const CHIP_DELAY_MS = 300;
const SAVE_TIMEOUT_MS = 30000;
const PAGE_SIZE = 24;
const STYLE_NAMES = { pencil: 'Pencil', ink: 'Ink', charcoal: 'Charcoal' };
const COPY = {
  engineLoading: 'Getting the sketch engine ready… (about 3.5 MB, first visit only)',
  engineRestarting: 'Restarting the sketch engine…',
  engineReady: 'Ready. Choose a photo to start.',
  engineFailed: "The sketch engine didn't load. Check your connection and reload the page.",
  engineStopped: 'The sketch engine stopped. Restart it in Repair or reload the page.',
  preparing: 'Preparing photo…',
  renderFail: "Couldn't update the sketch. Try again or restart the engine in Repair.",
  saved: 'Saved to Gallery',
  saveFail: "Couldn't save this sketch. Please try again.",
  galleryLoading: 'Loading your gallery…',
  galleryFail: "Couldn't open your gallery.",
  deleted: 'Sketch deleted',
  persistYes: 'Your gallery is protected from automatic cleanup.',
  persistNo: 'Your browser may clear old sketches if space runs low. Export to keep copies.',
  noStorageApi: "Storage details aren't available in this browser.",
  sketchMissing: 'That sketch no longer exists.',
};

// ---------- tiny DOM helpers ----------
const $ = (id) => document.getElementById(id);
const el = {
  navStudio: $('nav-studio'), navGallery: $('nav-gallery'), galleryCount: $('gallery-count'), openRepair: $('open-repair'),
  banner: $('banner'), bannerText: $('banner-text'), bannerAction: $('banner-action'),
  viewStudio: $('view-studio'), viewGallery: $('view-gallery'),
  start: $('start'), choose: $('choose-photo'), take: $('take-photo'), fileInput: $('file-input'),
  engineStatus: $('engine-status'), engineProgress: $('engine-progress'), engineActions: $('engine-actions'),
  reload: $('reload-page'), engineRepair: $('engine-open-repair'),
  studio: $('studio'), canvas: $('preview-canvas'), chip: $('updating-chip'), stageInfo: $('stage-info'),
  controls: $('controls'), inkMode: $('ink-mode'), detail: $('detail'), contrast: $('contrast'),
  detailOut: $('detail-out'), contrastOut: $('contrast-out'), compare: $('compare'), resetSliders: $('reset-sliders'),
  save: $('save'), newPhoto: $('new-photo'),
  exportAll: $('export-all'), galleryStatus: $('gallery-status'), grid: $('gallery-grid'), empty: $('gallery-empty'),
  goStudio: $('go-studio'), showMore: $('show-more'), galleryNote: $('gallery-note'),
  camDialog: $('camera-dialog'), camVideo: $('camera-video'), camStatus: $('camera-status'), camCapture: $('camera-capture'),
  camClose: $('camera-close'), camSwitch: $('camera-switch'), camChoose: $('camera-choose'),
  detailDialog: $('detail-dialog'), detailTitle: $('detail-title'), detailImg: $('detail-img'), detailMeta: $('detail-meta'),
  detailStatus: $('detail-status'), detailClose: $('detail-close'), detailDelete: $('detail-delete'),
  detailCompare: $('detail-compare'), detailRename: $('detail-rename'), detailEdit: $('detail-edit'),
  detailDownload: $('detail-download'), renameForm: $('rename-form'), renameInput: $('rename-input'), renameCancel: $('rename-cancel'),
  repairDialog: $('repair-dialog'), repairClose: $('repair-close'), repairEngine: $('repair-engine'), repairRestart: $('repair-restart'),
  repairUsage: $('repair-usage'), repairMeter: $('repair-meter'), repairPersist: $('repair-persist'),
  repairPersistBtn: $('repair-persist-btn'), repairDeleteOldest: $('repair-delete-oldest'),
  repairExport: $('repair-export'), repairExportStatus: $('repair-export-status'), repairReset: $('repair-reset'),
  confirmDialog: $('confirm-dialog'), confirmTitle: $('confirm-title'), confirmBody: $('confirm-body'),
  confirmOk: $('confirm-ok'), confirmCancel: $('confirm-cancel'),
  toasts: $('toasts'), announcer: $('announcer'),
};

// ---------- state ----------
const state = {
  view: 'studio',
  engineReady: false,
  everReady: false,
  photo: null,            // from loadPhoto(): {fullCanvas, preview, width, height, originalWidth, originalHeight, resized}
  sketchPreview: null,    // ImageData of the latest preview render
  comparing: false,
  style: 'pencil',
  params: { detail: 50, contrast: 50, mode: 'lines' },
  saving: false,
  settings: {},
  gallery: { items: [], before: null, done: false, loaded: false, urls: new Set() },
  pendingDeletes: new Map(),   // id -> timer
  detail: null,                // {meta, sketchUrl, originalUrl}
  camera: { stream: null, token: 0, facing: 'user' },
};

// ---------- engine ----------
const engine = new SketchEngine('/src/sketch.worker.js' + (DEBUG ? '?debug=1' : ''));
if (DEBUG) {
  // Test hooks (only with ?debug=1). Used by tests/e2e.
  globalThis.__sketchStudio = { engine, db, state, renderPreview: () => renderPreview() };
}

engine.addEventListener('status', (e) => onEngineStatus(e.detail));
onEngineStatus({ state: engine.state });

function onEngineStatus({ state: s, message }) {
  const wasReady = state.engineReady;
  state.engineReady = s === 'ready';
  el.engineProgress.hidden = !(s === 'loading' || s === 'restarting');
  el.engineActions.hidden = s !== 'failed';
  el.engineStatus.parentElement.classList.toggle('status--error', s === 'failed');
  setStartEnabled(state.engineReady);
  if (s === 'loading') el.engineStatus.textContent = state.everReady ? COPY.engineRestarting : COPY.engineLoading;
  if (s === 'restarting') el.engineStatus.textContent = COPY.engineRestarting;
  if (s === 'ready') {
    el.engineStatus.textContent = COPY.engineReady;
    if (!state.everReady) announce('Sketch engine ready.');
    state.everReady = true;
    if (!wasReady && state.photo) renderPreview();          // after a restart, redraw
  }
  if (s === 'failed') {
    const text = state.everReady ? COPY.engineStopped : (message || COPY.engineFailed);
    el.engineStatus.textContent = state.everReady ? COPY.engineStopped : COPY.engineFailed;
    if (state.everReady) showBanner(text, 'Open Repair', openRepair);
    else announce(COPY.engineFailed);
  }
  if (el.repairDialog.open) refreshRepair();
}

function setStartEnabled(on) {
  for (const b of [el.choose, el.take]) b.setAttribute('aria-disabled', on ? 'false' : 'true');
  el.save.disabled = !on || state.saving;
}

// ---------- announcements, toasts, banner ----------
let lastUpdateAnnounce = 0;
function announce(text) {
  el.announcer.textContent = '';
  // next frame so screen readers notice a repeated message
  requestAnimationFrame(() => { el.announcer.textContent = text; });
}

function toast(text, { error = false, action, onAction, duration } = {}) {
  const t = document.createElement('div');
  t.className = 'toast glass' + (error ? ' toast--error' : '');
  const span = document.createElement('span');
  span.className = 'toast__text';
  span.textContent = text;
  t.append(span);
  let timer;
  const close = () => { clearTimeout(timer); t.remove(); };
  if (action) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn';
    b.textContent = action;
    b.addEventListener('click', () => { close(); onAction && onAction(); });
    t.append(b);
  }
  el.toasts.append(t);
  timer = setTimeout(close, duration || (error ? 8000 : action ? 6000 : 4000));
  return { close };
}

function showBanner(text, actionLabel, onAction) {
  el.bannerText.textContent = text;
  el.bannerAction.hidden = !actionLabel;
  if (actionLabel) {
    el.bannerAction.textContent = actionLabel;
    el.bannerAction.onclick = onAction;
  }
  el.banner.hidden = false;
}
function hideBanner() { el.banner.hidden = true; }

// ---------- database events (skill indexeddb-schema-migrations) ----------
db.dbEvents.addEventListener('blocked', (e) => showBanner(e.detail.message));
db.dbEvents.addEventListener('unblocked', () => hideBanner());
db.dbEvents.addEventListener('outdated', (e) => showBanner(e.detail.message, 'Reload', () => location.reload()));
db.dbEvents.addEventListener('version-error', (e) => showBanner(e.detail.message, 'Reload', () => location.reload()));

// ---------- views ----------
function showView(view) {
  state.view = view;
  el.viewStudio.hidden = view !== 'studio';
  el.viewGallery.hidden = view !== 'gallery';
  el.navStudio.toggleAttribute('aria-current', view === 'studio');
  el.navGallery.toggleAttribute('aria-current', view === 'gallery');
  if (view === 'studio') el.navStudio.setAttribute('aria-current', 'page');
  if (view === 'gallery') { el.navGallery.setAttribute('aria-current', 'page'); loadGallery({ reset: !state.gallery.loaded }); }
}
el.navStudio.addEventListener('click', () => showView('studio'));
el.navGallery.addEventListener('click', () => showView('gallery'));
el.goStudio.addEventListener('click', () => showView('studio'));

// ---------- start: upload, drag & drop ----------
function guardReady(e) {
  if (!state.engineReady) { e.preventDefault(); return false; }
  return true;
}
el.choose.addEventListener('click', (e) => { if (guardReady(e)) el.fileInput.click(); });
el.fileInput.addEventListener('change', () => {
  const file = el.fileInput.files && el.fileInput.files[0];
  el.fileInput.value = '';
  if (file) openPhoto(file);
});
el.start.addEventListener('dragover', (e) => {
  if (!state.engineReady) return;
  e.preventDefault();
  el.start.classList.add('dropzone--over');
});
el.start.addEventListener('dragleave', () => el.start.classList.remove('dropzone--over'));
el.start.addEventListener('drop', (e) => {
  el.start.classList.remove('dropzone--over');
  if (!state.engineReady) return;
  e.preventDefault();
  const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
  if (file) openPhoto(file);
});
el.reload.addEventListener('click', () => location.reload());
el.engineRepair.addEventListener('click', () => openRepair());

async function openPhoto(input, { style, params } = {}) {
  el.engineStatus.textContent = COPY.preparing;
  try {
    const photo = await loadPhoto(input);
    setPhoto(photo, { style, params });
  } catch (err) {
    console.error(err);
    toast(err.name === 'DecodeError' ? err.message : "That file isn't a photo we can open. Try a JPEG or PNG.", { error: true });
  } finally {
    if (state.engineReady) el.engineStatus.textContent = COPY.engineReady;
  }
}

function setPhoto(photo, { style, params } = {}) {
  state.photo = photo;
  state.sketchPreview = null;
  if (style) setStyle(style, { render: false });
  if (params) setParams(params, { render: false });
  el.canvas.width = photo.preview.width;
  el.canvas.height = photo.preview.height;
  el.canvas.getContext('2d').putImageData(photo.preview, 0, 0);
  el.stageInfo.textContent = photo.resized
    ? `${photo.width} × ${photo.height} (resized from ${photo.originalWidth} × ${photo.originalHeight})`
    : `${photo.width} × ${photo.height}`;
  el.start.hidden = true;
  el.studio.hidden = false;
  showView('studio');
  el.save.disabled = !state.engineReady;
  renderPreview();
  const first = el.controls.querySelector('input[name="style"]:checked');
  if (first) first.focus({ preventScroll: true });
}

el.newPhoto.addEventListener('click', () => {
  state.photo = null;
  state.sketchPreview = null;
  el.studio.hidden = true;
  el.start.hidden = false;
  el.choose.focus();
});

// ---------- style & sliders ----------
function currentParams() {
  const p = { detail: state.params.detail, contrast: state.params.contrast };
  if (state.style === 'ink') p.mode = state.params.mode;
  return p;
}

function setStyle(style, { render = true } = {}) {
  if (!STYLE_NAMES[style]) style = 'pencil';
  state.style = style;
  const radio = document.getElementById('style-' + style);
  if (radio) radio.checked = true;
  el.inkMode.hidden = style !== 'ink';
  el.canvas.setAttribute('aria-label', `${STYLE_NAMES[style]} sketch preview`);
  if (render) { renderPreview(); persistPrefs(); }
}

function syncSlider(input, out, name) {
  const v = Number(input.value);
  out.textContent = String(v);
  input.setAttribute('aria-valuetext', `${name} ${v} of 100`);
  input.style.setProperty('--pct', `${v}%`);
}

function setParams(p, { render = true } = {}) {
  const clamp = (v) => Math.max(0, Math.min(100, Math.round(Number(v)) || 0));
  if (p.detail != null) state.params.detail = clamp(p.detail);
  if (p.contrast != null) state.params.contrast = clamp(p.contrast);
  if (p.mode === 'lines' || p.mode === 'fill') state.params.mode = p.mode;
  el.detail.value = String(state.params.detail);
  el.contrast.value = String(state.params.contrast);
  document.getElementById(state.params.mode === 'fill' ? 'ink-fill' : 'ink-lines').checked = true;
  syncSlider(el.detail, el.detailOut, 'Detail');
  syncSlider(el.contrast, el.contrastOut, 'Contrast');
  if (render) { renderPreview(); persistPrefs(); }
}

el.controls.addEventListener('submit', (e) => e.preventDefault());
el.controls.addEventListener('change', (e) => {
  const t = e.target;
  if (t.name === 'style') setStyle(t.value);
  else if (t.name === 'ink-mode') setParams({ mode: t.value });
  else if (t === el.detail || t === el.contrast) flushSlider();    // release: render now
});

let sliderTimer = null;
function onSliderInput() {
  syncSlider(el.detail, el.detailOut, 'Detail');
  syncSlider(el.contrast, el.contrastOut, 'Contrast');
  state.params.detail = Number(el.detail.value);
  state.params.contrast = Number(el.contrast.value);
  clearTimeout(sliderTimer);
  sliderTimer = setTimeout(flushSlider, DEBOUNCE_MS);
}
function flushSlider() {
  clearTimeout(sliderTimer);
  sliderTimer = null;
  state.params.detail = Number(el.detail.value);
  state.params.contrast = Number(el.contrast.value);
  renderPreview();
  persistPrefs();
}
el.detail.addEventListener('input', onSliderInput);
el.contrast.addEventListener('input', onSliderInput);
el.resetSliders.addEventListener('click', () => setParams({ detail: 50, contrast: 50 }));

let prefsTimer = null;
function persistPrefs() {
  clearTimeout(prefsTimer);
  prefsTimer = setTimeout(() => {
    db.setSetting('lastStyle', state.style).catch(() => {});
    db.setSetting('lastParams', { ...state.params }).catch(() => {});
  }, 600);
}

// ---------- preview rendering ----------
let renderGen = 0;
let chipTimer = null;
async function renderPreview() {
  if (!state.photo || !state.engineReady) return;
  const gen = ++renderGen;
  clearTimeout(chipTimer);
  chipTimer = setTimeout(() => { if (gen === renderGen) el.chip.hidden = false; }, CHIP_DELAY_MS);
  try {
    const out = await engine.render(state.style, currentParams(), state.photo.preview);
    if (gen !== renderGen) return;
    state.sketchPreview = out;
    if (!state.comparing) drawPreview(out);
    const now = Date.now();
    if (now - lastUpdateAnnounce > 2000) { lastUpdateAnnounce = now; announce('Sketch updated'); }
  } catch (err) {
    if (err.name === 'StaleRenderError' || err.name === 'EngineResetError') return;
    console.error(err);
    if (gen === renderGen) {
      toast(err.name === 'EngineTimeoutError' || err.name === 'EngineCrashError' ? err.message : COPY.renderFail, { error: true });
    }
  } finally {
    if (gen === renderGen) { clearTimeout(chipTimer); el.chip.hidden = true; }
  }
}

function drawPreview(imageData) {
  if (el.canvas.width !== imageData.width || el.canvas.height !== imageData.height) {
    el.canvas.width = imageData.width;
    el.canvas.height = imageData.height;
  }
  el.canvas.getContext('2d').putImageData(imageData, 0, 0);
}

// Hold to Compare (pointer + keyboard)
function bindHold(button, onDown, onUp) {
  let held = false;
  const down = (e) => { if (held) return; held = true; button.setAttribute('aria-pressed', 'true'); onDown(e); };
  const up = () => { if (!held) return; held = false; button.setAttribute('aria-pressed', 'false'); onUp(); };
  button.addEventListener('pointerdown', (e) => { e.preventDefault(); button.setPointerCapture && button.setPointerCapture(e.pointerId); down(e); });
  button.addEventListener('pointerup', up);
  button.addEventListener('pointercancel', up);
  button.addEventListener('lostpointercapture', up);
  button.addEventListener('keydown', (e) => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); down(e); } });
  button.addEventListener('keyup', (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); up(); } });
  button.addEventListener('blur', up);
  button.addEventListener('click', (e) => e.preventDefault());
}
bindHold(el.compare,
  () => { if (!state.photo) return; state.comparing = true; drawPreview(state.photo.preview); },
  () => { state.comparing = false; if (state.sketchPreview) drawPreview(state.sketchPreview); });

// ---------- save ----------
el.save.addEventListener('click', saveCurrent);
async function saveCurrent() {
  if (state.saving || !state.photo || !state.engineReady) return;
  state.saving = true;
  el.save.disabled = true;
  el.save.textContent = 'Saving…';
  const style = state.style;
  const params = currentParams();
  try {
    const p = state.photo;
    // Full-size render (≤ 2048 px), not superseded by slider previews.
    const full = canvasImageData(p.fullCanvas);
    const out = await engine.render(style, params, full, { supersede: false, transfer: true, timeoutMs: SAVE_TIMEOUT_MS });
    const sketchCanvas = imageDataToCanvas(out);
    // Create every Blob BEFORE the IndexedDB transaction (skill indexeddb-transactions-blobs).
    const [original, sketch, thumb] = await Promise.all([
      toBlob(p.fullCanvas, 'image/jpeg', 0.9),
      toBlob(sketchCanvas, 'image/png'),
      toBlob(thumbCanvas(sketchCanvas), 'image/jpeg', 0.8),
    ]);
    await db.saveSketch({
      original, sketch, thumb, style, params,
      width: sketchCanvas.width, height: sketchCanvas.height,
      opencvVersion: engine.version || '4.13.0',
    });
    toast(COPY.saved, { action: 'View', onAction: () => showView('gallery') });
    announce(COPY.saved);
    state.gallery.loaded = false;           // reload on next visit to the gallery
    refreshCount();
    maybeRequestPersistence();
  } catch (err) {
    console.error(err);
    if (err.name === 'QuotaExceededError') {
      toast(db.MESSAGES.quota, { error: true, action: 'Open Repair', onAction: openRepair });
    } else if (err.name === 'EngineTimeoutError' || err.name === 'EngineCrashError') {
      toast(err.message, { error: true });
    } else if (err.name === 'UnavailableError') {
      toast(db.MESSAGES.unavailable, { error: true });
    } else {
      toast(COPY.saveFail, { error: true });
    }
  } finally {
    state.saving = false;
    el.save.textContent = 'Save to Gallery';
    el.save.disabled = !state.engineReady;
  }
}

async function maybeRequestPersistence() {
  try {
    const s = await db.getSettings();
    if (s.persistRequested) return;
    await db.requestPersistence();          // once, after the first successful save
  } catch (_) { /* informational only */ }
}

// ---------- camera ----------
el.take.addEventListener('click', (e) => { if (guardReady(e)) openCamera(); });
el.camClose.addEventListener('click', () => el.camDialog.close());
el.camChoose.addEventListener('click', () => { el.camDialog.close(); el.fileInput.click(); });
el.camDialog.addEventListener('close', () => {
  state.camera.token++;
  stopStream(state.camera.stream);
  state.camera.stream = null;
  el.camVideo.srcObject = null;
  el.take.focus();
});
el.camSwitch.addEventListener('click', () => {
  state.camera.facing = state.camera.facing === 'user' ? 'environment' : 'user';
  stopStream(state.camera.stream);
  state.camera.stream = null;
  startCameraInDialog();
});
el.camCapture.addEventListener('click', async () => {
  try {
    const frame = captureFrame(el.camVideo);
    el.camVideo.classList.add('flash');
    el.camDialog.close();                   // stops all tracks
    await openPhoto(frame);
  } catch (err) {
    el.camStatus.textContent = err.message;
  }
});

function openCamera() {
  el.camCapture.disabled = true;
  el.camChoose.hidden = true;
  el.camSwitch.hidden = true;
  el.camStatus.hidden = false;
  el.camStatus.textContent = CAM.waiting;
  el.camDialog.showModal();
  el.camClose.focus();
  startCameraInDialog();
}

async function startCameraInDialog() {
  const token = ++state.camera.token;
  el.camCapture.disabled = true;
  if (!cameraSupported()) {
    el.camStatus.textContent = CAM.insecure;
    el.camChoose.hidden = false;
    return;
  }
  try {
    const stream = await startCamera(el.camVideo, { facingMode: state.camera.facing });
    if (token !== state.camera.token || !el.camDialog.open) { stopStream(stream); return; }  // cancelled meanwhile
    state.camera.stream = stream;
    el.camVideo.classList.toggle('camera-video--mirror', state.camera.facing === 'user');
    el.camStatus.hidden = true;
    el.camCapture.disabled = false;
    el.camCapture.focus();
    el.camSwitch.hidden = (await countCameras()) < 2;
  } catch (err) {
    if (token !== state.camera.token) return;
    console.warn('camera', err);
    el.camStatus.hidden = false;
    el.camStatus.textContent = cameraErrorMessage(err);
    el.camChoose.hidden = false;
    el.camChoose.focus();
  }
}

// ---------- gallery ----------
function revokeGalleryUrls() {
  for (const u of state.gallery.urls) URL.revokeObjectURL(u);
  state.gallery.urls.clear();
}

async function refreshCount() {
  try {
    const n = await db.countSketches();
    el.galleryCount.textContent = String(n);
    el.galleryCount.hidden = n === 0;
    el.navGallery.setAttribute('aria-label', `Gallery, ${n} sketch${n === 1 ? '' : 'es'}`);
  } catch (_) { el.galleryCount.hidden = true; }
}

function fmtDate(ms) {
  return new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

function cardFor(item) {
  const li = document.createElement('li');
  li.dataset.id = item.id;
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'card';
  b.setAttribute('aria-label', `${STYLE_NAMES[item.style] || 'Sketch'} sketch, saved ${fmtDate(item.createdAt)}: ${item.title}`);
  const img = document.createElement('img');
  img.className = 'card__img';
  img.alt = '';
  img.loading = 'lazy';
  img.decoding = 'async';
  if (item.thumb) {
    const u = URL.createObjectURL(item.thumb);
    state.gallery.urls.add(u);
    img.src = u;
  }
  const body = document.createElement('div');
  body.className = 'card__body';
  const title = document.createElement('span');
  title.className = 'card__title';
  title.textContent = item.title;
  const meta = document.createElement('span');
  meta.className = 'card__meta';
  meta.textContent = `${STYLE_NAMES[item.style] || ''} · ${fmtDate(item.createdAt)}`;
  body.append(title, meta);
  b.append(img, body);
  b.addEventListener('click', () => openDetail(item, b));
  li.append(b);
  return li;
}

function skeletons(n) {
  el.grid.replaceChildren(...Array.from({ length: n }, () => {
    const li = document.createElement('li');
    li.className = 'skeleton';
    li.setAttribute('aria-hidden', 'true');
    return li;
  }));
}

async function loadGallery({ reset = false } = {}) {
  const g = state.gallery;
  if (reset) {
    revokeGalleryUrls();
    g.items = []; g.before = null; g.done = false;
    skeletons(4);
    el.empty.hidden = true;
  }
  el.galleryStatus.textContent = COPY.galleryLoading;
  try {
    const page = await db.listSketches({ limit: PAGE_SIZE, before: g.before });
    if (reset) el.grid.replaceChildren();
    const visible = page.filter((it) => !state.pendingDeletes.has(it.id));
    g.items.push(...visible);
    el.grid.append(...visible.map(cardFor));
    g.done = page.length < PAGE_SIZE;
    if (page.length) g.before = page[page.length - 1].createdAt;
    g.loaded = true;
    el.galleryStatus.textContent = '';
    el.empty.hidden = g.items.length > 0;
    el.galleryNote.hidden = g.items.length === 0;
    el.showMore.hidden = g.done;
    el.exportAll.disabled = g.items.length === 0;
  } catch (err) {
    console.error(err);
    el.grid.replaceChildren();
    el.galleryStatus.textContent = err.name === 'UnavailableError' ? db.MESSAGES.unavailable : COPY.galleryFail;
    showBanner(COPY.galleryFail, 'Open Repair', openRepair);
  }
}
el.showMore.addEventListener('click', () => loadGallery());
el.exportAll.addEventListener('click', () => exportGallery(el.galleryStatus));

// ---------- sketch detail ----------
let detailTrigger = null;
function closeDetailUrls() {
  const d = state.detail;
  if (!d) return;
  if (d.sketchUrl) URL.revokeObjectURL(d.sketchUrl);
  if (d.originalUrl) URL.revokeObjectURL(d.originalUrl);
}

async function openDetail(item, trigger) {
  detailTrigger = trigger || null;
  closeDetailUrls();
  state.detail = { meta: item, sketchUrl: null, originalUrl: null };
  el.detailTitle.textContent = item.title;
  el.detailMeta.textContent = `${STYLE_NAMES[item.style] || ''} · Detail ${item.params?.detail ?? 50} · Contrast ${item.params?.contrast ?? 50} · ${item.width} × ${item.height} · saved ${fmtDate(item.createdAt)}`;
  el.detailImg.removeAttribute('src');
  el.detailImg.alt = `${STYLE_NAMES[item.style] || ''} sketch: ${item.title}`;
  el.renameForm.hidden = true;
  el.detailStatus.textContent = 'Opening sketch…';
  el.detailDialog.showModal();
  el.detailDownload.focus();
  try {
    const blob = await db.getImage(item.id, 'sketch');
    if (!blob) { el.detailStatus.textContent = COPY.sketchMissing; return; }
    if (state.detail.meta !== item) return;
    state.detail.sketchUrl = URL.createObjectURL(blob);
    el.detailImg.src = state.detail.sketchUrl;
    el.detailStatus.textContent = '';
  } catch (err) {
    console.error(err);
    el.detailStatus.textContent = "Couldn't open this sketch.";
  }
}
el.detailClose.addEventListener('click', () => el.detailDialog.close());
el.detailDialog.addEventListener('close', () => {
  closeDetailUrls();
  state.detail = null;
  el.detailImg.removeAttribute('src');
  if (detailTrigger && detailTrigger.isConnected) detailTrigger.focus();
  else el.navGallery.focus();
});

el.detailDownload.addEventListener('click', () => {
  const d = state.detail;
  if (!d || !d.sketchUrl) return;
  downloadUrl(d.sketchUrl, `${safeName(d.meta.title)}.png`);
});

bindHold(el.detailCompare, async () => {
  const d = state.detail;
  if (!d) return;
  try {
    if (!d.originalUrl) {
      const blob = await db.getImage(d.meta.id, 'original');
      if (!blob || state.detail !== d) return;
      d.originalUrl = URL.createObjectURL(blob);
    }
    if (el.detailCompare.getAttribute('aria-pressed') === 'true') el.detailImg.src = d.originalUrl;
  } catch (_) { /* ignore */ }
}, () => {
  const d = state.detail;
  if (d && d.sketchUrl) el.detailImg.src = d.sketchUrl;
});

el.detailRename.addEventListener('click', () => {
  if (!state.detail) return;
  el.renameForm.hidden = false;
  el.renameInput.value = state.detail.meta.title;
  el.renameInput.focus();
  el.renameInput.select();
});
el.renameCancel.addEventListener('click', () => { el.renameForm.hidden = true; el.detailRename.focus(); });
el.renameInput.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); el.renameForm.hidden = true; el.detailRename.focus(); }
});
el.renameForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const d = state.detail;
  if (!d) return;
  const title = el.renameInput.value.trim();
  if (!title) { el.detailStatus.textContent = 'Please enter a name.'; return; }
  try {
    await db.renameSketch(d.meta.id, title);
    d.meta.title = title;
    el.detailTitle.textContent = title;
    el.renameForm.hidden = true;
    el.detailStatus.textContent = 'Name saved.';
    state.gallery.loaded = false;
    if (state.view === 'gallery') loadGallery({ reset: true });
    el.detailRename.focus();
  } catch (err) {
    el.detailStatus.textContent = err.message || "Couldn't rename this sketch.";
  }
});

el.detailEdit.addEventListener('click', async () => {
  const d = state.detail;
  if (!d) return;
  if (!state.engineReady) { el.detailStatus.textContent = 'The sketch engine is not ready yet.'; return; }
  try {
    const blob = await db.getImage(d.meta.id, 'original');
    if (!blob) { el.detailStatus.textContent = COPY.sketchMissing; return; }
    const { style, params } = d.meta;
    el.detailDialog.close();
    await openPhoto(blob, { style, params });
  } catch (err) {
    console.error(err);
    el.detailStatus.textContent = "Couldn't open the original photo.";
  }
});

el.detailDelete.addEventListener('click', () => {
  const d = state.detail;
  if (!d) return;
  const id = d.meta.id;
  detailTrigger = null;
  el.detailDialog.close();
  scheduleDelete(id);
});

function scheduleDelete(id) {
  const li = el.grid.querySelector(`li[data-id="${CSS.escape(id)}"]`);
  if (li) li.hidden = true;
  const commit = async () => {
    state.pendingDeletes.delete(id);
    try {
      await db.deleteSketch(id);
      if (li) li.remove();
      state.gallery.items = state.gallery.items.filter((it) => it.id !== id);
      el.empty.hidden = state.gallery.items.length > 0;
      refreshCount();
    } catch (err) {
      if (li) li.hidden = false;
      toast("Couldn't delete this sketch.", { error: true });
    }
  };
  const timer = setTimeout(commit, 6000);
  state.pendingDeletes.set(id, { timer, commit });
  const visibleLeft = [...el.grid.children].some((c) => !c.hidden);
  el.empty.hidden = visibleLeft;
  toast(COPY.deleted, {
    action: 'Undo',
    duration: 6000,
    onAction: () => {
      clearTimeout(timer);
      state.pendingDeletes.delete(id);
      if (li) { li.hidden = false; const b = li.querySelector('button'); if (b) b.focus(); }
      el.empty.hidden = true;
      announce('Delete undone');
    },
  });
  announce(COPY.deleted);
  (el.grid.querySelector('li:not([hidden]) button') || el.navGallery).focus();
}
// Commit pending deletes if the page is hidden/closed (best effort).
addEventListener('pagehide', () => {
  for (const [id, p] of state.pendingDeletes) { clearTimeout(p.timer); db.deleteSketch(id).catch(() => {}); }
  state.pendingDeletes.clear();
});

// ---------- export ----------
function downloadUrl(url, filename) {
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
}

async function exportGallery(statusEl) {
  const buttons = [el.exportAll, el.repairExport];
  buttons.forEach((b) => { b.disabled = true; });
  try {
    const total = await db.countSketches();
    if (!total) { statusEl.textContent = 'There are no sketches to export yet.'; return; }
    const entries = [];
    const index = [];
    const used = new Set();
    let n = 0;
    for await (const { meta, original, sketch } of db.exportAll()) {
      n++;
      statusEl.textContent = `Exporting ${n} of ${total}…`;
      let base = safeName(meta.title);
      while (used.has(base)) base += '-' + meta.id.slice(0, 4);
      used.add(base);
      if (sketch) entries.push({ name: `sketches/${base}.png`, data: sketch, date: meta.createdAt });
      if (original) entries.push({ name: `originals/${base}.jpg`, data: original, date: meta.createdAt });
      index.push({ ...meta, files: { sketch: sketch ? `sketches/${base}.png` : null, original: original ? `originals/${base}.jpg` : null } });
    }
    entries.push({ name: 'sketches.json', data: JSON.stringify({ exportedAt: new Date().toISOString(), app: 'Sketch Studio', sketches: index }, null, 2) });
    const zip = await createZip(entries);
    const url = URL.createObjectURL(zip);
    downloadUrl(url, `sketch-studio-export-${new Date().toISOString().slice(0, 10)}.zip`);
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    statusEl.textContent = `Exported ${n} sketch${n === 1 ? '' : 'es'}.`;
    db.logHistory('export', { count: n });
  } catch (err) {
    console.error(err);
    statusEl.textContent = "Couldn't export the gallery. Try again, or free some disk space.";
  } finally {
    buttons.forEach((b) => { b.disabled = false; });
  }
}

// ---------- confirm dialog ----------
function confirmDialog({ title, body, ok = 'Delete' }) {
  return new Promise((resolve) => {
    const trigger = document.activeElement;
    el.confirmTitle.textContent = title;
    el.confirmBody.textContent = body;
    el.confirmOk.textContent = ok;
    let result = false;
    const finish = () => {
      el.confirmOk.removeEventListener('click', onOk);
      el.confirmCancel.removeEventListener('click', onCancel);
      el.confirmDialog.removeEventListener('close', finish);
      if (trigger && trigger.focus) trigger.focus();
      resolve(result);
    };
    const onOk = () => { result = true; el.confirmDialog.close(); };
    const onCancel = () => el.confirmDialog.close();
    el.confirmOk.addEventListener('click', onOk);
    el.confirmCancel.addEventListener('click', onCancel);
    el.confirmDialog.addEventListener('close', finish);
    el.confirmDialog.showModal();
    el.confirmCancel.focus();                // safe default
  });
}

// ---------- repair panel ----------
el.openRepair.addEventListener('click', () => openRepair());
el.repairClose.addEventListener('click', () => el.repairDialog.close());
let repairTrigger = null;
function openRepair() {
  repairTrigger = document.activeElement;
  if (!el.repairDialog.open) el.repairDialog.showModal();
  el.repairRestart.focus();
  refreshRepair();
}
el.repairDialog.addEventListener('close', () => {
  if (repairTrigger && repairTrigger.isConnected && repairTrigger.focus) repairTrigger.focus();
});

function mb(bytes) { return (bytes / (1024 * 1024)).toLocaleString(undefined, { maximumFractionDigits: 1 }); }

async function refreshRepair() {
  const st = { loading: 'Loading', restarting: 'Restarting', ready: 'Ready', failed: 'Stopped' }[engine.state] || engine.state;
  const parts = [`Status: ${st}`, `OpenCV ${engine.version || '4.13.0'}`];
  if (engine.lastRenderMs != null) parts.push(`last render ${engine.lastRenderMs} ms`);
  if (engine.lastHeapBytes != null) parts.push(`memory ${mb(engine.lastHeapBytes)} MB`);
  el.repairEngine.textContent = parts.join(' · ');
  try {
    const info = await db.storageInfo();
    if (info.usage == null || !info.quota) {
      el.repairUsage.textContent = COPY.noStorageApi;
      el.repairMeter.style.width = '0%';
    } else {
      el.repairUsage.textContent = `Using ${mb(info.usage)} MB of ${mb(info.quota)} MB`;
      el.repairMeter.style.width = `${Math.min(100, (info.usage / info.quota) * 100).toFixed(1)}%`;
    }
    if (info.persisted === true) { el.repairPersist.textContent = COPY.persistYes; el.repairPersistBtn.hidden = true; }
    else if (info.persisted === false) { el.repairPersist.textContent = COPY.persistNo; el.repairPersistBtn.hidden = false; }
    else { el.repairPersist.textContent = ''; el.repairPersistBtn.hidden = true; }
  } catch (_) {
    el.repairUsage.textContent = COPY.noStorageApi;
  }
}

el.repairRestart.addEventListener('click', async () => {
  el.repairEngine.textContent = 'Restarting…';
  hideBanner();
  try {
    await engine.restart();
    toast('Engine restarted.');
  } catch (err) {
    toast(err.message || COPY.engineFailed, { error: true });
  }
  refreshRepair();
});

el.repairPersistBtn.addEventListener('click', async () => {
  const granted = await db.requestPersistence();
  toast(granted ? COPY.persistYes : "Your browser didn't allow protected storage. Export to keep copies.", { error: !granted });
  refreshRepair();
});

el.repairDeleteOldest.addEventListener('click', async () => {
  const ok = await confirmDialog({
    title: 'Delete the 10 oldest sketches?',
    body: 'This frees space for new sketches. It cannot be undone, so export first if you want to keep them.',
    ok: 'Delete 10',
  });
  if (!ok) return;
  try {
    const n = await db.deleteOldest(10);
    toast(n ? `Deleted ${n} sketch${n === 1 ? '' : 'es'}.` : 'There were no sketches to delete.');
    state.gallery.loaded = false;
    if (state.view === 'gallery') loadGallery({ reset: true });
    refreshCount();
  } catch (err) {
    toast("Couldn't delete sketches.", { error: true });
  }
  refreshRepair();
});

el.repairExport.addEventListener('click', () => exportGallery(el.repairExportStatus));

el.repairReset.addEventListener('click', async () => {
  const ok = await confirmDialog({
    title: 'Delete all sketches and settings?',
    body: 'This removes everything Sketch Studio stored in this browser. Export first if you want to keep your sketches.',
    ok: 'Delete Everything',
  });
  if (!ok) return;
  try {
    for (const p of state.pendingDeletes.values()) clearTimeout(p.timer);
    state.pendingDeletes.clear();
    revokeGalleryUrls();
    await db.resetAll();
    location.reload();
  } catch (err) {
    toast("Couldn't reset. Close other Sketch Studio tabs and try again.", { error: true });
  }
});

// ---------- keyboard: Escape inside rename handled above; dialogs close on Escape natively ----------

// ---------- startup ----------
async function init() {
  syncSlider(el.detail, el.detailOut, 'Detail');
  syncSlider(el.contrast, el.contrastOut, 'Contrast');
  try {
    state.settings = await db.getSettings();
    if (state.settings.lastStyle) setStyle(state.settings.lastStyle, { render: false });
    if (state.settings.lastParams) setParams(state.settings.lastParams, { render: false });
  } catch (err) {
    if (err.name === 'UnavailableError') el.galleryNote.textContent = db.MESSAGES.unavailable;
  }
  refreshCount();
  if (location.hash === '#gallery') showView('gallery');
}
init();

// Exposed for debugging in DevTools console (no secrets here).
export { engine, state, MAX_SAVE_EDGE };
