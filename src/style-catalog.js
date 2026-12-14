// src/style-catalog.js — the 15 styles in 3 groups (owner: web-platform-engineer)
// Source of truth: docs/handoffs/F-contract.md §1 and §4. Page-side only (no OpenCV here);
// the matching style functions live in src/styles.js (self.STYLES[id]) inside the worker.
//
// Each style: {id, group, label, noun, sliders:[detailLabel, contrastLabel], modes?, hint, help?}
//   sliders → names shown for params.detail / params.contrast (0–100, default 50, higher = more)
//   modes   → [{value, label, help}], first = default; sent as params.mode; modeLegend = hidden legend
//   hint    → one short line, ≤ 4 words (copy: docs/design/flows.md §4.2)
//   help    → helper line per slider (copy: docs/design/flows.md §4.3)

export const GROUPS = Object.freeze([
  { id: 'original', label: 'None' },                   // Wave M: "No filter"
  { id: 'sketch', label: 'Sketch' },
  { id: 'y2k', label: 'Y2K' },
  { id: 'retro', label: 'Retro' },
  { id: 'draft', label: 'Draft' },                     // Wave H (H-contract §1a), after Retro
]);

export const DEFAULT_STYLE = 'pencil';

export const STYLES = Object.freeze([
  // ---- Original (Wave M): no sliders; the real camera picture ----
  { id: 'none', group: 'original', label: 'No filter', noun: 'photo', sliders: ['', ''], noSliders: true,
    hint: 'Your real picture', help: ['', ''] },

  // ---- Sketch ----
  { id: 'pencil', group: 'sketch', label: 'Pencil', noun: 'sketch', sliders: ['Detail', 'Contrast'],
    hint: 'Soft graphite shading', help: ['More lines and finer texture', 'Darker lines, whiter paper'] },
  { id: 'ink', group: 'sketch', label: 'Ink', noun: 'sketch', sliders: ['Detail', 'Contrast'],
    modeLegend: 'Ink style',
    modes: [{ value: 'lines', label: 'Lines', help: 'Clean outlines only' },
            { value: 'fill', label: 'Fill', help: 'Solid dark areas' }],
    hint: 'Clean pen outlines', help: ['More lines, smaller details', 'Darker lines, whiter paper'] },
  { id: 'charcoal', group: 'sketch', label: 'Charcoal', noun: 'sketch', sliders: ['Detail', 'Contrast'],
    hint: 'Smudgy, bold strokes', help: ['More strokes and texture', 'Darker strokes, lighter paper'] },

  // ---- Y2K ----
  { id: 'digicam', group: 'y2k', label: 'Digicam', noun: 'photo', sliders: ['Grain', 'Glow'],
    modeLegend: 'Date stamp',
    modes: [{ value: 'stamp', label: 'Date stamp', help: 'Adds an orange date in the corner' },
            { value: 'clean', label: 'No stamp', help: 'No date on the photo' }],
    hint: '2003 point-and-shoot', help: ['More colour speckle', 'Brighter, softer highlights'] },
  { id: 'flash', group: 'y2k', label: 'Flash', noun: 'photo', sliders: ['Vignette', 'Punch'],
    hint: 'On-camera party flash', help: ['Darker edges', 'Stronger colour and contrast'] },
  { id: 'webcam', group: 'y2k', label: 'Webcam', noun: 'photo', sliders: ['Blockiness', 'Wash-out'],
    hint: 'Blocky early webcam', help: ['Bigger, rougher pixels', 'Paler colours, greyer blacks'] },
  { id: 'glow', group: 'y2k', label: 'Glow', noun: 'photo', sliders: ['Softness', 'Glow'],
    hint: 'Dreamy pink haze', help: ['Dreamier blur', 'Stronger pink haze'] },
  { id: 'glitch', group: 'y2k', label: 'Glitch', noun: 'photo', sliders: ['Shift', 'Scan lines'],
    hint: 'Split-colour screen glitch', help: ['Wider colour split', 'Stronger lines'] },
  { id: 'crossprocess', group: 'y2k', label: 'Cross-process', noun: 'photo', sliders: ['Shift', 'Contrast'],
    hint: 'Wild film colours', help: ['Stronger colour cast', 'Punchier light and shade'] },

  // ---- Retro ----
  { id: 'polaroid', group: 'retro', label: 'Polaroid', noun: 'photo', sliders: ['Fade', 'Warmth'],
    hint: 'Faded instant print', help: ['More washed out', 'More golden'] },
  { id: 'sepia', group: 'retro', label: 'Sepia', noun: 'photo', sliders: ['Age', 'Tone'],
    hint: 'Antique brown photo', help: ['More dust and scratches', 'Deeper brown'] },
  { id: 'vhs', group: 'retro', label: 'VHS', noun: 'photo', sliders: ['Noise', 'Bleed'],
    hint: 'Fuzzy home video', help: ['More tape static', 'More colour smear'] },
  { id: 'pixel', group: 'retro', label: '8-bit', noun: 'photo', sliders: ['Pixel size', 'Posterize'],
    hint: 'Retro game pixels', help: ['Bigger pixels', 'Fewer colours'] },
  { id: 'halftone', group: 'retro', label: 'Comic dots', noun: 'photo', sliders: ['Dot size', 'Ink'],
    hint: 'Pop-art comic print', help: ['Bigger dots', 'Darker, bolder print'] },
  { id: 'noir', group: 'retro', label: 'Noir', noun: 'photo', sliders: ['Grain', 'Contrast'],
    hint: 'Moody black and white', help: ['More film grain', 'Deeper blacks, brighter whites'] },

  // ---- Draft (Wave H, flows.md §7.13; noun "drawing") ----
  { id: 'blueprint', group: 'draft', label: 'Blueprint', noun: 'drawing', sliders: ['Detail', 'Grid'],
    hint: 'White lines on blue', help: ['More lines, smaller details', 'More drafting grid lines'] },
  { id: 'linework', group: 'draft', label: 'Linework', noun: 'drawing', sliders: ['Detail', 'Weight'],
    hint: 'Crisp architect outlines', help: ['More shapes outlined', 'Thicker outer lines'] },
  { id: 'crosshatch', group: 'draft', label: 'Crosshatch', noun: 'drawing', sliders: ['Density', 'Contrast'],
    hint: 'Crossed pen shading', help: ['Closer hatching lines', 'Darker shadows, whiter paper'] },
  { id: 'stipple', group: 'draft', label: 'Stipple', noun: 'drawing', sliders: ['Dots', 'Contrast'],
    hint: 'Shading made of dots', help: ['More, finer dots', 'Darker shadows, whiter paper'] },
].map((s) => Object.freeze(s)));

const BY_ID = new Map(STYLES.map((s) => [s.id, s]));

/** The style record for an id, or undefined for unknown ids (e.g. data from a newer version). */
export function getStyle(id) {
  return BY_ID.get(id);
}

/** Styles of one group, in catalog order. */
export function stylesInGroup(groupId) {
  return STYLES.filter((s) => s.group === groupId);
}

export const UNKNOWN_STYLE_NAME = 'Saved image';   // flows.md §2.7 gallery.unknownStyle

/** "VHS photo", "Pencil sketch"; unknown ids → "Saved image" so odd records still display. */
export function displayName(id) {
  const s = getStyle(id);
  return s ? `${s.label} ${s.noun}` : UNKNOWN_STYLE_NAME;
}

/** Noun for messages: "photo" / "sketch"; unknown ids → "item". */
export function nounOf(id) {
  const s = getStyle(id);
  return s ? s.noun : 'item';
}
