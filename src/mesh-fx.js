// src/mesh-fx.js — face effects drawn on the page over the finished picture (owner: web-platform-engineer, Waves M–N)
//
// Procedural and original: shapes, arcs, gradients and dots placed on MediaPipe Face Mesh points
// (src/face-track.js). No images, fonts, SDKs or copied designs. Everything follows each face's
// own tilt and size (eye distance), works on up to 3 faces, and several effects can be on at once.
// Some react to the face: opening the mouth (sparks, bubble gum, rainbow, puppy tongue) and
// blinking (wink stars). Particles live in memory in a FaceFx instance only.
//
//   const fx = new FaceFx();
//   fx.draw(ctx, faces, {kinds: ['hearts', 'bunny'], strength, w, h, t, still})
// faces: tracked faces with .points (normalized Float32Array x,y pairs), .mouth, .blinkL, .blinkR,
// .eye (share of width), .angle, .id.

import { LM } from './face-track.js';

/** Glow effects (Wave M) then Cute stickers (Wave N). */
export const MESH_GLOW = Object.freeze(['paint', 'points', 'mouth', 'eyes']);
export const MESH_CUTE = Object.freeze(['hearts', 'blush', 'bunny', 'cat', 'puppy', 'butterflies', 'sparkles', 'crown',
  'bubblegum', 'halo', 'horns', 'freckles', 'shades', 'rainbow']);
export const MESH_KINDS = Object.freeze([...MESH_GLOW, ...MESH_CUTE]);
export const MESH_LABELS = Object.freeze({
  paint: 'Neon face paint', points: 'Point cloud', mouth: 'Mouth sparks', eyes: 'Eye glow & wink stars',
  hearts: 'Heart eyes', blush: 'Blush', bunny: 'Bunny ears', cat: 'Kitty', puppy: 'Puppy', butterflies: 'Butterflies',
  sparkles: 'Star stickers', crown: 'Flower crown', bubblegum: 'Bubble gum', halo: 'Angel halo', horns: 'Cute horns',
  freckles: 'Star freckles', shades: 'Heart shades', rainbow: 'Rainbow mouth',
});
export const MESH_HINTS = Object.freeze({
  paint: 'Glowing lines along your face; brighter when your mouth opens.', points: 'Your face as twinkling points.',
  mouth: 'Open your mouth to throw sparks.', eyes: 'Glowing eyes; blink to flash a star.',
  hearts: 'Pink hearts over your eyes and little hearts floating up.', blush: 'Rosy cheeks with tiny sparkles.',
  bunny: 'Fluffy ears that tilt with your head.', cat: 'Pointy ears, whiskers and a pink nose.',
  puppy: 'Floppy ears and a nose; open your mouth for a tongue.', butterflies: 'Butterfly clips and butterflies flying around you.',
  sparkles: 'Star stickers by your eyes and falling glitter.', crown: 'A daisy crown on your head.',
  bubblegum: 'Open your mouth to blow a bubble; open wide to pop it.', halo: 'A glowing halo above your head.',
  horns: 'Little pink horns.', freckles: 'Star-shaped freckles across your nose.', shades: 'Heart-shaped sunglasses.',
  rainbow: 'Open your mouth and a rainbow pours out.',
});

const MOUTH_OPEN = 0.28;
const EYE_SHUT = 0.13;
const MAX_PARTS = 220;

// ---------- geometry helpers (all in pixels) ----------
const pt = (f, i, w, h) => [f.points[2 * i] * w, f.points[2 * i + 1] * h];
/** Face frame: origin between the eyes, u along the eye line, v down the face, s = eye distance in px. */
function frame(f, w, h) {
  const s = f.eye * w;
  const c = Math.cos(f.angle), n = Math.sin(f.angle);
  let ox = f.cx * w, oy = f.cy * h;
  if (f.points.length / 2 > LM.irisL) {
    const [a, b] = pt(f, LM.irisR, w, h), [p, q] = pt(f, LM.irisL, w, h);
    ox = (a + p) / 2; oy = (b + q) / 2;
  }
  return { s, at: (u, v) => [ox + (u * c - v * n) * s, oy + (u * n + v * c) * s] };
}
function path(ctx, f, idx, w, h, close = true) {
  ctx.beginPath();
  idx.forEach((i, k) => { const [x, y] = pt(f, i, w, h); if (k) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
  if (close) ctx.closePath();
}
const hue = (t, off) => `hsl(${(t * 40 + off) % 360} 100% 62%)`;
export function heart(ctx, x, y, r, rot = 0) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.beginPath();
  ctx.moveTo(0, r * 0.35);
  ctx.bezierCurveTo(-r * 1.1, -r * 0.35, -r * 0.55, -r * 1.05, 0, -r * 0.45);
  ctx.bezierCurveTo(r * 0.55, -r * 1.05, r * 1.1, -r * 0.35, 0, r * 0.35);
  ctx.closePath(); ctx.fill(); ctx.restore();
}
export function star(ctx, x, y, r, rot = 0, points = 4) {
  ctx.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const rr = i % 2 ? r * 0.38 : r, a = rot + (i * Math.PI) / points;
    const px = x + Math.cos(a) * rr, py = y + Math.sin(a) * rr;
    if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py);
  }
  ctx.closePath(); ctx.fill();
}
function ellipse(ctx, x, y, rx, ry, rot) { ctx.beginPath(); ctx.ellipse(x, y, Math.max(0.1, rx), Math.max(0.1, ry), rot, 0, Math.PI * 2); }
function daisy(ctx, x, y, r, rot, petal) {
  ctx.fillStyle = petal;
  for (let i = 0; i < 6; i++) { const a = rot + (i * Math.PI) / 3; ellipse(ctx, x + Math.cos(a) * r * 0.6, y + Math.sin(a) * r * 0.6, r * 0.45, r * 0.25, a); ctx.fill(); }
  ctx.fillStyle = '#ffd23f'; ellipse(ctx, x, y, r * 0.35, r * 0.35, 0); ctx.fill();
}
function butterfly(ctx, x, y, r, rot, flap, colA, colB) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
  const k = 0.45 + 0.55 * Math.abs(Math.cos(flap));
  for (const sgn of [-1, 1]) {
    ctx.fillStyle = colA; ellipse(ctx, sgn * r * 0.55 * k, -r * 0.3, r * 0.6 * k, r * 0.5, sgn * 0.5); ctx.fill();
    ctx.fillStyle = colB; ellipse(ctx, sgn * r * 0.4 * k, r * 0.35, r * 0.38 * k, r * 0.32, -sgn * 0.4); ctx.fill();
  }
  ctx.fillStyle = '#3b2a4a'; ellipse(ctx, 0, 0, r * 0.1, r * 0.55, 0); ctx.fill();
  ctx.restore();
}

export class FaceFx {
  constructor() { this.parts = []; this.shut = new Map(); this.pop = new Map(); }
  reset() { this.parts = []; this.shut.clear(); this.pop.clear(); }

  spawn(x, y, n, size, colours, speed, kind, up = 0.3) {
    for (let i = 0; i < n && this.parts.length < MAX_PARTS; i++) {
      const a = Math.random() * Math.PI * 2, v = speed * (0.4 + Math.random());
      this.parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - speed * up, life: 1, decay: 0.02 + Math.random() * 0.03,
        r: size * (0.5 + Math.random()), c: colours[i % colours.length], kind, rot: Math.random() * 6, g: kind === 'heart' || kind === 'bfly' ? -0.002 : 0.02 });
    }
  }
  stepParts(ctx, t) {
    this.parts = this.parts.filter((p) => (p.life -= p.decay) > 0);
    for (const p of this.parts) {
      p.x += p.vx; p.y += p.vy; p.vy += p.r * p.g;
      ctx.globalAlpha = Math.max(0, Math.min(1, p.life * 1.3));
      ctx.fillStyle = p.c;
      const r = p.r * (0.5 + p.life * 0.5);
      if (p.kind === 'star') star(ctx, p.x, p.y, r, t * 2 + p.rot);
      else if (p.kind === 'heart') heart(ctx, p.x, p.y, r, Math.sin(t * 3 + p.rot) * 0.3);
      else if (p.kind === 'bfly') butterfly(ctx, p.x, p.y, r, Math.sin(t + p.rot) * 0.4, t * 12 + p.rot, p.c, '#fff0fb');
      else { ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.fill(); }
    }
    ctx.globalAlpha = 1;
  }

  /** Draw the chosen effects. Returns true if anything was drawn. */
  draw(ctx, faces, { kinds = [], kind, strength = 0.8, w, h, t = performance.now() / 1000, still = false } = {}) {
    const list = (kinds && kinds.length ? kinds : kind ? [kind] : []).filter((k) => MESH_KINDS.includes(k));
    const s = Math.max(0, Math.min(1, strength));
    if (s <= 0 || !ctx || !list.length) return false;
    const fs = (faces || []).filter((f) => f && f.points && f.points.length >= 936);
    if (still) {
      // A photo: private particles, run a few steps so sparks show, keep the Live state untouched
      const keep = this.parts, keepShut = this.shut, keepPop = this.pop;
      this.parts = []; this.shut = new Map(); this.pop = new Map();
      try {
        const drew = this._once(ctx, fs, list, s, w, h, t, true);
        for (let k = 0; k < 8 && this.parts.length; k++) { ctx.save(); this.stepParts(ctx, t + k * 0.05); ctx.restore(); }
        return drew;
      } finally { this.parts = keep; this.shut = keepShut; this.pop = keepPop; }
    }
    const drew = this._once(ctx, fs, list, s, w, h, t, false);
    if (this.parts.length) { ctx.save(); this.stepParts(ctx, t); ctx.restore(); }
    return drew || this.parts.length > 0;
  }

  _once(ctx, faces, kinds, s, w, h, t, still) {
    ctx.save();
    ctx.globalAlpha = s;
    for (const f of faces) {
      for (const k of kinds) {
        ctx.save();
        const fn = this[`k_${k}`];
        if (fn) fn.call(this, ctx, f, w, h, t, still);
        ctx.restore();
      }
    }
    ctx.restore();
    return faces.length > 0;
  }

  // ---------- Glow (Wave M) ----------
  k_paint(ctx, f, w, h, t) {
    const px = f.eye * w;
    const glow = 1 + Math.min(1, f.mouth / 0.5) * 0.8;
    ctx.lineJoin = ctx.lineCap = 'round';
    ctx.shadowBlur = px * 0.18 * glow;
    for (const [idx, off, close] of [[LM.oval, 0], [LM.browR, 60, false], [LM.browL, 60, false], [LM.eyeR, 180], [LM.eyeL, 180], [LM.lipsOuter, 300]]) {
      ctx.strokeStyle = ctx.shadowColor = hue(t, off);
      ctx.lineWidth = Math.max(1.5, px * 0.035);
      path(ctx, f, idx, w, h, close !== false); ctx.stroke();
    }
    ctx.lineWidth = Math.max(2, px * 0.05);
    for (const [a, b] of [[234, 50], [454, 280]]) {
      const [x1, y1] = pt(f, a, w, h), [x2, y2] = pt(f, b, w, h);
      for (let k = 0; k < 3; k++) {
        const u = 0.35 + k * 0.15, x = x1 + (x2 - x1) * u, y = y1 + (y2 - y1) * u + (k - 1) * px * 0.08;
        ctx.strokeStyle = ctx.shadowColor = hue(t, 120 + k * 40);
        ctx.beginPath();
        ctx.moveTo(x - Math.cos(f.angle) * px * 0.07, y - Math.sin(f.angle) * px * 0.07);
        ctx.lineTo(x + Math.cos(f.angle) * px * 0.07, y + Math.sin(f.angle) * px * 0.07);
        ctx.stroke();
      }
    }
  }
  k_points(ctx, f, w, h, t) {
    const n = Math.min(468, f.points.length / 2), r = Math.max(1, f.eye * w * 0.012);
    for (let i = 0; i < n; i++) {
      const [x, y] = pt(f, i, w, h), tw = 0.55 + 0.45 * Math.sin(t * 4 + i * 0.37);
      ctx.fillStyle = `hsla(${185 + (i % 40)} 100% ${60 + 20 * tw}% / ${0.55 + 0.45 * tw})`;
      ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
    }
  }
  k_mouth(ctx, f, w, h) {
    const [x1, y1] = pt(f, LM.mouthTop, w, h), [x2, y2] = pt(f, LM.mouthBottom, w, h), px = f.eye * w;
    ctx.strokeStyle = `rgba(255, 220, 120, ${0.25 + Math.min(0.6, f.mouth)})`;
    ctx.lineWidth = Math.max(1.5, px * 0.03);
    path(ctx, f, LM.lipsInner, w, h); ctx.stroke();
    if (f.mouth > MOUTH_OPEN) this.spawn((x1 + x2) / 2, (y1 + y2) / 2, 3 + Math.round(f.mouth * 6), px * 0.06, ['#ffd84d', '#ff7a3d', '#ffffff', '#ff4fd8'], px * 0.05, 'spark');
  }
  k_eyes(ctx, f, w, h, t, still) {
    const px = f.eye * w, st = this.shut.get(f.id) || { L: false, R: false };
    for (const [side, iris, open] of [['R', LM.irisR, f.blinkR], ['L', LM.irisL, f.blinkL]]) {
      if (f.points.length / 2 <= iris) continue;
      const [x, y] = pt(f, iris, w, h), closed = open < EYE_SHUT;
      if (!closed) {
        const g = ctx.createRadialGradient(x, y, 0, x, y, px * 0.22);
        g.addColorStop(0, 'rgba(120, 255, 240, 0.9)'); g.addColorStop(0.35, 'rgba(60, 180, 255, 0.45)'); g.addColorStop(1, 'rgba(60, 120, 255, 0)');
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, px * 0.22, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(200, 255, 255, 0.9)'; ctx.lineWidth = Math.max(1, px * 0.015);
        ctx.beginPath(); ctx.arc(x, y, px * 0.09, t * 3, t * 3 + Math.PI * 1.4); ctx.stroke();
      } else if (!st[side] || still) {
        this.spawn(x, y - px * 0.05, 6, px * 0.08, ['#ffffff', '#fff3a0', '#9ffcff'], px * 0.04, 'star');
      }
      st[side] = closed;
    }
    this.shut.set(f.id, st);
  }

  // ---------- Cute (Wave N) ----------
  k_hearts(ctx, f, w, h, t, still) {
    const F = frame(f, w, h);
    ctx.fillStyle = '#ff3d8b'; ctx.shadowColor = 'rgba(255, 61, 139, 0.6)'; ctx.shadowBlur = F.s * 0.15;
    const pulse = 1 + 0.08 * Math.sin(t * 6);
    for (const u of [-0.5, 0.5]) { const [x, y] = F.at(u, 0); heart(ctx, x, y, F.s * 0.3 * pulse, f.angle); }
    ctx.shadowBlur = 0;
    if (Math.random() < (still ? 1 : 0.25)) {
      const [x, y] = F.at((Math.random() - 0.5) * 2.4, -0.9 - Math.random() * 0.4);
      this.spawn(x, y, still ? 5 : 1, F.s * 0.12, ['#ff6fae', '#ff9ccd', '#ff3d8b'], F.s * 0.015, 'heart', 1.5);
    }
  }
  k_blush(ctx, f, w, h, t) {
    const F = frame(f, w, h);
    for (const u of [-0.75, 0.75]) {
      const [x, y] = F.at(u, 0.62);
      const g = ctx.createRadialGradient(x, y, 0, x, y, F.s * 0.32);
      g.addColorStop(0, 'rgba(255, 105, 150, 0.55)'); g.addColorStop(1, 'rgba(255, 105, 150, 0)');
      ctx.fillStyle = g; ellipse(ctx, x, y, F.s * 0.34, F.s * 0.22, f.angle); ctx.fill();
      ctx.strokeStyle = 'rgba(255, 70, 120, 0.7)'; ctx.lineWidth = Math.max(1, F.s * 0.025); ctx.lineCap = 'round';
      for (let k = -1; k <= 1; k++) {
        const [a, b] = F.at(u + k * 0.1 - 0.04, 0.58), [c, d] = F.at(u + k * 0.1 + 0.04, 0.66);
        ctx.beginPath(); ctx.moveTo(a, b); ctx.lineTo(c, d); ctx.stroke();
      }
      ctx.fillStyle = '#fff'; const [sx, sy] = F.at(u + 0.22, 0.42); star(ctx, sx, sy, F.s * 0.05 * (1 + 0.3 * Math.sin(t * 5 + u)), t);
    }
  }
  k_bunny(ctx, f, w, h, t) {
    const F = frame(f, w, h);
    for (const u of [-0.42, 0.42]) {
      const wob = Math.sin(t * 2.2 + u * 3) * 0.06;
      const [bx, by] = F.at(u, -1.25), rot = f.angle + u * 0.35 + wob;
      ctx.save(); ctx.translate(bx, by); ctx.rotate(rot);
      ctx.fillStyle = '#fffafc'; ctx.strokeStyle = 'rgba(120, 80, 110, 0.35)'; ctx.lineWidth = Math.max(1, F.s * 0.02);
      ellipse(ctx, 0, -F.s * 0.65, F.s * 0.26, F.s * 0.78, 0); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#ffb3cf'; ellipse(ctx, 0, -F.s * 0.62, F.s * 0.13, F.s * 0.58, 0); ctx.fill();
      ctx.restore();
    }
  }
  k_cat(ctx, f, w, h, t) {
    const F = frame(f, w, h);
    for (const u of [-0.75, 0.75]) {
      const [ax, ay] = F.at(u - 0.3, -1.05), [bx, by] = F.at(u + 0.3, -1.05), [cx, cy] = F.at(u * 1.15, -1.75);
      ctx.fillStyle = '#4a3b47'; ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(cx, cy); ctx.lineTo(bx, by); ctx.closePath(); ctx.fill();
      const [ix, iy] = F.at(u * 1.08, -1.55), [jx, jy] = F.at(u - 0.17, -1.12), [kx, ky] = F.at(u + 0.17, -1.12);
      ctx.fillStyle = '#ff9fc4'; ctx.beginPath(); ctx.moveTo(jx, jy); ctx.lineTo(ix, iy); ctx.lineTo(kx, ky); ctx.closePath(); ctx.fill();
    }
    const [nx, ny] = pt(f, LM.nose, w, h);
    ctx.fillStyle = '#ff7aa8'; heart(ctx, nx, ny + F.s * 0.02, F.s * 0.11, f.angle + Math.PI);
    ctx.strokeStyle = 'rgba(40, 30, 40, 0.8)'; ctx.lineWidth = Math.max(1, F.s * 0.018); ctx.lineCap = 'round';
    for (const sgn of [-1, 1]) for (const dv of [-0.08, 0.04, 0.16]) {
      const [a, b] = F.at(sgn * 0.42, 0.78 + dv * 0.5), [c, d] = F.at(sgn * 1.05, 0.7 + dv * 1.6 + Math.sin(t * 3) * 0.01);
      ctx.beginPath(); ctx.moveTo(a, b); ctx.lineTo(c, d); ctx.stroke();
    }
  }
  k_puppy(ctx, f, w, h, t) {
    const F = frame(f, w, h);
    for (const sgn of [-1, 1]) {
      const [x, y] = F.at(sgn * 1.15, -0.55), swing = Math.sin(t * 2 + sgn) * 0.08;
      ctx.save(); ctx.translate(x, y); ctx.rotate(f.angle + sgn * (0.35 + swing));
      ctx.fillStyle = '#a0704a'; ellipse(ctx, sgn * F.s * 0.12, F.s * 0.45, F.s * 0.28, F.s * 0.62, 0); ctx.fill();
      ctx.fillStyle = '#7a5236'; ellipse(ctx, sgn * F.s * 0.12, F.s * 0.52, F.s * 0.16, F.s * 0.44, 0); ctx.fill();
      ctx.restore();
    }
    const [nx, ny] = pt(f, LM.nose, w, h);
    ctx.fillStyle = '#2a1d1d'; ellipse(ctx, nx, ny, F.s * 0.17, F.s * 0.11, f.angle); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.7)'; ellipse(ctx, nx - F.s * 0.05, ny - F.s * 0.03, F.s * 0.04, F.s * 0.025, f.angle); ctx.fill();
    if (f.mouth > MOUTH_OPEN * 0.8) {
      const [mx, my] = pt(f, LM.mouthBottom, w, h), k = Math.min(1.4, f.mouth * 2);
      ctx.fillStyle = '#ff6f8f'; ellipse(ctx, mx, my + F.s * 0.18 * k, F.s * 0.17, F.s * 0.26 * k, f.angle); ctx.fill();
      ctx.strokeStyle = '#d94a6c'; ctx.lineWidth = Math.max(1, F.s * 0.02); ctx.beginPath(); ctx.moveTo(mx, my); ctx.lineTo(mx, my + F.s * 0.3 * k); ctx.stroke();
    }
  }
  k_butterflies(ctx, f, w, h, t, still) {
    const F = frame(f, w, h);
    for (const [u, v, a, b] of [[-1.05, -0.75, '#8fd3ff', '#c9f0ff'], [1.05, -0.75, '#ffb3e6', '#ffe0f5']]) {
      const [x, y] = F.at(u, v); butterfly(ctx, x, y, F.s * 0.3, f.angle + u * 0.3, 0.6, a, b);
    }
    if (Math.random() < (still ? 1 : 0.06)) {
      const [x, y] = F.at((Math.random() < 0.5 ? -1 : 1) * (1.3 + Math.random() * 0.6), -0.2 + Math.random());
      this.spawn(x, y, still ? 3 : 1, F.s * 0.22, ['#ffb3e6', '#8fd3ff', '#c9a7ff', '#fff07a'], F.s * 0.012, 'bfly', 1.2);
    }
  }
  k_sparkles(ctx, f, w, h, t, still) {
    const F = frame(f, w, h);
    const tw = (k) => 0.7 + 0.3 * Math.sin(t * 5 + k);
    ctx.fillStyle = '#fff6a8'; ctx.shadowColor = '#fff6a8'; ctx.shadowBlur = F.s * 0.1;
    for (const [u, v, r, k] of [[-0.95, -0.15, 0.13, 0], [0.98, -0.05, 0.1, 2], [-0.8, 0.25, 0.07, 4], [0.7, -0.45, 0.06, 1]]) {
      const [x, y] = F.at(u, v); star(ctx, x, y, F.s * r * tw(k), f.angle);
    }
    ctx.shadowBlur = 0;
    if (Math.random() < (still ? 1 : 0.5)) {
      const [x, y] = F.at((Math.random() - 0.5) * 3, -1.4);
      this.spawn(x, y, still ? 10 : 2, F.s * 0.035, ['#ffffff', '#fff6a8', '#ffc7ec', '#b8f2ff'], F.s * 0.01, 'star', -1.5);
    }
  }
  k_crown(ctx, f, w, h, t) {
    const F = frame(f, w, h), n = 9;
    const arc = (i, m) => { const a = Math.PI * (1.08 + 0.84 * (i / m)); return F.at(Math.cos(a) * 1.05, -0.95 + Math.sin(a) * 0.38); };
    ctx.strokeStyle = '#5fae5a'; ctx.lineWidth = Math.max(2, F.s * 0.07); ctx.lineCap = 'round'; ctx.beginPath();
    for (let i = 0; i <= 24; i++) { const [x, y] = arc(i, 24); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); }
    ctx.stroke();
    for (let i = 0; i < n; i++) { const [x, y] = arc(i, n - 1); daisy(ctx, x, y, F.s * (i % 2 ? 0.17 : 0.22), t * 0.3 + i, i % 3 === 1 ? '#ffd0e6' : '#ffffff'); }
  }
  k_bubblegum(ctx, f, w, h, t) {
    const F = frame(f, w, h);
    const st = this.pop.get(f.id) || { r: 0, popped: 0 };
    const open = f.mouth;
    const target = open > 0.12 ? Math.min(1.2, (open - 0.12) * 3.2) : 0;
    st.r += (target - st.r) * 0.25;
    if (st.r > 1.05 && !st.popped) { st.popped = t; st.r = 0; }
    if (st.popped && t - st.popped > 0.8 && open < 0.12) st.popped = 0;
    const [mx, my] = pt(f, LM.mouthTop, w, h), [bx, by] = pt(f, LM.mouthBottom, w, h);
    const cx = (mx + bx) / 2, cy = (my + by) / 2;
    if (st.popped && t - st.popped < 0.5) {
      ctx.fillStyle = '#ff7fbf';
      for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; ellipse(ctx, cx + Math.cos(a) * F.s * 0.5, cy + Math.sin(a) * F.s * 0.4, F.s * 0.1, F.s * 0.05, a); ctx.fill(); }
    } else if (st.r > 0.02) {
      const r = F.s * 0.75 * st.r;
      const g = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.3, r * 0.1, cx, cy, r);
      g.addColorStop(0, 'rgba(255, 220, 240, 0.95)'); g.addColorStop(0.6, 'rgba(255, 130, 200, 0.85)'); g.addColorStop(1, 'rgba(240, 90, 170, 0.9)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy + r * 0.2, r, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.8)'; ellipse(ctx, cx - r * 0.35, cy - r * 0.15, r * 0.18, r * 0.1, -0.6); ctx.fill();
    }
    this.pop.set(f.id, st);
  }
  k_halo(ctx, f, w, h, t) {
    const F = frame(f, w, h), [x, y] = F.at(0, -1.75 + Math.sin(t * 2) * 0.04);
    ctx.strokeStyle = '#ffe27a'; ctx.shadowColor = '#fff2b0'; ctx.shadowBlur = F.s * 0.35; ctx.lineWidth = Math.max(2, F.s * 0.09);
    ellipse(ctx, x, y, F.s * 0.85, F.s * 0.22, f.angle); ctx.stroke();
  }
  k_horns(ctx, f, w, h) {
    const F = frame(f, w, h);
    for (const sgn of [-1, 1]) {
      const [a, b] = F.at(sgn * 0.55, -1.05), [c, d] = F.at(sgn * 0.95, -1.08), [e, g] = F.at(sgn * 0.95, -1.75), [k, l] = F.at(sgn * 0.62, -1.45);
      const grad = ctx.createLinearGradient(a, b, e, g);
      grad.addColorStop(0, '#ff6fb0'); grad.addColorStop(1, '#ffc1de');
      ctx.fillStyle = grad; ctx.beginPath(); ctx.moveTo(a, b); ctx.quadraticCurveTo(k, l, e, g); ctx.quadraticCurveTo(c + (e - c) * 0.3, d + (g - d) * 0.6, c, d); ctx.closePath(); ctx.fill();
    }
  }
  k_freckles(ctx, f, w, h, t) {
    const F = frame(f, w, h);
    ctx.fillStyle = '#ffb347';
    [[-0.55, 0.45], [-0.4, 0.55], [-0.62, 0.62], [-0.2, 0.42], [0.2, 0.42], [0.4, 0.55], [0.55, 0.45], [0.62, 0.62], [0, 0.36]].forEach(([u, v], i) => {
      const [x, y] = F.at(u, v); star(ctx, x, y, F.s * (0.035 + (i % 3) * 0.01) * (0.85 + 0.15 * Math.sin(t * 4 + i)), f.angle, 5);
    });
  }
  k_shades(ctx, f, w, h) {
    const F = frame(f, w, h);
    ctx.lineWidth = Math.max(2, F.s * 0.05);
    for (const u of [-0.52, 0.52]) {
      const [x, y] = F.at(u, 0.05);
      ctx.fillStyle = 'rgba(255, 60, 140, 0.88)'; heart(ctx, x, y, F.s * 0.42, f.angle);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.55)'; ellipse(ctx, x - F.s * 0.13, y - F.s * 0.12, F.s * 0.07, F.s * 0.04, f.angle - 0.6); ctx.fill();
    }
    const [a, b] = F.at(-0.18, -0.08), [c, d] = F.at(0.18, -0.08);
    ctx.strokeStyle = '#ff3d8b'; ctx.beginPath(); ctx.moveTo(a, b); ctx.lineTo(c, d); ctx.stroke();
  }
  k_rainbow(ctx, f, w, h, t) {
    const F = frame(f, w, h);
    const cols = ['#ff5e5e', '#ffa64d', '#ffe45e', '#6be38a', '#5ec8ff', '#a98bff'];
    const open = Math.min(1, Math.max(0, (f.mouth - 0.15) * 3));
    const [mx, my] = pt(f, LM.mouthBottom, w, h);
    if (open > 0.05) {
      const len = F.s * 3 * open, band = F.s * 0.07 * (0.6 + open);
      cols.forEach((c, i) => {
        ctx.strokeStyle = c; ctx.lineWidth = band; ctx.lineCap = 'round'; ctx.beginPath();
        const off = (i - 2.5) * band * 0.95;
        for (let k = 0; k <= 16; k++) {
          const v = k / 16, wave = Math.sin(v * 6 - t * 8) * F.s * 0.08 * v;
          const x = mx + Math.cos(f.angle) * (off + wave) - Math.sin(f.angle) * (v * len);
          const y = my + Math.sin(f.angle) * (off + wave) + Math.cos(f.angle) * (v * len);
          if (k) ctx.lineTo(x, y); else ctx.moveTo(x, y);
        }
        ctx.stroke();
      });
    } else {
      const [x, y] = F.at(0.9, 0.55);
      cols.forEach((c, i) => { ctx.strokeStyle = c; ctx.lineWidth = F.s * 0.035; ctx.beginPath(); ctx.arc(x, y, F.s * (0.22 - i * 0.03), Math.PI + f.angle, 2 * Math.PI + f.angle); ctx.stroke(); });
    }
  }
}

// Wave M API, kept for app code and tests: one shared instance for Live and photos.
const shared = new FaceFx();
export function resetMeshFx() { shared.reset(); }
export function drawMeshFx(ctx, faces, opts = {}) { return shared.draw(ctx, faces, opts); }
