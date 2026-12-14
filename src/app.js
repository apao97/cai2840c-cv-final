// src/app.js — UI wiring and state for LensLab Studio (owner: web-platform-engineer)
// No OpenCV on this thread: all image processing goes through engine.js → sketch.worker.js.
// Flows, states and copy: docs/design/flows.md. Classes: docs/design/visual-spec.md.
// Wave G (docs/handoffs/G-contract.md): a shared stack of 1–3 filters with Strength, used by the
// Studio and the Live camera; Live video recording lives in src/recorder.js.

import { SketchEngine, MESSAGES as ENGINE_MSG } from './engine.js';
import * as db from './db.js';
import { loadPhoto, toBlob, imageDataToCanvas, thumbCanvas, canvasImageData, makeCanvas, drawScaled, MAX_SAVE_EDGE } from './image-input.js';
import {
  startCamera, stopStream, captureFrame, grabFrame, cameraSettings, cameraErrorMessage, cameraErrorActions, cameraSupported,
  countCameras, trackFacing, MESSAGES as CAM,
} from './camera.js';
import {
  CanvasRecorder, recordingSupported, requestMic, micErrorKey, fmtTimer, fmtDuration, spokenDuration,
  MAX_DURATION_MS, MIN_DURATION_MS, WARN_AT_MS,
} from './recorder.js';
import { createZip, safeName } from './zip.js';
import { GROUPS, DEFAULT_STYLE, getStyle, stylesInGroup, UNKNOWN_STYLE_NAME } from './style-catalog.js';
import {
  buildScene, readScene, migrateScene, migrateStyleParams, emptyStyleParams, defaultLab, isPlainScene,
  withoutView, cleanParams, GRAIN_STYLES, normalizeLayers, serializeRecipe,
} from './scene.js';
import { makeLink, payloadFromHash, readRecipe, recipeFileName, recipeError, MAX_FILE_BYTES } from './recipe-link.js';
import { videoFxSupported, makeClip } from './video-fx.js';
import { GpuFilters, gpuSupported, faceGeometry, easeFaces, loadMaskFile, loadMaskBlob, FAST_FILTERS } from './gpu/gl-filters.js';
import { createWipe } from './ui/wipe.js';
import { FaceTracks, MeshTracker, meshDetection, toPixels } from './face-track.js';
import { FaceFx, MESH_CUTE, MESH_GLOW, MESH_LABELS, MESH_HINTS } from './mesh-fx.js';
import { HandTracker, handDetection, withGestures, newHandTracks } from './hand-track.js';
import { HandFx, HAND_KINDS, HAND_LABELS, HAND_HINTS } from './hand-fx.js';
import { ObjectFx, OBJECT_KINDS, OBJECT_LABELS, OBJECT_HINTS, objectDetection, newObjectTracks } from './object-fx.js';
import { LIVE_EDGES, FAST_EDGES, CPU_RULES, FAST_RULES, ema, capacity, shownEdge, capEdge, startEdge, newAdaptState, adapt } from './live-quality.js';
import { createLabPanel, XRAY_LABELS } from './ui/lab-panel.js';

// ---------- constants & copy ----------
const DEBUG = new URLSearchParams(location.search).get('debug') === '1';
const DEBOUNCE_MS = 120;
const CHIP_DELAY_MS = 300;
const SAVE_TIMEOUT_MS = 30000;
const PAGE_SIZE = 24;
const MAX_LAYERS = 3;
const LIVE_EDGE = 480;              // G-contract §5: default worker frame size before the camera reports …
// … Wave L: the real size follows the shown picture (devicePixelRatio) and the frame rate (src/live-quality.js).
const WIDE_MQ = matchMedia('(min-width: 861px), (orientation: landscape) and (max-height: 520px)');   // = styles.css §12c
// Copy: docs/design/flows.md §4 and docs/handoffs/G-wren.md (Wren). Never show raw errors.
const COPY = {
  engineLoading: 'Getting the image engine ready… (about 3.5 MB, first visit only)',
  engineRestarting: 'Restarting the image engine…',
  engineReady: 'Ready. Choose a photo or go live.',
  engineFailed: "The image engine didn't load. Check your connection and reload the page.",
  engineStopped: 'The image engine stopped. Restart it in Repair or reload the page.',
  engineTimeout: 'That took too long, so we restarted the engine. Try a smaller photo or fewer filters.',
  preparing: 'Preparing photo…',
  renderFail: "Couldn't update the preview. Try again or restart the engine in Repair.",
  badStack: ENGINE_MSG.badStack,
  saved: 'Saved to Gallery',
  saveFail: (noun) => `Couldn't save this ${noun}. Please try again.`,
  quota: 'Storage is full. Delete or export some items from your gallery.',
  galleryLoading: 'Loading your gallery…',
  galleryFail: "Couldn't open your gallery.",
  deleted: (noun) => `${cap(noun)} deleted`,
  persistYes: 'Your gallery is protected from automatic cleanup.',
  persistNo: 'Your browser may clear this gallery if space runs low. Export to keep copies.',
  noStorageApi: "Storage details aren't available in this browser.",
  itemMissing: 'This item is no longer in your gallery.',
  previewUpdated: 'Preview updated',
  unavailable: "This browser isn't letting LensLab Studio save anything (private window or storage turned off).",
  // filters (§4.4)
  inUseTag: 'In use',
  inUseHint: 'Already one of your filters',
  strengthHelp: 'How much of this filter shows',
  strengthHelpPolaroid: 'The white frame always shows in full',
  added: (label, n) => `${label} added. ${n} of 3 filters.`,
  addedUnderPolaroid: (label) => `${label} added under Polaroid. Polaroid always stays on top.`,
  polaroidTop: 'Polaroid moved to the top. Its frame always goes on top.',
  limit: 'You can use up to 3 filters. Remove one to add another.',
  inUse: (label) => `${label} is already one of your filters.`,
  moved: (label, dir, order) => `${label} moved ${dir}. Order: ${order}.`,
  removed: (label) => `${label} removed`,
  // live (§2.3, §4.4)
  cameraOn: (order) => `Camera on. Filters: ${order}.`,
  cameraOff: 'Camera off.',
  flipFront: 'Using front camera.',
  flipBack: 'Using back camera.',
  flipUnknown: 'Switched camera.',
  photoTaken: 'Photo taken.',
  photoReady: 'Photo ready. Save it to your gallery.',
  slow: 'Preview is simplified for speed. Your photo will be full quality.',
  liveTimeout: ENGINE_MSG.liveTimeout,
  liveFail: ENGINE_MSG.liveFail,
  liveStopped: 'Live preview stopped. Try fewer filters, then tap Resume.',
  // Lab / Compare (flows.md §7, docs/handoffs/H-wren.md)
  xrayShutter: 'Photo taken without X-ray.',
  xrayBadge: (view) => `X-ray: ${view}`,
  xrayNotRecorded: '(not recorded)',
  xrayClose: 'Turn off X-ray',
  compareRecNote: 'Videos record the result only.',
  // Wave H2 (H-wren.md copy table)
  noPerson: 'No person found. The background filters are used everywhere.',
  noFaceLive: 'No face found. Face the camera and make sure your face is well lit.',
  noFacePhoto: 'No face found in this photo.',
  polaroidPress: 'Polaroid is background only. Switch to Background to add it.',
  editingSide: (side) => `Editing ${side} filters.`,
  trailsCantRecreate: "This photo's trail was captured in Live and can't be re-created.",
  // video (§2.12, §4.5)
  locked: 'Not available while recording',
  recStarted: 'Recording started.',
  recStopped: (secs) => `Recording stopped, ${secs}.`,
  recTenLeft: '10 seconds left.',
  recFinishing: 'Finishing video…',
  recLimit: 'Recording stopped at the 1-minute limit.',
  recTooShort: 'That video was too short to keep. Try again.',
  recFail: "Couldn't record a video. Try again, or take a photo.",
  recPartial: "Recording stopped because of a problem. Here's what was saved.",
  recPreviewStopped: 'Recording stopped early because the preview stopped.',
  soundWaiting: 'Allow microphone access to record sound.',
  soundOn: 'Sound on.',
  soundOff: 'Sound off.',
  sound: {
    denied: 'Microphone is blocked, so videos will be silent. Allow it in site settings to record sound.',
    none: 'No microphone was found, so videos will be silent.',
    busy: 'The microphone is busy in another app, so videos will be silent.',
  },
  reviewNoSpace: "There isn't enough space to save this video in your gallery. Download it to keep it.",
  reviewSaveFail: "Couldn't save this video. Download it to keep a copy.",
  videoDownloaded: 'Video downloaded',
  videoDiscarded: 'Video discarded',
};

const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);

// ---------- tiny DOM helpers ----------
const $ = (id) => document.getElementById(id);
const el = {
  toolbar: document.querySelector('header.toolbar'), main: $('main'),
  navStudio: $('nav-studio'), navGallery: $('nav-gallery'), galleryCount: $('gallery-count'), openRepair: $('open-repair'),
  banner: $('banner'), bannerText: $('banner-text'), bannerAction: $('banner-action'),
  viewStudio: $('view-studio'), viewGallery: $('view-gallery'),
  start: $('start'), choose: $('choose-photo'), goLive: $('go-live'), fileInput: $('file-input'),
  engineStatus: $('engine-status'), engineProgress: $('engine-progress'), engineActions: $('engine-actions'),
  reload: $('reload-page'), engineRepair: $('engine-open-repair'),
  studio: $('studio'), stage: $('stage'), canvas: $('preview-canvas'), chip: $('updating-chip'), stageInfo: $('stage-info'),
  controls: $('controls'), stageBadges: $('stage-badges'),
  labSection: $('lab-section'), labSheet: $('lab-sheet'), studioLab: $('studio-lab'), liveLab: $('live-lab'),
  liveCompare: $('live-compare'), liveBadges: $('live-badges'),
  detailMedia: $('detail-media'), detailCanvas: $('detail-canvas'),
  // movable blocks (Studio ⇄ Live)
  editSide: $('edit-side'), editSideSwitch: $('edit-side-switch'),
  layerSlot: $('layer-slot'), layerBar: $('layer-bar'), layerTray: $('layer-tray'), layerAdd: $('layer-add'),
  pickerBlock: $('picker-block'), layerControls: $('layer-controls'), layerControlsLegend: $('layer-controls-legend'),
  styleGroup: $('style-group'), stylePicker: $('style-picker'), styleHint: $('style-hint'),
  styleMode: $('style-mode'), styleModeHelp: $('style-mode-help'),
  strength: $('strength'), strengthOut: $('strength-out'), strengthHelp: $('strength-help'),
  detailLabel: $('detail-label'), contrastLabel: $('contrast-label'),
  detailHelp: $('detail-help'), contrastHelp: $('contrast-help'), detail: $('detail'), contrast: $('contrast'),
  detailOut: $('detail-out'), contrastOut: $('contrast-out'), compare: $('compare'), resetSliders: $('reset-sliders'),
  save: $('save'), studioGoLive: $('studio-go-live'), newPhoto: $('new-photo'),
  exportAll: $('export-all'), galleryStatus: $('gallery-status'), grid: $('gallery-grid'), empty: $('gallery-empty'),
  goStudio: $('go-studio'), showMore: $('show-more'), galleryNote: $('gallery-note'),
  // live
  live: $('live'), liveStage: $('live-stage'), liveHeading: $('live-heading'), liveVideo: $('live-video'),
  liveCanvas: $('live-canvas'), liveMessage: $('live-message'), liveMessageText: $('live-message-text'),
  liveChoose: $('live-choose'), liveRetry: $('live-retry'), liveResume: $('live-resume'),
  liveExit: $('live-exit'), liveStatus: $('live-status'), liveFlip: $('live-flip'),
  recTimer: $('rec-timer'), recTime: $('rec-time'), recEnds: $('rec-ends'),
  liveSheet: $('live-sheet'), liveAdjust: $('live-adjust'), liveAdjustPanel: $('live-adjust-panel'),
  captureMode: $('capture-mode'), capturePhoto: $('capture-photo'), captureVideo: $('capture-video'),
  captureUnsupported: $('capture-unsupported'), shutter: $('shutter'), liveSound: $('live-sound'), lockedDesc: $('locked-desc'),
  // sheets
  addDialog: $('add-dialog'), addClose: $('add-close'), addGroup: $('add-group'), addPicker: $('add-picker'),
  reviewDialog: $('review-dialog'), reviewTitle: $('review-title'), reviewVideo: $('review-video'),
  reviewInfo: $('review-info'), reviewNote: $('review-note'), reviewAlert: $('review-alert'),
  reviewSave: $('review-save'), reviewDownload: $('review-download'), reviewDiscard: $('review-discard'),
  detailDialog: $('detail-dialog'), detailTitle: $('detail-title'), detailImg: $('detail-img'), detailVideo: $('detail-video'),
  detailMeta: $('detail-meta'), detailStatus: $('detail-status'), detailClose: $('detail-close'), detailDelete: $('detail-delete'),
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

// Where the movable blocks live in the Studio (restored when Live closes).
const anchors = {
  layerBar: el.layerBar.parentNode.insertBefore(document.createComment('layer-bar'), el.layerBar),
  pickerBlock: el.pickerBlock.parentNode.insertBefore(document.createComment('picker-block'), el.pickerBlock),
  layerControls: el.layerControls.parentNode.insertBefore(document.createComment('layer-controls'), el.layerControls),
  labSection: el.labSection.parentNode.insertBefore(document.createComment('lab-section'), el.labSection),
};

// ---------- state ----------
const state = {
  view: 'studio',
  engineReady: false,
  everReady: false,
  photo: null,            // from loadPhoto(): {fullCanvas, preview, width, height, originalWidth, originalHeight, resized, stampText}
  sketchPreview: null,    // ImageData of the latest preview render
  comparing: false,
  // One shared filter stack for Studio and Live, bottom (index 0, applied first) → top (G-contract §1).
  stack: [{ style: DEFAULT_STYLE, strength: 100 }],
  otherStack: [],             // Person & background: the side not being edited (H-D4)
  editSide: 'background',     // which side the tray, picker and sliders edit
  hints: { noPerson: false, noFace: false },
  selected: 0,
  shownGroup: 'sketch',   // group whose chips are shown (flows.md §2.4: the group switch only shows chips)
  addGroup: 'sketch',
  styleParams: emptyStyleParams(),   // per side (H-D4): {background:{id:{detail,contrast,mode?}}, person:{…}}
  lab: defaultLab(),                 // Lab feature blocks + X-ray view (src/scene.js)
  saving: false,
  settings: {},
  gallery: { items: [], before: null, done: false, loaded: false, urls: new Set() },
  pendingDeletes: new Map(),   // id -> timer
  detail: null,                // {meta, sketchUrl, originalUrl, videoUrl}
  live: {
    open: false, token: 0, stream: null, facing: 'user', facingKnown: false, flipping: false,
    loop: false, busy: false, firstFrame: false, edge: LIVE_EDGE, frameCanvas: makeCanvas(1, 1),
    slow: false, slowCount: 0, fastCount: 0, slowAnnounced: false, statsTimer: null,
    statusText: '', transient: '', transientUntil: 0, failMsg: '', failTimes: [], stopped: false,
    returnFocus: null, adjustOpen: false, stamp: '',
    captureMode: 'photo', videoSupported: false,
    mic: null, micPending: false, micToken: 0,
    recorder: null, recInterval: null, recWarned: false, recStopping: false, recThumb: null,
    pendingExit: false, reviewDeferred: null,
    frameIndex: 0, sessionId: '', sessionCount: 0,       // Wave H: living grain phase + worker session
    resultCanvas: null, lastInput: null, lastResult: null, hasFinalExtra: false,
  },
  review: null,                // {clip, url, posterUrl, title, ext, downloaded, saved, reason}
};
let labPanel = null;            // src/ui/lab-panel.js, created before init()
// Wave F code and tests read state.style: it is the selected filter's style.
Object.defineProperty(state, 'style', { enumerable: true, get: () => state.stack[state.selected].style });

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
    if (!state.everReady) announce('Image engine ready.');
    state.everReady = true;
    if (!wasReady && state.photo && !state.live.open) renderPreview();          // after a restart, redraw
    if (!wasReady) queueMicrotask(() => openPendingLink());                    // H3: #r= recipe link
  }
  if (s === 'failed') {
    const text = state.everReady ? COPY.engineStopped : (message || COPY.engineFailed);
    el.engineStatus.textContent = state.everReady ? COPY.engineStopped : COPY.engineFailed;
    if (state.everReady) showBanner(text, 'Open Repair', openRepair);
    else announce(COPY.engineFailed);
    if (state.live.open) stopLiveLoop(COPY.liveStopped);
  }
  if (el.repairDialog.open) refreshRepair();
}

function setStartEnabled(on) {
  for (const b of [el.choose, el.goLive, el.studioGoLive]) b.setAttribute('aria-disabled', on ? 'false' : 'true');
  el.save.disabled = !on || state.saving;
}

// ---------- announcements, toasts, banner ----------
let lastAnnounceAt = 0;
function announce(text) {
  lastAnnounceAt = Date.now();
  el.announcer.textContent = '';
  // next frame so screen readers notice a repeated message
  requestAnimationFrame(() => { el.announcer.textContent = text; });
}

function toast(text, { error = false, action, onAction, onClose, duration } = {}) {
  const t = document.createElement('div');
  t.className = 'toast glass' + (error ? ' toast--error' : '');
  const span = document.createElement('span');
  span.className = 'toast__text';
  span.textContent = text;
  t.append(span);
  let timer;
  const close = (why) => { clearTimeout(timer); t.remove(); if (onClose) onClose(why); };
  if (action) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn';
    b.textContent = action;
    b.addEventListener('click', () => { close('action'); onAction && onAction(); });
    t.append(b);
  }
  el.toasts.append(t);
  timer = setTimeout(() => close('timeout'), duration || (error ? 8000 : action ? 6000 : 4000));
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

/**
 * Load a photo into the Studio. Options:
 *   scene   — Edit Again: restore this Scene (src/scene.js; older items = {layers})
 *   frameIndex — Live shutter: the captured frame's living-grain phase (H-contract §1b)
 *   stamp   — saved Digicam stampText to reuse
 *   focus   — 'chip' (default), 'topPill', or 'save' (after the Live shutter)
 */
async function openPhoto(input, { scene, stamp, frameIndex = 0, focus = 'chip', trail = null, meshFaces = null, fxLayer = null } = {}) {
  el.engineStatus.textContent = COPY.preparing;
  // Digicam stamp date (F decision): file.lastModified for uploads, capture time for camera frames;
  // Edit Again reuses the stamp saved with the item.
  const takenAt = (typeof File !== 'undefined' && input instanceof File && input.lastModified)
    ? new Date(input.lastModified) : new Date();
  try {
    const photo = await loadPhoto(input);
    photo.stampText = (typeof stamp === 'string' && stamp) || stampText(takenAt);
    photo.frameIndex = frameIndex;
    photo.trail = trail;                                   // H-D11: kept in memory only, never stored
    photo.meshFaces = meshFaces;                           // Wave M: face points of this photo, memory only
    photo.fxLayer = fxLayer;                               // Wave N: Live effects layer, memory only
    return setPhoto(photo, { scene, focus });
  } catch (err) {
    console.error(err);
    toast(err.name === 'DecodeError' ? err.message : "That file isn't a photo we can open. Try a JPEG or PNG.", { error: true });
    return null;
  } finally {
    if (state.engineReady) el.engineStatus.textContent = COPY.engineReady;
  }
}

function setPhoto(photo, { scene, focus = 'chip' } = {}) {
  state.photo = photo;
  state.sketchPreview = null;
  if (scene) {
    restoreScene(scene);
    if (state.lab.trails.on && !photo.trail) {            // trails are never stored (H-D11)
      state.lab.trails.on = false;
      toast(COPY.trailsCantRecreate);
    }
    persistPrefs();
  }
  state.hints = { noPerson: false, noFace: false };
  if (labPanel) labPanel.render();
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
  const rendered = renderPreview();
  if (focus === 'topPill') focusPill(state.selected);
  else if (focus === 'save') el.save.focus({ preventScroll: true });
  else {
    const checked = el.stylePicker.querySelector('input[name="style"]:checked');   // focus → checked chip
    if (checked) checked.focus({ preventScroll: true });
  }
  return { rendered };                                  // wrapped so `await openPhoto()` doesn't wait for the render
}

el.newPhoto.addEventListener('click', () => {
  state.photo = null;
  state.sketchPreview = null;
  el.studio.hidden = true;
  el.start.hidden = false;
  el.choose.focus();
});

// ---------- filters: model ----------
// Catalog: src/style-catalog.js. Each style remembers its own {detail, contrast, mode}
// (flows.md §2.5); Strength belongs to the filter position. A style appears at most once (G-D4);
// Polaroid is always the top filter (G-contract §2).
function styleOf(id) { return getStyle(id) || getStyle(DEFAULT_STYLE); }
const clamp100 = (v) => Math.max(0, Math.min(100, Math.round(Number(v)) || 0));
const sel = () => state.stack[state.selected];
const labelOf = (id) => (getStyle(id) ? getStyle(id).label : UNKNOWN_STYLE_NAME);
const orderText = (stack = state.stack) => stack.map((l) => labelOf(l.style)).join(', ');
const inUseBy = (id, except = -1) => state.stack.findIndex((l, i) => i !== except && l.style === id);

/** "'26 12 05" (F-contract §3). */
function stampText(date) {
  const d = date instanceof Date && !isNaN(date.getTime()) ? date : new Date();
  const two = (n) => String(n).padStart(2, '0');
  return `'${two(d.getFullYear() % 100)} ${two(d.getMonth() + 1)} ${two(d.getDate())}`;
}

/** The style's remembered values on the side being edited (H-D4), created with defaults on first use. */
function slot(id) {
  const s = styleOf(id);
  const side = state.styleParams[state.editSide] || (state.styleParams[state.editSide] = {});
  if (!side[s.id]) side[s.id] = cleanParams(s.id, null);
  return side[s.id];
}

/** Merge (validated) values into a style's slot. */
function writeSlot(id, values) {
  const s = getStyle(id);
  if (!s || !values || typeof values !== 'object') return;
  const p = slot(s.id);
  if (values.detail != null) p.detail = clamp100(values.detail);
  if (values.contrast != null) p.contrast = clamp100(values.contrast);
  if (s.modes && s.modes.some((m) => m.value === values.mode)) p.mode = values.mode;
}

/**
 * The Scene for the current look (src/scene.js). `stamp` = Digicam date text for this image.
 * Pass {view:'final'} for anything that is saved, shared or recorded (X-ray is never stored).
 */
function currentScene(stamp, { view } = {}) {
  const scene = buildScene({ stack: bgStack(), person: state.lab.split.on ? personStack() : [],
    styleParams: state.styleParams, lab: state.lab },
    { stamp: stamp || stampText(new Date()) });
  if (view) scene.view = view;
  return scene;
}
/** The stack as the worker wants it: [{style, params, strength}] bottom → top. */
function layersFor(stamp) { return currentScene(stamp).layers; }
const photoStamp = () => (state.photo && state.photo.stampText) || '';
const photoFrame = () => (state.photo && state.photo.frameIndex) || 0;

/** Keep the stack valid: known styles, no duplicates, ≤ 3, Polaroid on top, ≥ 1 (src/scene.js). */
function normalizeStack(stack, side = state.editSide) {
  if (side === 'person') return normalizeLayers(stack, { side: 'person' }).map((l) => ({ style: l.style, strength: l.strength }));
  return migrateScene({ layers: stack }).layers.map((l) => ({ style: l.style, strength: l.strength }));
}

// ---------- Person & background (H-contract §2c, H-D4) ----------
// The tray always edits state.stack; the other side waits in state.otherStack.
const bgStack = () => (state.editSide === 'person' ? state.otherStack : state.stack);
const personStack = () => (state.editSide === 'person' ? state.stack : state.otherStack);

function setEditSide(side, { quiet = false } = {}) {
  if (side !== 'person' && side !== 'background') return;
  if (side !== state.editSide) {
    const active = state.stack;
    state.stack = state.otherStack.length ? state.otherStack : [{ style: DEFAULT_STYLE, strength: 100 }];
    state.otherStack = active;
    state.editSide = side;
    state.selected = state.stack.length - 1;
    state.shownGroup = styleOf(sel().style).group;
  }
  const r = document.getElementById('edit-side-' + side);
  if (r) r.checked = true;
  el.layerBar.dataset.side = state.lab.split.on ? side : '';
  el.layerTray.setAttribute('aria-label', state.lab.split.on ? (side === 'person' ? 'Person filters' : 'Background filters') : 'Filters');
  renderFilters();
  if (!quiet) announce(COPY.editingSide(side));
}

/** Person & background switched on/off: person filters start as a copy (Wren §7.8). */
function onSplitChanged() {
  const on = !!state.lab.split.on;
  el.editSide.hidden = !on;
  if (on && !personStack().length) {
    const copy = bgStack().filter((l) => l.style !== 'polaroid').map((l) => ({ ...l }));
    const person = copy.length ? copy : [{ style: DEFAULT_STYLE, strength: 100 }];
    for (const l of person) {
      if (!state.styleParams.person[l.style] && state.styleParams.background[l.style]) {
        state.styleParams.person[l.style] = { ...state.styleParams.background[l.style] };
      }
    }
    if (state.editSide === 'person') state.stack = person; else state.otherStack = person;
  }
  setEditSide(on ? state.editSide : 'background', { quiet: true });
}

/**
 * Edit Again / settings / recipes: Scene (or older {layers}) → stack, slots and Lab blocks; top filter
 * selected. X-ray is always off afterwards (flows §7.6).
 */
function restoreScene(sceneInput) {
  const look = readScene(sceneInput, state.styleParams);
  state.editSide = 'background';
  state.stack = look.stack;
  state.otherStack = look.person || [];
  state.styleParams = look.styleParams;
  state.lab = { ...defaultLab(), ...look.lab, split: { ...defaultLab().split, ...look.lab.split }, view: 'final' };
  state.selected = state.stack.length - 1;
  state.shownGroup = styleOf(sel().style).group;
  onSplitChanged();
  if (labPanel) labPanel.render();
}
const restoreStack = (layers) => restoreScene({ layers });

/**
 * Noun (flows §7.13): all Sketch → "sketch"; Sketch/Draft with any Draft → "drawing"; else "photo";
 * videos → "video".
 */
function nounFor(layers, mediaType = 'image') {
  if (mediaType === 'video') return 'video';
  if (layers.some((l) => !getStyle(l.style))) return 'item';
  const groups = layers.map((l) => getStyle(l.style).group);
  if (groups.every((g) => g === 'sketch')) return 'sketch';
  if (groups.every((g) => g === 'sketch' || g === 'draft')) return 'drawing';
  return 'photo';
}
/** "VHS + Glow photo"; unknown styles → "Saved image". */
function nameFor(layers, mediaType = 'image') {
  if (!layers.length || layers.some((l) => !getStyle(l.style))) return UNKNOWN_STYLE_NAME;
  return `${layers.map((l) => labelOf(l.style)).join(' + ')} ${nounFor(layers, mediaType)}`;
}
/** Default title, always dated (G-D2): "VHS + Glow photo, 5 Dec 2026". */
function defaultTitleFor(layers, mediaType, ms) { return `${nameFor(layers, mediaType)}, ${fmtDate(ms)}`; }

// ---------- filters: UI (tray, chips, selected-filter controls) ----------
function renderFilters() {
  renderTray();
  renderChips(el.stylePicker, state.shownGroup);
  syncGroupRadios();
  applyControls();
  syncStageState();
}

/** Stage classes, labels and badges that follow the look (both Studio and Live). */
function syncStageState() {
  if (typeof syncQuickbar === 'function') syncQuickbar();   // Wave M quick effects
  const noun = nounFor(bgStack());
  el.stage.classList.toggle('stage--photo', noun === 'photo');      // sketches and Draft drawings keep paper
  const xray = state.lab.view !== 'final';
  el.stage.classList.toggle('is-xray', xray);
  el.liveStage.classList.toggle('is-xray', xray);
  el.canvas.setAttribute('aria-label', `${nameFor(bgStack())} preview${xray ? `, X-ray ${XRAY_LABELS[state.lab.view]}` : ''}`);
  renderBadges();
  if (labPanel) labPanel.render();                          // grain notes depend on the filters
}

/**
 * Stage badges (flows §7.16, visual-spec H.4/H.17): ≤ 2, DOM order = priority (X-ray > … > recording
 * note). The container is not aria-hidden; plain badges are; the X-ray badge has a real ✕ button.
 */
function renderBadges() {
  const xray = state.lab.view !== 'final';
  const recording = !!state.live.recorder;
  for (const [box, inLive] of [[el.stageBadges, false], [el.liveBadges, true]]) {
    const badges = [];
    if (xray) {
      const b = document.createElement('div');
      b.className = 'stage-badge stage-badge--xray';
      const t = document.createElement('span');
      t.append('X-ray: ');
      const v = document.createElement('span');
      v.className = 'stage-badge__view';
      v.textContent = XRAY_LABELS[state.lab.view];
      t.append(v);
      if (inLive && recording) {
        const m = document.createElement('span');
        m.className = 'stage-badge__muted';
        m.textContent = ` ${COPY.xrayNotRecorded}`;
        t.append(m);
      }
      const x = document.createElement('button');
      x.type = 'button';
      x.className = 'stage-badge__close';
      x.setAttribute('aria-label', COPY.xrayClose);
      const ic = document.createElement('span');
      ic.className = 'icon-close';
      ic.setAttribute('aria-hidden', 'true');
      x.append(ic);
      x.addEventListener('click', () => labPanel.setXray('final'));
      b.append(t, x);
      badges.push(b);
    }
    for (const text of hintTexts(inLive)) {
      const n = document.createElement('div');
      n.className = 'stage-badge';
      n.setAttribute('aria-hidden', 'true');
      n.textContent = text;
      badges.push(n);
    }
    if (inLive && recording && liveWipe && liveWipe.open) {
      const n = document.createElement('div');
      n.className = 'stage-badge';
      n.setAttribute('aria-hidden', 'true');
      n.textContent = COPY.compareRecNote;
      badges.push(n);
    }
    box.replaceChildren(...badges.slice(0, 2));
  }
}

function syncGroupRadios() {
  const r = document.getElementById('style-group-' + state.shownGroup);
  if (r) r.checked = true;
}

/**
 * Tray (flows.md §2.10, Sable §12b). Live: horizontal, filter 1 on the left ("up" = right).
 * Studio: vertical, top filter first ("up" = up); the badge number is set with counter-set.
 */
function renderTray() {
  const inLive = state.live.open;
  const n = state.stack.length;
  const idx = state.stack.map((_, i) => i);
  const order = inLive ? idx : idx.reverse();
  el.layerTray.replaceChildren(...order.map((i) => pillFor(i, n, inLive)));
  const full = n >= MAX_LAYERS;
  el.layerAdd.setAttribute('aria-disabled', full ? 'true' : 'false');
  if (full) el.layerAdd.setAttribute('aria-describedby', 'layer-add-desc');
  else el.layerAdd.removeAttribute('aria-describedby');
}

function pillFor(i, n, inLive) {
  const l = state.stack[i];
  const label = labelOf(l.style);
  const selected = i === state.selected;
  const li = document.createElement('li');
  li.className = 'layer-pill' + (selected ? ' is-selected' : '');
  li.dataset.index = String(i);
  li.style.setProperty('counter-set', `layer ${i + 1}`);          // badge = position in the stack (CSSOM, CSP-safe)
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'layer-pill__select';
  b.dataset.act = 'select';
  b.setAttribute('aria-pressed', selected ? 'true' : 'false');
  if (selected) b.setAttribute('aria-current', 'true');
  // Accessible name comes from the content so it contains the visible text (WCAG 2.5.3):
  // "VHS, filter 1 of 2, strength 70 %" (flows.md pill.select; screen readers say "70 percent").
  // Accessible name from ONE hidden span: "Glow, filter 2 of 2, strength 70 %". The visible name and
  // strength are aria-hidden. Several grid items (blockified) made Chrome join them with a space:
  // "Glow , filter …" (BUG G-03). Name-from-content keeps the visible words in the name (WCAG 2.5.3).
  const name = document.createElement('span');
  name.className = 'layer-pill__name';
  name.setAttribute('aria-hidden', 'true');
  name.textContent = label;
  const str = document.createElement('span');
  str.className = 'layer-pill__strength';
  str.setAttribute('aria-hidden', 'true');
  str.textContent = `${l.strength} %`;
  const said = document.createElement('span');
  said.className = 'visually-hidden layer-pill__said';
  said.textContent = `${label}, ${sideWord()}filter ${i + 1} of ${n}, strength ${l.strength} %`;
  b.append(name, str, said);
  const actions = document.createElement('div');
  actions.className = 'layer-pill__actions';
  actions.hidden = !selected;                                     // actions only on the selected pill (G-D5)
  const isPolaroid = l.style === 'polaroid';
  const canDown = i > 0 && !isPolaroid;
  const canUp = i < n - 1 && !isPolaroid && state.stack[i + 1].style !== 'polaroid';
  const mk = (act, aria, icon) => {
    const a = document.createElement('button');
    a.type = 'button';
    a.dataset.act = act;
    a.setAttribute('aria-label', aria);
    const ic = document.createElement('span');
    ic.className = icon;
    ic.setAttribute('aria-hidden', 'true');
    a.append(ic);
    return a;
  };
  if (canDown) actions.append(mk('down', `Move ${label} down`, `icon-chevron icon-chevron--${inLive ? 'left' : 'down'}`));
  if (canUp) actions.append(mk('up', `Move ${label} up`, `icon-chevron icon-chevron--${inLive ? 'right' : 'up'}`));
  if (n >= 2) actions.append(mk('remove', `Remove ${label}`, 'icon-close'));
  li.append(b, actions);
  return li;
}

function focusPill(i, act = 'select') {
  const li = el.layerTray.querySelector(`li[data-index="${i}"]`);
  if (!li) return;
  const target = li.querySelector(`[data-act="${act}"]`) || li.querySelector('[data-act="select"]');
  target.focus({ preventScroll: true });
}

el.layerTray.addEventListener('click', (e) => {
  const b = e.target.closest('button[data-act]');
  if (!b) return;
  const i = Number(b.closest('li').dataset.index);
  const act = b.dataset.act;
  if (act === 'select') selectLayer(i);
  else if (act === 'up' || act === 'down') moveLayer(i, act);
  else if (act === 'remove') removeLayer(i);
});

function selectLayer(i) {
  if (i === state.selected) return;
  state.selected = i;
  state.shownGroup = styleOf(sel().style).group;
  renderFilters();
  focusPill(i);
  persistPrefs();
}

function moveLayer(i, dir) {
  const j = dir === 'up' ? i + 1 : i - 1;
  const n = state.stack.length;
  if (j < 0 || j >= n) return;
  if (state.stack[i].style === 'polaroid' || state.stack[j].style === 'polaroid') return;
  [state.stack[i], state.stack[j]] = [state.stack[j], state.stack[i]];
  state.selected = j;
  renderFilters();
  // Keep focus on the same action; if it is gone, the other move button, else the pill (flows.md §2.10).
  const li = el.layerTray.querySelector(`li[data-index="${j}"]`);
  const other = dir === 'up' ? 'down' : 'up';
  (li.querySelector(`[data-act="${dir}"]`) || li.querySelector(`[data-act="${other}"]`) || li.querySelector('[data-act="select"]')).focus();
  announce(COPY.moved(labelOf(state.stack[j].style), dir, orderText()));
  filtersChanged();
}

function removeLayer(i) {
  if (state.stack.length < 2) return;
  const [removed] = state.stack.splice(i, 1);
  state.selected = Math.min(i, state.stack.length - 1);         // the next one, else the previous one
  state.shownGroup = styleOf(sel().style).group;
  renderFilters();
  focusPill(state.selected);
  filtersChanged();
  const label = labelOf(removed.style);
  toast(COPY.removed(label), {
    action: 'Undo', duration: 6000,
    onAction: () => {
      if (state.stack.length >= MAX_LAYERS || inUseBy(removed.style) >= 0) return;
      const at = Math.min(i, state.stack.length);
      state.stack.splice(at, 0, removed);
      state.stack = normalizeStack(state.stack);
      state.selected = state.stack.findIndex((l) => l.style === removed.style);
      state.shownGroup = styleOf(removed.style).group;
      renderFilters();
      focusPill(state.selected);
      filtersChanged();
      announce(`${label} is back.`);
    },
  });
}

/** Add a filter on top (or just under Polaroid). Returns true when added. */
function addLayer(id) {
  const s = getStyle(id);
  if (!s) return false;
  if (id === 'polaroid' && state.editSide === 'person') { liveNote(COPY.polaroidPress); announce(COPY.polaroidPress); return false; }
  if (state.stack.length >= MAX_LAYERS) { liveNote(COPY.limit); announce(COPY.limit); return false; }
  if (inUseBy(id) >= 0) { announce(COPY.inUse(s.label)); return false; }
  const layer = { style: id, strength: 100 };
  const top = state.stack[state.stack.length - 1];
  let msg = COPY.added(s.label, state.stack.length + 1);
  if (top.style === 'polaroid' && id !== 'polaroid') {
    state.stack.splice(state.stack.length - 1, 0, layer);
    msg = COPY.addedUnderPolaroid(s.label);
    liveNote(msg);
  } else {
    state.stack.push(layer);
  }
  state.selected = state.stack.indexOf(layer);
  state.shownGroup = s.group;
  renderFilters();
  filtersChanged();
  announce(msg);
  return true;
}

/** Chip in the main picker: change the selected filter's style (swap). */
function setLayerStyle(id) {
  const s = getStyle(id);
  if (!s || id === sel().style) return;
  if (id === 'polaroid' && state.editSide === 'person') {
    liveNote(COPY.polaroidPress);
    announce(COPY.polaroidPress);
    renderChips(el.stylePicker, state.shownGroup);
    return;
  }
  if (inUseBy(id, state.selected) >= 0) {
    announce(COPY.inUse(s.label));
    renderChips(el.stylePicker, state.shownGroup);              // put the check back on the current style
    const r = document.getElementById('style-' + id);
    if (r) r.focus({ preventScroll: true });
    return;
  }
  sel().style = id;
  if (id === 'polaroid' && state.selected !== state.stack.length - 1) {
    const [p] = state.stack.splice(state.selected, 1);
    state.stack.push(p);
    state.selected = state.stack.length - 1;
    liveNote(COPY.polaroidTop);
    announce(COPY.polaroidTop);
  }
  renderTray();
  renderChips(el.stylePicker, state.shownGroup);
  applyControls();
  syncStageState();                                  // H1-01: stage class, canvas name, Lab notes
  filtersChanged();
}

/**
 * Chip grid (Wave F markup + Wave G in-use state). Main picker: radios name="style", ids style-<id>.
 * Add sheet: name="add-style", ids add-style-<id>, nothing checked.
 */
function renderChips(container, groupId, { prefix = '', name = 'style' } = {}) {
  const legend = container.querySelector('legend');
  const isMain = container === el.stylePicker;
  const current = sel().style;
  const group = GROUPS.find((g) => g.id === groupId) || GROUPS[0];
  legend.textContent = isMain ? `Style for ${labelOf(current)}` : `${group.label} styles`;
  // Same group already shown: update checked / in-use in place. Rebuilding would replay the chips'
  // fade-in animation and drop the focused element (found by axe: mid-fade text failed contrast).
  if (container.dataset.group === group.id && container.querySelector('.chip')) {
    for (const input of container.querySelectorAll('.chip input')) {
      const s = getStyle(input.value);
      const inUse = isMain ? inUseBy(s.id, state.selected) >= 0 : inUseBy(s.id) >= 0;
      const chip = input.closest('.chip');
      chip.classList.toggle('is-in-use', inUse);
      input.checked = isMain && s.id === current;
      if (inUse) input.setAttribute('aria-disabled', 'true'); else input.removeAttribute('aria-disabled');
      const label = chip.querySelector('label');
      let tag = label.querySelector('.chip__tag');
      if (inUse && !tag) {
        tag = document.createElement('span');
        tag.className = 'chip__tag';
        tag.setAttribute('aria-hidden', 'true');
        tag.textContent = COPY.inUseTag;
        label.append(tag);
      } else if (!inUse && tag) tag.remove();
      chip.querySelector('.chip__hint').textContent = inUse ? COPY.inUseHint : s.hint;
    }
    if (isMain) el.styleHint.textContent = styleOf(current).hint;
    return;
  }
  const chips = stylesInGroup(group.id).map((s) => {
    const inUse = isMain ? inUseBy(s.id, state.selected) >= 0 : inUseBy(s.id) >= 0;
    const div = document.createElement('div');
    div.className = 'chip' + (inUse ? ' is-in-use' : '');
    const input = document.createElement('input');
    input.type = 'radio';
    input.name = name;
    input.id = `${prefix}style-${s.id}`;
    input.value = s.id;
    input.checked = isMain && s.id === current;
    input.setAttribute('aria-describedby', `${prefix}hint-${s.id}`);
    if (inUse) input.setAttribute('aria-disabled', 'true');
    const label = document.createElement('label');      // must directly follow the input (CSS: input + label)
    label.htmlFor = input.id;
    const sw = document.createElement('span');
    sw.className = `chip__swatch chip__swatch--${s.id}`;
    sw.setAttribute('aria-hidden', 'true');
    const nm = document.createElement('span');
    nm.className = 'chip__name';
    nm.textContent = s.label;
    label.append(sw, nm);
    if (inUse) {
      const tag = document.createElement('span');
      tag.className = 'chip__tag';
      tag.setAttribute('aria-hidden', 'true');
      tag.textContent = COPY.inUseTag;
      label.append(tag);
    }
    const hint = document.createElement('span');
    hint.className = 'chip__hint visually-hidden';
    hint.id = `${prefix}hint-${s.id}`;
    hint.textContent = inUse ? COPY.inUseHint : s.hint;
    div.append(input, label, hint);
    return div;
  });
  container.replaceChildren(legend, ...chips);
  container.dataset.group = group.id;
  if (isMain) {
    el.styleHint.textContent = styleOf(current).hint;
    if (state.live.open) {
      const c = container.querySelector('input:checked');
      if (c) c.closest('.chip').scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
    }
  }
}

el.styleGroup.addEventListener('change', (e) => {
  if (e.target.name !== 'style-group') return;
  state.shownGroup = e.target.value;
  renderChips(el.stylePicker, state.shownGroup);       // shows chips only; no filter changes (flows.md §2.4)
});
el.stylePicker.addEventListener('change', (e) => {
  if (e.target.name === 'style') setLayerStyle(e.target.value);
});
el.stylePicker.addEventListener('click', (e) => {
  // Pressing an in-use chip (already checked radios fire no change) still explains itself.
  const input = e.target.closest('.chip') && e.target.closest('.chip').querySelector('input');
  if (input && input.getAttribute('aria-disabled') === 'true' && e.detail > 0) announce(COPY.inUse(labelOf(input.value)));
});

/** Selected-filter controls (flows.md §2.11). */
function applyControls() {
  const l = sel();
  const s = styleOf(l.style);
  const p = slot(s.id);
  el.layerControlsLegend.textContent = `${s.label} settings`;
  el.strength.value = String(l.strength);
  el.strengthHelp.textContent = s.id === 'polaroid' ? COPY.strengthHelpPolaroid : COPY.strengthHelp;
  const [l1, l2] = s.sliders;
  // Wave M: "No filter" has nothing to adjust: hide Strength, the two sliders and Reset.
  for (const n of [el.strength, el.detail, el.contrast]) n.closest('.field').hidden = !!s.noSliders;
  el.resetSliders.hidden = !!s.noSliders;
  el.layerControls.classList.toggle('is-empty', !!s.noSliders);
  el.detailLabel.textContent = l1;
  el.contrastLabel.textContent = l2;
  el.detailHelp.textContent = (s.help && s.help[0]) || '';
  el.contrastHelp.textContent = (s.help && s.help[1]) || '';
  el.detail.value = String(p.detail);
  el.contrast.value = String(p.contrast);
  el.resetSliders.setAttribute('aria-label', `Reset ${s.label} settings`);
  renderModes(s);
  syncSliders();
}

/** Fill #style-mode from the catalog; hidden (with inert placeholders, BUG F-02) for styles without modes. */
function renderModes(s) {
  const legend = el.styleMode.querySelector('legend');
  if (!s.modes) {
    const ph = ['', ''].map(() => {
      const div = document.createElement('div');
      div.className = 'segmented__option';
      const input = document.createElement('input');
      input.type = 'radio';
      input.name = 'style-mode-placeholder';
      input.disabled = true;
      input.tabIndex = -1;
      const label = document.createElement('label');
      label.textContent = ' ';
      div.append(input, label);
      return div;
    });
    el.styleMode.hidden = true;
    el.styleModeHelp.hidden = true;
    el.styleModeHelp.textContent = '';
    el.styleMode.replaceChildren(legend, ...ph);
    return;
  }
  legend.textContent = s.modeLegend || `${s.label} options`;
  const current = slot(s.id).mode;
  const opts = s.modes.map((m) => {
    const div = document.createElement('div');
    div.className = 'segmented__option';
    const input = document.createElement('input');
    input.type = 'radio';
    input.name = 'style-mode';
    input.id = `${s.id}-${m.value}`;          // ink-lines, ink-fill, digicam-stamp, digicam-clean
    input.value = m.value;
    input.checked = m.value === current;
    const label = document.createElement('label');
    label.htmlFor = input.id;
    label.textContent = m.label;
    div.append(input, label);
    return div;
  });
  el.styleMode.replaceChildren(legend, ...opts);
  el.styleMode.hidden = false;
  syncModeHelp(s);
}
function syncModeHelp(s = styleOf(sel().style)) {
  const m = s.modes && s.modes.find((x) => x.value === slot(s.id).mode);
  el.styleModeHelp.textContent = m ? m.help || '' : '';
  el.styleModeHelp.hidden = !m;
}

function syncSlider(input, out, text) {
  const v = Number(input.value);
  out.textContent = String(v);
  input.setAttribute('aria-valuetext', text(v));
  input.style.setProperty('--pct', `${v}%`);
}
function syncSliders() {
  const s = styleOf(sel().style);
  const [l1, l2] = s.sliders;
  syncSlider(el.detail, el.detailOut, (v) => `${l1} ${v} of 100`);
  syncSlider(el.contrast, el.contrastOut, (v) => `${l2} ${v} of 100`);
  syncSlider(el.strength, el.strengthOut, (v) => `${s.label} strength ${v} percent`);
  el.strengthOut.textContent = `${el.strength.value} %`;
}

el.styleMode.addEventListener('change', (e) => {
  if (e.target.name !== 'style-mode') return;
  writeSlot(sel().style, { mode: e.target.value });
  syncModeHelp();
  filtersChanged();
});

let sliderTimer = null;
function readSliders() {
  const p = slot(sel().style);
  p.detail = clamp100(el.detail.value);
  p.contrast = clamp100(el.contrast.value);
  const before = sel().strength;
  sel().strength = clamp100(el.strength.value);
  if (before !== sel().strength) updatePillStrength();
}
function updatePillStrength() {
  const i = state.selected;
  const l = sel();
  const li = el.layerTray.querySelector(`li[data-index="${i}"]`);
  if (!li) return;
  li.querySelector('.layer-pill__strength').textContent = `${l.strength} %`;
  li.querySelector('.layer-pill__said').textContent =
    `${labelOf(l.style)}, ${sideWord()}filter ${i + 1} of ${state.stack.length}, strength ${l.strength} %`;
}
function onSliderInput() {
  syncSliders();
  readSliders();
  if (state.live.open) { persistPrefs(); return; }          // Live: the next camera frame uses the values
  clearTimeout(sliderTimer);
  sliderTimer = setTimeout(flushSlider, DEBOUNCE_MS);
}
function flushSlider() {
  clearTimeout(sliderTimer);
  sliderTimer = null;
  readSliders();
  filtersChanged();
}
for (const s of [el.detail, el.contrast, el.strength]) {
  s.addEventListener('input', onSliderInput);
  s.addEventListener('change', flushSlider);                // release: render now
}
el.controls.addEventListener('submit', (e) => e.preventDefault());
// Reset: Strength 100 %, sliders 50 / 50, mode unchanged (flows.md §2.11).
el.resetSliders.addEventListener('click', () => {
  writeSlot(sel().style, { detail: 50, contrast: 50 });
  sel().strength = 100;
  applyControls();
  updatePillStrength();
  filtersChanged();
});

/** Something about the filters changed: re-render the Studio preview (Live picks it up next frame). */
function filtersChanged() {
  persistPrefs();
  if (!state.live.open) renderPreview();
}

let prefsTimer = null;
function persistPrefs() {
  clearTimeout(prefsTimer);
  prefsTimer = setTimeout(() => {
    db.setSetting('stack', bgStack().map((l) => ({ style: l.style, strength: l.strength }))).catch(() => {});
    db.setSetting('style', sel().style).catch(() => {});                 // Wave F key, kept for older code
    db.setSetting('styleParams', JSON.parse(JSON.stringify(state.styleParams))).catch(() => {});   // per side (H-D4)
    db.setSetting('scene', withoutView(currentScene(''))).catch(() => {});                          // Wave H: the look
  }, 600);
}

/** Restore settings; falls back to Wave F `style` and pre-F `lastStyle` / `lastParams`. */
function restorePrefs(settings) {
  const sp = settings.styleParams;
  if (sp && typeof sp === 'object') {
    state.styleParams = migrateStyleParams(sp);                // flat Wave F/G shape → background side
  } else if (settings.lastParams && getStyle(settings.lastStyle)) {
    writeSlot(settings.lastStyle, settings.lastParams);
  }
  if (settings.scene && typeof settings.scene === 'object') {
    const look = readScene(settings.scene, state.styleParams);
    state.lab = { ...defaultLab(), ...look.lab, split: { ...defaultLab().split, ...look.lab.split }, view: 'final' };
    state.otherStack = look.person || [];
  }
  if (Array.isArray(settings.stack) && settings.stack.length) {
    state.stack = normalizeStack(settings.stack);
    const i = state.stack.findIndex((l) => l.style === settings.style);
    state.selected = i >= 0 ? i : state.stack.length - 1;
  } else {
    const style = settings.style || settings.lastStyle;
    if (getStyle(style)) state.stack = [{ style, strength: 100 }];
    state.selected = 0;
  }
  state.shownGroup = styleOf(sel().style).group;
  onSplitChanged();
}

// ---------- Add a filter sheet (S2a) ----------
let addTrigger = null;
el.layerAdd.addEventListener('click', () => {
  if (state.stack.length >= MAX_LAYERS) { liveNote(COPY.limit); announce(COPY.limit); return; }
  addTrigger = el.layerAdd;
  state.addGroup = state.shownGroup;
  const r = document.getElementById('add-group-' + state.addGroup);
  if (r) r.checked = true;
  renderChips(el.addPicker, state.addGroup, { prefix: 'add-', name: 'add-style' });
  el.addDialog.showModal();
  const first = el.addPicker.querySelector('input:not([aria-disabled="true"])') || el.addPicker.querySelector('input');
  if (first) first.focus();
});
el.addClose.addEventListener('click', () => el.addDialog.close());
el.addDialog.addEventListener('close', () => {
  if (addTrigger && addTrigger.isConnected) addTrigger.focus();
  addTrigger = null;
});
el.addGroup.addEventListener('change', (e) => {
  if (e.target.name !== 'add-group') return;
  state.addGroup = e.target.value;
  renderChips(el.addPicker, state.addGroup, { prefix: 'add-', name: 'add-style' });
});
// In the sheet, arrow keys only move between chips; a click/tap or Enter/Space adds the focused style.
function addFromSheet(input) {
  if (!input) return;
  if (input.getAttribute('aria-disabled') === 'true') { announce(COPY.inUse(labelOf(input.value))); return; }
  if (addLayer(input.value)) {
    addTrigger = null;
    el.addDialog.close();
    focusPill(state.selected);
  }
}
el.addPicker.addEventListener('click', (e) => {
  if (e.detail === 0) return;                              // keyboard-generated click from arrow keys
  const chip = e.target.closest('.chip');
  if (chip) { e.preventDefault(); addFromSheet(chip.querySelector('input')); }
});
el.addPicker.addEventListener('keydown', (e) => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.name === 'add-style') { e.preventDefault(); addFromSheet(e.target); }
});

// ---------- preview rendering (Studio) ----------
/**
 * Render a Scene; resolves {imageData, extras}. With every Lab feature off and view 'final' the
 * Scene is just its stack, so the Wave F/G paths are used (identical output, contract §0: defaults
 * never change output). Anything else goes through engine.renderScene (H-contract §0).
 * opts: engine options plus {sessionId, frameIndex} for renderScene.
 */
async function runRender(scene, imageData, opts = {}) {
  const layers = scene.layers;
  if ((isPlainScene(scene) && !scene.analyze) || typeof engine.renderScene !== 'function') {
    const imageOut = !opts.live && layers.length === 1 && layers[0].strength === 100
      ? await engine.render(layers[0].style, layers[0].params, imageData, opts)
      : await engine.renderStack(layers, imageData, opts);
    return { imageData: imageOut, extras: null };
  }
  const bg = gsBackgroundFrame(scene.greenscreen, imageData.width, imageData.height);   // Wave K
  const out = await engine.renderScene(scene, imageData, bg ? { ...opts, background: bg } : opts);
  return { imageData: out.imageData, extras: out.extras || null };
}

let renderGen = 0;
let chipTimer = null;
let lastUpdateAnnounce = 0;
async function renderPreview() {
  if (!state.photo || !state.engineReady || state.live.open) return;
  const gen = ++renderGen;
  clearTimeout(chipTimer);
  chipTimer = setTimeout(() => { if (gen === renderGen) el.chip.hidden = false; }, CHIP_DELAY_MS);
  try {
    const scene = currentScene(photoStamp());
    const pal = paletteWant();
    if (pal) scene.analyze = { palette: pal };                // H3: colours come back in extras.palette
    const { imageData: rendered, extras } = await runRender(scene, state.photo.preview, { frameIndex: photoFrame() });
    if (gen !== renderGen) return;
    if (extras && extras.palette) gotPalette(extras.palette);
    const out = withMesh(withTrail(rendered));
    applyHints(extras, false);
    state.sketchPreview = out;
    drawPreview(out);
    const now = Date.now();
    // "Preview updated" at most once per 2 s, never within 1 s of another announcement (flows.md §5).
    if (now - lastUpdateAnnounce > 2000 && now - lastAnnounceAt > 1000) {
      lastUpdateAnnounce = now;
      announce(COPY.previewUpdated);
    }
  } catch (err) {
    if (err.name === 'StaleRenderError' || err.name === 'EngineResetError') return;
    console.error(err);
    if (gen === renderGen) toast(renderErrorText(err), { error: true });
  } finally {
    if (gen === renderGen) { clearTimeout(chipTimer); el.chip.hidden = true; }
  }
}

function renderErrorText(err) {
  if (err.name === 'EngineTimeoutError') return COPY.engineTimeout;
  if (err.name === 'EngineCrashError') return ENGINE_MSG.crashed;
  if (err.message === ENGINE_MSG.badStack) return COPY.badStack;
  return COPY.renderFail;
}

/** Studio display: the result, or the Compare split of photo | result (src/ui/wipe.js). */
function drawPreview(imageData) {
  studioWipe.compose(imageData || state.sketchPreview, state.photo && state.photo.preview);
}

// ---------- Compare (split-wipe, H-D2: replaces Hold to Compare) ----------
const studioWipe = createWipe({
  stage: el.stage, canvas: el.canvas,
  redraw: () => { if (state.sketchPreview) drawPreview(); },
  onClose: () => setCompare(el.compare, studioWipe, false),
});
/** Toggle a Compare button + its wipe; closing returns focus to the button (flows §7.5). */
function setCompare(button, wipe, on) {
  button.setAttribute('aria-pressed', on ? 'true' : 'false');
  if (on) wipe.show();
  else { wipe.hide(); button.focus({ preventScroll: true }); }
  renderBadges();
}
el.compare.addEventListener('click', () => {
  if (!state.photo) return;
  setCompare(el.compare, studioWipe, !studioWipe.open);
});

// ---------- save (photo) ----------
el.save.addEventListener('click', saveCurrent);
async function saveCurrent() {
  if (state.saving || !state.photo || !state.engineReady) return;
  state.saving = true;
  el.save.disabled = true;
  el.save.textContent = 'Saving…';
  // The look captured when Save was pressed; saved output is always 'final' (X-ray never saved).
  const scene = currentScene(photoStamp(), { view: 'final' });
  const layers = scene.layers;
  const noun = nounFor(layers);
  try {
    const p = state.photo;
    // Full-size render (≤ 2048 px), not superseded by slider previews.
    const full = canvasImageData(p.fullCanvas);
    const { imageData: rendered } = await runRender(scene, full,
      { supersede: false, transfer: true, timeoutMs: SAVE_TIMEOUT_MS, frameIndex: photoFrame() });
    const out = withMesh(withTrail(rendered), { save: true });   // H-D11 trail; Wave M face mesh effect
    const sketchCanvas = imageDataToCanvas(out);
    // Create every Blob BEFORE the IndexedDB transaction (skill indexeddb-transactions-blobs).
    const [original, sketch, thumb] = await Promise.all([
      toBlob(p.fullCanvas, 'image/jpeg', 0.9),
      toBlob(sketchCanvas, 'image/png'),
      toBlob(thumbCanvas(sketchCanvas), 'image/jpeg', 0.8),
    ]);
    const top = layers[layers.length - 1];
    await db.saveSketch({
      original, sketch, thumb, style: top.style, params: top.params, layers, scene: withoutView(scene),
      palette: savedPaletteHexes(),
      title: defaultTitleFor(layers, 'image', Date.now()),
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
      toast(COPY.quota, { error: true, action: 'Open Repair', onAction: openRepair });
    } else if (err.name === 'EngineTimeoutError' || err.name === 'EngineCrashError') {
      toast(renderErrorText(err), { error: true });
    } else if (err.name === 'UnavailableError') {
      toast(COPY.unavailable, { error: true });
    } else {
      toast(COPY.saveFail(noun), { error: true });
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

// ---------- Live camera (S2: flows.md §1.2, §2.3; G-contract §3, §5) ----------
const L = state.live;

el.goLive.addEventListener('click', (e) => { if (guardReady(e)) openLive(el.goLive); });
el.studioGoLive.addEventListener('click', (e) => { if (guardReady(e)) openLive(el.studioGoLive); });

function setInertOutside(on) {
  for (const n of [el.toolbar, el.main]) n.inert = on;
}

function openLive(trigger) {
  if (L.open || !state.engineReady) return;
  L.open = true;
  L.returnFocus = trigger;
  L.stamp = stampText(new Date());                     // Digicam date in Live = today (capture time)
  L.failTimes = []; L.failMsg = ''; L.transient = ''; L.stopped = false;
  L.slow = false; L.slowCount = 0; L.fastCount = 0; L.slowAnnounced = false; L.edge = LIVE_EDGE;
  L.quality = null; L.fastQuality = null; L.sceneSig = ''; L.fastFrames = 0; L.cam = null; L.workMs = 0; L.fastMs = 0;
  watchStage();
  L.pendingExit = false;
  newLiveSession();
  if (!L.resultCanvas) L.resultCanvas = makeCanvas(1, 1);  // recorded canvas: never shows Compare or X-ray
  L.lastInput = null;
  L.lastResult = null;
  // One shared set of filters: move the tray, picker, controls and Lab into Live (DOM order = tab order).
  el.live.insertBefore(el.layerBar, el.liveSheet);
  el.live.insertBefore(el.editSide, el.layerBar);
  el.liveSheet.prepend(el.pickerBlock);
  el.liveAdjustPanel.append(el.layerControls);
  el.liveSheet.append(el.labSection);                   // wide Live: Lab section in the right column (H-D8)
  el.styleHint.hidden = true;                           // hint line hidden in Live (radio descriptions remain)
  // Capture: Photo every time; Sound off every time (flows.md §2.12).
  L.videoSupported = recordingSupported(L.resultCanvas);
  el.captureMode.hidden = !L.videoSupported;
  el.captureUnsupported.hidden = L.videoSupported;
  el.capturePhoto.checked = true;
  setCaptureMode('photo');
  setSoundUi(false);
  applyAdjustLayout();
  el.liveCompare.setAttribute('aria-pressed', 'false');
  liveWipe.hide();
  el.live.hidden = false;
  setInertOutside(true);
  labPanel.place();
  labPanel.render();
  syncFastUi();
  renderFilters();
  engine.resetLiveStats();
  clearInterval(L.statsTimer);
  L.statsTimer = setInterval(checkLiveSpeed, 1000);
  el.liveHeading.focus();
  startLiveCamera();
}

/** Leave Live. While recording, stop first and open the review; exit after it closes (flows.md §2.12 item 5). */
function closeLive({ restoreFocus = true, silent = false } = {}) {
  if (!L.open) return;
  if (L.recorder) { L.pendingExit = { restoreFocus, silent }; stopRecording({ reason: 'exit' }); return; }
  if (el.reviewDialog.open) { L.pendingExit = { restoreFocus, silent }; return; }
  L.open = false;
  L.pendingExit = false;
  L.token++;
  fastGpu.segPrev = null;                                // Wave M: person mask lives for one Live session
  meshTracks.reset(); fastTracks.reset(); handTracks.reset(); faceFx.reset(); handFx.reset();   // Waves M–N: memory only
  if (objectTracks) objectTracks.reset(); if (objectFx) objectFx.reset();                       // Wave O
  L.meshFaces = []; L.hands = []; L.objects = []; L.fxHas = false;
  if (typeof closeEffects === 'function') closeEffects({ restoreFocus: false });
  if (fastGpu.gpu) fastGpu.gpu.pmaskReady = false;
  stopLiveLoop();
  stopStream(L.stream);
  L.stream = null;
  el.liveVideo.srcObject = null;
  stopMic();
  clearInterval(L.statsTimer);
  engine.resetLiveStats();
  engine.resetSession && engine.resetSession(L.sessionId);
  liveWipe.hide();
  el.liveCompare.hidden = false;                       // Wave I: back from Fast mode
  el.live.classList.remove('is-fast');
  el.liveCompare.setAttribute('aria-pressed', 'false');
  labPanel.closeSheet();
  if (el.addDialog.open) el.addDialog.close();
  anchors.layerBar.before(el.layerBar);
  el.layerBar.before(el.editSide);
  anchors.pickerBlock.before(el.pickerBlock);
  anchors.layerControls.before(el.layerControls);
  anchors.labSection.before(el.labSection);
  el.styleHint.hidden = false;
  el.live.hidden = true;
  setInertOutside(false);
  hideLiveMessage();
  labPanel.place();
  labPanel.render();
  renderFilters();
  if (state.photo) renderPreview();                      // filters may have changed in Live
  if (!silent) announce(COPY.cameraOff);
  if (restoreFocus && L.returnFocus && L.returnFocus.isConnected && !L.returnFocus.closest('[hidden]')) L.returnFocus.focus();
  else if (restoreFocus) (state.photo ? el.studioGoLive : el.goLive).focus();
}
el.liveExit.addEventListener('click', () => closeLive());
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || !L.open) return;
  if (el.addDialog.open || el.reviewDialog.open || el.labSheet.open || document.getElementById('effects-dialog').open) return;   // Esc closes the sheet first
  if (document.activeElement === liveWipe.handle) return;  // Esc on the Compare handle closes Compare
  e.preventDefault();
  closeLive();
});

// --- camera states ---
function showLiveMessage(text, actions = []) {
  el.liveMessageText.textContent = text;
  el.liveMessageText.setAttribute('role', 'alert');
  el.liveChoose.hidden = !actions.includes('choose');
  el.liveRetry.hidden = !actions.includes('retry');
  el.liveResume.hidden = !actions.includes('resume');
  el.liveMessage.hidden = false;
  setStatus('');
}
function hideLiveMessage() { el.liveMessage.hidden = true; el.liveMessageText.textContent = ''; }
el.liveChoose.addEventListener('click', () => { closeLive({ restoreFocus: false }); el.fileInput.click(); });
el.liveRetry.addEventListener('click', () => startLiveCamera());
el.liveResume.addEventListener('click', () => startLiveCamera());

async function startLiveCamera({ switching = false } = {}) {
  const token = ++L.token;
  stopLiveLoop();
  L.firstFrame = false;
  L.stopped = false;
  L.failTimes = [];
  L.failMsg = '';
  setShutterReady(false);
  hideLiveMessage();
  stopStream(L.stream);
  L.stream = null;
  if (!cameraSupported()) { showLiveMessage(CAM.insecure, ['choose']); return; }
  setStatus(switching ? CAM.switching : CAM.waiting);
  try {
    const stream = await startCamera(el.liveVideo, { facingMode: L.facing });
    if (token !== L.token || !L.open) { stopStream(stream); return; }
    L.stream = stream;
    L.cam = cameraSettings(stream);
    setupQuality();
    watchVideoFrames(el.liveVideo);
    const track = stream.getVideoTracks()[0];
    if (track) track.addEventListener('ended', () => { if (L.stream === stream && L.open) onCameraEnded(); });
    const facing = trackFacing(stream);
    L.facingKnown = Boolean(facing);
    if (facing) L.facing = facing;
    // Mirror the on-screen preview only for the front camera (orchestrator decision a). The canvas
    // pixels, photos and recordings stay unmirrored; captureStream() ignores CSS transforms.
    el.liveCanvas.style.transform = L.facing === 'user' ? 'scaleX(-1)' : '';
    L.flipping = switching;
    if (!switching) setStatus(CAM.starting);
    countCameras().then((n) => { if (token === L.token) el.liveFlip.hidden = n < 2; });
    startLiveLoop();
  } catch (err) {
    if (token !== L.token || !L.open) return;
    console.warn('camera', err);
    showLiveMessage(cameraErrorMessage(err), cameraErrorActions(err));
  }
}

function onCameraEnded() {
  if (L.recorder) stopRecording({ reason: 'ended' });
  stopLiveLoop();
  setShutterReady(false);
  showLiveMessage(CAM.ended, ['resume']);
}

document.addEventListener('visibilitychange', () => {
  if (!L.open) return;
  if (document.hidden) {
    // Stop camera and microphone while the page is hidden (G-D4); keep any clip for review.
    if (L.recorder) stopRecording({ reason: 'hidden' });
    L.token++;
    stopLiveLoop();
    stopStream(L.stream);
    L.stream = null;
    stopMic();
    setSoundUi(false);
    setShutterReady(false);
    showLiveMessage(CAM.paused, ['resume']);
    el.liveMessageText.removeAttribute('role');         // "paused" is polite, not an alert
  } else if (L.reviewDeferred) {
    const clip = L.reviewDeferred;
    L.reviewDeferred = null;
    openReview(clip);
  }
});

el.liveFlip.addEventListener('click', () => {
  if (L.recorder || el.liveFlip.getAttribute('aria-disabled') === 'true') return;
  L.facing = L.facing === 'user' ? 'environment' : 'user';
  newLiveSession();                                     // per-session worker state restarts on flip
  startLiveCamera({ switching: true });                 // the last frame stays on the canvas meanwhile
});

// --- status line ---
function setStatus(text) { L.statusText = text; updateStatus(); }
/** A short message in the Live status line (3 s), e.g. limit / Polaroid notes. No-op outside Live. */
function liveNote(text, ms = 3000) {
  if (!L.open) return;
  L.transient = text;
  L.transientUntil = performance.now() + ms;
  updateStatus();
  setTimeout(updateStatus, ms + 50);
}
function updateStatus() {
  const now = performance.now();
  let text = '';
  if (L.recStopping) text = COPY.recFinishing;
  else if (L.transient && now < L.transientUntil) text = L.transient;
  else if (L.failMsg) text = L.failMsg;
  else if (L.statusText) text = L.statusText;
  else if (L.slow) text = COPY.slow;
  if (el.liveStatus.textContent !== text) el.liveStatus.textContent = text;
}

// --- preview loop: one frame in flight, ~480 px (G-contract §3) ---
function startLiveLoop() {
  L.loop = true;
  requestAnimationFrame(liveTick);
}
function stopLiveLoop(message) {
  L.loop = false;
  if (message && L.open) {
    L.stopped = true;
    if (L.recorder) stopRecording({ reason: 'preview' });
    showLiveMessage(message, ['resume']);
  }
}
function liveTick() {
  if (!L.loop || !L.open) return;
  if (!document.hidden) {
    // Wave L: only when the camera has a new frame (requestVideoFrameCallback), so a 120 Hz
    // screen doesn't re-filter the same 30 fps camera frame four times.
    maybeTrack();                                        // Waves M–N: face mesh / hands beside either path
    if (fastActive()) { if (newVideoFrame()) renderFast(); }   // Wave I: GPU path
    else if (!L.busy && state.engineReady && newVideoFrame()) sendLiveFrame();
  }
  requestAnimationFrame(liveTick);
}
/** New worker session (H-contract §0): per Live session and per camera flip; the old one is reset. */
function newLiveSession() {
  if (L.sessionId && engine.resetSession) engine.resetSession(L.sessionId);
  L.sessionCount += 1;
  L.sessionId = `live-${Date.now().toString(36)}-${L.sessionCount}`;
  L.frameIndex = 0;
}

async function sendLiveFrame() {
  const frame = grabFrame(el.liveVideo, L.frameCanvas, L.edge);
  if (!frame) return;
  L.busy = true;
  const token = L.token;
  const scene = currentScene(L.stamp);
  // Wave M: with detailed tracking, Face sparkle follows the face mesh (memory only, never saved)
  if (scene.overlays && scene.overlays.on && meshReady()) {
    scene.trackedFaces = liveMeshFaces().map((f) => ({ cx: f.cx, cy: f.cy, eye: f.eye, angle: f.angle, re: f.re, le: f.le, nose: f.nose }));
  }
  // Recordings never show X-ray. Without extras.final from the worker, record the final picture.
  if (L.recorder && scene.view !== 'final' && !L.hasFinalExtra) scene.view = 'final';
  const keepInput = liveWipe.open;                       // Compare needs the input frame afterwards
  const pal = paletteWant();
  if (pal && performance.now() - (L.paletteAt || 0) >= 1000) {   // flows §7.10: at most once a second
    scene.analyze = { palette: pal };
    L.paletteAt = performance.now();
  }
  L.frameIndex += 1;
  const t0 = performance.now();
  try {
    const { imageData: out, extras } = await runRender(scene, frame,
      { live: true, transfer: !keepInput, sessionId: L.sessionId, frameIndex: L.frameIndex });
    if (!L.open || token !== L.token) return;
    L.workMs = ema(L.workMs, performance.now() - t0);
    if (extras && extras.final) L.hasFinalExtra = true;
    if (extras && extras.palette) gotPalette(extras.palette);
    applyHints(extras, true);
    L.lastInput = keepInput ? frame : null;
    drawLive(out, scene.view === 'final' ? out : (extras && extras.final) || null);
    onLiveFrameOk();
  } catch (err) {
    if (err.name === 'StaleRenderError' || err.name === 'EngineResetError') return;
    if (L.open && token === L.token) onLiveFrameError(err);
  } finally {
    L.busy = false;
  }
}
/**
 * `shown` goes to the display canvas (through the Compare wipe); `final` (no X-ray) goes to the
 * off-screen result canvas that recordings capture. Compare and X-ray never reach a recording.
 */
function drawLive(shown, final) {
  L.lastResult = shown;
  if (final) {
    const c = L.resultCanvas;
    // Never resize while recording: the captured stream would change size mid-clip.
    if ((c.width !== final.width || c.height !== final.height) && !L.recorder) { c.width = final.width; c.height = final.height; }
    c.getContext('2d').putImageData(final, 0, 0);
    // Waves M–N: face effects and hand powers on the finished picture (shown, recorded, Output Window)
    if (drawPageFx(c) && shown === final) {
      shown = c;
      L.lastResult = c;
    }
  }
  liveWipe.compose(shown, L.lastInput);
}
function onLiveFrameOk() {
  if (L.failMsg) { L.failMsg = ''; updateStatus(); }
  if (!L.firstFrame) {
    L.firstFrame = true;
    setShutterReady(true);
    setStatus('');
    if (L.flipping) announce(!L.facingKnown ? COPY.flipUnknown : L.facing === 'user' ? COPY.flipFront : COPY.flipBack);
    else announce(COPY.cameraOn(orderText()));
    L.flipping = false;
  }
}
function onLiveFrameError(err) {
  const now = performance.now();
  L.failTimes = L.failTimes.filter((t) => now - t < 30000);
  L.failTimes.push(now);
  if (err.name === 'EngineCrashError' || err.name === 'EngineLoadError' || L.failTimes.length >= 2) {
    // Repeated failure (flows.md §2.3): stop the loop, keep the camera, offer Resume.
    stopLiveLoop(COPY.liveStopped);
    return;
  }
  if (err.name === 'EngineTimeoutError') { liveNote(COPY.liveTimeout); announce(COPY.liveTimeout); return; }
  const text = err.message === ENGINE_MSG.badStack ? COPY.badStack : COPY.liveFail;
  if (L.failMsg !== text) { L.failMsg = text; updateStatus(); announce(text); }
}

/**
 * Once a second (Wave L): move the processing size with the frame rate and the shown size, then
 * the slow-device note (< 8 fps for 3 s at the smallest size → show; ≥ 10 fps for 5 s → hide).
 * Sizes never change while recording: the recorded canvas keeps one size for the whole clip.
 */
function checkLiveSpeed() {
  if (!L.open || !L.loop || !L.firstFrame) return;
  if (fastActive()) {
    if (!L.fastQuality || !L.fastFrames) return;
    L.fastFrames = 0;
    const cap = capEdge(FAST_EDGES, { shown: liveShownEdge(), videoEdge: videoEdge(), floor: 1280 });
    if (!L.recorder) L.fastQuality = adapt(L.fastQuality, { fps: capacity(L.fastMs), ladder: FAST_EDGES, cap, rules: FAST_RULES });
    return;
  }
  L.fastFrames = 0;
  const fps = engine.stats ? engine.stats.liveFps : 0;
  if (!fps) return;
  if (L.quality && !L.recorder && L.workMs > 0) {
    const sig = sceneSignature();
    if (sig !== L.sceneSig) { L.sceneSig = sig; L.quality = { ...L.quality, ceiling: Infinity, low: 0, high: 0 }; }   // new filters: try bigger again
    const cap = capEdge(LIVE_EDGES, { shown: liveShownEdge(), videoEdge: videoEdge() });
    L.quality = adapt(L.quality, { fps: capacity(L.workMs), ladder: LIVE_EDGES, cap, rules: CPU_RULES });
    if (L.quality.changed) L.workMs = 0;                  // measure the new size afresh
    L.edge = L.quality.edge;
  }
  L.slowCount = fps < 8 && L.edge <= LIVE_EDGES[0] ? L.slowCount + 1 : 0;
  L.fastCount = fps >= 10 ? L.fastCount + 1 : 0;
  if (!L.slow && L.slowCount >= 3) {
    L.slow = true;
    if (!L.slowAnnounced) { L.slowAnnounced = true; announce(COPY.slow); }
    updateStatus();
  } else if (L.slow && L.fastCount >= 5) {
    L.slow = false;
    updateStatus();
  }
}

// --- Wave L: picture size and frame pacing ---
/** The stage's size in CSS pixels, kept by a ResizeObserver (no layout reads in the frame loop). */
function watchStage() {
  if (L.stageObserver || typeof ResizeObserver !== 'function') { readStage(); return; }
  L.stageObserver = new ResizeObserver(readStage);
  L.stageObserver.observe(el.liveStage);
  readStage();
}
function readStage() { L.boxW = el.liveStage.clientWidth || window.innerWidth; L.boxH = el.liveStage.clientHeight || window.innerHeight; }
const videoEdge = () => Math.max(el.liveVideo.videoWidth || 0, el.liveVideo.videoHeight || 0);
/** Long edge of the shown picture in device pixels (devicePixelRatio is read each time: moving the window between screens changes it). */
function liveShownEdge() {
  const v = el.liveVideo;
  return shownEdge(v.videoWidth, v.videoHeight, L.boxW, L.boxH, Math.min(window.devicePixelRatio || 1, 3));
}
/** Starting sizes once the camera reports its size. */
function setupQuality() {
  const vw = L.cam && L.cam.width, vh = L.cam && L.cam.height;
  const shown = vw && vh ? shownEdge(vw, vh, L.boxW, L.boxH, Math.min(window.devicePixelRatio || 1, 3)) : 0;
  const vEdge = Math.max(vw || 0, vh || 0);
  const cap = capEdge(LIVE_EDGES, { shown, videoEdge: vEdge });
  const edge = L.recorder ? L.edge : startEdge(LIVE_EDGES, { cores: navigator.hardwareConcurrency || 4, memory: navigator.deviceMemory || 4, cap });
  L.quality = newAdaptState(edge);
  L.edge = edge;
  L.fastQuality = newAdaptState(capEdge(FAST_EDGES, { shown, videoEdge: vEdge, floor: 1280 }));
  L.sceneSig = sceneSignature();
}
function sceneSignature() {
  try { return JSON.stringify([state.stack, state.lab]); } catch (_) { return ''; }
}
/** Count camera frames with requestVideoFrameCallback where the browser has it. */
function watchVideoFrames(video) {
  L.vfSeq = 0; L.vfUsed = -1; L.vfAt = 0; L.vfStart = performance.now();
  L.vfOn = typeof video.requestVideoFrameCallback === 'function';
  if (!L.vfOn) return;
  const token = L.token;
  const cb = () => {
    if (token !== L.token || !L.open) return;
    L.vfSeq += 1;
    L.vfAt = performance.now();
    video.requestVideoFrameCallback(cb);
  };
  video.requestVideoFrameCallback(cb);
}
/** True when there is a camera frame not yet filtered. Without callbacks (or if they stall), always true. */
function newVideoFrame() {
  if (!L.vfOn) return true;
  if (performance.now() - (L.vfAt || L.vfStart) > 400) return true;   // callbacks stopped: don't hold frames back
  if (L.vfSeq === L.vfUsed) return false;
  L.vfUsed = L.vfSeq;
  return true;
}

// --- Adjust panel (collapsible on phones; always open on wide screens) ---
function applyAdjustLayout() {
  const wide = WIDE_MQ.matches;
  el.liveAdjust.hidden = wide;
  const open = wide || L.adjustOpen;
  el.liveAdjustPanel.hidden = !open;
  el.liveAdjust.setAttribute('aria-expanded', open ? 'true' : 'false');
}
el.liveAdjust.addEventListener('click', () => {
  L.adjustOpen = !L.adjustOpen;                             // remembered for the session
  if (L.adjustOpen) labPanel.closeSheet();                  // Adjust and Lab are never open together
  applyAdjustLayout();
});

// --- Compare in Live (flows §7.5): display only, never recorded ---
const liveWipe = createWipe({
  stage: el.liveStage, canvas: el.liveCanvas,
  mirrored: () => L.facing === 'user',
  redraw: () => { if (L.lastResult) liveWipe.compose(L.lastResult, L.lastInput); },
  onClose: () => setCompare(el.liveCompare, liveWipe, false),
});
el.liveCompare.addEventListener('click', () => {
  const on = !liveWipe.open;
  setCompare(el.liveCompare, liveWipe, on);
  if (on && L.recorder) announce(COPY.compareRecNote);
});
WIDE_MQ.addEventListener('change', () => { if (L.open) applyAdjustLayout(); });

// --- shutter ---
function setShutterReady(on) {
  const busy = L.micPending && L.captureMode === 'video';
  el.shutter.setAttribute('aria-disabled', on && !busy ? 'false' : 'true');
}
el.shutter.addEventListener('click', () => {
  if (el.shutter.getAttribute('aria-disabled') === 'true') return;
  if (L.captureMode === 'video') {
    if (L.recorder) stopRecording({ reason: 'user' });
    else startRecording();
  } else {
    takePhoto();
  }
});

async function takePhoto() {
  if (fastActive()) { await takeFastPhoto(); return; }    // Wave I: saved straight to the gallery
  let frame;
  try { frame = captureFrame(el.liveVideo); } catch (_) { return; }   // full resolution, unmirrored
  announce(state.lab.view !== 'final' ? COPY.xrayShutter : COPY.photoTaken);
  el.liveCanvas.animate && el.liveCanvas.animate([{ opacity: 0.4 }, { opacity: 1 }], { duration: 120 });
  const frameIndex = L.frameIndex;                           // living-grain phase of the captured frame
  let trail = null;
  if (state.lab.trails.on && typeof engine.renderScene === 'function') {
    try {
      // the trail was built on Live-size frames (L.edge), so the shutter render uses the same size;
      // withTrail() scales the returned layer onto the photo. captureFrame gives a canvas, not ImageData.
      const small = canvasImageData(drawScaled(frame, frame.width, frame.height, L.edge));
      const shot = await engine.renderScene(currentScene(L.stamp, { view: 'final' }), small,
        { live: false, sessionId: L.sessionId, frameIndex, supersede: false, timeoutMs: SAVE_TIMEOUT_MS });
      if (shot.extras && shot.extras.trail) {
        trail = { layer: shot.extras.trail, kind: state.lab.trails.kind, strength: state.lab.trails.strength };
      }
    } catch (_) { /* no trail: the photo still opens */ }
  }
  const meshFaces = meshReady() ? liveMeshFaces() : null;   // Wave M: the faces of this very frame
  const fxLayer = fxSnapshot();                              // Wave N: effects and powers as seen
  closeLive({ restoreFocus: false, silent: true });          // stops all tracks
  const loaded = await openPhoto(frame, { focus: 'save', frameIndex, trail, meshFaces, fxLayer });
  if (loaded) { await loaded.rendered; announce(COPY.photoReady); el.save.focus({ preventScroll: true }); }
}

// --- Photo / Video switch ---
function setCaptureMode(mode) {
  L.captureMode = mode;
  const video = mode === 'video';
  el.shutter.classList.toggle('shutter--video', video);
  el.shutter.classList.remove('is-recording');
  el.shutter.setAttribute('aria-label', video ? 'Start recording' : 'Take photo');
  el.liveSound.hidden = !video;
  if (!video && (L.mic || L.micPending)) { stopMic(); setSoundUi(false); }
  setShutterReady(L.firstFrame);
}
el.captureMode.addEventListener('change', (e) => {
  if (e.target.name !== 'capture-mode') return;
  if (L.recorder) { (L.captureMode === 'video' ? el.captureVideo : el.capturePhoto).checked = true; return; }
  setCaptureMode(e.target.value);
});

// --- Sound (microphone) ---
function setSoundUi(on) { el.liveSound.setAttribute('aria-pressed', on ? 'true' : 'false'); }
function stopMic() {
  L.micToken++;
  L.micPending = false;
  if (L.mic) { stopStream(L.mic); L.mic = null; }
}
el.liveSound.addEventListener('click', async () => {
  if (L.recorder || el.liveSound.getAttribute('aria-disabled') === 'true') return;
  const on = el.liveSound.getAttribute('aria-pressed') !== 'true';
  if (!on) {
    stopMic();
    setSoundUi(false);
    setStatus('');
    setShutterReady(L.firstFrame);
    announce(COPY.soundOff);
    return;
  }
  setSoundUi(true);
  const token = ++L.micToken;
  L.micPending = true;
  setShutterReady(L.firstFrame);
  setStatus(COPY.soundWaiting);
  try {
    const mic = await requestMic();
    if (token !== L.micToken || !L.open) { stopStream(mic); return; }
    L.mic = mic;
    L.micPending = false;
    setStatus('');
    setShutterReady(L.firstFrame);
    announce(COPY.soundOn);
  } catch (err) {
    if (token !== L.micToken) return;
    L.micPending = false;
    setSoundUi(false);
    setStatus('');
    setShutterReady(L.firstFrame);
    const text = COPY.sound[micErrorKey(err)];
    liveNote(text, 6000);
    announce(text);
  }
});

// --- recording (src/recorder.js) ---
function setLocked(on) {
  el.lockedDesc.textContent = on ? COPY.locked : '';
  for (const n of [el.capturePhoto, el.captureVideo, el.liveFlip, el.liveSound]) {
    if (on) { n.setAttribute('aria-disabled', 'true'); n.setAttribute('aria-describedby', 'locked-desc'); }
    else { n.removeAttribute('aria-disabled'); n.removeAttribute('aria-describedby'); }
  }
}

function startRecording() {
  if (!L.firstFrame || L.micPending || L.recorder || el.reviewDialog.open) return;
  const audioTrack = L.mic ? L.mic.getAudioTracks()[0] : null;
  try {
    L.recThumb = thumbCanvas(L.resultCanvas);             // first frame → JPEG thumb + poster
    L.recFast = fastActive() ? { ...state.fast } : null;  // Wave I: a Fast clip saves as Fast
    L.recorder = new CanvasRecorder(L.resultCanvas, {      // the result canvas: no Compare, no X-ray
      audioTrack, fps: 30, onerror: () => stopRecording({ reason: 'error' }),
    });
    L.recorder.start();
  } catch (err) {
    console.error(err);
    L.recorder = null;
    toast(COPY.recFail, { error: true });
    return;
  }
  L.recWarned = false;
  el.shutter.classList.add('is-recording');
  el.shutter.setAttribute('aria-label', 'Stop recording');
  el.recTime.textContent = '00:00';
  el.recEnds.hidden = true;
  el.recTimer.hidden = false;
  setLocked(true);
  announce(COPY.recStarted);
  renderBadges();                                            // X-ray "(not recorded)", Compare note
  clearInterval(L.recInterval);
  L.recInterval = setInterval(tickRecording, 250);
}

function tickRecording() {
  const rec = L.recorder;
  if (!rec) return;
  const ms = rec.elapsedMs;
  el.recTime.textContent = fmtTimer(ms);
  if (ms >= WARN_AT_MS && !L.recWarned) {
    L.recWarned = true;
    el.recEnds.hidden = false;
    el.recTimer.classList.add('rec-timer--ending');
    announce(COPY.recTenLeft);
  }
  if (ms >= MAX_DURATION_MS) stopRecording({ reason: 'limit' });
}

async function stopRecording({ reason = 'user' } = {}) {
  const rec = L.recorder;
  if (!rec || L.recStopping) return;
  L.recStopping = true;
  clearInterval(L.recInterval);
  el.shutter.setAttribute('aria-disabled', 'true');
  updateStatus();
  const clip = await rec.stop();
  const clipScene = withoutView(currentScene(L.stamp));    // the look as it was when it stopped
  const layers = clipScene.layers;
  let thumb = null;
  try { thumb = await toBlob(L.recThumb, 'image/jpeg', 0.8); } catch (_) { /* thumb is optional for review */ }
  L.recorder = null;
  L.recStopping = false;
  el.shutter.classList.remove('is-recording');
  el.shutter.setAttribute('aria-label', 'Start recording');
  el.recTimer.hidden = true;
  el.recTimer.classList.remove('rec-timer--ending');
  setLocked(false);
  renderBadges();
  setShutterReady(L.firstFrame && L.loop);
  updateStatus();

  let opened = false;
  if (!clip.blob.size) {
    toast(COPY.recFail, { error: true });
  } else if (clip.durationMs < MIN_DURATION_MS) {
    toast(COPY.recTooShort);
  } else {
    announce(COPY.recStopped(spokenDuration(clip.durationMs)));
    if (reason === 'limit') toast(COPY.recLimit);
    const note = clip.error || reason === 'error' ? COPY.recPartial : reason === 'preview' ? COPY.recPreviewStopped : '';
    const full = {
      ...clip, thumb, layers, scene: clipScene, note,
      width: L.resultCanvas.width, height: L.resultCanvas.height,
    };
    if (L.recFast) {                                       // Wave I: Fast filter, not the CPU stack
      full.layers = fastLayers(L.recFast);
      full.scene = undefined;
      full.title = `${fastLabel(L.recFast.kind)} video, ${fmtDate(Date.now())}`;
    }
    if (document.hidden) L.reviewDeferred = full;          // opens when the page is shown again
    else openReview(full);
    opened = true;
  }
  if (!opened && L.pendingExit) { const p = L.pendingExit; L.pendingExit = false; closeLive(p); }
}

// ---------- Video review (S2b) ----------
/**
 * opts (H3): fromGallery — a saved video opened for Boomerang & Speed (no Save until a new clip is
 * made); derivedFrom — the review this new clip was made from ("Back to original"); keepOpen — swap
 * the clip in the open sheet; title — use this title.
 */
function openReview(clip, { fromGallery = false, derivedFrom = null, keepOpen = false, title: given } = {}) {
  const title = given || clip.title || defaultTitleFor(clip.layers, 'video', Date.now());
  if (keepOpen && state.review && state.review.posterUrl) URL.revokeObjectURL(state.review.posterUrl);
  const R = state.review = {
    clip, title, ext: db.videoExtension(clip.mimeType), downloaded: false, saved: false, reason: '',
    url: URL.createObjectURL(clip.blob), posterUrl: clip.thumb ? URL.createObjectURL(clip.thumb) : '',
    fromGallery, derivedFrom, noSave: fromGallery && !derivedFrom,
  };
  el.reviewVideo.src = R.url;
  if (R.posterUrl) el.reviewVideo.poster = R.posterUrl; else el.reviewVideo.removeAttribute('poster');
  const mbText = Math.max(0.1, clip.blob.size / (1024 * 1024)).toLocaleString(undefined, { maximumFractionDigits: 1 });
  el.reviewInfo.textContent = `${fmtDuration(clip.durationMs)} · About ${mbText} MB · ${clip.layers.map((l) => labelOf(l.style)).join(' + ')} · ${clip.hasAudio ? 'Sound' : 'No sound'}`;
  el.reviewNote.textContent = clip.note || '';
  el.reviewNote.hidden = !clip.note;
  el.reviewAlert.hidden = true;
  el.reviewAlert.textContent = '';
  el.reviewSave.removeAttribute('aria-disabled');
  el.reviewSave.disabled = false;
  el.reviewSave.textContent = 'Save to Gallery';
  el.reviewSave.className = 'btn btn--primary';
  el.reviewDownload.className = 'btn';
  el.reviewDiscard.textContent = R.noSave ? 'Close' : 'Discard';
  el.reviewSave.hidden = R.noSave;                       // from the gallery: the original is already saved
  el.reviewTitle.textContent = derivedFrom ? 'Your new clip' : 'Your video';
  clipfxReset(R);
  if (!keepOpen) {
    el.reviewDialog.showModal();
    el.reviewTitle.focus();
  }
}

function reviewAlert(text) {
  el.reviewAlert.textContent = text;
  el.reviewAlert.hidden = false;
}
function reviewNoSpace() {
  el.reviewSave.setAttribute('aria-disabled', 'true');
  el.reviewSave.className = 'btn';
  el.reviewDownload.className = 'btn btn--primary';
  reviewAlert(COPY.reviewNoSpace);
  el.reviewDownload.focus();
}

el.reviewSave.addEventListener('click', async () => {
  const R = state.review;
  if (!R || R.saving || el.reviewSave.getAttribute('aria-disabled') === 'true') return;
  R.saving = true;
  el.reviewSave.disabled = true;
  el.reviewSave.textContent = 'Saving…';
  const { clip } = R;
  try {
    const thumb = clip.thumb || await toBlob(thumbCanvas(L.resultCanvas || el.liveCanvas), 'image/jpeg', 0.8);
    const fit = await db.canFit(clip.blob.size + thumb.size);       // estimate first (contract §8 Quota)
    if (!fit.fits) { reviewNoSpace(); return; }
    const top = clip.layers[clip.layers.length - 1];
    await db.saveSketch({
      mediaType: 'video', video: clip.blob, thumb, durationMs: clip.durationMs, mimeType: clip.mimeType,
      layers: clip.layers, scene: clip.scene, style: top.style, params: top.params,
      width: clip.width, height: clip.height, title: R.title, opencvVersion: engine.version || '4.13.0',
    });
    R.saved = true;
    R.reason = 'saved';
    state.gallery.loaded = false;
    refreshCount();
    maybeRequestPersistence();
    el.reviewDialog.close();
    toast(COPY.saved, { action: 'View', onAction: () => { closeLive({ restoreFocus: false }); showView('gallery'); } });
    announce(COPY.saved);
  } catch (err) {
    console.error(err);
    if (err.name === 'QuotaExceededError') reviewNoSpace();
    else reviewAlert(COPY.reviewSaveFail);
  } finally {
    R.saving = false;
    el.reviewSave.disabled = false;
    if (!R.saved) el.reviewSave.textContent = 'Save to Gallery';
  }
});

el.reviewDownload.addEventListener('click', () => {
  const R = state.review;
  if (!R) return;
  downloadUrl(R.url, `${safeName(R.title)}.${R.ext}`);
  R.downloaded = true;
  el.reviewDiscard.textContent = 'Close';
  toast(COPY.videoDownloaded);
});

el.reviewDiscard.addEventListener('click', () => {
  if (state.review) state.review.reason = state.review.downloaded ? 'closed' : 'discard';
  el.reviewDialog.close();
});

el.reviewDialog.addEventListener('close', () => {
  const R = state.review;
  el.reviewVideo.pause();
  el.reviewVideo.removeAttribute('src');
  el.reviewVideo.load();
  if (R) {
    if (clipfx.ctrl) clipfx.ctrl.abort();                 // closing cancels a clip being made
    const reason = R.noSave && !R.reason ? 'closed' : R.reason || (R.downloaded ? 'closed' : 'discard');     // Esc = Discard (with Undo)
    const release = () => { URL.revokeObjectURL(R.url); if (R.posterUrl) URL.revokeObjectURL(R.posterUrl); };
    if (reason === 'discard') {
      toast(COPY.videoDiscarded, {
        action: 'Undo', duration: 6000,
        // BUG G-01: the clip stays recoverable after Live has closed; the review sheet works outside Live.
        onAction: () => { release(); if (!el.reviewDialog.open) openReview(R.clip, { title: R.title, derivedFrom: R.derivedFrom, fromGallery: R.fromGallery }); },
        onClose: (why) => { if (why !== 'action') release(); },
      });
    } else {
      release();
    }
    state.review = null;
  }
  if (L.pendingExit) { const p = L.pendingExit; L.pendingExit = false; closeLive(p); return; }
  if (L.open) el.shutter.focus();
  else (state.photo ? el.studioGoLive : el.goLive).focus();     // reopened by Undo after Live closed
});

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
    el.navGallery.setAttribute('aria-label', `Gallery, ${n} item${n === 1 ? '' : 's'}`);
  } catch (_) { el.galleryCount.hidden = true; }
}

function fmtDate(ms) {
  return new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

/** Everything the gallery says about an item (pre-Wave-G items are one filter at 100 %). */
function describe(item) {
  const layers = db.layersOf(item);
  const mediaType = db.mediaTypeOf(item);
  const known = layers.length > 0 && layers.every((l) => getStyle(l.style));
  return { layers, mediaType, known, name: nameFor(layers, mediaType), noun: known ? nounFor(layers, mediaType) : 'item' };
}

/** "VHS + Glow photo, saved 5 Dec 2026: Beach day" (videos add the spoken duration); default titles aren't repeated. */
function cardName(item) {
  const d = describe(item);
  const date = fmtDate(item.createdAt);
  const t = (item.title || '').trim();
  const repeat = !t || t === d.name || t === `${d.name}, ${date}` || t === 'Untitled';
  const head = d.mediaType === 'video' ? `${d.name}, ${spokenDuration(item.durationMs || 0)}, saved ${date}` : `${d.name}, saved ${date}`;
  return repeat ? head : `${head}: ${t}`;
}

function cardFor(item) {
  const d = describe(item);
  const li = document.createElement('li');
  li.dataset.id = item.id;
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'card' + (d.mediaType === 'video' ? ' card--video' : '');
  b.setAttribute('aria-label', cardName(item));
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
  b.append(img);
  if (d.mediaType === 'video') {
    const play = document.createElement('span');
    play.className = 'card__play';
    play.setAttribute('aria-hidden', 'true');
    const dur = document.createElement('span');
    dur.className = 'card__duration';
    dur.setAttribute('aria-hidden', 'true');
    dur.textContent = fmtDuration(item.durationMs || 0);
    b.append(play, dur);
  }
  const body = document.createElement('div');
  body.className = 'card__body';
  const title = document.createElement('span');
  title.className = 'card__title';
  title.textContent = item.title;
  const meta = document.createElement('span');
  meta.className = 'card__meta';
  meta.textContent = `${d.name} · ${fmtDate(item.createdAt)}`;
  body.append(title, meta);
  b.append(body);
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
    el.galleryStatus.textContent = err.name === 'UnavailableError' ? COPY.unavailable : COPY.galleryFail;
    showBanner(COPY.galleryFail, 'Open Repair', openRepair);
  }
}
el.showMore.addEventListener('click', () => loadGallery());
el.exportAll.addEventListener('click', () => exportGallery(el.galleryStatus));

// ---------- detail (S5) ----------
let detailTrigger = null;
function closeDetailUrls() {
  const d = state.detail;
  if (!d) return;
  if (d.sketchUrl) URL.revokeObjectURL(d.sketchUrl);
  if (d.originalUrl) URL.revokeObjectURL(d.originalUrl);
  if (d.videoUrl) URL.revokeObjectURL(d.videoUrl);
}

/** Subtitle (flows.md §2.8, §4.4, §4.5). */
/** Lab effects that were on for a saved item (flows §7.15; X-ray is never stored). */
function effectsOf(item) {
  const sc = item.scene;
  if (!sc || typeof sc !== 'object') return [];
  const out = [];
  if (sc.split && sc.split.on) out.push('Person & background');
  if (sc.trails && sc.trails.on) out.push('Ghost trails');
  if (sc.overlays && sc.overlays.on) out.push('Face sparkle');
  if (sc.grain && sc.grain.living) out.push('Living grain');
  return out;
}
function detailSubtitle(item, d) {
  const date = [...effectsOf(item), fmtDate(item.createdAt)].join(' · ');
  const strengths = () => d.layers.map((l) => `${labelOf(l.style)} ${l.strength == null ? 100 : l.strength} %`).join(' + ');
  if (d.mediaType === 'video') return `${d.known ? strengths() : d.name} · ${fmtDuration(item.durationMs || 0)} · ${date}`;
  if (d.layers.length > 1) return `${d.known ? strengths() : d.name} · ${date}`;
  const st = getStyle(item.style);
  const [l1, l2] = st ? st.sliders : ['Detail', 'Contrast'];
  const parts = [d.name, `${l1} ${item.params?.detail ?? 50}`, `${l2} ${item.params?.contrast ?? 50}`];
  const mode = st && st.modes && st.modes.find((m) => m.value === item.params?.mode);
  if (mode) parts.push(mode.label);
  parts.push(date);
  return parts.join(' · ');
}

async function openDetail(item, trigger) {
  detailTrigger = trigger || null;
  closeDetailUrls();
  const d = describe(item);
  const isVideo = d.mediaType === 'video';
  state.detail = { meta: item, sketchUrl: null, originalUrl: null, videoUrl: null };
  el.detailTitle.textContent = item.title;
  el.detailMeta.textContent = detailSubtitle(item, d);
  el.detailEdit.hidden = !d.known || isVideo;            // unknown style or video: no Edit Again
  detailExtras(item, d, isVideo);                        // H3: swatches, Save as Recipe, Boomerang & Speed
  el.detailCompare.hidden = isVideo;                     // videos have no original
  el.detailImg.hidden = isVideo;
  el.detailVideo.hidden = !isVideo;
  el.detailImg.removeAttribute('src');
  el.detailVideo.removeAttribute('src');
  el.detailImg.alt = `${d.name}: ${item.title}`;
  el.detailVideo.setAttribute('aria-label', `${d.name}: ${item.title}`);
  el.renameForm.hidden = true;
  el.detailStatus.textContent = 'Opening…';
  el.detailDialog.showModal();
  el.detailDownload.focus();
  try {
    const blob = await db.getImage(item.id, isVideo ? 'video' : 'sketch');
    if (!blob) { el.detailStatus.textContent = COPY.itemMissing; return; }
    if (!state.detail || state.detail.meta !== item) return;
    if (isVideo) {
      state.detail.videoUrl = URL.createObjectURL(blob);
      el.detailVideo.src = state.detail.videoUrl;
    } else {
      state.detail.sketchUrl = URL.createObjectURL(blob);
      el.detailImg.src = state.detail.sketchUrl;
    }
    el.detailStatus.textContent = '';
  } catch (err) {
    console.error(err);
    el.detailStatus.textContent = "Couldn't open this item.";
  }
}
el.detailClose.addEventListener('click', () => el.detailDialog.close());
// Set by Delete: scheduleDelete() picks the focus target (flows.md §2.8). The dialog's `close` event
// fires asynchronously after that, so it must not refocus (BUG F-01).
let skipDetailRefocus = false;
el.detailDialog.addEventListener('close', () => {
  closeDetailCompare({ focus: false });
  if (state.detail && state.detail.bitmaps) { state.detail.bitmaps.sketch.close(); state.detail.bitmaps.original.close(); }
  el.detailVideo.pause();
  closeDetailUrls();
  state.detail = null;
  el.detailImg.removeAttribute('src');
  el.detailVideo.removeAttribute('src');
  el.detailVideo.load();
  if (skipDetailRefocus) { skipDetailRefocus = false; return; }
  if (detailTrigger && detailTrigger.isConnected) detailTrigger.focus();
  else el.navGallery.focus();
});

el.detailDownload.addEventListener('click', () => {
  const d = state.detail;
  if (!d) return;
  if (d.videoUrl) downloadUrl(d.videoUrl, `${safeName(d.meta.title)}.${db.videoExtension(d.meta.mimeType)}`);
  else if (d.sketchUrl) downloadUrl(d.sketchUrl, `${safeName(d.meta.title)}.png`);
});

// Compare in the detail sheet (flows §7.5): the wipe over a canvas showing original | saved result.
el.detailMedia.style.position = 'relative';             // the wipe is absolutely positioned (CSSOM, CSP-safe)
el.detailCanvas.style.maxHeight = '56vh';
el.detailCanvas.style.maxWidth = '100%';
const detailWipe = createWipe({
  stage: el.detailMedia, canvas: el.detailCanvas, fitImage: true,    // H1-02: the range spans the picture only
  redraw: () => { const d = state.detail; if (d && d.bitmaps) detailWipe.compose(d.bitmaps.sketch, d.bitmaps.original); },
  onClose: () => closeDetailCompare(),
});
function closeDetailCompare({ focus = true } = {}) {
  el.detailCompare.setAttribute('aria-pressed', 'false');
  detailWipe.hide();
  el.detailCanvas.hidden = true;
  el.detailImg.hidden = !!(state.detail && state.detail.videoUrl);
  if (focus) el.detailCompare.focus({ preventScroll: true });
}
el.detailCompare.addEventListener('click', async () => {
  const d = state.detail;
  if (!d || d.videoUrl) return;
  if (detailWipe.open) { closeDetailCompare(); return; }
  try {
    if (!d.bitmaps) {
      const [sk, or] = await Promise.all([db.getImage(d.meta.id, 'sketch'), db.getImage(d.meta.id, 'original')]);
      if (!sk || !or || state.detail !== d) { el.detailStatus.textContent = COPY.itemMissing; return; }
      d.bitmaps = { sketch: await createImageBitmap(sk), original: await createImageBitmap(or) };
      if (state.detail !== d) { d.bitmaps.sketch.close(); d.bitmaps.original.close(); return; }
    }
    el.detailCanvas.width = d.bitmaps.sketch.width;
    el.detailCanvas.height = d.bitmaps.sketch.height;
    el.detailImg.hidden = true;
    el.detailCanvas.hidden = false;
    el.detailCompare.setAttribute('aria-pressed', 'true');
    detailWipe.show();
  } catch (err) {
    console.error(err);
    el.detailStatus.textContent = "Couldn't open this item.";
  }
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
    // Wren's copy only, never a raw message (BUG F-03).
    el.detailStatus.textContent = err.name === 'NotFoundError' ? COPY.itemMissing : "Couldn't rename this item.";
  }
});

el.detailEdit.addEventListener('click', async () => {
  const d = state.detail;
  if (!d) return;
  if (!state.engineReady) { el.detailStatus.textContent = 'The image engine is not ready yet.'; return; }
  const info = describe(d.meta);
  if (!info.known || info.mediaType === 'video') return;
  try {
    const blob = await db.getImage(d.meta.id, 'original');
    if (!blob) { el.detailStatus.textContent = COPY.itemMissing; return; }
    // The whole look: Scene for Wave H items, {layers} for older ones (db.sceneOf); X-ray stays off.
    const scene = typeof db.sceneOf === 'function' ? db.sceneOf(d.meta) : { layers: info.layers };
    const stampLayer = (scene.layers || info.layers).find((l) => l.style === 'digicam' && l.params && l.params.stampText);
    el.detailDialog.close();
    // Restores every filter; focus goes to the top filter's pill (flows.md §2.8).
    await openPhoto(blob, { scene, stamp: stampLayer ? stampLayer.params.stampText : '', focus: 'topPill' });
  } catch (err) {
    console.error(err);
    el.detailStatus.textContent = "Couldn't open the original photo.";
  }
});

el.detailDelete.addEventListener('click', () => {
  const d = state.detail;
  if (!d) return;
  const { id } = d.meta;
  const noun = describe(d.meta).noun;
  detailTrigger = null;
  skipDetailRefocus = true;
  el.detailDialog.close();
  scheduleDelete(id, noun);
});

function scheduleDelete(id, noun = 'item') {
  const li = el.grid.querySelector(`li[data-id="${CSS.escape(id)}"]`);
  // Focus target (flows.md §2.8): next card, else previous card, else Go to Studio.
  const visibleCards = [...el.grid.children].filter((c) => !c.hidden);
  const idx = li ? visibleCards.indexOf(li) : -1;
  const focusTarget = (idx >= 0 && (visibleCards[idx + 1] || visibleCards[idx - 1])) || null;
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
      toast(`Couldn't delete this ${noun}.`, { error: true });
    }
  };
  const timer = setTimeout(commit, 6000);
  state.pendingDeletes.set(id, { timer, commit });
  const visibleLeft = [...el.grid.children].some((c) => !c.hidden);
  el.empty.hidden = visibleLeft;
  toast(COPY.deleted(noun), {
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
  announce(COPY.deleted(noun));
  const fb = focusTarget && focusTarget.querySelector('button');
  if (fb) fb.focus();
  else if (!el.empty.hidden) el.goStudio.focus();
  else el.navGallery.focus();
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
    if (!total) { statusEl.textContent = 'There is nothing in your gallery to export yet.'; return; }
    const entries = [];
    const index = [];
    const used = new Set();
    let n = 0;
    for await (const { meta, original, sketch, video, videoExt } of db.exportAll()) {
      n++;
      statusEl.textContent = `Exporting ${n} of ${total}…`;
      let base = safeName(meta.title);
      while (used.has(base)) base += '-' + meta.id.slice(0, 4);
      used.add(base);
      const files = {
        sketch: sketch ? `sketches/${base}.png` : null,
        original: original ? `originals/${base}.jpg` : null,
        video: video ? `videos/${base}.${videoExt || 'webm'}` : null,
      };
      if (sketch) entries.push({ name: files.sketch, data: sketch, date: meta.createdAt });
      if (original) entries.push({ name: files.original, data: original, date: meta.createdAt });
      if (video) entries.push({ name: files.video, data: video, date: meta.createdAt });
      index.push({ ...meta, files });
    }
    entries.push({ name: 'sketches.json', data: JSON.stringify({ exportedAt: new Date().toISOString(), app: 'LensLab Studio', sketches: index }, null, 2) });
    const zip = await createZip(entries);
    const url = URL.createObjectURL(zip);
    downloadUrl(url, `lenslab-studio-export-${new Date().toISOString().slice(0, 10)}.zip`);
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    statusEl.textContent = `Exported ${n} item${n === 1 ? '' : 's'}.`;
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
    title: 'Delete the 10 oldest items?',
    body: 'This frees space in your gallery. It cannot be undone, so export first if you want to keep them.',
    ok: 'Delete',
  });
  if (!ok) return;
  try {
    const n = await db.deleteOldest(10);
    toast(n ? `Deleted ${n} item${n === 1 ? '' : 's'}.` : 'There was nothing to delete.');
    state.gallery.loaded = false;
    if (state.view === 'gallery') loadGallery({ reset: true });
    refreshCount();
  } catch (err) {
    toast("Couldn't delete those items.", { error: true });
  }
  refreshRepair();
});

el.repairExport.addEventListener('click', () => exportGallery(el.repairExportStatus));

el.repairReset.addEventListener('click', async () => {
  const ok = await confirmDialog({
    title: 'Delete your whole gallery and settings?',
    body: 'This removes everything LensLab Studio stored in this browser. Export first if you want to keep your sketches and photos.',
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
    toast("Couldn't reset. Close other LensLab Studio tabs and try again.", { error: true });
  }
});

// ---------- Wave H2 helpers: side word, hints, captured trail, finders ----------
function sideWord() { return state.lab.split.on ? `${state.editSide} ` : ''; }

/** "No person found" / "No face found" (flows §7.8–7.9): badges + a throttled announcement. */
let lastHintAnnounce = 0;
function applyHints(extras, live) {
  const next = {
    noPerson: !!(state.lab.split.on && extras && typeof extras.maskCoverage === 'number' && extras.maskCoverage < 0.02),
    noFace: !!(state.lab.overlays.on && extras && extras.faces === 0),
  };
  const changed = next.noPerson !== state.hints.noPerson || next.noFace !== state.hints.noFace;
  state.hints = next;
  state.hints.live = live;
  if (!changed) return;
  renderBadges();
  const now = Date.now();
  if (now - lastHintAnnounce > 5000) {
    const t = hintTexts(live);
    if (t.length) { lastHintAnnounce = now; announce(t[0]); }
  }
}
function hintTexts(inLive) {
  const out = [];
  if (!!state.hints.live !== inLive) return out;
  if (state.hints.noPerson) out.push(COPY.noPerson);
  if (state.hints.noFace) out.push(inLive ? COPY.noFaceLive : COPY.noFacePhoto);
  return out;
}

/** Composite the trail captured by the Live shutter over a Studio render (H-D11). */
function withTrail(imageData) {
  const t = state.photo && state.photo.trail;
  if (!t || !state.lab.trails.on || !imageData) return imageData;
  const w = imageData.width, h = imageData.height;
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');
  ctx.putImageData(imageData, 0, 0);
  const layer = makeCanvas(t.layer.width, t.layer.height);
  layer.getContext('2d').putImageData(t.layer, 0, 0);
  ctx.globalAlpha = Math.max(0, Math.min(1, state.lab.trails.strength / Math.max(1, t.strength)));
  ctx.globalCompositeOperation = t.kind === 'neon' ? 'screen' : 'source-over';
  ctx.drawImage(layer, 0, 0, w, h);
  return ctx.getImageData(0, 0, w, h);
}

const MODEL_BYTES = { pphumanseg: 6163938, yunet: 232589, nanodet: 3800954 };
const modelState = { pphumanseg: { state: 'none', loaded: 0, total: MODEL_BYTES.pphumanseg },
  yunet: { state: 'none', loaded: 0, total: MODEL_BYTES.yunet },
  nanodet: { state: 'none', loaded: 0, total: MODEL_BYTES.nanodet } };          // Wave O: Things
const modelKey = (name) => (String(name).includes('yunet') ? 'yunet' : String(name).includes('pphumanseg') ? 'pphumanseg'
  : String(name).includes('nanodet') ? 'nanodet' : name);
const models = {
  status: (name) => modelState[modelKey(name)] || { state: 'none' },
  async ensure(name) {
    const m = modelState[modelKey(name)];
    if (!m || m.state === 'ready') return;
    if (m.pending) return m.pending;
    m.state = 'loading'; m.loaded = 0;
    if (labPanel) labPanel.render();
    m.pending = (async () => {
      try {
        await engine.loadModel(modelKey(name));
        m.state = 'ready';
      } catch (err) {
        m.state = err && err.reason === 'cancelled' ? 'none' : 'failed';
        throw err;
      } finally {
        m.pending = null;
        if (labPanel) labPanel.render();
      }
    })();
    return m.pending;
  },
  cancel(name) { try { engine.cancelModel(modelKey(name)); } catch (_) { /* ignore */ } },
};
engine.addEventListener('progress', (e) => {
  const d = e.detail || {};
  const m = modelState[modelKey(d.model)];
  if (!m || m.state !== 'loading') return;
  m.loaded = d.loaded || 0;
  if (d.total) m.total = d.total;
  if (labPanel) labPanel.render();
  if (modelKey(d.model) === 'nanodet' && typeof renderEffects === 'function') renderEffects();
});
engine.addEventListener('model', (e) => {
  const d = e.detail || {};
  const m = modelState[modelKey(d.model)];
  if (m && d.state === 'lost') { m.state = 'none'; if (labPanel) labPanel.render(); }
});

el.editSideSwitch.addEventListener('change', (e) => {
  if (e.target.name === 'edit-side') { setEditSide(e.target.value); persistPrefs(); }
});

// ---------- Lab (src/ui/lab-panel.js; H1: Living grain, X-ray; H2: trails, split, face) ----------
// ======================================================================================
// Wave H3 — Colour palette, Looks that match, Recipes, Boomerang & Speed (flows §7.10–7.12)
// ======================================================================================

// ---------- Colour palette ----------
/** 'photo' | 'result' when the palette row is on, else null. */
function paletteWant() {
  const p = labPanel && labPanel.h3 ? labPanel.h3.palette : null;
  return p && p.on ? p.from : null;
}
let lastPalette = [];
function gotPalette(colors) {
  lastPalette = Array.isArray(colors) ? colors : [];
  if (labPanel && labPanel.h3) labPanel.h3.setColors(lastPalette);
}
/** Hexes stored with a saved photo (contract §4), only while the palette row is on. */
function savedPaletteHexes() {
  return paletteWant() && lastPalette.length ? lastPalette.slice(0, 8).map((c) => c.hex) : undefined;
}

async function copyHex(hex, button) {
  try {
    await navigator.clipboard.writeText(hex);
    toast(`Copied ${hex}`);
  } catch (_) {
    toast("Couldn't copy. Select the code and copy it yourself.", { error: true });
    const t = button && button.querySelector('.palette__hex');
    if (t) {
      t.classList.add('is-selectable');
      t.tabIndex = 0;
      const r = document.createRange();
      r.selectNodeContents(t);
      const sel = getSelection();
      sel.removeAllRanges();
      sel.addRange(r);
      t.focus();
    }
  }
}

/** Replace the filters on the side being edited with a look (H-D5: filters only). Undo 6 s. */
function applyLook(look, button) {
  const before = { stack: state.stack.map((l) => ({ ...l })), selected: state.selected, side: state.editSide };
  const next = normalizeStack(look.styles.map((style) => ({ style, strength: 100 })));
  if (!next.length) return;
  state.stack = next;
  state.selected = next.length - 1;
  state.shownGroup = styleOf(sel().style).group;
  renderFilters();
  filtersChanged();
  if (button && button.isConnected) button.focus({ preventScroll: true });
  toast(`Applied ${look.name}`, {
    action: 'Undo', duration: 6000,
    onAction: () => {
      if (state.editSide !== before.side) setEditSide(before.side, { quiet: true });
      state.stack = before.stack;
      state.selected = Math.min(before.selected, before.stack.length - 1);
      state.shownGroup = styleOf(sel().style).group;
      renderFilters();
      filtersChanged();
      announce(`Filters restored.`);
    },
  });
}

// ---------- Recipes ----------
/** The current look as a recipe scene: no view, no date stamp text. */
function recipeScene() {
  const sc = withoutView(currentScene(' '));
  for (const l of [...sc.layers, ...sc.split.subject]) if (l.params) delete l.params.stampText;
  return sc;
}
const MAX_RECIPES = 50;
const FINDER_FOR = { split: 'pphumanseg', overlays: 'yunet' };
const KIND_LABEL = { ghost: 'Ghost', neon: 'Neon', sketch: 'Pencil', starburst: 'Sparkles', pixel: 'Pixel hearts', frame: 'Chrome frame', spotlight: 'Spotlight',
  wings: 'Stars & wings', badges: 'Badge stickers', viewfinder: 'Viewfinder', streak: 'Light streaks',
  target: 'Target brackets', meters: 'Status meters', scan: 'Scan grid', visor: 'Visor bar' };
const BG_LABEL = { dim: 'dim background', mono: 'mono background', scan: 'scan-line background' };

function focusTopPill() {
  const pills = document.querySelectorAll('#layer-tray .layer-pill__select');
  const top = pills[pills.length - 1];
  if (top) top.focus({ preventScroll: true });
}

/** Apply a validated recipe scene; starts any finder downloads it needs (flows §7.11). */
function applyRecipe(scene, name) {
  const prev = withoutView(currentScene(''));
  restoreScene(scene);
  renderFilters();
  syncStageState();
  filtersChanged();
  for (const f of ['split', 'overlays']) {
    if (!state.lab[f].on || models.status(FINDER_FOR[f]).state === 'ready') continue;
    models.ensure(FINDER_FOR[f]).then(() => { labPanel.render(); filtersChanged(); }).catch((err) => {
      if (err && err.reason === 'cancelled') return;
      state.lab[f].on = false;
      if (f === 'split') onSplitChanged();
      labPanel.render();
      filtersChanged();
      toast(f === 'split' ? "Couldn't download the person finder. Check your connection, then turn it on again."
        : "Couldn't download the face finder. Check your connection, then turn it on again.", { error: true });
    });
  }
  labPanel.render();
  focusTopPill();
  toast(`Using ${name || 'recipe'}`, {
    action: 'Undo', duration: 6000,
    onAction: () => { restoreScene(prev); renderFilters(); syncStageState(); filtersChanged(); announce('Previous look restored.'); },
  });
}

/** S9 summary for a recipe (flows §7.11): {name, rows:[[dt, dd]], note, download}. */
function recipeSummary(scene, name) {
  const fl = (ls) => ls.map((l) => `${labelOf(l.style)} ${l.strength} %`).join(', ');
  const rows = [];
  if (scene.split.on) rows.push(['Filters', `Filters: Person: ${fl(scene.split.subject)} · Background: ${fl(scene.layers)}`]);
  else rows.push(['Filters', `Filters: ${fl(scene.layers)}`]);
  const fx = [];
  if (scene.split.on) fx.push(scene.split.bg && BG_LABEL[scene.split.bg] ? `Person & background (${BG_LABEL[scene.split.bg]})` : 'Person & background');
  if (scene.overlays.on) fx.push(`Face sparkle (${KIND_LABEL[scene.overlays.kind]})`);
  if (scene.trails.on) fx.push(`Ghost trails (${KIND_LABEL[scene.trails.kind]})`);
  if (scene.grain.living) fx.push('Living grain');
  if (scene.greenscreen && scene.greenscreen.on) {
    const g = scene.greenscreen;
    const bgName = { blur: 'blurred background', color: 'colour background', image: 'your own picture, not included in the recipe', video: 'your own video, not included in the recipe' }[g.bg];
    fx.push(`Green screen (${g.key === 'person' ? 'person cutout' : 'colour key'}, ${bgName})`);
  }
  rows.push(['Effects', `Effects: ${fx.length ? fx.join(', ') : 'none'}`]);
  let bytes = 0;
  for (const f of ['split', 'overlays']) if (scene[f].on && models.status(FINDER_FOR[f]).state !== 'ready') bytes += MODEL_BYTES[FINDER_FOR[f]];
  return {
    name, rows,
    note: "This replaces your current filters and effects. Your photos aren't touched.",
    download: bytes ? `Needs a one-time download of ${(bytes / 1e6).toLocaleString(undefined, { maximumFractionDigits: 1 })} MB.` : '',
  };
}

const recipeDlg = {
  dialog: document.getElementById('recipe-dialog'),
  body: document.getElementById('recipe-dialog-body'),
  cancel: document.getElementById('recipe-dialog-cancel'),
  use: document.getElementById('recipe-dialog-use'),
  pending: null,
  trigger: null,
};
/** S9: confirm a recipe from a file, paste or link; or show why it can't be used. */
function openRecipeConfirm(result, { onUsed } = {}) {
  const D = recipeDlg;
  D.trigger = document.activeElement;
  D.body.replaceChildren();
  if (result.ok) {
    const sum = recipeSummary(result.scene, result.name);
    const mk = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
    if (sum.name) D.body.append(mk('p', 'recipe-confirm__name', sum.name));
    const dl = mk('dl', 'recipe-confirm__summary');
    for (const [dt, dd] of sum.rows) dl.append(mk('dt', '', dt), mk('dd', '', dd));
    D.body.append(dl, mk('p', 'recipe-confirm__note', sum.note));
    if (sum.download) D.body.append(mk('p', 'recipe-confirm__download', sum.download));
    D.pending = { scene: result.scene, name: result.name, onUsed };
    D.use.hidden = false;
    D.cancel.textContent = 'Not Now';
  } else {
    const p = document.createElement('p');
    p.className = 'recipe-confirm__error';
    p.setAttribute('role', 'alert');
    p.textContent = recipeError(result);
    D.body.append(p);
    D.pending = null;
    D.use.hidden = true;
    D.cancel.textContent = 'Close';
  }
  if (!D.dialog.open) D.dialog.showModal();
  D.cancel.focus();                                      // H-D6: the safe choice has focus
}
recipeDlg.cancel.addEventListener('click', () => recipeDlg.dialog.close());
recipeDlg.use.addEventListener('click', () => {
  const p = recipeDlg.pending;
  recipeDlg.pending = null;
  recipeDlg.trigger = null;                              // focus goes to the top pill instead
  recipeDlg.dialog.close();
  if (p) { applyRecipe(p.scene, p.name); if (p.onUsed) p.onUsed(); }
});
recipeDlg.dialog.addEventListener('close', () => {
  recipeDlg.pending = null;
  const t = recipeDlg.trigger;
  recipeDlg.trigger = null;
  if (t && t.isConnected && typeof t.focus === 'function') t.focus({ preventScroll: true });
});

/** #r= link: removed from the address bar at once (flows §7.11), confirmed once the engine is ready. */
const PENDING_LINK = { payload: payloadFromHash(location.hash) };
if (PENDING_LINK.payload) history.replaceState(null, '', location.pathname + location.search);
async function openPendingLink() {
  const payload = PENDING_LINK.payload;
  if (!payload || !state.engineReady) return;
  PENDING_LINK.payload = null;
  openRecipeConfirm(await readRecipe({ payload }));
}
// A recipe link pasted into a tab where the app is already open only changes the hash.
addEventListener('hashchange', () => {
  const payload = payloadFromHash(location.hash);
  if (!payload) return;
  history.replaceState(null, '', location.pathname + location.search);
  PENDING_LINK.payload = payload;
  openPendingLink();
});

async function saveRecipeNamed(name, scene) {
  const list = await db.getRecipes();
  if (list.length >= MAX_RECIPES) return 'full';
  await db.saveRecipe({ name, scene });
  toast('Recipe saved');
  return 'ok';
}

function downloadText(text, filename, type = 'application/json') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  downloadUrl(url, filename);
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
function downloadRecipe(rec) {
  downloadText(serializeRecipe(rec.scene, { name: rec.name, created: rec.created || new Date().toISOString() }), recipeFileName(rec.name));
  toast('Recipe downloaded');
}

async function importRecipeText(text, onUsed) {
  const r = await readRecipe({ text });
  if (!r.ok) { toast(recipeError(r), { error: true }); return; }
  openRecipeConfirm(r, { onUsed });
}

const h3Api = {
  announce: (t) => announce(t),
  palette: {
    changed: ({ on }) => {
      if (!on) lastPalette = [];
      L.paletteAt = 0;
      if (!state.live.open) renderPreview();
    },
    copy: copyHex,
    applyLook,
  },
  recipes: {
    list: () => db.getRecipes(),
    defaultName: () => `${bgStack().map((l) => labelOf(l.style)).join(' + ')} look`,
    save: (name) => saveRecipeNamed(name, recipeScene()),
    use: (rec) => {
      const r = { ok: true, scene: rec.scene, name: rec.name };
      applyRecipe(r.scene, r.name);
    },
    download: downloadRecipe,
    copyLink: async (rec) => {
      const res = await makeLink(rec.scene, { name: rec.name, base: location.origin + location.pathname });
      if (!res.ok) {
        toast('This recipe is too big for a link. Download the file instead.', { error: true, action: 'Download', onAction: () => downloadRecipe(rec) });
        return;
      }
      try { await navigator.clipboard.writeText(res.url); toast('Link copied. It shares your settings, not your photos.'); }
      catch (_) { toast("Couldn't copy the link. Download the file instead.", { error: true, action: 'Download', onAction: () => downloadRecipe(rec) }); }
    },
    rename: (rec, name) => db.saveRecipe({ ...rec, name }),
    remove: async (rec) => {
      await db.deleteRecipe(rec.id);
      await labPanel.h3.refreshRecipes();
      const save = document.getElementById('recipe-save-current');
      if (save) save.focus({ preventScroll: true });
      toast('Recipe deleted', {
        action: 'Undo', duration: 6000,
        onAction: async () => { await db.saveRecipe(rec); await labPanel.h3.refreshRecipes(); },
      });
    },
    importText: (text) => importRecipeText(text, () => labPanel.h3.clearPaste()),
    importFile: async (file) => {
      if (file.size > MAX_FILE_BYTES) { toast(recipeError({ code: 'tooBig' }), { error: true }); return; }
      importRecipeText(await file.text());
    },
  },
};

// ---------- Detail sheet: swatches, Save as Recipe, Boomerang & Speed ----------
const detailPaletteEl = document.getElementById('detail-palette');
const detailRecipeBtn = document.getElementById('detail-recipe');
const detailClipfxBtn = document.getElementById('detail-clipfx');
function detailExtras(item, d, isVideo) {
  const hexes = Array.isArray(item.palette) ? item.palette : [];
  detailPaletteEl.replaceChildren(...hexes.map((hex) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'palette__swatch';
    b.setAttribute('aria-label', `Copy ${hex}`);
    b.style.setProperty('--c', hex);
    const chip = document.createElement('span'); chip.className = 'palette__chip'; chip.setAttribute('aria-hidden', 'true');
    const t = document.createElement('span'); t.className = 'palette__hex'; t.textContent = hex;
    b.append(chip, t);
    b.addEventListener('click', () => copyHex(hex, b));
    const li = document.createElement('li'); li.append(b); return li;
  }));
  detailPaletteEl.hidden = !hexes.length;
  detailRecipeBtn.hidden = !d.known || isVideo;
  detailClipfxBtn.hidden = !isVideo || !videoFxSupported();
}
detailRecipeBtn.addEventListener('click', async () => {
  const item = state.detail && state.detail.meta;
  if (!item) return;
  const scene = withoutView(migrateScene(db.sceneOf ? db.sceneOf(item) : item));
  for (const l of [...scene.layers, ...scene.split.subject]) if (l.params) delete l.params.stampText;
  const res = await saveRecipeNamed(`${item.title} look`, scene);
  if (res === 'full') toast('You have 50 recipes, the most this app keeps. Delete one to save another.', { error: true });
});
detailClipfxBtn.addEventListener('click', async () => {
  const item = state.detail && state.detail.meta;
  if (!item) return;
  const [video, thumb] = await Promise.all([db.getImage(item.id, 'video'), db.getImage(item.id, 'thumb')]);
  if (!video) { el.detailStatus.textContent = COPY.itemMissing; return; }
  const layers = db.layersOf ? db.layersOf(item) : [];
  el.detailDialog.close();
  openReview({
    blob: video, thumb, durationMs: item.durationMs || 0, mimeType: item.mimeType || video.type, hasAudio: false,
    layers: layers.length ? layers : [{ style: item.style, params: item.params, strength: 100 }],
    scene: db.sceneOf ? db.sceneOf(item) : undefined, width: item.width, height: item.height, note: '',
  }, { fromGallery: true, title: item.title });
  clipfx.toggle.setAttribute('aria-expanded', 'true');
  clipfx.body.hidden = false;
  clipfx.boomerang.focus();
});

// ---------- Boomerang & Speed in the review sheet (flows §7.12) ----------
const clipfx = {
  unsupported: document.getElementById('clipfx-unsupported'),
  toggle: document.getElementById('clipfx-toggle'),
  body: document.getElementById('clipfx-body'),
  boomerang: document.getElementById('clipfx-boomerang'),
  speed: document.getElementById('clipfx-speed'),
  speedHelp: document.getElementById('clipfx-speed-help'),
  make: document.getElementById('clipfx-make'),
  progress: document.getElementById('clipfx-progress'),
  meter: document.getElementById('clipfx-meter'),
  status: document.getElementById('clipfx-status'),
  cancel: document.getElementById('clipfx-cancel'),
  back: document.getElementById('clipfx-back'),
  error: document.getElementById('clipfx-error'),
  ctrl: null,
};
const clipSpeed = () => Number((clipfx.speed.querySelector('input:checked') || { value: '1' }).value);
function clipfxSync() {
  const ready = clipfx.boomerang.checked || clipSpeed() !== 1;
  const busy = !!clipfx.ctrl;
  clipfx.make.setAttribute('aria-disabled', ready && !busy ? 'false' : 'true');
  if (ready) clipfx.make.removeAttribute('aria-describedby'); else clipfx.make.setAttribute('aria-describedby', 'clipfx-make-why');
  clipfx.speedHelp.hidden = clipSpeed() === 1;
  clipfx.progress.hidden = !busy;
  for (const b of [el.reviewSave, el.reviewDownload, el.reviewDiscard]) {
    if (busy) b.setAttribute('aria-disabled', 'true');
    else if (!(b === el.reviewSave && state.review && state.review.noSave)) b.removeAttribute('aria-disabled');
  }
  el.reviewVideo.toggleAttribute('inert', busy);
  el.reviewDialog.classList.toggle('is-making', busy);
  clipfx.make.hidden = busy;
}
/** Called by openReview: reset the group for a fresh clip. */
function clipfxReset(R) {
  const ok = videoFxSupported();
  clipfx.unsupported.hidden = ok;
  clipfx.toggle.hidden = !ok || !!R.derivedFrom;
  clipfx.body.hidden = true;
  clipfx.toggle.setAttribute('aria-expanded', 'false');
  clipfx.boomerang.checked = false;
  document.getElementById('clipfx-speed-1').checked = true;
  clipfx.back.hidden = !R.derivedFrom;
  clipfx.error.hidden = true;
  clipfxSync();
}
clipfx.toggle.addEventListener('click', () => {
  const open = clipfx.toggle.getAttribute('aria-expanded') !== 'true';
  clipfx.toggle.setAttribute('aria-expanded', String(open));
  clipfx.body.hidden = !open;
});
clipfx.boomerang.addEventListener('change', clipfxSync);
clipfx.speed.addEventListener('change', clipfxSync);
clipfx.cancel.addEventListener('click', () => { if (clipfx.ctrl) clipfx.ctrl.abort(); });
clipfx.make.addEventListener('click', async () => {
  const R = state.review;
  if (!R || clipfx.ctrl || clipfx.make.getAttribute('aria-disabled') === 'true') return;
  const boomerang = clipfx.boomerang.checked;
  const speed = clipSpeed();
  const ctrl = clipfx.ctrl = new AbortController();
  el.reviewVideo.pause();
  clipfx.meter.value = 0;
  clipfx.error.hidden = true;
  clipfx.status.textContent = 'Making your clip… 0 %';
  clipfxSync();
  let lastPct = -1;
  try {
    const out = await makeClip(R.clip.blob, {
      boomerang, speed, signal: ctrl.signal,
      onProgress: (f) => {
        const pct = Math.round(f * 100);
        if (pct === lastPct) return;
        lastPct = pct;
        clipfx.meter.value = pct;
        if (pct % 10 === 0) clipfx.status.textContent = `Making your clip… ${pct} %`;
      },
    });
    if (!out.blob.size) throw new Error('empty clip');
    clipfx.ctrl = null;
    const labels = R.clip.layers.map((l) => labelOf(l.style)).join(' + ');
    const date = fmtDate(Date.now());
    const title = boomerang ? `${labels} boomerang, ${date}` : `${labels} video, ${speed}×, ${date}`;
    const derived = {
      ...R.clip, ...out, note: '', boomerang, speed,
      thumb: R.clip.thumb, layers: R.clip.layers, scene: R.clip.scene,
    };
    const original = R;
    original.reason = 'replaced';
    // swap the sheet to the new clip without closing it
    URL.revokeObjectURL(original.url);
    openReview(derived, { title, derivedFrom: original, keepOpen: true });
    const info = [boomerang ? 'Boomerang' : '', speed !== 1 ? `${speed}×` : '', 'No sound'].filter(Boolean).join(' · ');
    el.reviewInfo.textContent = `${el.reviewInfo.textContent.split(' · ').slice(0, 3).join(' · ')} · ${info}`;
    el.reviewTitle.textContent = 'Your new clip';
    announce(`New clip ready, ${spokenDuration(out.durationMs)}.`);
    el.reviewVideo.focus();
  } catch (err) {
    clipfx.ctrl = null;
    clipfxSync();
    if (err && err.name === 'AbortError') { clipfx.status.textContent = ''; announce('Clip cancelled.'); clipfx.make.focus(); return; }
    console.error(err);
    clipfx.error.textContent = "Couldn't make the new clip. Your original video is safe.";
    clipfx.error.hidden = false;
  }
});
clipfx.back.addEventListener('click', () => {
  const R = state.review;
  if (!R || !R.derivedFrom) return;
  const orig = R.derivedFrom;
  URL.revokeObjectURL(R.url);
  R.reason = 'replaced';
  openReview(orig.clip, { title: orig.title, fromGallery: orig.fromGallery, keepOpen: true });
  clipfx.toggle.focus();
});

// ======================================================================================
// Wave I — Fast mode: real-time GPU filters in Live + PNG face mask (src/gpu/gl-filters.js)
// ======================================================================================
const FAST_EDGE = 1280;          // long edge of the Live GPU render before Wave L sizing starts
const FAST_FACE_EDGE = 320;      // frames sent to YuNet
const FAST_FACE_MS = 33;         // Wave M: up to ~30 face detections a second, smoothed with One Euro
const FAST_MASK_URL = '/assets/masks/heart-shades.png';
state.fast = { on: false, kind: 'vhs', a: 50, b: 50, strength: 100, mask: { on: false, custom: false, name: '' } };
const fastGpu = {
  supported: gpuSupported(), gpu: null, maskReady: false, maskLoading: null,
  faces: [], target: [], faceBusy: false, faceAt: 0, faceSeenAt: 0, faceCanvas: null, lastW: 0, lastH: 0,
};

/** The GPU renderer, created on first use. false when WebGL 2 failed or the context was lost. */
function ensureGpu() {
  if (!fastGpu.supported) return false;
  if (!fastGpu.gpu) {
    fastGpu.gpu = new GpuFilters();
    if (!fastGpu.gpu.ok) console.warn('Fast mode:', fastGpu.gpu.error);
  }
  if (fastGpu.gpu.ok && state.fast.mask.on && !fastGpu.maskReady) loadFastMask();
  return fastGpu.gpu.ok;
}
function fastActive() { return L.open && state.fast.on && ensureGpu(); }

/** Upload the mask (the user's PNG from settings, else Heart Shades) to the GPU once. */
function loadFastMask() {
  if (fastGpu.maskLoading) return fastGpu.maskLoading;
  fastGpu.maskLoading = (async () => {
    let canvas = null;
    if (state.fast.mask.custom) {
      try { const s = await db.getSettings(); if (s.fastMaskPng instanceof Blob) canvas = (await loadMaskBlob(s.fastMaskPng)).canvas; } catch (_) { /* fall back */ }
      if (!canvas) { state.fast.mask.custom = false; state.fast.mask.name = ''; persistFast(); }
    }
    if (!canvas) {
      try { canvas = (await loadMaskBlob(await (await fetch(FAST_MASK_URL)).blob())).canvas; } catch (_) { canvas = null; }
    }
    if (canvas && fastGpu.gpu) { fastGpu.gpu.setMask(canvas); fastGpu.maskReady = true; }
    fastGpu.maskLoading = null;
    if (labPanel) labPanel.render();
  })();
  return fastGpu.maskLoading;
}

const fastLabel = (kind) => `${(FAST_FILTERS.find((f) => f.id === kind) || FAST_FILTERS[0]).label} (Fast)`;
/** What a Fast photo or video saves as its "layers" (unknown style ids: no Edit Again). */
const fastLayers = (f = state.fast) => [{ style: `fast-${f.kind}`, params: { detail: f.a, contrast: f.b }, strength: f.strength }];
const fastOpts = (f, faces) => ({ kind: f.kind, a: f.a / 100, b: f.b / 100, strength: f.strength / 100, time: performance.now() / 1000, faces,
  gs: fastGreenScreen() });

/**
 * Faces for this frame, in output pixels. Wave M: from the face mesh when detailed tracking is
 * ready; otherwise YuNet detections smoothed with One Euro per face (FaceTracks). Dropped after 0.5 s.
 */
function stepFaces(w, h) {
  if (!state.fast.mask.on || !fastGpu.maskReady) return [];
  if (meshReady()) { fastGpu.faces = liveMeshFaces().map((f) => toPixels(f, w, h)); return fastGpu.faces; }
  if (performance.now() - fastGpu.faceSeenAt > 500) fastGpu.target = [];
  fastGpu.faces = fastGpu.target.map((f) => ({ cx: f.cx * w, cy: f.cy * h, eye: f.eye * w, angle: f.angle }));
  return fastGpu.faces;
}

/** One YuNet request at a time, ≤ 10 a second, on a ≤ 320 px frame (worker; never blocks drawing). */
async function maybeDetectFaces() {
  const now = performance.now();
  if (fastGpu.faceBusy || now - fastGpu.faceAt < FAST_FACE_MS || models.status('yunet').state !== 'ready') return;
  if (!fastGpu.faceCanvas) fastGpu.faceCanvas = makeCanvas(1, 1);
  const frame = grabFrame(el.liveVideo, fastGpu.faceCanvas, FAST_FACE_EDGE);
  if (!frame) return;
  const fw = frame.width, fh = frame.height, token = L.token;
  fastGpu.faceBusy = true;
  fastGpu.faceAt = now;
  try {
    const faces = await engine.detectFaces(frame);
    if (token !== L.token || !Array.isArray(faces)) return;
    fastGpu.target = fastTracks.update(faces.map((f) => {
      const g = faceGeometry(f);
      return { cx: g.cx / fw, cy: g.cy / fh, eye: g.eye / fw, angle: g.angle };
    }), performance.now() / 1000);
    if (faces.length) fastGpu.faceSeenAt = performance.now();
  } catch (_) { /* skip this detection; drawing goes on */ } finally {
    fastGpu.faceBusy = false;
  }
}

/** Fast Live frame: video → GPU → result canvas (recorded) → display canvas. No worker round trip. */
function renderFast() {
  const v = el.liveVideo;
  if (!v.videoWidth || v.readyState < 2) return;
  const t0 = performance.now();
  // Wave L: while recording keep the recorded size; otherwise the size that fits the screen.
  const edge = L.recorder && L.resultCanvas.width > 1 ? Math.max(L.resultCanvas.width, L.resultCanvas.height)
    : (L.fastQuality ? L.fastQuality.edge : FAST_EDGE);
  const s = Math.min(1, edge / Math.max(v.videoWidth, v.videoHeight));
  const w = Math.round(v.videoWidth * s), h = Math.round(v.videoHeight * s);
  const faces = stepFaces(w, h);
  if (!fastGpu.gpu.render(v, w, h, fastOpts(state.fast, faces))) return;
  fastGpu.lastW = w; fastGpu.lastH = h;
  const rc = L.resultCanvas;
  if ((rc.width !== w || rc.height !== h) && !L.recorder) { rc.width = w; rc.height = h; }
  rc.getContext('2d').drawImage(fastGpu.gpu.canvas, 0, 0, rc.width, rc.height);   // same task as render()
  drawPageFx(rc);                                       // Waves M–N
  const lc = el.liveCanvas;
  if (lc.width !== rc.width || lc.height !== rc.height) { lc.width = rc.width; lc.height = rc.height; }
  lc.getContext('2d').drawImage(rc, 0, 0);
  L.fastFrames = (L.fastFrames || 0) + 1;
  L.fastMs = ema(L.fastMs, performance.now() - t0);     // drawImage of the GL canvas waits for the GPU
  onLiveFrameOk();
  if (state.fast.mask.on && !meshReady()) maybeDetectFaces();
}

/** Fast shutter: render the frame at save size on the GPU and save it straight to the gallery. */
async function takeFastPhoto() {
  let raw;
  try { raw = captureFrame(el.liveVideo); } catch (_) { return; }
  const f = { ...state.fast, mask: { ...state.fast.mask } };
  const original = drawScaled(raw, raw.width, raw.height, MAX_SAVE_EDGE);
  const w = original.width, h = original.height;
  const k = fastGpu.lastW ? w / fastGpu.lastW : 1;
  const faces = f.mask.on && fastGpu.maskReady ? fastGpu.faces.map((g) => ({ ...g, cx: g.cx * k, cy: g.cy * k, eye: g.eye * k })) : [];
  if (!fastGpu.gpu.render(el.liveVideo, w, h, fastOpts(f, faces))) return;
  const out = makeCanvas(w, h);
  out.getContext('2d').drawImage(fastGpu.gpu.canvas, 0, 0);
  if (L.fxHas && L.fxCanvas) out.getContext('2d').drawImage(L.fxCanvas, 0, 0, w, h);   // Waves M–N: effects as seen
  el.liveCanvas.animate && el.liveCanvas.animate([{ opacity: 0.4 }, { opacity: 1 }], { duration: 120 });
  announce(COPY.photoTaken);
  try {
    const [origBlob, sketchBlob, thumbBlob] = await Promise.all([
      toBlob(original, 'image/jpeg', 0.9), toBlob(out, 'image/png'), toBlob(thumbCanvas(out), 'image/jpeg', 0.8)]);
    const id = await db.saveSketch({
      original: origBlob, sketch: sketchBlob, thumb: thumbBlob, layers: fastLayers(f),
      title: `${fastLabel(f.kind)} photo, ${fmtDate(Date.now())}`, width: w, height: h, opencvVersion: null,
    });
    state.gallery.loaded = false;
    refreshCount();
    maybeRequestPersistence();
    announce(COPY.saved);
    toast(COPY.saved, {
      action: 'Undo', duration: 6000,
      onAction: async () => { await db.deleteSketch(id); state.gallery.loaded = false; refreshCount(); announce('Photo removed.'); },
    });
  } catch (err) {
    console.error(err);
    toast(err && err.name === 'QuotaExceededError' ? COPY.noSpace || "There isn't enough space to save." : "Couldn't save the photo. Try again.", { error: true });
  }
}

/** Compare and X-ray don't apply in Fast mode. */
function syncFastUi() {
  const on = !!(L.open && state.fast.on && fastGpu.supported && (!fastGpu.gpu || fastGpu.gpu.ok));
  el.liveCompare.hidden = on;
  if (on) liveWipe.hide();
  el.live.classList.toggle('is-fast', on);
  syncQuickbar();
}

let fastPrefsTimer = 0;
function persistFast() {
  clearTimeout(fastPrefsTimer);
  fastPrefsTimer = setTimeout(() => { db.setSetting('fast', JSON.parse(JSON.stringify(state.fast))).catch(() => {}); }, 400);
}
function restoreFast(saved) {
  if (!saved || typeof saved !== 'object') return;
  const f = state.fast;
  const pct = (v, d) => (Number.isFinite(v) ? Math.max(0, Math.min(100, Math.round(v))) : d);
  f.on = !!saved.on;
  f.kind = FAST_FILTERS.some((x) => x.id === saved.kind) ? saved.kind : 'vhs';
  f.a = pct(saved.a, 50); f.b = pct(saved.b, 50); f.strength = pct(saved.strength, 100);
  const m = saved.mask || {};
  f.mask = { on: !!m.on, custom: !!m.custom, name: typeof m.name === 'string' ? m.name.slice(0, 120) : '' };
}

const fastApi = {
  get: () => state.fast,
  supported: fastGpu.supported,
  context: () => ({ live: L.open, recording: !!L.recorder, gpuFailed: !!(fastGpu.gpu && !fastGpu.gpu.ok) }),
  changed: (what) => {
    persistFast();
    if (!state.fast.on || !state.fast.mask.on) { fastGpu.target = []; fastGpu.faces = []; }
    if (what === 'mask' && state.fast.mask.on && fastGpu.gpu && fastGpu.gpu.ok && !fastGpu.maskReady) loadFastMask();
    syncFastUi();
  },
  chooseMask: async (file) => {
    const r = await loadMaskFile(file);
    if (r.error) return r;
    await db.setSetting('fastMaskPng', file);
    state.fast.mask.custom = true;
    state.fast.mask.name = file.name.slice(0, 120);
    persistFast();
    if (fastGpu.gpu && fastGpu.gpu.ok) { fastGpu.gpu.setMask(r.canvas); fastGpu.maskReady = true; }
    return { ok: true };
  },
  defaultMask: async () => {
    state.fast.mask.custom = false;
    state.fast.mask.name = '';
    persistFast();
    db.setSetting('fastMaskPng', null).catch(() => {});
    if (fastGpu.gpu && fastGpu.gpu.ok) { fastGpu.maskReady = false; await loadFastMask(); }
  },
  models,
  announce: (t) => announce(t),
};

// ======================================================================================
// Wave K — Green screen: background picture / video files and the frame sent with each render
// ======================================================================================
const GS_IMAGE_MAX = 15 * 1024 * 1024;
const GS_VIDEO_MAX = 60 * 1024 * 1024;
const gsMedia = { image: null, imageName: '', video: null, videoName: '', videoUrl: '', canvas: null };

async function setGsImage(blob, name) {
  const bmp = await createImageBitmap(blob);
  if (gsMedia.image && gsMedia.image.close) gsMedia.image.close();
  gsMedia.image = bmp;
  gsMedia.imageName = name || 'your picture';
}
async function setGsVideo(blob, name) {
  const v = document.createElement('video');
  v.muted = true; v.loop = true; v.playsInline = true; v.preload = 'auto';
  const url = URL.createObjectURL(blob);
  v.src = url;
  await new Promise((resolve, reject) => {
    v.addEventListener('loadeddata', resolve, { once: true });
    v.addEventListener('error', () => reject(new Error('decode')), { once: true });
  });
  if (gsMedia.video) { gsMedia.video.pause(); URL.revokeObjectURL(gsMedia.videoUrl); }
  gsMedia.video = v; gsMedia.videoUrl = url; gsMedia.videoName = name || 'your video';
  v.play().catch(() => {});
}
/** Picture/video backgrounds stay on this device (IndexedDB), like the gallery. */
async function restoreGsMedia(settings) {
  try { if (settings.gsImage instanceof Blob) await setGsImage(settings.gsImage, settings.gsImageName); } catch (_) { /* gone */ }
  try { if (settings.gsVideo instanceof Blob) await setGsVideo(settings.gsVideo, settings.gsVideoName); } catch (_) { /* gone */ }
}

/** The background source drawn to cover w×h, as ImageData; null for blur / colour / no file. */
function gsBackgroundFrame(gs, w, h) {
  if (!gs || !gs.on) return null;
  const src = gs.bg === 'image' ? gsMedia.image : gs.bg === 'video' ? gsMedia.video : null;
  if (!src) return null;
  const sw = src.videoWidth || src.width, sh = src.videoHeight || src.height;
  if (!sw || !sh) return null;
  if (!gsMedia.canvas) gsMedia.canvas = makeCanvas(1, 1);
  const c = gsMedia.canvas;
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  const s = Math.max(w / sw, h / sh);                         // cover
  const dw = sw * s, dh = sh * s;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(src, (w - dw) / 2, (h - dh) / 2, dw, dh);
  return ctx.getImageData(0, 0, w, h);
}

const gsApi = {
  context: () => ({ live: L.open, fast: !!(L.open && state.fast.on && fastGpu.supported) }),
  media: () => ({ image: gsMedia.image ? gsMedia.imageName : '', video: gsMedia.video ? gsMedia.videoName : '' }),
  chooseImage: async (file) => {
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return { error: 'imageType' };
    if (file.size > GS_IMAGE_MAX) return { error: 'imageSize' };
    try { await setGsImage(file, file.name); } catch (_) { return { error: 'decode' }; }
    db.setSetting('gsImage', file).catch(() => {});
    db.setSetting('gsImageName', file.name.slice(0, 120)).catch(() => {});
    gpuBgDirty = true;
    return { ok: true };
  },
  chooseVideo: async (file) => {
    if (!/^video\//.test(file.type) || !document.createElement('video').canPlayType(file.type)) return { error: 'videoType' };
    if (file.size > GS_VIDEO_MAX) return { error: 'videoSize' };
    try { await setGsVideo(file, file.name); } catch (_) { return { error: 'decode' }; }
    db.setSetting('gsVideo', file).catch(() => {});
    db.setSetting('gsVideoName', file.name.slice(0, 120)).catch(() => {});
    return { ok: true };
  },
  models,
  announce: (t) => announce(t),
};
let gpuBgDirty = true;

/** Fast mode (GPU) green screen options: colour key only; picture/video/colour/blur backgrounds. */
function fastGreenScreen() {
  const g = state.lab.greenscreen;
  if (!g || !g.on) return null;
  const src = g.bg === 'image' ? gsMedia.image : g.bg === 'video' ? gsMedia.video : null;
  if (src && fastGpu.gpu && (g.bg === 'video' || gpuBgDirty)) { fastGpu.gpu.setBackground(src); gpuBgDirty = false; }
  const person = g.key === 'person';
  if (person) maybeFastPersonMask();
  return {
    key: person ? 'person' : 'chroma',
    color: g.color, tolerance: g.tolerance / 100, softness: g.softness / 100, spill: g.spill / 100,
    wrap: (g.wrap == null ? 40 : g.wrap) / 100,
    // with a colour key a blurred backdrop would just be blurred green: use the colour there
    bg: (g.bg === 'blur' && !person) || ((g.bg === 'image' || g.bg === 'video') && !src) ? 'color' : g.bg, bgColor: g.bgColor,
  };
}

/**
 * Wave M: Fast mode person cutout. One PP-HumanSeg request at a time in the worker (192×192), smoothed
 * over frames here and uploaded as a texture; the GPU sharpens the edge at full size. Kept in memory
 * for this Live session only.
 */
async function maybeFastPersonMask() {
  if (fastGpu.segBusy || !fastGpu.gpu || models.status('pphumanseg').state !== 'ready') return;
  if (!fastGpu.segCanvas) fastGpu.segCanvas = makeCanvas(1, 1);
  const frame = grabFrame(el.liveVideo, fastGpu.segCanvas, 384);
  if (!frame) return;
  const token = L.token;
  fastGpu.segBusy = true;
  try {
    const r = await engine.personMask(frame);
    if (token !== L.token || !r || !fastGpu.gpu) return;
    const prev = fastGpu.segPrev;
    const m = r.mask;
    if (prev && prev.length === m.length) for (let i = 0; i < m.length; i++) m[i] = (prev[i] * 0.35 + m[i] * 0.65) | 0;
    fastGpu.segPrev = m;
    fastGpu.gpu.setPersonMask(m, r.size);
  } catch (_) { /* skip; next frame tries again */ } finally {
    fastGpu.segBusy = false;
  }
}

// ======================================================================================
// Wave K — Desktop app (installable PWA) and the Output window for Zoom & Discord
// ======================================================================================
// Service worker: the installed app starts and works offline. Not in ?debug=1 test runs, where
// it would serve cached files around Playwright's network mocks.
if ('serviceWorker' in navigator && !DEBUG && location.protocol === 'https:') {
  addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch((err) => console.warn('service worker', err)); });
}

const installUi = {
  header: document.getElementById('install-app'),
  dialogBtn: document.getElementById('calls-install'),
  state: document.getElementById('calls-install-state'),
  prompt: null,
};
const isInstalled = () => matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: window-controls-overlay)').matches
  || navigator.standalone === true;
function syncInstall() {
  const can = !!installUi.prompt && !isInstalled();
  installUi.header.hidden = !can;
  installUi.dialogBtn.hidden = !can;
  installUi.state.textContent = isInstalled() ? 'LensLab is installed.'
    : can ? '' : 'In Chrome or Edge, use the install icon in the address bar, or the browser menu → Install LensLab. In Safari on a Mac: File → Add to Dock.';
}
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installUi.prompt = e; syncInstall(); });
addEventListener('appinstalled', () => { installUi.prompt = null; syncInstall(); announce('LensLab is installed.'); });
async function installApp() {
  const p = installUi.prompt;
  if (!p) return;
  installUi.prompt = null;
  p.prompt();
  try { const r = await p.userChoice; if (r && r.outcome === 'accepted') announce('Installing LensLab.'); } catch (_) { /* ignore */ }
  syncInstall();
}
installUi.header.addEventListener('click', installApp);
installUi.dialogBtn.addEventListener('click', installApp);

const calls = { dialog: document.getElementById('calls-dialog'), open: document.getElementById('open-calls'), close: document.getElementById('calls-close') };
calls.open.addEventListener('click', () => { syncInstall(); calls.dialog.showModal(); calls.close.focus(); });
calls.close.addEventListener('click', () => calls.dialog.close());
calls.dialog.addEventListener('close', () => calls.open.focus());
syncInstall();

// Output window: the recorded Live canvas (no Compare, no X-ray), as a 30 fps stream for another
// window of this site. Unmirrored, which is what Zoom and Discord expect from a camera.
let outputStream = null;
window.lenslabOutput = {
  live: () => !!(L.open && L.firstFrame && L.resultCanvas),
  stream: () => {
    if (!L.open || !L.resultCanvas || typeof L.resultCanvas.captureStream !== 'function') return null;
    if (!outputStream || outputStream.getVideoTracks().every((t) => t.readyState === 'ended')) outputStream = L.resultCanvas.captureStream(30);
    return outputStream;
  },
};
const liveOutputBtn = document.getElementById('live-output');
liveOutputBtn.addEventListener('click', () => {
  const w = window.open('/output.html', 'lenslab-output', 'popup,width=1280,height=760');
  if (!w) { toast('Allow pop-ups for this site to open the Output Window.', { error: true }); return; }
  announce('Output Window opened. Capture it in OBS Studio and press Start Virtual Camera.');
});

// ======================================================================================
// Waves M–N — face & hand tracking (One Euro, MediaPipe Face Mesh + Hands), face effects, powers
// ======================================================================================
const meshT = new MeshTracker();
const handT = new HandTracker();
const meshTracks = new FaceTracks({ maxFaces: 3 });
const handTracks = newHandTracks();
const fastTracks = new FaceTracks({ maxFaces: 4 });
const faceFx = new FaceFx();
const handFx = new HandFx();
var objectTracks = newObjectTracks();                     // var: the camera reset above may run before this line
var objectFx = new ObjectFx();
state.faceMesh = false;                                   // "Detailed face tracking" (setting faceMesh)
L.meshFaces = [];
L.hands = [];
for (const t of [meshT, handT]) {
  t.addEventListener('state', () => {
    if (labPanel) labPanel.render();
    if (typeof renderEffects === 'function') renderEffects();
    if (t.state === 'ready' && state.photo && !L.open && t === meshT && state.lab.mesh.on) filtersChanged();
    if (t.state === 'error' && L.open) liveNote(t === meshT ? "Face tracking couldn't start on this device." : "Hand tracking couldn't start on this device.", 5000);
  });
}
const meshKinds = () => (state.lab.mesh.on ? state.lab.mesh.kinds || [] : []);
const handKinds = () => (state.lab.hands.on ? state.lab.hands.kinds || [] : []);
const meshOn = () => !!(state.faceMesh || meshKinds().length || (L.open && effectsWants('mesh')));
const meshReady = () => meshOn() && meshT.state === 'ready';
const meshFxOn = () => meshKinds().length > 0 && meshT.state === 'ready';
const handsOn = () => handKinds().length > 0 || (L.open && effectsWants('hands'));
const handsReady = () => handsOn() && handT.state === 'ready';
const meshFxOpts = (c) => ({ kinds: meshKinds(), strength: state.lab.mesh.strength / 100, w: c.width, h: c.height });
const handFxOpts = (c) => ({ kinds: handKinds(), strength: state.lab.hands.strength / 100, w: c.width, h: c.height });
/** Tracked faces / hands for this moment (normalized), or [] when stale. */
function liveMeshFaces() { return meshReady() && performance.now() - (L.meshAt || 0) < 600 ? (L.meshFaces || []) : []; }
function liveHands() { return handsReady() && performance.now() - (L.handsAt || 0) < 400 ? (L.hands || []) : []; }

function setTracking(on) {
  state.faceMesh = !!on;
  db.setSetting('faceMesh', state.faceMesh).catch(() => {});
  if (meshOn()) meshT.load();
  else { meshTracks.reset(); L.meshFaces = []; }
  if (labPanel) labPanel.render();
}

/**
 * Live: one MediaPipe request at a time, on new camera frames only. With both face and hand
 * tracking on, they take turns (odd/even camera frames) so the page stays smooth.
 */
function maybeTrack() {
  maybeStepObjects();                                     // Wave O: in the worker, not on the page
  const both = meshOn() && handsOn();
  const turn = both ? (L.vfSeq % 2 === 0 ? 'mesh' : 'hands') : meshOn() ? 'mesh' : handsOn() ? 'hands' : '';
  if (turn === 'mesh' || (both && handT.busy)) maybeStepMesh();
  if (turn === 'hands' || (both && meshT.busy)) maybeStepHands();
}
async function maybeStepMesh() {
  if (!meshReady() || meshT.busy) return;
  const v = el.liveVideo;
  if (!v.videoWidth || v.readyState < 2 || (L.vfOn && L.meshSeq === L.vfSeq)) return;
  L.meshSeq = L.vfSeq;
  const token = L.token;
  const raw = await meshT.detect(v);
  if (!raw || token !== L.token || !L.open) return;
  const aspect = v.videoWidth / v.videoHeight;
  L.meshFaces = meshTracks.update(raw.map((r) => meshDetection(r, aspect)), performance.now() / 1000);
  L.meshAt = performance.now();
}
async function maybeStepHands() {
  if (!handsReady() || handT.busy) return;
  const v = el.liveVideo;
  if (!v.videoWidth || v.readyState < 2 || (L.vfOn && L.handSeq === L.vfSeq)) return;
  L.handSeq = L.vfSeq;
  const token = L.token;
  const raw = await handT.detect(v);
  if (!raw || token !== L.token || !L.open) return;
  const aspect = v.videoWidth / v.videoHeight;
  L.hands = withGestures(handTracks.update(raw.map((r) => handDetection(r, aspect)), performance.now() / 1000), aspect);
  L.handsAt = performance.now();
}

// ---------- Wave O: Things (NanoDet-Plus objects in the worker) ----------
const objectKinds = () => (state.lab.objects && state.lab.objects.on ? state.lab.objects.kinds || [] : []);
const objectsWanted = () => objectKinds().length > 0 || (L.open && effectsWants('objects'));
const objectsReady = () => models.status('nanodet').state === 'ready';
const objectFxOpts = (c) => ({ kinds: objectKinds(), strength: (state.lab.objects ? state.lab.objects.strength : 90) / 100, w: c.width, h: c.height });
function liveObjects() { return objectsReady() && performance.now() - (L.objectsAt || 0) < 1500 ? (L.objects || []) : []; }
/** Ask for the object finder (3.8 MB, first time) and re-render when it arrives. */
function ensureObjects() {
  if (objectsReady()) return;
  models.ensure('nanodet').then(() => { filtersChanged(); if (typeof renderEffects === 'function') renderEffects(); },
    () => { if (typeof renderEffects === 'function') renderEffects(); if (L.open) liveNote("The object finder couldn't load. Check your connection.", 5000); });
}
/**
 * Live: one object request at a time, at most ~3 a second (the worker also runs the filters),
 * on a 416-px copy of the newest camera frame. Boxes are smoothed per object (One Euro).
 */
async function maybeStepObjects() {
  if (!objectsWanted() || !objectsReady() || L.objBusy || !state.engineReady) return;
  const now = performance.now();
  if (now - (L.objAt || 0) < (fastActive() ? 250 : 400)) return;
  const v = el.liveVideo;
  if (!v.videoWidth || v.readyState < 2) return;
  if (!L.objCanvas) L.objCanvas = makeCanvas(1, 1);
  const frame = grabFrame(v, L.objCanvas, 416);
  if (!frame) return;
  L.objBusy = true; L.objAt = now;
  const token = L.token;
  try {
    const found = await engine.detectObjects(frame, { timeoutMs: 6000 });
    if (!found || token !== L.token || !L.open) return;
    L.objects = objectTracks.update(found.map(objectDetection), performance.now() / 1000);
    L.objectsAt = performance.now();
  } catch (_) { /* next frame tries again */ } finally { L.objBusy = false; }
}

/**
 * Live: face effects and hand powers drawn on an overlay the size of the result canvas, then onto
 * it (so they are shown, recorded, sent to the Output Window, and kept by the shutter).
 */
function drawPageFx(target) {
  const on = meshFxOn() || (handKinds().length && handT.state === 'ready') || (objectKinds().length && objectsReady());
  if (!on) { L.fxHas = false; return false; }
  const w = target.width, h = target.height;
  if (!L.fxCanvas) L.fxCanvas = makeCanvas(1, 1);
  const c = L.fxCanvas;
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } else c.getContext('2d').clearRect(0, 0, w, h);
  const ctx = c.getContext('2d');
  let drew = false;
  if (meshFxOn()) drew = faceFx.draw(ctx, liveMeshFaces(), meshFxOpts(c)) || drew;
  if (handKinds().length && handT.state === 'ready') drew = handFx.draw(ctx, liveHands(), handFxOpts(c)) || drew;
  if (objectKinds().length && objectsReady()) drew = objectFx.draw(ctx, liveObjects(), objectFxOpts(c)) || drew;
  L.fxHas = drew;
  if (drew) target.getContext('2d').drawImage(c, 0, 0);
  return drew;
}
/** The overlay as it is now (for a photo taken in Live), or null. */
function fxSnapshot() {
  if (!L.fxHas || !L.fxCanvas) return null;
  return L.fxCanvas.getContext('2d').getImageData(0, 0, L.fxCanvas.width, L.fxCanvas.height);
}

/**
 * Studio: face effects on a still. A photo taken in Live keeps its effects layer (fxLayer, memory
 * only); other photos get the face effects placed once on each face found.
 */
function withMesh(imageData, { save = false } = {}) {
  const p = state.photo;
  if (!imageData || !p) return imageData;
  if (p.fxLayer && (meshKinds().length || handKinds().length || objectKinds().length)) {
    const c = imageDataToCanvas(imageData);
    c.getContext('2d').drawImage(imageDataToCanvas(p.fxLayer), 0, 0, c.width, c.height);
    return c.getContext('2d').getImageData(0, 0, c.width, c.height);
  }
  imageData = withObjects(imageData, { save });
  if (!meshKinds().length) return imageData;
  if (!p.meshFaces) {
    if (meshT.state !== 'ready') { meshT.load(); return imageData; }   // re-rendered when ready
    if (!p.meshPending && !save) {
      p.meshPending = true;
      const c = imageDataToCanvas(p.preview);
      meshT.detect(c, { still: true }).then((raw) => {
        p.meshPending = false;
        if (!raw || state.photo !== p) return;
        const aspect = p.preview.width / p.preview.height;
        p.meshFaces = raw.map((r) => meshDetection(r, aspect));
        filtersChanged();
      });
    }
    return imageData;
  }
  if (!p.meshFaces.length) return imageData;
  const c = imageDataToCanvas(imageData);
  faceFx.draw(c.getContext('2d'), p.meshFaces, { ...meshFxOpts(c), still: true, t: 1 });
  return c.getContext('2d').getImageData(0, 0, c.width, c.height);
}

/** Wave O: Things effects on a still — objects found once per photo (in the worker), then drawn. */
function withObjects(imageData, { save = false } = {}) {
  const p = state.photo;
  if (!objectKinds().length || !p) return imageData;
  if (!p.objects) {
    if (!objectsReady()) { ensureObjects(); return imageData; }
    if (!p.objectsPending && !save && state.engineReady) {
      p.objectsPending = true;
      engine.detectObjects(p.preview, { timeoutMs: 15000 }).then((found) => {
        p.objectsPending = false;
        if (state.photo !== p) return;
        p.objects = (found || []).map(objectDetection);
        filtersChanged();
      }, () => { p.objectsPending = false; p.objects = []; });
    }
    return imageData;
  }
  if (!p.objects.length) return imageData;
  const c = imageDataToCanvas(imageData);
  objectFx.draw(c.getContext('2d'), p.objects, { ...objectFxOpts(c), still: true, t: 1 });
  return c.getContext('2d').getImageData(0, 0, c.width, c.height);
}

// ---------- Wave M: quick effects bar (index.html #quickbar) ----------
var qb = {                                                // var: syncStageState may run before this line
  bar: document.getElementById('quickbar'),
  none: document.getElementById('qb-none'), fast: document.getElementById('qb-fast'),
  gs: document.getElementById('qb-gs'), face: document.getElementById('qb-face'), more: document.getElementById('qb-more'),
  prevStack: null,                                        // what "No filter" turns back on
};
const isNoFilter = () => state.editSide !== 'person' && state.stack.length === 1 && state.stack[0].style === 'none';
function syncQuickbar() {
  if (!qb || !qb.bar) return;
  qb.none.setAttribute('aria-pressed', String(isNoFilter()));
  qb.fast.hidden = !(L.open && fastGpu.supported);
  qb.fast.setAttribute('aria-pressed', String(!!(L.open && state.fast.on)));
  qb.gs.setAttribute('aria-pressed', String(!!state.lab.greenscreen.on));
  qb.face.setAttribute('aria-pressed', String(!!state.lab.mesh.on));
  renderEffects();
}
function labChanged(what) {
  labPanel.render();
  syncStageState();
  filtersChanged();
  if (what === 'greenscreen' || what === 'mesh') persistPrefs();
}
qb.none.addEventListener('click', () => {
  if (state.editSide === 'person') setEditSide('background', { quiet: true });
  if (isNoFilter()) {
    const back = qb.prevStack && qb.prevStack.length ? qb.prevStack : [{ style: DEFAULT_STYLE, strength: 100 }];
    state.stack = back.map((l) => ({ ...l }));
    qb.prevStack = null;
    announce(`Filters back on: ${orderText()}.`);
  } else {
    qb.prevStack = state.stack.map((l) => ({ ...l }));
    state.stack = [{ style: 'none', strength: 100 }];
    announce('No filter. Your real picture; Lab effects still work.');
  }
  state.selected = 0;
  state.shownGroup = styleOf(sel().style).group;
  renderFilters();
  filtersChanged();
});
qb.fast.addEventListener('click', () => {
  if (L.recorder) { liveNote("Fast mode can't change while recording."); return; }
  state.fast.on = !state.fast.on;
  fastApi.changed('on');
  labPanel.render();
  announce(`Fast mode ${state.fast.on ? 'on' : 'off'}.`);
});
qb.gs.addEventListener('click', () => {
  const g = state.lab.greenscreen;
  g.on = !g.on;
  if (g.on && g.key === 'person') models.ensure('pphumanseg').then(filtersChanged, () => { g.key = 'chroma'; labPanel.render(); filtersChanged(); });
  announce(`Green screen ${g.on ? 'on' : 'off'}.${g.on ? ' Adjust it in All effects.' : ''}`);
  labChanged('greenscreen');
});
qb.face.addEventListener('click', () => {
  const m = state.lab.mesh;
  m.on = !m.on;
  if (m.on && !(m.kinds || []).length) m.kinds = ['hearts'];
  if (m.on) meshT.load();
  announce(`Face effects ${m.on ? 'on' : 'off'}.${m.on ? ' Open your mouth or blink to see them react.' : ''}`);
  labChanged('mesh');
});
qb.more.addEventListener('click', () => {
  const wideSection = el.labSection.isConnected && !el.labSection.closest('[hidden]') && el.labSection.offsetParent !== null;
  if (wideSection) {
    labPanel.setSectionOpen(true);
    el.labSection.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    const t = document.getElementById('lab-section-toggle');
    if (t) t.focus({ preventScroll: true });
  } else {
    labPanel.openSheet(L.open ? el.liveLab : el.studioLab);
  }
});

// ======================================================================================
// Wave N — Photo Booth-style Live: simple mode (Effects · Shutter · Controls) and the Effects grid
// ======================================================================================
const CLASSIC = DEBUG && new URLSearchParams(location.search).get('classic') === '1';   // tests: Wave M start + full controls
var fx = {                                                // var: renderEffects may run before this line
  btn: document.getElementById('live-effects'), count: document.getElementById('live-effects-count'),
  more: document.getElementById('live-more'),
  dialog: document.getElementById('effects-dialog'), tabs: document.getElementById('effects-tabs'),
  grid: document.getElementById('effects-grid'), hint: document.getElementById('effects-hint'),
  clear: document.getElementById('effects-clear'), done: document.getElementById('effects-done'),
  page: 'cute', tiles: [], loop: 0, snaps: new Map(), snapAt: 0, snapBusy: false, tileCanvas: null,
};
L.advanced = CLASSIC;
const FILTER_PAGES = {
  looks: ['none', ...stylesInGroup('y2k').map((x) => x.id), ...stylesInGroup('retro').map((x) => x.id)],
  sketch: ['none', ...stylesInGroup('sketch').map((x) => x.id), ...stylesInGroup('draft').map((x) => x.id)],
};
const EXTRAS = [
  { id: 'blurbg', label: 'Blur background', hint: 'Keeps you sharp and blurs what’s behind you (6.2 MB person finder, first time).' },
  { id: 'greenscreen', label: 'Green screen', hint: 'Swap your background. Change colour or picture under Controls › Lab.' },
  { id: 'trails', label: 'Ghost trails', hint: 'Copies of you follow your moves.' },
  { id: 'grain', label: 'Living grain', hint: 'Film grain that moves like real film.' },
  { id: 'fast', label: 'Fast mode', hint: 'Smooth graphics-chip filters; turns your other filters off while on.' },
  { id: 'facemesh', label: 'Detailed tracking', hint: 'Steadier face tracking for stickers and masks (10 MB, first time).' },
];
const PAGES = [
  { id: 'cute', label: 'Cute', hint: 'Stickers that follow your face. Turn on as many as you like.' },
  { id: 'powers', label: 'Powers', hint: 'Hold your hands up to the camera. Point to draw, pinch for stars, open your hand for orbs and bubbles.' },
  { id: 'things', label: 'Things', hint: 'Show the camera a cup, a pet, a phone or a snack. Found on this device; nothing is sent.' },
  { id: 'glow', label: 'Glow', hint: 'Glowing effects that react when you open your mouth or blink.' },
  { id: 'looks', label: 'Y2K & Retro', hint: 'Photo looks. Tap to add or remove; up to 3 at once.' },
  { id: 'sketch', label: 'Sketch', hint: 'Drawing styles. Tap to add or remove; up to 3 at once.' },
  { id: 'extras', label: 'Extras', hint: 'Background and camera tricks.' },
];
/** Which tracker the open Effects page needs for its previews. */
function effectsWants(kind) {
  if (!fx || !fx.dialog || !fx.dialog.open) return false;
  return kind === 'mesh' ? fx.page === 'cute' || fx.page === 'glow' : kind === 'hands' ? fx.page === 'powers'
    : kind === 'objects' ? fx.page === 'things' : false;
}
function tileDefs(page) {
  if (page === 'cute') return MESH_CUTE.map((k) => ({ type: 'mesh', id: k, label: MESH_LABELS[k], hint: MESH_HINTS[k] }));
  if (page === 'glow') return MESH_GLOW.map((k) => ({ type: 'mesh', id: k, label: MESH_LABELS[k], hint: MESH_HINTS[k] }));
  if (page === 'powers') return HAND_KINDS.map((k) => ({ type: 'hand', id: k, label: HAND_LABELS[k], hint: HAND_HINTS[k] }));
  if (page === 'things') return OBJECT_KINDS.map((k) => ({ type: 'thing', id: k, label: OBJECT_LABELS[k], hint: OBJECT_HINTS[k] }));
  if (page === 'extras') return EXTRAS.map((x) => ({ type: 'extra', ...x }));
  return FILTER_PAGES[page].map((id) => ({ type: 'style', id, label: id === 'none' ? 'Normal' : getStyle(id).label, hint: getStyle(id).hint }));
}
function tileOn(t) {
  if (t.type === 'mesh') return meshKinds().includes(t.id);
  if (t.type === 'hand') return handKinds().includes(t.id);
  if (t.type === 'thing') return objectKinds().includes(t.id);
  if (t.type === 'style') return t.id === 'none' ? isNoFilter() : bgStack().some((l) => l.style === t.id);
  const lab = state.lab;
  return t.id === 'blurbg' ? !!(lab.greenscreen.on && lab.greenscreen.key === 'person' && lab.greenscreen.bg === 'blur')
    : t.id === 'greenscreen' ? !!(lab.greenscreen.on && !(lab.greenscreen.key === 'person' && lab.greenscreen.bg === 'blur'))
    : t.id === 'trails' ? !!lab.trails.on : t.id === 'grain' ? !!lab.grain.living
    : t.id === 'fast' ? !!state.fast.on : t.id === 'facemesh' ? !!state.faceMesh : false;
}
function activeCount() {
  const lab = state.lab;
  return (isNoFilter() ? 0 : bgStack().length) + meshKinds().length + handKinds().length + objectKinds().length
    + (lab.greenscreen.on ? 1 : 0) + (lab.trails.on ? 1 : 0) + (lab.grain.living ? 1 : 0) + (state.fast.on ? 1 : 0);
}

function buildTabs() {
  fx.tabs.replaceChildren(...PAGES.map((p) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'effects__tab'; b.id = `effects-tab-${p.id}`; b.setAttribute('role', 'tab');
    b.setAttribute('aria-controls', 'effects-grid'); b.textContent = p.label;
    b.addEventListener('click', () => showEffectsPage(p.id, { focusTab: true }));
    return b;
  }));
  fx.tabs.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const i = PAGES.findIndex((p) => p.id === fx.page);
    const n = PAGES[(i + (e.key === 'ArrowRight' ? 1 : PAGES.length - 1)) % PAGES.length];
    e.preventDefault();
    showEffectsPage(n.id, { focusTab: true });
  });
}
function showEffectsPage(id, { focusTab = false } = {}) {
  fx.page = id;
  const page = PAGES.find((p) => p.id === id);
  for (const p of PAGES) {
    const b = document.getElementById(`effects-tab-${p.id}`);
    b.setAttribute('aria-selected', String(p.id === id));
    b.tabIndex = p.id === id ? 0 : -1;
    if (p.id === id && focusTab) b.focus();
  }
  fx.grid.setAttribute('aria-labelledby', `effects-tab-${id}`);
  fx.tiles = tileDefs(id).map((t) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = `fx-tile fx-tile--${t.type}`; b.id = `fx-${t.type}-${t.id}`;
    b.setAttribute('aria-describedby', `fx-${t.type}-${t.id}-hint`);
    const view = document.createElement(t.type === 'extra' ? 'span' : 'canvas');
    view.className = `fx-tile__view${t.type === 'extra' ? ` fx-tile__icon fx-tile__icon--${t.id}` : ''}`;
    if (t.type !== 'extra') { view.width = 192; view.height = 144; view.setAttribute('aria-hidden', 'true'); }
    const name = document.createElement('span'); name.className = 'fx-tile__name'; name.textContent = t.label;
    const hint = document.createElement('span'); hint.className = 'visually-hidden'; hint.id = `fx-${t.type}-${t.id}-hint`; hint.textContent = t.hint || '';
    b.append(view, name, hint);
    b.addEventListener('click', () => toggleTile(t));
    t.el = b; t.view = view;
    if (t.type === 'mesh') t.fx = new FaceFx();
    if (t.type === 'hand') t.fx = new HandFx();
    if (t.type === 'thing') t.fx = new ObjectFx();
    return t;
  });
  fx.grid.replaceChildren(...fx.tiles.map((t) => t.el));
  fx.snapAt = 0;
  if (id === 'cute' || id === 'glow') meshT.load();
  if (id === 'powers') handT.load();
  if (id === 'things') ensureObjects();
  renderEffects();
  fx.hintBase = page.hint;
}
function renderEffects() {
  if (!fx) return;
  const n = activeCount();
  if (fx.count) { fx.count.hidden = n === 0; fx.count.textContent = String(n); }
  if (fx.btn) fx.btn.setAttribute('aria-label', n ? `Effects, ${n} on` : 'Effects');
  if (!fx.dialog || !fx.dialog.open) return;
  for (const t of fx.tiles) t.el.setAttribute('aria-pressed', String(tileOn(t)));
  const page = PAGES.find((p) => p.id === fx.page);
  const tracker = fx.page === 'powers' ? handT : (fx.page === 'cute' || fx.page === 'glow') ? meshT : null;
  let note = page.hint;
  if (tracker && tracker.state === 'loading') note = fx.page === 'powers' ? 'Loading hand tracking (about 13 MB, first time only)…' : 'Loading face tracking (about 10 MB, first time only)…';
  if (tracker && tracker.state === 'error') note = fx.page === 'powers' ? "Hand tracking couldn't start on this device." : "Face tracking couldn't start on this device.";
  if (fx.page === 'things') {
    const m = models.status('nanodet');
    if (m.state === 'loading') note = `Loading the object finder (about 3.8 MB, first time only)… ${m.total ? Math.round((100 * m.loaded) / m.total) : 0}%`;
    else if (m.state === 'failed') note = "The object finder couldn't load. Check your connection and open Things again.";
  }
  if (fx.hint.textContent !== note) fx.hint.textContent = note;
}
function afterEffectChange(what) {
  labPanel.render();
  syncStageState();
  renderFilters();
  filtersChanged();
  persistPrefs();
  renderEffects();
  if (what === 'fast') syncFastUi();
}
function toggleTile(t) {
  const on = !tileOn(t);
  if (t.type === 'style') {
    if (state.editSide === 'person') setEditSide('background', { quiet: true });
    if (t.id === 'none') state.stack = [{ style: 'none', strength: 100 }];
    else if (!on) {
      state.stack = state.stack.filter((l) => l.style !== t.id);
      if (!state.stack.length) state.stack = [{ style: 'none', strength: 100 }];
    } else if (isNoFilter()) state.stack = [{ style: t.id, strength: 100 }];
    else if (state.stack.length >= MAX_LAYERS) { announce(COPY.limit); fx.hint.textContent = 'Up to 3 filters at once. Tap one to remove it first.'; return; }
    else {
      const layer = { style: t.id, strength: 100 };
      const top = state.stack[state.stack.length - 1];
      if (top.style === 'polaroid' && t.id !== 'polaroid') state.stack.splice(state.stack.length - 1, 0, layer); else state.stack.push(layer);
    }
    state.selected = Math.max(0, state.stack.findIndex((l) => l.style === t.id));
    state.shownGroup = styleOf(sel().style).group;
    if (state.fast.on && on) { state.fast.on = false; fastApi.changed('on'); }
    announce(t.id === 'none' ? 'Normal. No filter.' : `${t.label} ${on ? 'on' : 'off'}.`);
    afterEffectChange('style');
    return;
  }
  if (t.type === 'mesh' || t.type === 'hand') {
    const b = t.type === 'mesh' ? state.lab.mesh : state.lab.hands;
    const set = new Set(b.kinds || []);
    if (on) set.add(t.id); else set.delete(t.id);
    b.kinds = [...set];
    b.on = b.kinds.length > 0;
    if (on) (t.type === 'mesh' ? meshT : handT).load();
    announce(`${t.label} ${on ? 'on' : 'off'}.`);
    afterEffectChange(t.type === 'mesh' ? 'mesh' : 'hands');
    return;
  }
  if (t.type === 'thing') {
    const b = state.lab.objects;
    const set = new Set(b.kinds || []);
    if (on) set.add(t.id); else set.delete(t.id);
    b.kinds = [...set];
    b.on = b.kinds.length > 0;
    if (on) ensureObjects();
    announce(`${t.label} ${on ? 'on' : 'off'}.`);
    afterEffectChange('objects');
    return;
  }
  const lab = state.lab, g = lab.greenscreen;
  if (t.id === 'blurbg' || t.id === 'greenscreen') {
    if (on) {
      g.on = true;
      if (t.id === 'blurbg') { g.key = 'person'; g.bg = 'blur'; }
      else if (g.key === 'person' && g.bg === 'blur') { g.key = 'chroma'; g.bg = 'color'; }
      if (g.key === 'person') models.ensure('pphumanseg').then(filtersChanged, () => { g.on = false; afterEffectChange('greenscreen'); liveNote("The person finder couldn't load. Check your connection.", 5000); });
    } else g.on = false;
  } else if (t.id === 'trails') lab.trails.on = on;
  else if (t.id === 'grain') lab.grain.living = on;
  else if (t.id === 'facemesh') setTracking(on);
  else if (t.id === 'fast') {
    if (L.recorder) { liveNote("Fast mode can't change while recording."); return; }
    state.fast.on = on;
    fastApi.changed('on');
  }
  announce(`${t.label} ${on ? 'on' : 'off'}.`);
  afterEffectChange(t.id === 'fast' ? 'fast' : 'lab');
}
function clearAllEffects() {
  if (state.editSide === 'person') setEditSide('background', { quiet: true });
  state.stack = [{ style: 'none', strength: 100 }];
  state.selected = 0;
  state.shownGroup = 'original';
  const lab = state.lab;
  lab.mesh.kinds = []; lab.mesh.on = false; lab.hands.kinds = []; lab.hands.on = false;
  lab.objects.kinds = []; lab.objects.on = false; objectFx.reset();
  lab.greenscreen.on = false; lab.trails.on = false; lab.grain.living = false; lab.overlays.on = false;
  lab.split.on = false; onSplitChanged();
  lab.view = 'final';
  if (state.fast.on && !L.recorder) { state.fast.on = false; fastApi.changed('on'); }
  handFx.reset(); faceFx.reset();
  announce('All effects off. Normal camera.');
  afterEffectChange('fast');
}

/** Tile previews while the grid is open: the camera with each effect, ~15 frames a second. */
function effectsLoop() {
  if (!fx.dialog.open || !L.open) { fx.loop = 0; return; }
  fx.loop = requestAnimationFrame(effectsLoop);
  const now = performance.now();
  if (now - (fx.lastDraw || 0) < 66) return;
  fx.lastDraw = now;
  const v = el.liveVideo;
  if (!v.videoWidth) return;
  const mirror = L.facing === 'user';
  const faces = liveMeshFaces(), hands = liveHands(), things = liveObjects();
  for (const t of fx.tiles) {
    if (t.type === 'extra' || !t.view.getContext) continue;
    const c = t.view, ctx = c.getContext('2d');
    // cover-fit the camera frame into the tile; effects use the same mapping
    const s = Math.max(c.width / v.videoWidth, c.height / v.videoHeight);
    const dw = v.videoWidth * s, dh = v.videoHeight * s, ox = (c.width - dw) / 2, oy = (c.height - dh) / 2;
    ctx.save();
    if (mirror) { ctx.translate(c.width, 0); ctx.scale(-1, 1); }
    if (t.type === 'style') {
      const snap = fx.snaps.get(t.id);
      if (t.id === 'none' || !snap) ctx.drawImage(v, ox, oy, dw, dh);
      else ctx.drawImage(snap, 0, 0, c.width, c.height);
    } else {
      ctx.drawImage(v, ox, oy, dw, dh);
      ctx.translate(ox, oy);
      const opts = { kinds: [t.id], strength: 1, w: dw, h: dh };
      if (t.type === 'mesh') t.fx.draw(ctx, faces, opts);
      else if (t.type === 'thing') t.fx.draw(ctx, things, opts);
      else t.fx.draw(ctx, hands, opts);
    }
    ctx.restore();
  }
  if ((fx.page === 'looks' || fx.page === 'sketch') && now - fx.snapAt > 2000 && !fx.snapBusy && state.engineReady) refreshSnaps();
}
/** Filter tiles: one small frame through each style in the worker, every 2 s while the page is shown. */
async function refreshSnaps() {
  fx.snapBusy = true;
  fx.snapAt = performance.now();
  try {
    if (!fx.tileCanvas) fx.tileCanvas = makeCanvas(1, 1);
    const frame = grabFrame(el.liveVideo, fx.tileCanvas, 240);
    if (!frame) return;
    for (const t of fx.tiles) {
      if (t.type !== 'style' || t.id === 'none' || !fx.dialog.open) continue;
      try {
        const out = await engine.render(t.id, cleanParams(t.id, {}), frame, { supersede: false, timeoutMs: 4000 });
        const c = fx.snaps.get(t.id) || makeCanvas(out.width, out.height);
        if (c.width !== out.width || c.height !== out.height) { c.width = out.width; c.height = out.height; }
        c.getContext('2d').putImageData(out, 0, 0);
        fx.snaps.set(t.id, c);
      } catch (_) { /* keep the last preview */ }
    }
  } finally { fx.snapBusy = false; }
}

function openEffects() {
  if (!L.open || fx.dialog.open) return;
  fx.dialog.showModal();
  fx.btn.setAttribute('aria-expanded', 'true');
  showEffectsPage(fx.page);
  const first = fx.grid.querySelector('.fx-tile');
  (first || fx.done).focus();
  if (!fx.loop) fx.loop = requestAnimationFrame(effectsLoop);
}
function closeEffects({ restoreFocus = true } = {}) {
  if (!fx.dialog || !fx.dialog.open) return;
  fx.dialog.close();
}
fx.dialog.addEventListener('close', () => {
  fx.btn.setAttribute('aria-expanded', 'false');
  for (const t of fx.tiles) if (t.fx) t.fx.reset();
  if (L.open && !fx.btn.hidden) fx.btn.focus();
  renderEffects();
});
fx.btn.addEventListener('click', openEffects);
fx.done.addEventListener('click', () => closeEffects());
fx.clear.addEventListener('click', clearAllEffects);
buildTabs();

/** Simple (Photo Booth) vs full controls in Live; remembered. */
function setLiveAdvanced(on, { save = true } = {}) {
  L.advanced = !!on;
  el.live.classList.toggle('is-simple', !L.advanced);
  fx.more.setAttribute('aria-pressed', String(L.advanced));
  fx.more.querySelector('.live__more-text').textContent = L.advanced ? 'Simple' : 'Controls';
  fx.more.setAttribute('aria-label', L.advanced ? 'Simple view' : 'Show all controls');
  fx.btn.hidden = L.advanced;
  if (!L.advanced) { if (labPanel) labPanel.closeSheet(); if (L.adjustOpen) { L.adjustOpen = false; applyAdjustLayout(); } }
  if (save && !CLASSIC) db.setSetting('liveAdvanced', L.advanced).catch(() => {});
}
fx.more.addEventListener('click', () => {
  setLiveAdvanced(!L.advanced);
  announce(L.advanced ? 'All controls shown: filters, sliders and the Lab.' : 'Simple view.');
});
setLiveAdvanced(L.advanced, { save: false });

if (DEBUG) Object.assign(globalThis.__sketchStudio, { meshT, handT, fastGpu, liveMeshFaces, faceFx, handFx, objectFx, liveObjects, models });   // Waves M–N test hooks

const meshApi = {
  tracking: () => ({ on: meshOn(), state: meshT.state, error: meshT.error }),
  setTracking,
  hands: () => ({ state: handT.state, error: handT.error }),
  loadHands: () => handT.load(),
  objects: () => models.status('nanodet'),
  loadObjects: () => ensureObjects(),
  context: () => ({ live: L.open }),
  announce,
};

labPanel = createLabPanel({
  section: el.labSection,
  sheet: el.labSheet,
  buttons: [el.studioLab, el.liveLab],
  getLab: () => state.lab,
  announce,
  isWide: () => WIDE_MQ.matches,
  context: () => ({
    photo: !state.live.open,                                  // the Studio shows a still photo
    grainStyles: bgStack().concat(state.lab.split.on ? personStack() : []).some((l) => GRAIN_STYLES.includes(l.style)),
    capturedTrail: !state.live.open && !!(state.photo && state.photo.trail),
    recording: !!state.live.recorder,
  }),
  models,
  h3: h3Api,
  fast: fastApi,
  gs: gsApi,
  mesh: meshApi,
  onChange: (lab, what) => {
    if (what === 'mesh' && lab.mesh.on) meshT.load();
    if (what === 'hands' && lab.hands.on) handT.load();
    if (what === 'objects' && lab.objects.on) ensureObjects();
    if (typeof renderEffects === 'function') renderEffects();
    if (what === 'split') onSplitChanged();
    if (what === 'split' || what === 'overlays') { state.hints = { noPerson: false, noFace: false }; renderBadges(); }
    syncStageState();
    filtersChanged();                                         // Studio re-renders; Live uses it next frame
  },
  onSectionToggle: (open) => { db.setSetting('labOpen', open).catch(() => {}); },
  beforeSheetOpen: () => { if (state.live.adjustOpen) { state.live.adjustOpen = false; applyAdjustLayout(); } },
});
WIDE_MQ.addEventListener('change', () => labPanel.place());

/**
 * Wave N: every visit starts like a camera app — No filter and every effect off. Slider memory,
 * green screen colours, masks and other preferences stay as they were.
 */
function freshStart() {
  state.stack = [{ style: 'none', strength: 100 }];
  state.selected = 0;
  state.shownGroup = 'original';
  state.otherStack = [];
  if (state.editSide === 'person') state.editSide = 'background';
  const lab = state.lab;
  lab.split.on = false; lab.trails.on = false; lab.overlays.on = false; lab.grain.living = false;
  lab.greenscreen.on = false; lab.mesh.on = false; lab.mesh.kinds = []; lab.hands.on = false; lab.hands.kinds = [];
  lab.objects.on = false; lab.objects.kinds = [];
  lab.view = 'final';
  state.fast.on = false;
  onSplitChanged();
  renderFilters();
  labPanel.render();
}

// ---------- startup ----------
async function init() {
  renderFilters();
  try {
    state.settings = await db.getSettings();
    restorePrefs(state.settings);
    restoreFast(state.settings.fast);                    // Wave I
    state.faceMesh = state.settings.faceMesh === true;   // Wave M
    if (!CLASSIC) { freshStart(); setLiveAdvanced(state.settings.liveAdvanced === true, { save: false }); }   // Wave N
    if (meshOn()) meshT.load();
    restoreGsMedia(state.settings).then(() => { labPanel.render(); if (state.lab.greenscreen.on) filtersChanged(); });   // Wave K
    if (state.lab.greenscreen.on && state.lab.greenscreen.key === 'person') models.ensure('pphumanseg').then(filtersChanged, () => { state.lab.greenscreen.key = 'chroma'; labPanel.render(); });
    if (state.fast.on && state.fast.mask.on) models.ensure('yunet').catch(() => { state.fast.mask.on = false; labPanel.render(); });
    if (state.settings.labOpen === true) labPanel.setSectionOpen(true);
    // Finders switched on last time load quietly from the browser cache (H-D7).
    if (state.lab.split.on) models.ensure('pphumanseg').then(filtersChanged, () => { state.lab.split.on = false; onSplitChanged(); labPanel.render(); });
    if (state.lab.overlays.on) models.ensure('yunet').then(filtersChanged, () => { state.lab.overlays.on = false; labPanel.render(); });
  } catch (err) {
    if (err.name === 'UnavailableError') el.galleryNote.textContent = COPY.unavailable;
  }
  refreshCount();
  if (location.hash === '#gallery') showView('gallery');
}
init();

// Exposed for debugging in DevTools console (no secrets here).
export { engine, state, MAX_SAVE_EDGE };
