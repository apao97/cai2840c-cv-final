// src/hand-fx.js — hand "Powers", drawn on the page over the finished picture (owner: web-platform-engineer, Wave N)
//
// Procedural and original: glows, arcs, jagged lines, particles and ribbons placed on MediaPipe
// Hands points (src/hand-track.js). Gestures drive them: open hand, pointing, pinching, two hands.
// Several powers can be on at once. Trails, strokes and particles live in a HandFx instance only.
//
//   const fx = new HandFx();
//   fx.draw(ctx, hands, {kinds: ['orbs', 'lightning'], strength, w, h, t, still})
// hands: smoothed hands with .points (normalized Float32Array, 21 x,y pairs), .g (gestures), .id.

import { H, TIPS } from './hand-track.js';
import { star, heart } from './mesh-fx.js';

export const HAND_KINDS = Object.freeze(['orbs', 'lightning', 'draw', 'sparkles', 'fire', 'stars', 'bubbles', 'rainbow', 'shield', 'hearts', 'snow', 'magic']);
export const HAND_LABELS = Object.freeze({
  orbs: 'Energy orbs', lightning: 'Lightning', draw: 'Draw in the air', sparkles: 'Glitter fingers', fire: 'Fire hands',
  stars: 'Pinch stars', bubbles: 'Bubble palm', rainbow: 'Rainbow ribbon', shield: 'Force field', hearts: 'Heart hands',
  snow: 'Ice powers', magic: 'Magic wand',
});
export const HAND_HINTS = Object.freeze({
  orbs: 'A glowing ball in each palm; open your hand wider to grow it.',
  lightning: 'Sparks jump between your fingertips, and between your two hands.',
  draw: 'Point with one finger to draw glowing lines. Show an open hand for a moment to clear.',
  sparkles: 'Glitter trails behind your fingertips as you move.',
  fire: 'Flames rise from your fingertips.',
  stars: 'Pinch your thumb and finger together to shoot stars.',
  bubbles: 'Open your hand to release bubbles.',
  rainbow: 'A rainbow ribbon follows your pointing finger.',
  shield: 'Hold both hands up for a glowing force field between them.',
  hearts: 'Pinch to send floating hearts; bring both hands together for a big heart.',
  snow: 'Snowflakes swirl from your fingertips; a frost ring around a fist.',
  magic: 'Your pointing finger becomes a wand with a star tip and a sparkly trail.',
});

const MAX_PARTS = 320;
const RAINBOW = ['#ff5e5e', '#ffa64d', '#ffe45e', '#6be38a', '#5ec8ff', '#a98bff'];
const px = (h, i, w, hh) => [h.points[2 * i] * w, h.points[2 * i + 1] * hh];

function bolt(ctx, x1, y1, x2, y2, rough, depth = 4) {
  const pts = [[x1, y1], [x2, y2]];
  for (let d = 0; d < depth; d++) {
    for (let i = pts.length - 1; i > 0; i--) {
      const [ax, ay] = pts[i - 1], [bx, by] = pts[i];
      const mx = (ax + bx) / 2, my = (ay + by) / 2, len = Math.hypot(bx - ax, by - ay);
      const o = (Math.random() - 0.5) * len * rough;
      pts.splice(i, 0, [mx - ((by - ay) / (len || 1)) * o, my + ((bx - ax) / (len || 1)) * o]);
    }
  }
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.stroke();
}
function snowflake(ctx, x, y, r, rot) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3, c = Math.cos(a), s = Math.sin(a);
    ctx.moveTo(0, 0); ctx.lineTo(c * r, s * r);
    ctx.moveTo(c * r * 0.55, s * r * 0.55); ctx.lineTo(c * r * 0.55 + Math.cos(a + 0.7) * r * 0.3, s * r * 0.55 + Math.sin(a + 0.7) * r * 0.3);
    ctx.moveTo(c * r * 0.55, s * r * 0.55); ctx.lineTo(c * r * 0.55 + Math.cos(a - 0.7) * r * 0.3, s * r * 0.55 + Math.sin(a - 0.7) * r * 0.3);
  }
  ctx.stroke(); ctx.restore();
}

export class HandFx {
  constructor() { this.reset(); }
  reset() {
    this.parts = [];
    this.strokes = [];          // [{pts:[[x,y] normalized], hue}]
    this.drawing = new Map();   // hand id → current stroke
    this.clearHold = 0;
    this.prev = new Map();      // hand id → {tips:[[x,y]...], pinch}
    this.ribbon = new Map();    // hand id → [[x,y] normalized]
  }

  spawn(x, y, n, size, colours, { speed = 2, up = 0, life = 1, decay = 0.03, kind = 'dot', g = 0 } = {}) {
    for (let i = 0; i < n && this.parts.length < MAX_PARTS; i++) {
      const a = Math.random() * Math.PI * 2, v = speed * (0.3 + Math.random());
      this.parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - up, life, decay: decay * (0.6 + Math.random() * 0.8),
        r: size * (0.5 + Math.random()), c: colours[i % colours.length], kind, g, rot: Math.random() * 6 });
    }
  }
  stepParts(ctx, t) {
    this.parts = this.parts.filter((p) => (p.life -= p.decay) > 0);
    for (const p of this.parts) {
      p.x += p.vx; p.y += p.vy; p.vy += p.g; p.vx *= 0.98;
      const a = Math.max(0, Math.min(1, p.life));
      ctx.globalAlpha = a;
      if (p.kind === 'flame') {
        const r = p.r * (0.4 + a);
        const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r);
        g.addColorStop(0, `rgba(255, 245, 200, ${a})`); g.addColorStop(0.4, `rgba(255, 150, 40, ${a * 0.85})`); g.addColorStop(1, 'rgba(255, 50, 0, 0)');
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.fill();
      } else if (p.kind === 'bubble') {
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)'; ctx.lineWidth = Math.max(1, p.r * 0.08);
        ctx.fillStyle = `hsla(${(t * 60 + p.rot * 60) % 360} 90% 75% / 0.18)`;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.fillStyle = 'rgba(255,255,255,0.8)'; ctx.beginPath(); ctx.arc(p.x - p.r * 0.35, p.y - p.r * 0.35, p.r * 0.15, 0, Math.PI * 2); ctx.fill();
      } else if (p.kind === 'star') { ctx.fillStyle = p.c; star(ctx, p.x, p.y, p.r * (0.5 + a * 0.5), t * 3 + p.rot, 5); }
      else if (p.kind === 'heart') { ctx.fillStyle = p.c; heart(ctx, p.x, p.y, p.r, Math.sin(t * 3 + p.rot) * 0.3); }
      else if (p.kind === 'snow') { ctx.strokeStyle = p.c; ctx.lineWidth = Math.max(1, p.r * 0.15); snowflake(ctx, p.x, p.y, p.r, p.rot + t); }
      else { ctx.fillStyle = p.c; ctx.beginPath(); ctx.arc(p.x, p.y, p.r * (0.4 + a * 0.6), 0, Math.PI * 2); ctx.fill(); }
    }
    ctx.globalAlpha = 1;
  }

  /** Draw the chosen powers. Returns true if anything was drawn. */
  draw(ctx, hands, { kinds = [], strength = 0.9, w, h, t = performance.now() / 1000, still = false } = {}) {
    const list = (kinds || []).filter((k) => HAND_KINDS.includes(k));
    const s = Math.max(0, Math.min(1, strength));
    if (!ctx || s <= 0 || !list.length) return false;
    const hs = (hands || []).filter((x) => x && x.points && x.points.length >= 42 && x.g);
    if (still) {
      const keep = { parts: this.parts, prev: this.prev, ribbon: this.ribbon };
      this.parts = []; this.prev = new Map(); this.ribbon = new Map();
      try {
        this._frame(ctx, hs, list, s, w, h, t, true);
        for (let k = 0; k < 6 && this.parts.length; k++) { ctx.save(); this.stepParts(ctx, t + k * 0.05); ctx.restore(); }
      } finally { Object.assign(this, keep); }
      return hs.length > 0 || this.strokes.length > 0;
    }
    this._frame(ctx, hs, list, s, w, h, t, false);
    if (this.parts.length) { ctx.save(); ctx.globalCompositeOperation = 'lighter'; this.stepParts(ctx, t); ctx.restore(); }
    return hs.length > 0 || this.parts.length > 0 || this.strokes.length > 0;
  }

  _frame(ctx, hands, kinds, s, w, h, t, still) {
    ctx.save();
    ctx.globalAlpha = s;
    if (kinds.includes('draw')) this.p_draw(ctx, hands, w, h, t, still);
    for (const hd of hands) {
      const size = hd.g.size * w;
      const prev = this.prev.get(hd.id);
      const tips = TIPS.map((i) => px(hd, i, w, h));
      const speed = prev ? tips.map((p, i) => Math.hypot(p[0] - prev.tips[i][0], p[1] - prev.tips[i][1])) : tips.map(() => 0);
      for (const k of kinds) {
        if (k === 'draw') continue;
        ctx.save();
        const fn = this[`p_${k}`];
        if (fn) fn.call(this, ctx, hd, { w, h, t, size, tips, speed, prev, still, hands });
        ctx.restore();
      }
      this.prev.set(hd.id, { tips, pinch: hd.g.pinching });
    }
    if (kinds.includes('shield') && hands.length === 2) this.shieldBetween(ctx, hands, w, h, t);
    if (kinds.includes('lightning') && hands.length === 2) {
      const [a, b] = hands.map((hd) => px(hd, H.indexTip, w, h));
      ctx.strokeStyle = '#d9f6ff'; ctx.shadowColor = '#7fd8ff'; ctx.shadowBlur = 18; ctx.lineWidth = 3; ctx.lineCap = 'round';
      bolt(ctx, a[0], a[1], b[0], b[1], 0.35, 5);
      ctx.lineWidth = 1.2; ctx.strokeStyle = '#ffffff'; bolt(ctx, a[0], a[1], b[0], b[1], 0.25, 4);
    }
    if (kinds.includes('hearts') && hands.length === 2) {
      const [a, b] = hands.map((hd) => px(hd, H.indexTip, w, h));
      const dd = Math.hypot(a[0] - b[0], a[1] - b[1]), sz = hands[0].g.size * w;
      if (dd < sz * 1.6) {
        ctx.fillStyle = 'rgba(255, 61, 139, 0.85)'; ctx.shadowColor = '#ff6fae'; ctx.shadowBlur = 30;
        heart(ctx, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2 + sz * 0.5, sz * (0.9 + 0.1 * Math.sin(t * 8)), 0);
      }
    }
    ctx.restore();
    for (const id of [...this.prev.keys()]) if (!hands.some((x) => x.id === id)) { this.prev.delete(id); this.ribbon.delete(id); }
  }

  // ---------- powers ----------
  p_orbs(ctx, hd, { w, h, t, size }) {
    const [x, y] = [hd.g.palm.x * w, hd.g.palm.y * h];
    const grow = Math.max(0.25, Math.min(1.3, (hd.g.open - 0.5) / 0.6));
    const r = size * 0.55 * grow * (1 + 0.06 * Math.sin(t * 9));
    ctx.globalCompositeOperation = 'lighter';
    const g = ctx.createRadialGradient(x, y, 0, x, y, r * 1.8);
    g.addColorStop(0, 'rgba(255, 255, 255, 0.95)'); g.addColorStop(0.25, 'rgba(140, 230, 255, 0.85)');
    g.addColorStop(0.6, 'rgba(90, 120, 255, 0.35)'); g.addColorStop(1, 'rgba(90, 60, 255, 0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r * 1.8, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(200, 245, 255, 0.8)'; ctx.lineWidth = Math.max(1, size * 0.03);
    for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.arc(x, y, r * (0.7 + i * 0.25), t * (3 + i) + i, t * (3 + i) + i + Math.PI * 0.9); ctx.stroke(); }
  }
  p_lightning(ctx, hd, { tips, size }) {
    if (hd.g.open < 0.85) return;
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = '#bfefff'; ctx.shadowColor = '#5fd0ff'; ctx.shadowBlur = size * 0.25; ctx.lineWidth = Math.max(1.5, size * 0.03); ctx.lineCap = 'round';
    for (let i = 0; i < 4; i++) if (Math.random() < 0.8) bolt(ctx, tips[i][0], tips[i][1], tips[i + 1][0], tips[i + 1][1], 0.6, 3);
  }
  p_sparkles(ctx, hd, { tips, speed, size }) {
    tips.forEach(([x, y], i) => {
      const n = Math.min(4, Math.round(speed[i] / (size * 0.06)) + (Math.random() < 0.3 ? 1 : 0));
      if (n) this.spawn(x, y, n, size * 0.05, ['#ffffff', '#fff6a8', '#ffc7ec', '#b8f2ff', '#e3c7ff'], { speed: size * 0.02, kind: 'star', g: size * 0.002, decay: 0.035 });
    });
  }
  p_fire(ctx, hd, { tips, size }) {
    tips.forEach(([x, y]) => this.spawn(x, y, 2, size * 0.16, ['#ff9a2e'], { speed: size * 0.01, up: size * 0.035, kind: 'flame', decay: 0.06 }));
  }
  p_stars(ctx, hd, { prev, size, w, h }) {
    const [x, y] = [((hd.points[8] + hd.points[16]) / 2) * w, ((hd.points[9] + hd.points[17]) / 2) * h];
    if (hd.g.pinching) {
      ctx.fillStyle = '#fff6a8'; ctx.shadowColor = '#fff6a8'; ctx.shadowBlur = size * 0.3; star(ctx, x, y, size * 0.12, performance.now() / 300, 5);
    } else if (prev && prev.pinch) {
      this.spawn(x, y, 16, size * 0.1, ['#fff6a8', '#ffd84d', '#ffffff', '#ffb3e6'], { speed: size * 0.09, kind: 'star', decay: 0.025, g: size * 0.003 });
    }
  }
  p_bubbles(ctx, hd, { size, w, h }) {
    if (!hd.g.openPalm || Math.random() > 0.35) return;
    this.spawn(hd.g.palm.x * w, hd.g.palm.y * h - size * 0.3, 1, size * 0.18, ['#fff'], { speed: size * 0.012, up: size * 0.025, kind: 'bubble', decay: 0.012 });
  }
  p_rainbow(ctx, hd, { w, h, size }) {
    const trail = this.ribbon.get(hd.id) || [];
    if (hd.g.pointing) trail.push([hd.points[16], hd.points[17]]);
    else trail.shift();
    while (trail.length > 28) trail.shift();
    this.ribbon.set(hd.id, trail);
    if (trail.length < 2) return;
    ctx.lineCap = ctx.lineJoin = 'round';
    RAINBOW.forEach((c, i) => {
      ctx.strokeStyle = c; ctx.lineWidth = size * 0.05; ctx.beginPath();
      trail.forEach(([x, y], k) => {
        const off = (i - 2.5) * size * 0.045 * (k / trail.length);
        if (k) ctx.lineTo(x * w, y * h + off); else ctx.moveTo(x * w, y * h + off);
      });
      ctx.stroke();
    });
  }
  p_shield(ctx, hd, { hands, w, h, t, size }) {
    if (hands.length === 2) return;                          // drawn between both hands instead
    if (!hd.g.fist && !hd.g.openPalm) return;
    const [x, y] = [hd.g.palm.x * w, hd.g.palm.y * h], r = size * 1.4;
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = 'rgba(120, 255, 200, 0.85)'; ctx.shadowColor = '#5fffc8'; ctx.shadowBlur = size * 0.3; ctx.lineWidth = Math.max(2, size * 0.05);
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
    ctx.lineWidth = 1;
    for (let i = 0; i < 6; i++) { const a = t * 1.5 + (i * Math.PI) / 3; ctx.beginPath(); ctx.arc(x, y, r * 0.75, a, a + 0.5); ctx.stroke(); }
  }
  shieldBetween(ctx, hands, w, h, t) {
    const [a, b] = hands.map((hd) => [hd.g.palm.x * w, hd.g.palm.y * h]);
    const cx = (a[0] + b[0]) / 2, cy = (a[1] + b[1]) / 2, r = Math.hypot(a[0] - b[0], a[1] - b[1]) / 2;
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    const g = ctx.createRadialGradient(cx, cy, r * 0.2, cx, cy, r);
    g.addColorStop(0, 'rgba(80, 255, 210, 0.05)'); g.addColorStop(0.85, 'rgba(80, 255, 210, 0.25)'); g.addColorStop(1, 'rgba(160, 255, 230, 0.6)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(160, 255, 230, 0.55)'; ctx.lineWidth = 1;
    const step = Math.max(12, r / 5);                       // hexagon grid inside the field
    for (let y = cy - r; y < cy + r; y += step * 0.866) {
      for (let x = cx - r + ((Math.round((y - cy) / (step * 0.866)) % 2) * step) / 2; x < cx + r; x += step) {
        if (Math.hypot(x - cx, y - cy) > r * 0.92) continue;
        ctx.beginPath();
        for (let i = 0; i < 6; i++) { const an = (i * Math.PI) / 3 + Math.PI / 6; const X = x + Math.cos(an) * step * 0.45, Y = y + Math.sin(an) * step * 0.45; if (i) ctx.lineTo(X, Y); else ctx.moveTo(X, Y); }
        ctx.closePath(); ctx.stroke();
      }
    }
    ctx.restore();
  }
  p_hearts(ctx, hd, { prev, size, w, h }) {
    const x = hd.points[8] * w, y = hd.points[9] * h;
    if (prev && prev.pinch && !hd.g.pinching) this.spawn(x, y, 6, size * 0.14, ['#ff3d8b', '#ff6fae', '#ff9ccd'], { speed: size * 0.03, up: size * 0.03, kind: 'heart', decay: 0.015 });
  }
  p_snow(ctx, hd, { tips, size, w, h, t }) {
    if (Math.random() < 0.5) { const [x, y] = tips[Math.floor(Math.random() * 5)]; this.spawn(x, y, 1, size * 0.1, ['#e6f7ff', '#ffffff', '#b8e8ff'], { speed: size * 0.02, kind: 'snow', decay: 0.02, g: size * 0.0015 }); }
    if (hd.g.fist) {
      const [x, y] = [hd.g.palm.x * w, hd.g.palm.y * h];
      ctx.strokeStyle = 'rgba(200, 240, 255, 0.9)'; ctx.shadowColor = '#bfefff'; ctx.shadowBlur = size * 0.3; ctx.lineWidth = Math.max(1.5, size * 0.03);
      for (let i = 0; i < 8; i++) { const a = t + (i * Math.PI) / 4; snowflake(ctx, x + Math.cos(a) * size, y + Math.sin(a) * size, size * 0.18, -t); }
    }
  }
  p_magic(ctx, hd, { size, w, h, t, speed }) {
    if (!hd.g.pointing) return;
    const [x, y] = [hd.points[16] * w, hd.points[17] * h];
    ctx.fillStyle = '#fff3a0'; ctx.shadowColor = '#ffe27a'; ctx.shadowBlur = size * 0.4;
    star(ctx, x, y, size * 0.18 * (1 + 0.1 * Math.sin(t * 10)), t * 2, 5);
    this.spawn(x, y, 1 + Math.min(3, Math.round(speed[1] / (size * 0.05))), size * 0.05, ['#ffe27a', '#ffffff', '#c9a7ff', '#8fd3ff'], { speed: size * 0.015, kind: 'star', decay: 0.03, g: size * 0.002 });
  }

  /** Air drawing: pointing draws, an open palm held ~0.6 s clears. Strokes are kept in normalized units. */
  p_draw(ctx, hands, w, h, t, still) {
    if (!still) {
      for (const hd of hands) {
        let cur = this.drawing.get(hd.id);
        if (hd.g.pointing) {
          const p = [hd.points[16], hd.points[17]];
          if (!cur) { cur = { pts: [], hue: (t * 60) % 360 }; this.strokes.push(cur); this.drawing.set(hd.id, cur); }
          const last = cur.pts[cur.pts.length - 1];
          if (!last || Math.hypot(p[0] - last[0], p[1] - last[1]) > 0.002) cur.pts.push(p);
        } else this.drawing.delete(hd.id);
      }
      const palm = hands.some((hd) => hd.g.openPalm && !hd.g.pointing);
      this.clearHold = palm ? this.clearHold + 1 : 0;
      if (this.clearHold > 18) { this.strokes = []; this.drawing.clear(); this.clearHold = 0; }
      while (this.strokes.length > 40) this.strokes.shift();
    }
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = ctx.lineJoin = 'round';
    for (const s of this.strokes) {
      if (s.pts.length < 2) continue;
      for (const [lw, a] of [[14, 0.25], [7, 0.6], [2.5, 1]]) {
        ctx.strokeStyle = `hsla(${s.hue} 100% ${a === 1 ? 90 : 60}% / ${a})`;
        ctx.lineWidth = lw * Math.max(1, w / 900);
        ctx.beginPath();
        s.pts.forEach(([x, y], k) => (k ? ctx.lineTo(x * w, y * h) : ctx.moveTo(x * w, y * h)));
        ctx.stroke();
      }
    }
    if (this.clearHold > 0) {                                // show the clear countdown
      const hd = hands.find((x) => x.g.openPalm);
      if (hd) {
        ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 4;
        ctx.beginPath(); ctx.arc(hd.g.palm.x * w, hd.g.palm.y * h, hd.g.size * w * 0.6, -Math.PI / 2, -Math.PI / 2 + (this.clearHold / 18) * Math.PI * 2); ctx.stroke();
      }
    }
    ctx.restore();
  }
}
