// src/scene.js — the Scene model (owner: web-platform-engineer)
// docs/architecture.md §3, docs/handoffs/H-contract.md §0, §3b, §6 (H-D4).
//
// A Scene is the one data shape for a photo edit, a Live session, a saved gallery item and a recipe:
//   { app:'lenslab', v:1,
//     layers:   [{style, params:{detail, contrast, mode?, stampText?}, strength}]  1–3, bottom → top
//     split:    {on, subject:[layers], feather, bg}    Person & background (H2; bg: Wave J)
//     trails:   {on, kind, decay, strength}            Ghost trails (H2)
//     overlays: {on, kind, strength}                   Face sparkle (H2)
//     grain:    {living}                               Living grain (H1)
//     mesh:     {on, kinds[], strength}                Face effects + cute stickers (Waves M–N; drawn on the page)
//     hands:    {on, kinds[], strength}                Hand powers (Wave N; drawn on the page, Live)
//     objects:  {on, kinds[], strength}                Things effects on found objects (Wave O; page-drawn)
//     view:     'final' | 'edges' | 'luma' }           X-ray (H1; never saved, recorded or shared)
// Missing blocks = off, so every older saved item / stack is a valid Scene.
//
// The UI keeps an editable "look": the stack(s) as [{style, strength}] plus slider memory per
// style and per side ({background:{…}, person:{…}}, H-D4). buildScene()/readScene() convert.
// Pure module: no DOM, no IndexedDB; importable by node tests.

import { getStyle, STYLES } from './style-catalog.js';
import { MESH_KINDS as FACE_KINDS } from './mesh-fx.js';
import { HAND_KINDS as POWER_KINDS } from './hand-fx.js';
import { OBJECT_KINDS as THING_KINDS } from './object-fx.js';

export const APP = 'lenslab';
export const SCENE_VERSION = 1;
export const MAX_LAYERS = 3;
export const VIEWS = Object.freeze(['final', 'edges', 'luma']);
export const TRAIL_KINDS = Object.freeze(['ghost', 'neon', 'sketch']);
export const OVERLAY_KINDS = Object.freeze(['starburst', 'pixel', 'frame', 'spotlight',
  // Wave J: procedural kinds (src/fx/overlays.js)
  'wings', 'badges', 'viewfinder', 'streak', 'target', 'meters', 'scan', 'visor']);
/** Wave K: green screen keying and background sources (src/fx/greenscreen.js). */
export const GS_KEYS = Object.freeze(['chroma', 'person']);
/** Wave M: face mesh effects (src/mesh-fx.js). */
export const MESH_KINDS = FACE_KINDS;
export const HAND_KINDS = POWER_KINDS;
export const OBJECT_KINDS = THING_KINDS;
export const GS_BGS = Object.freeze(['blur', 'color', 'image', 'video']);
/** Wave J: what Person & background does to the background (src/fx/segment.js). */
export const BG_TREATMENTS = Object.freeze(['none', 'dim', 'mono', 'scan']);
export const SIDES = Object.freeze(['background', 'person']);
/** Styles with grain / noise / dots / scan lines that Living grain animates (H-contract §1b, flows §7.14). */
export const GRAIN_STYLES = Object.freeze(['digicam', 'sepia', 'vhs', 'noir', 'glitch', 'halftone', 'webcam', 'stipple']);   // O-H1: Polaroid paper grain stays still

/** Feature blocks with their defaults: every feature off (contract §0). */
export const FEATURE_DEFAULTS = Object.freeze({
  split: Object.freeze({ on: false, subject: Object.freeze([]), feather: 50, bg: 'none' }),
  trails: Object.freeze({ on: false, kind: 'neon', decay: 60, strength: 70 }),
  overlays: Object.freeze({ on: false, kind: 'starburst', strength: 80 }),
  grain: Object.freeze({ living: false }),
  mesh: Object.freeze({ on: false, kinds: Object.freeze([]), strength: 85 }),
  hands: Object.freeze({ on: false, kinds: Object.freeze([]), strength: 90 }),
  objects: Object.freeze({ on: false, kinds: Object.freeze([]), strength: 90 }),
  greenscreen: Object.freeze({ on: false, key: 'chroma', color: '#00b140', tolerance: 40, softness: 30, spill: 50,
    wrap: 40, bg: 'color', bgColor: '#2b6cff', filterBg: true }),
});

const isObj = (v) => v != null && typeof v === 'object' && !Array.isArray(v);
const clamp100 = (v, d = 50) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : d;
};
const clone = (v) => JSON.parse(JSON.stringify(v));

/** Default feature blocks (fresh copies). */
export function defaultLab() {
  return {
    split: { on: false, subject: [], feather: 50, bg: 'none' },
    trails: { ...FEATURE_DEFAULTS.trails },
    overlays: { ...FEATURE_DEFAULTS.overlays },
    grain: { living: false },
    mesh: { on: false, kinds: [], strength: 85 },
    hands: { on: false, kinds: [], strength: 90 },
    objects: { on: false, kinds: [], strength: 90 },
    greenscreen: { ...FEATURE_DEFAULTS.greenscreen },
    view: 'final',
  };
}

export function defaultScene() {
  return { app: APP, v: SCENE_VERSION, layers: [{ style: 'pencil', params: { detail: 50, contrast: 50 }, strength: 100 }], ...defaultLab() };
}

// ---------- params ----------
/** Clean slider params for a style: detail/contrast 0–100, mode only if the style has it. */
export function cleanParams(styleId, params) {
  const s = getStyle(styleId);
  const p = isObj(params) ? params : {};
  const out = { detail: clamp100(p.detail), contrast: clamp100(p.contrast) };
  if (s && s.modes) out.mode = s.modes.some((m) => m.value === p.mode) ? p.mode : s.modes[0].value;
  if (styleId === 'digicam' && typeof p.stampText === 'string' && p.stampText.length <= 16) out.stampText = p.stampText;
  return out;
}

/** Empty per-side slider memory. */
export function emptyStyleParams() { return { background: {}, person: {} }; }

/**
 * Per-side slider memory (H-D4). Accepts the Wave H shape {background:{id:{…}}, person:{…}} or the
 * Wave F/G flat shape {id:{…}} (= background). Unknown styles are dropped.
 */
export function migrateStyleParams(input) {
  const out = emptyStyleParams();
  if (!isObj(input)) return out;
  const perSide = isObj(input.background) || isObj(input.person);
  const sides = perSide ? { background: input.background, person: input.person } : { background: input };
  for (const side of SIDES) {
    const src = sides[side];
    if (!isObj(src)) continue;
    for (const [id, v] of Object.entries(src)) {
      if (getStyle(id) && isObj(v)) out[side][id] = cleanParams(id, v);
    }
  }
  return out;
}

// ---------- layers ----------
/**
 * Lenient layer clean-up (settings, Edit Again): known styles only, unique per side, ≤ 3,
 * Polaroid on top (background) or removed (person side, H-D10); never empty for the background.
 * Input items may be {style, strength} or full layers with params (params are kept, cleaned).
 */
export function normalizeLayers(layers, { side = 'background' } = {}) {
  const seen = new Set();
  let out = [];
  for (const l of Array.isArray(layers) ? layers : []) {
    if (!isObj(l) || !getStyle(l.style) || seen.has(l.style)) continue;
    if (side === 'person' && l.style === 'polaroid') continue;
    seen.add(l.style);
    const layer = { style: l.style, strength: l.strength == null ? 100 : clamp100(l.strength, 100) };
    if (isObj(l.params)) layer.params = cleanParams(l.style, l.params);
    out.push(layer);
  }
  out = out.slice(-MAX_LAYERS);
  const p = out.findIndex((l) => l.style === 'polaroid');
  if (p >= 0 && p !== out.length - 1) out.push(out.splice(p, 1)[0]);
  if (!out.length && side === 'background') out = [{ style: 'pencil', strength: 100 }];
  return out;
}

// ---------- feature blocks ----------
function cleanLab(scene) {
  const lab = defaultLab();
  const s = isObj(scene) ? scene : {};
  if (isObj(s.split)) {
    lab.split.on = s.split.on === true;
    lab.split.feather = clamp100(s.split.feather, 50);
    if (BG_TREATMENTS.includes(s.split.bg)) lab.split.bg = s.split.bg;
    lab.split.subject = normalizeLayers(s.split.subject, { side: 'person' });
  }
  if (isObj(s.trails)) {
    lab.trails.on = s.trails.on === true;
    if (TRAIL_KINDS.includes(s.trails.kind)) lab.trails.kind = s.trails.kind;
    lab.trails.decay = clamp100(s.trails.decay, FEATURE_DEFAULTS.trails.decay);
    lab.trails.strength = clamp100(s.trails.strength, FEATURE_DEFAULTS.trails.strength);
  }
  if (isObj(s.overlays)) {
    lab.overlays.on = s.overlays.on === true;
    if (OVERLAY_KINDS.includes(s.overlays.kind)) lab.overlays.kind = s.overlays.kind;
    lab.overlays.strength = clamp100(s.overlays.strength, FEATURE_DEFAULTS.overlays.strength);
  }
  if (isObj(s.grain)) lab.grain.living = s.grain.living === true;
  if (isObj(s.mesh)) {
    // Wave N: several at once (kinds); Wave M saved a single kind
    const ks = Array.isArray(s.mesh.kinds) ? s.mesh.kinds : MESH_KINDS.includes(s.mesh.kind) ? [s.mesh.kind] : [];
    lab.mesh.kinds = [...new Set(ks.filter((k) => MESH_KINDS.includes(k)))];
    lab.mesh.on = s.mesh.on === true && lab.mesh.kinds.length > 0;
    lab.mesh.strength = clamp100(s.mesh.strength, FEATURE_DEFAULTS.mesh.strength);
  }
  if (isObj(s.hands)) {
    const ks = Array.isArray(s.hands.kinds) ? s.hands.kinds : [];
    lab.hands.kinds = [...new Set(ks.filter((k) => HAND_KINDS.includes(k)))];
    lab.hands.on = s.hands.on === true && lab.hands.kinds.length > 0;
    lab.hands.strength = clamp100(s.hands.strength, FEATURE_DEFAULTS.hands.strength);
  }
  if (isObj(s.objects)) {
    const ks = Array.isArray(s.objects.kinds) ? s.objects.kinds : [];
    lab.objects.kinds = [...new Set(ks.filter((k) => OBJECT_KINDS.includes(k)))];
    lab.objects.on = s.objects.on === true && lab.objects.kinds.length > 0;
    lab.objects.strength = clamp100(s.objects.strength, FEATURE_DEFAULTS.objects.strength);
  }
  if (isObj(s.greenscreen)) {
    const g = s.greenscreen, d = FEATURE_DEFAULTS.greenscreen;
    const hex = (v, def) => (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v.toLowerCase() : def);
    lab.greenscreen = {
      on: g.on === true,
      key: GS_KEYS.includes(g.key) ? g.key : d.key,
      color: hex(g.color, d.color),
      tolerance: clamp100(g.tolerance, d.tolerance), softness: clamp100(g.softness, d.softness), spill: clamp100(g.spill, d.spill),
      wrap: clamp100(g.wrap, d.wrap),
      bg: GS_BGS.includes(g.bg) ? g.bg : d.bg,
      bgColor: hex(g.bgColor, d.bgColor),
      filterBg: g.filterBg !== false,
    };
  }
  if (VIEWS.includes(s.view)) lab.view = s.view;
  if (!lab.split.subject.length) lab.split.on = false;
  return lab;
}

/** Number of Lab effects that are on (for "Lab · n"). X-ray counts while it is on. */
export function countEffects(lab) {
  if (!isObj(lab)) return 0;
  return (lab.split && lab.split.on ? 1 : 0) + (lab.trails && lab.trails.on ? 1 : 0)
    + (lab.overlays && lab.overlays.on ? 1 : 0) + (lab.grain && lab.grain.living ? 1 : 0)
    + (lab.view && lab.view !== 'final' ? 1 : 0) + (lab.greenscreen && lab.greenscreen.on ? 1 : 0)
    + (lab.mesh && lab.mesh.on ? 1 : 0) + (lab.hands && lab.hands.on ? 1 : 0) + (lab.objects && lab.objects.on ? 1 : 0);
}

/** True when the scene only needs the plain stack (every feature off, view final). */
export function isPlainScene(scene) {
  return !(scene.split && scene.split.on) && !(scene.trails && scene.trails.on)
    && !(scene.overlays && scene.overlays.on) && !(scene.grain && scene.grain.living)
    && (!scene.view || scene.view === 'final') && !(scene.greenscreen && scene.greenscreen.on);
}

// ---------- migrate / normalise ----------
/**
 * Lenient: turn anything we have ever stored into a Scene (never throws).
 * Accepts a Scene, {layers}, a gallery record ({style, params} / {layers} / {scene}),
 * or a Wave G settings pair ({stack, styleParams}).
 */
export function migrateScene(input, { styleParams } = {}) {
  let src = isObj(input) ? input : {};
  if (isObj(src.scene)) src = src.scene;                       // gallery record with scene
  let layers = src.layers;
  if (!Array.isArray(layers) && Array.isArray(src.stack)) layers = src.stack;          // Wave G settings
  if (!Array.isArray(layers) && getStyle(src.style)) layers = [{ style: src.style, params: src.params, strength: 100 }];
  const sp = migrateStyleParams(styleParams);
  const clean = normalizeLayers(layers).map((l) => ({
    style: l.style,
    params: l.params || cleanParams(l.style, sp.background[l.style]),
    strength: l.strength,
  }));
  const lab = cleanLab(src);
  lab.split.subject = lab.split.subject.map((l) => ({
    style: l.style, params: l.params || cleanParams(l.style, sp.person[l.style]), strength: l.strength,
  }));
  return { app: APP, v: SCENE_VERSION, layers: clean, ...lab };
}

/** Scene minus view (saves, recipes, settings: X-ray is never stored — flows §7.6). */
export function withoutView(scene) {
  const out = clone(scene);
  delete out.view;
  return out;
}

// ---------- look <-> scene ----------
/**
 * Build a Scene from the UI's editable look.
 * look = { stack:[{style,strength}], person:[{style,strength}], styleParams:{background,person}, lab }
 * stamp = Digicam stamp text for this image ('' → none).
 */
export function buildScene(look, { stamp = '' } = {}) {
  const sp = migrateStyleParams(look.styleParams);
  const toLayers = (stack, side) => stack.map((l) => {
    const params = cleanParams(l.style, sp[side][l.style]);
    if (l.style === 'digicam' && params.mode === 'stamp' && stamp) params.stampText = stamp;
    else delete params.stampText;
    return { style: l.style, params, strength: l.strength };
  });
  const lab = look.lab || defaultLab();
  return {
    app: APP, v: SCENE_VERSION,
    layers: toLayers(look.stack, 'background'),
    split: { on: !!lab.split.on, subject: toLayers(look.person || [], 'person'), feather: lab.split.feather,
      bg: BG_TREATMENTS.includes(lab.split.bg) ? lab.split.bg : 'none' },
    trails: { ...lab.trails },
    overlays: { ...lab.overlays },
    grain: { living: !!lab.grain.living },
    mesh: { on: !!(lab.mesh && lab.mesh.on), kinds: [...((lab.mesh && lab.mesh.kinds) || [])], strength: lab.mesh ? lab.mesh.strength : 85 },
    hands: { on: !!(lab.hands && lab.hands.on), kinds: [...((lab.hands && lab.hands.kinds) || [])], strength: lab.hands ? lab.hands.strength : 90 },
    objects: { on: !!(lab.objects && lab.objects.on), kinds: [...((lab.objects && lab.objects.kinds) || [])], strength: lab.objects ? lab.objects.strength : 90 },
    greenscreen: { ...FEATURE_DEFAULTS.greenscreen, ...(lab.greenscreen || {}) },
    view: VIEWS.includes(lab.view) ? lab.view : 'final',
  };
}

/**
 * Split a Scene into the UI's look parts: stacks without params, params merged into the
 * per-side memory (H-D4), feature blocks. `styleParams` is updated in place and returned.
 */
export function readScene(sceneInput, styleParams = emptyStyleParams()) {
  const scene = migrateScene(sceneInput);
  const sp = isObj(styleParams.background) ? styleParams : migrateStyleParams(styleParams);
  for (const l of scene.layers) sp.background[l.style] = cleanParams(l.style, l.params);
  for (const l of scene.split.subject) sp.person[l.style] = cleanParams(l.style, l.params);
  const strip = (ls) => ls.map((l) => ({ style: l.style, strength: l.strength }));
  return {
    stack: strip(scene.layers),
    person: strip(scene.split.subject),
    styleParams: sp,
    lab: { split: { on: scene.split.on, feather: scene.split.feather, bg: scene.split.bg || 'none' }, trails: scene.trails,
      overlays: scene.overlays, grain: scene.grain, mesh: scene.mesh, hands: scene.hands, greenscreen: scene.greenscreen, view: scene.view },
    stampText: (scene.layers.find((l) => l.params && l.params.stampText) || { params: {} }).params.stampText || '',
  };
}

// ---------- strict validation (recipes, H3) ----------
/**
 * Strict check for recipes from files / pasted text / links (contract §3b). Unknown fields are
 * dropped. Returns {ok:true, scene, name} or {ok:false, code, styles?} with code:
 *   'badJson' | 'newer' | 'unknownStyle' (styles = [ids]) | 'badValues'
 */
export function validateRecipe(input) {
  let data = input;
  if (typeof input === 'string') {
    try { data = JSON.parse(input); } catch (_) { return { ok: false, code: 'badJson' }; }
  }
  if (!isObj(data)) return { ok: false, code: 'badJson' };
  if (data.app != null && data.app !== APP) return { ok: false, code: 'badValues' };
  if (data.v != null && (!Number.isInteger(data.v) || data.v < 1)) return { ok: false, code: 'badValues' };
  if (Number.isInteger(data.v) && data.v > SCENE_VERSION) return { ok: false, code: 'newer' };
  const layerLists = [data.layers, isObj(data.split) ? data.split.subject : []];
  if (!Array.isArray(data.layers) || data.layers.length < 1 || data.layers.length > MAX_LAYERS) return { ok: false, code: 'badValues' };
  const unknown = new Set();
  for (const list of layerLists) {
    if (list == null) continue;
    if (!Array.isArray(list) || list.length > MAX_LAYERS) return { ok: false, code: 'badValues' };
    for (const l of list) {
      if (!isObj(l) || typeof l.style !== 'string') return { ok: false, code: 'badValues' };
      if (!getStyle(l.style)) unknown.add(l.style);
      if (l.strength != null && !(Number.isFinite(l.strength) && l.strength >= 0 && l.strength <= 100)) return { ok: false, code: 'badValues' };
      if (l.params != null && !isObj(l.params)) return { ok: false, code: 'badValues' };
    }
  }
  if (unknown.size) return { ok: false, code: 'unknownStyle', styles: [...unknown] };
  const dup = (list) => new Set(list.map((l) => l.style)).size !== list.length;
  if (dup(data.layers) || (isObj(data.split) && Array.isArray(data.split.subject) && dup(data.split.subject))) {
    return { ok: false, code: 'badValues' };
  }
  const scene = withoutView(migrateScene(data));
  const name = typeof data.name === 'string' ? data.name.trim().slice(0, 120) : '';
  return { ok: true, scene, name };
}

/** Recipe JSON text: Scene minus view, plus name/created (contract §3b). */
export function serializeRecipe(scene, { name = '', created = new Date().toISOString() } = {}) {
  return JSON.stringify({ ...withoutView(migrateScene(scene)), name, created }, null, 2);
}

/** Every style id known to this version (for error messages / tests). */
export const KNOWN_STYLES = Object.freeze(STYLES.map((s) => s.id));
