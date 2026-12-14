// src/object-fx.js — "Things" effects on objects the camera sees (owner: web-platform-engineer, Wave O)
//
// Objects come from NanoDet-Plus in the worker (src/fx/objects.js, 80 COCO classes, on the device),
// smoothed per object with the One Euro filter (FaceTracks). People are left to the face and hand
// effects. Everything here is procedural and original: rounded labels, stars, hearts, a crown,
// steam curls, neon outlines. Particles live in an ObjectFx instance only.
//
//   const fx = new ObjectFx();
//   fx.draw(ctx, objects, {kinds: ['labels', 'pets'], strength, w, h, t, still})
// objects: [{id, label, cx, cy, eye (= width share), h (height share)}] (normalized).

import { FaceTracks } from './face-track.js';
import { heart, star } from './mesh-fx.js';

export const OBJECT_KINDS = Object.freeze(['labels', 'pets', 'food', 'sparkle', 'tech']);
export const OBJECT_LABELS = Object.freeze({
  labels: 'Name tags', pets: 'Pet glam', food: 'Yummy hearts', sparkle: 'Sparkle frames', tech: 'Y2K gadgets',
});
export const OBJECT_HINTS = Object.freeze({
  labels: 'Cute name tags on the things the camera recognises (cup, cat, laptop…).',
  pets: 'Cats, dogs, birds and teddy bears get a crown and sparkles.',
  food: 'Food and drinks float little hearts and steam.',
  sparkle: 'Twinkling star frames around everything it finds.',
  tech: 'Phones, laptops, TVs and keyboards glow in neon with scan lines.',
});
export const PETS = new Set(['cat', 'dog', 'bird', 'teddy bear', 'horse', 'sheep', 'cow', 'bear', 'elephant', 'zebra', 'giraffe']);
export const FOOD = new Set(['cup', 'wine glass', 'bottle', 'bowl', 'banana', 'apple', 'sandwich', 'orange', 'broccoli', 'carrot',
  'hot dog', 'pizza', 'donut', 'cake']);
export const TECH = new Set(['tv', 'laptop', 'mouse', 'remote', 'keyboard', 'cell phone', 'microwave', 'clock']);
const NICE = { 'cell phone': 'phone', tv: 'TV', 'teddy bear': 'teddy', 'wine glass': 'glass', 'potted plant': 'plant', 'dining table': 'table' };
const MAX_PARTS = 200;

/** Objects worth decorating for a kind (never people). */
export function objectsFor(kind, objects) {
  const list = (objects || []).filter((o) => o && o.label && o.label !== 'person');
  if (kind === 'pets') return list.filter((o) => PETS.has(o.label));
  if (kind === 'food') return list.filter((o) => FOOD.has(o.label));
  if (kind === 'tech') return list.filter((o) => TECH.has(o.label));
  return list;
}
/** Worker detections (x, y, w, h normalized) → tracker detections (centre + width as `eye`). */
export function objectDetection(d) {
  return { cx: d.x + d.w / 2, cy: d.y + d.h / 2, eye: d.w, angle: 0, h: d.h, label: d.label, score: d.score };
}
export const newObjectTracks = () => new FaceTracks({ maxFaces: 12, forgetMs: 900, minCutoff: 0.8, beta: 0.3 });

function rounded(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
const box = (o, w, h) => {
  const bw = o.eye * w, bh = o.h * h;
  return { x: o.cx * w - bw / 2, y: o.cy * h - bh / 2, w: bw, h: bh };
};

export class ObjectFx {
  constructor() { this.parts = []; }
  reset() { this.parts = []; }

  spawn(x, y, n, size, colours, { speed = 1, up = 1, kind = 'dot', decay = 0.02 } = {}) {
    for (let i = 0; i < n && this.parts.length < MAX_PARTS; i++) {
      const a = Math.random() * Math.PI * 2;
      this.parts.push({ x, y, vx: Math.cos(a) * speed * 0.5, vy: -up * (0.5 + Math.random()), life: 1, decay: decay * (0.7 + Math.random() * 0.6),
        r: size * (0.6 + Math.random() * 0.6), c: colours[i % colours.length], kind, rot: Math.random() * 6 });
    }
  }
  stepParts(ctx, t) {
    this.parts = this.parts.filter((p) => (p.life -= p.decay) > 0);
    for (const p of this.parts) {
      p.x += p.vx + Math.sin(t * 3 + p.rot) * 0.3; p.y += p.vy;
      ctx.globalAlpha = Math.max(0, Math.min(1, p.life * 1.2));
      ctx.fillStyle = p.c; ctx.strokeStyle = p.c;
      if (p.kind === 'heart') heart(ctx, p.x, p.y, p.r, Math.sin(t * 2 + p.rot) * 0.3);
      else if (p.kind === 'steam') { ctx.lineWidth = Math.max(1, p.r * 0.3); ctx.beginPath(); ctx.arc(p.x, p.y, p.r, p.rot, p.rot + Math.PI); ctx.stroke(); }
      else star(ctx, p.x, p.y, p.r, t * 2 + p.rot, 4);
    }
    ctx.globalAlpha = 1;
  }

  /** Draw the chosen effects. Returns true if anything was drawn. */
  draw(ctx, objects, { kinds = [], strength = 0.9, w, h, t = performance.now() / 1000, still = false } = {}) {
    const list = (kinds || []).filter((k) => OBJECT_KINDS.includes(k));
    const s = Math.max(0, Math.min(1, strength));
    if (!ctx || s <= 0 || !list.length) return false;
    let drew = false;
    this.crowned = list.includes('pets');
    const keep = this.parts;
    if (still) this.parts = [];
    try {
      ctx.save();
      ctx.globalAlpha = s;
      const each = (k) => {
        for (const o of objectsFor(k, objects)) {
          ctx.save();
          this[`k_${k}`](ctx, o, box(o, w, h), t, Math.min(w, h), still);
          ctx.restore();
          drew = true;
        }
      };
      for (const k of list) if (k !== 'labels') each(k);
      const steps = still ? 3 : 1;                          // particles, then name tags on top
      for (let i = 0; i < steps && this.parts.length; i++) { ctx.save(); this.stepParts(ctx, t + i * 0.05); ctx.restore(); }
      if (list.includes('labels')) each('labels');
      ctx.restore();
    } finally {
      if (still) this.parts = keep;
    }
    return drew || this.parts.length > 0;
  }

  k_labels(ctx, o, b, t, m) {
    const name = NICE[o.label] || o.label;
    const fs = Math.max(12, Math.min(28, m * 0.035));
    ctx.font = `700 ${fs}px system-ui, -apple-system, "Segoe UI", sans-serif`;
    const tw = ctx.measureText(name).width, ph = fs * 1.7, pw = tw + fs * 2.2;
    const below = this.crowned && PETS.has(o.label);       // the crown sits on top: the tag goes under the pet
    const x = Math.max(4, Math.min(b.x + b.w / 2 - pw / 2, ctx.canvas.width - pw - 4));
    const y = below ? Math.min(b.y + b.h - ph - fs * 0.4, ctx.canvas.height - ph - 4) : Math.max(4, b.y - ph - fs * 0.4);
    ctx.fillStyle = 'rgba(255, 111, 174, 0.92)'; rounded(ctx, x, y, pw, ph, ph / 2); ctx.fill();
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = Math.max(1.5, fs * 0.12); ctx.stroke();
    ctx.fillStyle = '#ffffff'; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    ctx.fillText(name, x + fs * 1.5, y + ph / 2 + 1);
    star(ctx, x + fs * 0.8, y + ph / 2, fs * 0.42 * (1 + 0.15 * Math.sin(t * 6)), t, 4);
    // glitter corner brackets
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)'; ctx.lineWidth = Math.max(2, fs * 0.15); ctx.lineCap = 'round';
    const c = Math.min(b.w, b.h) * 0.18;
    for (const [cx, cy, dx, dy] of [[b.x, b.y, 1, 1], [b.x + b.w, b.y, -1, 1], [b.x, b.y + b.h, 1, -1], [b.x + b.w, b.y + b.h, -1, -1]]) {
      ctx.beginPath(); ctx.moveTo(cx + dx * c, cy); ctx.lineTo(cx, cy); ctx.lineTo(cx, cy + dy * c); ctx.stroke();
    }
  }
  k_pets(ctx, o, b, t, m, still) {
    const cw = Math.max(24, b.w * 0.42), ch = cw * 0.55, cx = b.x + b.w / 2, cy = b.y + Math.min(b.h * 0.08, ch * 0.4);
    const g = ctx.createLinearGradient(cx, cy - ch, cx, cy);
    g.addColorStop(0, '#fff3a0'); g.addColorStop(1, '#ffc23d');
    ctx.fillStyle = g; ctx.strokeStyle = '#d98a00'; ctx.lineWidth = Math.max(1, cw * 0.03);
    ctx.beginPath();
    ctx.moveTo(cx - cw / 2, cy); ctx.lineTo(cx - cw / 2, cy - ch * 0.55); ctx.lineTo(cx - cw / 4, cy - ch * 0.25);
    ctx.lineTo(cx, cy - ch); ctx.lineTo(cx + cw / 4, cy - ch * 0.25); ctx.lineTo(cx + cw / 2, cy - ch * 0.55); ctx.lineTo(cx + cw / 2, cy);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    for (const [u, col] of [[-0.5, '#ff6fae'], [0, '#7fd8ff'], [0.5, '#c9a7ff']]) {
      ctx.fillStyle = col; ctx.beginPath(); ctx.arc(cx + u * cw * 0.5, cy - ch * 0.22, cw * 0.06, 0, Math.PI * 2); ctx.fill();
    }
    const glints = still ? 10 : Math.random() < 0.3 ? 1 : 0;
    for (let i = 0; i < glints; i++) this.spawn(b.x + Math.random() * b.w, b.y + Math.random() * b.h * 0.6, 1, m * 0.02, [['#ffffff', '#fff6a8', '#ffc7ec'][i % 3]], { speed: 1, up: 0.6, decay: 0.03 });
  }
  k_food(ctx, o, b, t, m, still) {
    const hearts = still ? 7 : Math.random() < 0.25 ? 1 : 0;
    for (let i = 0; i < hearts; i++) this.spawn(b.x + b.w * (0.15 + Math.random() * 0.7), b.y + b.h * (still ? Math.random() * 0.5 : 0.15), 1, m * 0.028, [['#ff3d8b', '#ff6fae', '#ff9ccd'][i % 3]], { up: 1.2, kind: 'heart', decay: 0.015 });
    if (['cup', 'bowl', 'wine glass'].includes(o.label) && Math.random() < (still ? 1 : 0.2)) this.spawn(b.x + b.w * 0.5, b.y + b.h * 0.1, still ? 3 : 1, m * 0.025, ['rgba(255,255,255,0.8)'], { up: 0.8, kind: 'steam', decay: 0.02 });
  }
  k_sparkle(ctx, o, b, t, m) {
    const n = 10, r = Math.max(4, m * 0.012);
    ctx.fillStyle = '#fffbd0'; ctx.shadowColor = '#fff3a0'; ctx.shadowBlur = r * 2;
    for (let i = 0; i < n; i++) {
      const u = (i / n + t * 0.05) % 1, per = 2 * (b.w + b.h), d = u * per;
      const [x, y] = d < b.w ? [b.x + d, b.y] : d < b.w + b.h ? [b.x + b.w, b.y + d - b.w] : d < 2 * b.w + b.h ? [b.x + b.w - (d - b.w - b.h), b.y + b.h] : [b.x, b.y + b.h - (d - 2 * b.w - b.h)];
      star(ctx, x, y, r * (0.6 + 0.6 * Math.abs(Math.sin(t * 4 + i))), t + i, 4);
    }
  }
  k_tech(ctx, o, b, t, m) {
    ctx.strokeStyle = `hsl(${(t * 60) % 360} 100% 65%)`; ctx.shadowColor = ctx.strokeStyle; ctx.shadowBlur = m * 0.02;
    ctx.lineWidth = Math.max(2, m * 0.006);
    rounded(ctx, b.x, b.y, b.w, b.h, Math.min(b.w, b.h) * 0.08); ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.globalAlpha *= 0.35; ctx.fillStyle = '#7fd8ff';
    const step = Math.max(4, b.h / 14), off = (t * 30) % step;
    for (let y = b.y + off; y < b.y + b.h; y += step) ctx.fillRect(b.x + 2, y, b.w - 4, Math.max(1, step * 0.25));
  }
}
