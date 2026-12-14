// src/mesh-fx.js — face mesh effects, drawn on the page over the finished picture (owner: web-platform-engineer, Wave M)
//
// Procedural and original: lines, arcs, dots and gradients along MediaPipe Face Mesh points
// (src/face-track.js). No images, fonts, SDKs or copied designs. Effects react to the face:
// opening the mouth throws sparks, closing an eye flashes a star, and everything follows each
// face's own tilt and size. Up to 3 faces. Particles live in memory only (cleared on reset()).
//
// drawMeshFx(ctx, faces, {kind, strength, w, h, t}) — faces: tracked faces with .points (normalized
// Float32Array x,y pairs), .mouth, .blinkL, .blinkR, .eye, .angle, .id.

import { LM } from './face-track.js';

export const MESH_KINDS = Object.freeze(['paint', 'points', 'mouth', 'eyes']);
export const MESH_LABELS = Object.freeze({ paint: 'Neon face paint', points: 'Point cloud', mouth: 'Mouth sparks', eyes: 'Eye glow & wink stars' });

const MOUTH_OPEN = 0.28;
const EYE_SHUT = 0.13;
const MAX_PARTS = 160;
let parts = [];
const shut = new Map();     // face id → {L, R} eye state, to spark once per blink

export function resetMeshFx() { parts = []; shut.clear(); }

const pt = (f, i, w, h) => [f.points[2 * i] * w, f.points[2 * i + 1] * h];
function path(ctx, f, idx, w, h, close = true) {
  ctx.beginPath();
  idx.forEach((i, k) => { const [x, y] = pt(f, i, w, h); if (k) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
  if (close) ctx.closePath();
}
const hue = (t, off) => `hsl(${(t * 40 + off) % 360} 100% 62%)`;

function spawn(x, y, n, size, colours, speed, kind) {
  for (let i = 0; i < n && parts.length < MAX_PARTS; i++) {
    const a = Math.random() * Math.PI * 2, v = speed * (0.4 + Math.random());
    parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - speed * 0.3, life: 1, decay: 0.03 + Math.random() * 0.03,
      r: size * (0.5 + Math.random()), c: colours[i % colours.length], kind });
  }
}
function star(ctx, x, y, r, rot) {
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const rr = i % 2 ? r * 0.38 : r, a = rot + (i * Math.PI) / 4;
    if (i) ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); else ctx.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  ctx.closePath();
  ctx.fill();
}

function paint(ctx, f, w, h, s, t) {
  const px = f.eye * w;                         // eye distance in pixels: everything scales with it
  const glow = 1 + Math.min(1, f.mouth / 0.5) * 0.8;   // brighter while the mouth is open
  ctx.lineJoin = ctx.lineCap = 'round';
  ctx.shadowBlur = px * 0.18 * glow;
  const lines = [[LM.oval, 0], [LM.browR, 60, false], [LM.browL, 60, false], [LM.eyeR, 180], [LM.eyeL, 180], [LM.lipsOuter, 300]];
  for (const [idx, off, close] of lines) {
    ctx.strokeStyle = ctx.shadowColor = hue(t, off);
    ctx.lineWidth = Math.max(1.5, px * 0.035);
    path(ctx, f, idx, w, h, close !== false);
    ctx.stroke();
  }
  // cheek stripes: three short strokes under each eye, rotated with the face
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
  ctx.shadowBlur = 0;
}

function points(ctx, f, w, h, s, t) {
  const n = Math.min(468, f.points.length / 2);
  const r = Math.max(1, f.eye * w * 0.012);
  for (let i = 0; i < n; i++) {
    const [x, y] = pt(f, i, w, h);
    const tw = 0.55 + 0.45 * Math.sin(t * 4 + i * 0.37);
    ctx.fillStyle = `hsla(${185 + (i % 40)} 100% ${60 + 20 * tw}% / ${0.55 + 0.45 * tw})`;
    ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
  }
}

function mouthFx(ctx, f, w, h, s, t) {
  const [x1, y1] = pt(f, LM.mouthTop, w, h), [x2, y2] = pt(f, LM.mouthBottom, w, h);
  const px = f.eye * w;
  const open = f.mouth;
  // a soft ring that grows with the mouth, always shown so you can see it react
  ctx.strokeStyle = `rgba(255, 220, 120, ${0.25 + Math.min(0.6, open)})`;
  ctx.lineWidth = Math.max(1.5, px * 0.03);
  path(ctx, f, LM.lipsInner, w, h);
  ctx.stroke();
  if (open > MOUTH_OPEN) spawn((x1 + x2) / 2, (y1 + y2) / 2, 3 + Math.round(open * 6), px * 0.06, ['#ffd84d', '#ff7a3d', '#ffffff', '#ff4fd8'], px * 0.05, 'spark');
}

function eyesFx(ctx, f, w, h, s, t) {
  const px = f.eye * w;
  const st = shut.get(f.id) || { L: false, R: false };
  for (const [side, iris, open] of [['R', LM.irisR, f.blinkR], ['L', LM.irisL, f.blinkL]]) {
    if (f.points.length / 2 <= iris) continue;
    const [x, y] = pt(f, iris, w, h);
    const closed = open < EYE_SHUT;
    if (!closed) {
      const g = ctx.createRadialGradient(x, y, 0, x, y, px * 0.22);
      g.addColorStop(0, 'rgba(120, 255, 240, 0.9)');
      g.addColorStop(0.35, 'rgba(60, 180, 255, 0.45)');
      g.addColorStop(1, 'rgba(60, 120, 255, 0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(x, y, px * 0.22, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(200, 255, 255, 0.9)';
      ctx.lineWidth = Math.max(1, px * 0.015);
      ctx.beginPath(); ctx.arc(x, y, px * 0.09, t * 3, t * 3 + Math.PI * 1.4); ctx.stroke();
    } else if (!st[side]) {
      spawn(x, y - px * 0.05, 6, px * 0.08, ['#ffffff', '#fff3a0', '#9ffcff'], px * 0.04, 'star');   // wink!
    }
    st[side] = closed;
  }
  shut.set(f.id, st);
}

function stepParts(ctx, t) {
  parts = parts.filter((p) => (p.life -= p.decay) > 0);
  for (const p of parts) {
    p.x += p.vx; p.y += p.vy; p.vy += p.r * 0.02;
    ctx.globalAlpha = Math.max(0, p.life);
    ctx.fillStyle = p.c;
    if (p.kind === 'star') star(ctx, p.x, p.y, p.r * (0.6 + p.life * 0.6), t * 2);
    else { ctx.beginPath(); ctx.arc(p.x, p.y, p.r * (0.4 + p.life * 0.6), 0, Math.PI * 2); ctx.fill(); }
  }
  ctx.globalAlpha = 1;
}

/** Draw one frame of the chosen effect on a 2D context of size w×h. Returns true if anything was drawn. */
export function drawMeshFx(ctx, faces, { kind = 'paint', strength = 0.8, w, h, t = performance.now() / 1000, still = false } = {}) {
  const s = Math.max(0, Math.min(1, strength));
  if (s <= 0 || !ctx) return false;
  if (still) {
    // A photo: draw with a private particle list, run the sparks a few steps so they show, keep Live's list
    const keep = parts, keepShut = new Map(shut);
    parts = []; shut.clear();
    try {
      const drew = drawOnce(ctx, faces, kind, s, w, h, t);
      if (kind === 'eyes') {                               // closed eyes on a photo: a star each
        for (const f of faces || []) for (const [o, i] of [[f.blinkR, LM.irisR], [f.blinkL, LM.irisL]]) {
          if (o < EYE_SHUT && f.points && f.points.length / 2 > i) {
            ctx.fillStyle = '#fff3a0';
            star(ctx, f.points[2 * i] * w, f.points[2 * i + 1] * h, f.eye * w * 0.12, 0.3);
          }
        }
      }
      for (let k = 0; k < 6 && parts.length; k++) { ctx.save(); stepParts(ctx, t + k * 0.05); ctx.restore(); }
      return drew;
    } finally {
      parts = keep; shut.clear(); for (const [k, v] of keepShut) shut.set(k, v);
    }
  }
  const drew = drawOnce(ctx, faces, kind, s, w, h, t);
  if (parts.length) { ctx.save(); stepParts(ctx, t); ctx.restore(); }
  return drew || parts.length > 0;
}

function drawOnce(ctx, faces, kind, s, w, h, t) {
  const list = (faces || []).filter((f) => f && f.points && f.points.length >= 936);
  ctx.save();
  ctx.globalAlpha = s;
  for (const f of list) {
    if (kind === 'paint') paint(ctx, f, w, h, s, t);
    else if (kind === 'points') points(ctx, f, w, h, s, t);
    else if (kind === 'mouth') mouthFx(ctx, f, w, h, s, t);
    else if (kind === 'eyes') eyesFx(ctx, f, w, h, s, t);
  }
  ctx.restore();
  return list.length > 0;
}
