// src/ui/palette.js — "Looks that match" (H-contract §3a, flows §7.10)
// Pure module (no DOM): palette statistics + the match-mood rules as data. Importable by node tests.
//
// A palette is [{hex, rgb:[r,g,b], share}] from the worker (src/fx/palette.js), largest share first.
// colourStats() summarises it; each LOOK has a score(stats) in 0..1 (0 = no match). matchLooks()
// returns up to 3 looks, best first. Pressing a look replaces the filters only (H-D5).

/** RGB 0–255 → {h 0–360, s 0–1, v 0–1, l (luma) 0–1}. */
export function hsv([r, g, b]) {
  const R = r / 255, G = g / 255, B = b / 255;
  const max = Math.max(R, G, B), min = Math.min(R, G, B), d = max - min;
  let h = 0;
  if (d) {
    if (max === R) h = 60 * (((G - B) / d) % 6);
    else if (max === G) h = 60 * ((B - R) / d + 2);
    else h = 60 * ((R - G) / d + 4);
  }
  if (h < 0) h += 360;
  return { h, s: max ? d / max : 0, v: max, l: 0.299 * R + 0.587 * G + 0.114 * B };
}

/**
 * Weighted statistics of a palette:
 *   warmth  −1..1  (red − blue, share-weighted)    saturation 0..1    brightness 0..1 (luma)
 *   contrast 0..1  (luma range of colours with ≥ 5 % share)
 *   blue 0..1 (share of saturated blues)   white 0..1 (share of near-white)   pastel 0..1   earthy 0..1
 */
export function colourStats(palette) {
  const cols = (Array.isArray(palette) ? palette : []).filter((c) => c && Array.isArray(c.rgb) && c.share > 0);
  const total = cols.reduce((a, c) => a + c.share, 0) || 1;
  const st = { warmth: 0, saturation: 0, brightness: 0, contrast: 0, blue: 0, white: 0, pastel: 0, earthy: 0 };
  let lo = 1, hi = 0;
  for (const c of cols) {
    const w = c.share / total;
    const x = hsv(c.rgb);
    st.warmth += w * ((c.rgb[0] - c.rgb[2]) / 255);
    st.saturation += w * x.s;
    st.brightness += w * x.l;
    if (x.h >= 185 && x.h <= 265 && x.s > 0.35 && x.v > 0.25) st.blue += w;
    if (x.l > 0.82 && x.s < 0.18) st.white += w;
    if (x.l > 0.65 && x.s > 0.08 && x.s < 0.4) st.pastel += w;
    if (x.h >= 15 && x.h <= 55 && x.s > 0.15 && x.s < 0.6 && x.v > 0.2 && x.v < 0.7) st.earthy += w;
    if (w >= 0.05) { lo = Math.min(lo, x.l); hi = Math.max(hi, x.l); }
  }
  st.contrast = cols.length ? Math.max(0, hi - lo) : 0;
  for (const k of Object.keys(st)) st[k] = Math.round(st[k] * 1000) / 1000;
  return st;
}

const ramp = (v, a, b) => Math.max(0, Math.min(1, (v - a) / (b - a)));   // 0 at a, 1 at b

/**
 * The six looks (flows §7.10 table). `layers(stats)` gives the filters, bottom → top, all at 100 %.
 * score(stats) is 0 when the rule does not apply.
 */
export const LOOKS = Object.freeze([
  { id: 'golden-hour', name: 'Golden hour', hint: 'Warm, glowing snapshot',
    layers: () => ['digicam', 'glow'],
    score: (s) => (s.warmth > 0.08 && s.brightness > 0.45 ? 0.5 * ramp(s.warmth, 0.08, 0.35) + 0.5 * ramp(s.brightness, 0.45, 0.75) : 0) },
  { id: 'midnight', name: 'Midnight', hint: 'Moody black and white',
    layers: () => ['noir'],
    score: (s) => (s.saturation < 0.3 && s.brightness < 0.42 ? 0.5 * (1 - ramp(s.saturation, 0, 0.3)) + 0.5 * (1 - ramp(s.brightness, 0.1, 0.42)) : 0) },
  { id: 'electric-blue', name: 'Electric blue', hint: 'Neon tape glitch',
    layers: () => ['vhs', 'glitch'],
    score: (s) => (s.blue > 0.25 && s.saturation > 0.35 ? 0.6 * ramp(s.blue, 0.25, 0.7) + 0.4 * ramp(s.saturation, 0.35, 0.8) : 0) },
  { id: 'pastel-day', name: 'Pastel day', hint: 'Soft instant print',
    layers: () => ['polaroid'],
    score: (s) => (s.pastel > 0.35 && s.brightness > 0.6 ? 0.7 * ramp(s.pastel, 0.35, 0.8) + 0.3 * ramp(s.brightness, 0.6, 0.85) : 0) },
  { id: 'old-soul', name: 'Old soul', hint: 'Antique brown tones',
    layers: () => ['sepia'],
    score: (s) => (s.earthy > 0.3 && s.saturation < 0.55 ? 0.7 * ramp(s.earthy, 0.3, 0.75) + 0.3 * (1 - ramp(s.saturation, 0.2, 0.55)) : 0) },
  { id: 'clean-paper', name: 'Clean paper', hint: 'Crisp architect lines',
    layers: (s) => [s.blue > 0.15 ? 'blueprint' : 'linework'],
    score: (s) => (s.white > 0.4 || s.brightness > 0.78 ? Math.max(ramp(s.white, 0.4, 0.85), ramp(s.brightness, 0.78, 0.95)) : 0) },
]);

/**
 * Up to `max` looks for a palette, best first: [{id, name, hint, styles:[ids], score}].
 * When no rule applies, the single closest look is still offered (so the row is never empty for a
 * real picture); an empty palette gives [].
 */
export function matchLooks(palette, { max = 3 } = {}) {
  if (!Array.isArray(palette) || !palette.length) return [];
  const s = colourStats(palette);
  const scored = LOOKS.map((l, i) => ({ id: l.id, name: l.name, hint: l.hint, styles: l.layers(s), score: l.score(s), i }));
  let hits = scored.filter((l) => l.score > 0).sort((a, b) => b.score - a.score || a.i - b.i);
  if (!hits.length) {
    // nearest by a simple tie-break: dark → Midnight, bright → Clean paper, warm → Golden hour, else Old soul
    const pick = s.brightness < 0.35 ? 'midnight' : s.brightness > 0.7 ? 'clean-paper' : s.warmth > 0.05 ? 'golden-hour' : 'old-soul';
    hits = scored.filter((l) => l.id === pick);
  }
  return hits.slice(0, max).map(({ i, ...rest }) => ({ ...rest, score: Math.round(rest.score * 1000) / 1000 }));
}
