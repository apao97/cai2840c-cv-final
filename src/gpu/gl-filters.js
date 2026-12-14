// src/gpu/gl-filters.js — Fast mode: real-time camera filters on the GPU (WebGL 2)
//
// Live "Fast mode" (docs/handoffs/decisions.md, Wave I) draws each camera frame straight from the
// <video> element into a WebGL 2 canvas, at the display's frame rate, with one of three fragment
// shaders written from scratch for this project:
//   vhs     VHS tape: per-line wobble, glitch tears, rolling tracking bar, chroma shift and bleed,
//           scanlines, tape noise, then 4×4 ordered (Bayer) dithering to a few levels per channel.
//   sketch  Pencil: colour-dodge of the grey image by its ring-blurred self, Sobel edge darkening,
//           cross-hatching in the shadows and paper grain.
//   dots    Pointillist: a jittered grid of round paint dots (3×3 neighbourhood search per pixel),
//           each coloured from the photo at its centre, bigger in dark areas, on warm paper.
// A second pass draws a PNG face mask (premultiplied-alpha blending) on a quad placed from YuNet's
// eye landmarks (see maskQuad below). No library is used: WebGL 2 is a browser API.
//
// Performance: one texture upload per frame (texSubImage2D from the video), one full-screen
// triangle, one quad per face; no readPixels. The caller copies the canvas with drawImage.
// The module touches no DOM outside its own canvas and has pure helpers for unit tests.

/** Mask convention: in the PNG, the eye centres sit 40 % down, at 35 % and 65 % across. */
export const MASK_ANCHOR = Object.freeze({ y: 0.40, left: 0.35, right: 0.65 });
export const MASK_MAX_BYTES = 2 * 1024 * 1024;
export const MASK_MAX_EDGE = 1024;

/** The three Fast filters: two sliders each (0–100, default 50), like the CPU styles. */
export const FAST_FILTERS = Object.freeze([
  { id: 'vhs', label: 'VHS glitch', sliders: ['Glitch', 'Dither'] },
  { id: 'sketch', label: 'Sketch', sliders: ['Detail', 'Darkness'] },
  { id: 'dots', label: 'Pointillist', sliders: ['Dot detail', 'Colour'] },
  { id: 'none', label: 'No filter', sliders: ['', ''], noSliders: true },   // Wave M: masks / green screen only
]);
const KIND_INDEX = { vhs: 0, sketch: 1, dots: 2, none: 3 };

function hexToRgb(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''));
  const n = m ? parseInt(m[1], 16) : 0;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
/** Key colour in CbCr (0..1) and its strongest channel, as in src/fx/greenscreen.js. */
export function keyCbCr(hex) {
  const [r, g, b] = hexToRgb(hex).map((v) => v / 255);
  return {
    cb: -0.168736 * r - 0.331264 * g + 0.5 * b + 128 / 255,         // JPEG YCbCr offset, as on the worker path
    cr: 0.5 * r - 0.418688 * g - 0.081312 * b + 128 / 255,
    dom: g >= r && g >= b ? 1 : b >= r ? 2 : 0,
  };
}
/** uv transform that covers a w×h output with a bw×bh picture (centre crop). */
export function coverFit(bw, bh, w, h) {
  const s = Math.max(w / bw, h / bh);
  const sx = w / (bw * s), sy = h / (bh * s);
  return { scale: [sx, sy], offset: [(1 - sx) / 2, (1 - sy) / 2] };
}

/** True when this browser can create a WebGL 2 context (cheap; the context is thrown away). */
export function gpuSupported() {
  try {
    if (typeof document === 'undefined') return false;
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2');
    const ok = !!gl;
    if (gl) { const ext = gl.getExtension('WEBGL_lose_context'); if (ext) ext.loseContext(); }
    return ok;
  } catch (_) { return false; }
}

/**
 * Corners of the mask quad in canvas pixels (top-left origin), clockwise from top-left.
 * face: {cx, cy, eye, angle} — eye midpoint, distance between the eyes and the eye-line angle,
 * all in canvas pixels. The mask's anchor (50 %, 40 %) lands on the eye midpoint and its eye
 * spacing (30 % of its width) matches `eye`, times `scale`.
 */
export function maskQuad(face, maskW, maskH, scale = 1) {
  const W = (face.eye / (MASK_ANCHOR.right - MASK_ANCHOR.left)) * scale;
  const H = W * (maskH / maskW);
  const ax = 0.5, ay = MASK_ANCHOR.y;
  const cos = Math.cos(face.angle), sin = Math.sin(face.angle);
  const local = [[-ax * W, -ay * H], [(1 - ax) * W, -ay * H], [(1 - ax) * W, (1 - ay) * H], [-ax * W, (1 - ay) * H]];
  return local.map(([x, y]) => [face.cx + x * cos - y * sin, face.cy + x * sin + y * cos]);
}

/** Face geometry from YuNet landmarks (re/le: right and left eye), like src/fx/face.js. */
export function faceGeometry(f) {
  const cx = (f.re.x + f.le.x) / 2, cy = (f.re.y + f.le.y) / 2;
  const dx = f.le.x - f.re.x, dy = f.le.y - f.re.y;
  return { cx, cy, eye: Math.max(4, Math.hypot(dx, dy)), angle: Math.atan2(dy, dx) };
}

/**
 * Ease tracked faces toward new detections (matched by nearest centre), so the mask glides
 * between the ~10 detections a second instead of jumping. k = 0..1 share of the way per step.
 */
export function easeFaces(prev, next, k) {
  if (!prev || !prev.length) return next.map((g) => ({ ...g }));
  return next.map((g) => {
    let best = null, bestD = Infinity;
    for (const p of prev) { const d = Math.hypot(p.cx - g.cx, p.cy - g.cy); if (d < bestD) { bestD = d; best = p; } }
    if (!best || bestD > g.eye * 2) return { ...g };
    let da = g.angle - best.angle;
    while (da > Math.PI) da -= 2 * Math.PI;
    while (da < -Math.PI) da += 2 * Math.PI;
    const mix = (a, b) => a + (b - a) * k;
    return { cx: mix(best.cx, g.cx), cy: mix(best.cy, g.cy), eye: mix(best.eye, g.eye), angle: best.angle + da * k };
  });
}

// ---------------------------------------------------------------- shaders
const VS_FULL = `#version 300 es
out vec2 v_uv;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));   // full-screen triangle
  v_uv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const FS_FILTER = `#version 300 es
precision highp float;
uniform sampler2D u_tex;
uniform vec2 u_res;        // output size in pixels
uniform float u_time;      // seconds
uniform float u_a;         // slider 1, 0..1
uniform float u_b;         // slider 2, 0..1
uniform float u_strength;  // 0..1, mix with the camera picture
uniform int u_kind;        // 0 vhs, 1 sketch, 2 dots
// Wave K: green screen. u_gs 0 = off, 1 = colour key, 2 = person cutout (Wave M, u_pmask).
uniform int u_gs;
uniform sampler2D u_pmask;  // person probability (R, rows top → bottom), from PP-HumanSeg in the worker
uniform float u_wrap;       // light wrap amount 0..1
uniform vec2 u_key;        // key colour in CbCr (0..1)
uniform int u_dom;         // key's strongest channel: 0 r, 1 g, 2 b
uniform float u_tol, u_soft, u_spill;
uniform int u_bgMode;      // 0 blur, 1 colour, 2 picture/video texture
uniform vec3 u_bgColor;
uniform sampler2D u_bg;
uniform vec2 u_bgScale, u_bgOffset;   // cover-fit of the background texture
in vec2 v_uv;
out vec4 o;

const vec3 LUMA = vec3(0.299, 0.587, 0.114);
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
vec2 cbcr(vec3 c) { return vec2(dot(c, vec3(-0.168736, -0.331264, 0.5)), dot(c, vec3(0.5, -0.418688, -0.081312))) + 128.0 / 255.0; }
float pmask(vec2 uv) { return texture(u_pmask, vec2(uv.x, 1.0 - uv.y)).r; }
// Wave M: person alpha sharpened to the picture's real edges: in the uncertain band, project the
// pixel between the average colour of nearby sure-person and sure-background samples.
float personAlpha(vec2 uv) {
  float p = pmask(uv);
  float a = smoothstep(0.5 - u_soft, 0.5 + u_soft, p);
  if (a <= 0.01 || a >= 0.99) return a;
  vec3 F = vec3(0.0), B = vec3(0.0);
  float nf = 0.0, nb = 0.0;
  vec2 rad = vec2(0.03 * u_res.y / u_res.x, 0.03);
  for (int i = 0; i < 12; i++) {
    float an = float(i) * 0.5235988;
    for (int j = 1; j <= 2; j++) {
      vec2 q = uv + vec2(cos(an), sin(an)) * rad * float(j) * 0.5;
      float pq = pmask(q);
      vec3 c = texture(u_tex, q).rgb;
      if (pq > 0.8) { F += c; nf += 1.0; } else if (pq < 0.2) { B += c; nb += 1.0; }
    }
  }
  if (nf < 1.0 || nb < 1.0) return a;
  F /= nf; B /= nb;
  vec3 d = F - B;
  float L = dot(d, d);
  if (L < 0.003) return a;
  float ap = clamp(dot(texture(u_tex, uv).rgb - B, d) / L, 0.0, 1.0);
  float conf = clamp((sqrt(L) - 0.05) / 0.2, 0.0, 1.0) * 0.85;
  return mix(a, ap, conf);
}
float keyAlpha(vec2 uv) {
  if (u_gs == 2) return personAlpha(uv);
  float d = distance(cbcr(texture(u_tex, uv).rgb), u_key);
  return smoothstep(u_tol, u_tol + u_soft, d);
}
vec4 srcTex(vec2 uv) {
  vec4 c = texture(u_tex, uv);
  if (u_gs == 1 && u_spill > 0.0) {   // spill removal: colour key only
    float cap = u_dom == 0 ? max(c.g, c.b) : u_dom == 1 ? max(c.r, c.b) : max(c.r, c.g);
    if (u_dom == 0 && c.r > cap) c.r -= (c.r - cap) * u_spill;
    if (u_dom == 1 && c.g > cap) c.g -= (c.g - cap) * u_spill;
    if (u_dom == 2 && c.b > cap) c.b -= (c.b - cap) * u_spill;
  }
  return c;
}
vec3 background(vec2 uv) {
  if (u_bgMode == 1) return u_bgColor;
  if (u_bgMode == 2) return texture(u_bg, uv * u_bgScale + u_bgOffset).rgb;
  // blur (Wave M): taps on a low mip level of the camera picture: smooth, no ring artefacts
  vec3 s = vec3(0.0);
  for (int i = 0; i < 8; i++) {
    float an = float(i) * 0.7853982;
    vec2 o = vec2(cos(an), sin(an) * u_res.x / u_res.y);
    s += textureLod(u_tex, uv + o * 0.02, 4.5).rgb;
  }
  return (s / 8.0) * 0.7 + textureLod(u_tex, uv, 5.0).rgb * 0.3;
}
float lum(vec2 uv) { return dot(srcTex(uv).rgb, LUMA); }
float bayer4(vec2 p) {
  const float m[16] = float[16](0., 8., 2., 10., 12., 4., 14., 6., 3., 11., 1., 9., 15., 7., 13., 5.);
  ivec2 i = ivec2(mod(p, 4.0));
  return (m[i.x + i.y * 4] + 0.5) / 16.0;
}

vec3 vhs(vec2 uv) {
  float t = u_time;
  float px = max(1.0, floor(u_res.y / 480.0));              // tape "pixels" scale with the picture
  float line = floor(gl_FragCoord.y / (2.0 * px));
  float jit = (hash(vec2(line, floor(t * 30.0))) - 0.5) * 0.004 * (0.3 + u_a);
  float band = floor(uv.y * 14.0 + floor(t * 3.0) * 7.0);   // glitch tears: a few bands jump sideways
  float tear = step(1.0 - 0.16 * u_a, hash(vec2(band, floor(t * 9.0))));
  jit += tear * (hash(vec2(band, floor(t * 23.0))) - 0.5) * 0.14 * u_a;
  float roll = 1.0 - fract(t * 0.07);                       // rolling tracking bar
  float bar = smoothstep(0.035, 0.0, abs(uv.y - roll));
  jit += bar * 0.025 * (0.2 + u_a);
  vec2 p = vec2(uv.x + jit, uv.y);
  float ca = 0.0015 + 0.007 * u_a;                          // chroma shift
  vec3 c0 = srcTex(p).rgb;
  vec3 col = vec3(srcTex(p + vec2(ca, 0.0)).r, c0.g, srcTex(p - vec2(ca, 0.0)).b);
  vec3 bl = (srcTex(p + vec2(0.006, 0.0)).rgb + srcTex(p - vec2(0.006, 0.0)).rgb + c0) / 3.0;
  float Y = dot(col, LUMA);
  col = vec3(Y) + (bl - vec3(dot(bl, LUMA))) * 1.2;        // sharp luma, bled chroma
  col = col * vec3(1.03, 1.0, 0.93) * 0.9 + 0.055;         // tape cast, lifted blacks
  col *= 0.86 + 0.14 * sin(gl_FragCoord.y / px * 3.14159);  // scanlines
  float n = hash(floor(gl_FragCoord.xy / px) + fract(t) * 97.0);
  col += (n - 0.5) * (0.05 + 0.3 * bar + 0.08 * tear) * (0.4 + u_b);
  float levels = mix(24.0, 4.0, u_b);                       // ordered dither to few levels
  float d = bayer4(floor(gl_FragCoord.xy / px)) - 0.5;
  col = floor(col * (levels - 1.0) + 0.5 + d) / (levels - 1.0);
  vec2 q = uv - 0.5;
  col *= 1.0 - dot(q, q) * 0.7;                             // vignette
  return clamp(col, 0.0, 1.0);
}

vec3 sketch(vec2 uv) {
  vec2 px = 1.0 / u_res;
  float g = lum(uv);
  float r = mix(12.0, 2.5, u_a) * max(1.0, u_res.y / 720.0);
  float s = 0.0;
  for (int i = 0; i < 12; i++) {                            // ring blur at two radii
    float an = float(i) * 0.5235988;
    vec2 off = vec2(cos(an), sin(an)) * px * r;
    s += lum(uv + off) + lum(uv + off * 0.5);
  }
  float blurG = s / 24.0;
  float dodge = clamp(g / max(blurG, 0.03), 0.0, 1.0);    // colour dodge: g / blur(g)
  float k = mix(1.6, 1.0, u_a);                             // Sobel edges
  float tl = lum(uv + px * vec2(-k, k)), tc = lum(uv + px * vec2(0, k)), tr = lum(uv + px * vec2(k, k));
  float ml = lum(uv + px * vec2(-k, 0)), mr = lum(uv + px * vec2(k, 0));
  float bl = lum(uv + px * vec2(-k, -k)), bc = lum(uv + px * vec2(0, -k)), br = lum(uv + px * vec2(k, -k));
  float gx = (tr + 2.0 * mr + br) - (tl + 2.0 * ml + bl);
  float gy = (tl + 2.0 * tc + tr) - (bl + 2.0 * bc + br);
  float e = length(vec2(gx, gy));
  float pencil = pow(dodge, mix(1.0, 3.2, u_b));
  pencil *= 1.0 - smoothstep(0.08, 0.6, e) * mix(0.25, 0.85, u_b);
  float hatch = step(0.55, fract((gl_FragCoord.x + gl_FragCoord.y) / 6.0));
  float hatch2 = step(0.55, fract((gl_FragCoord.x - gl_FragCoord.y) / 6.0));
  float shade = smoothstep(0.5, 0.12, g) * u_b;
  pencil = min(pencil, mix(1.0, 0.72 + 0.28 * hatch, shade));
  pencil = min(pencil, mix(1.0, 0.72 + 0.28 * hatch2, smoothstep(0.3, 0.05, g) * u_b));
  float paper = 0.955 + 0.045 * hash(floor(gl_FragCoord.xy / 1.5));
  return vec3(pencil) * vec3(0.985, 0.97, 0.94) * paper;
}

vec3 dots(vec2 uv) {
  float cell = mix(18.0, 4.0, u_a) * max(1.0, u_res.y / 720.0);
  vec2 p = gl_FragCoord.xy / cell;
  vec2 ip = floor(p);
  vec3 col = vec3(0.97, 0.95, 0.9) * (0.96 + 0.04 * hash(floor(gl_FragCoord.xy / 2.0)));   // paper
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 c = ip + vec2(x, y);
      vec2 jitter = vec2(hash(c), hash(c + 17.31)) - 0.5;
      vec2 center = c + 0.5 + jitter * 0.7;
      vec3 s = srcTex(center * cell / u_res).rgb;
      float l = dot(s, LUMA);
      s = clamp(mix(vec3(l), s, 1.0 + 0.9 * u_b), 0.0, 1.0);
      float rad = mix(0.42, 0.78, 1.0 - l) * mix(0.85, 1.15, u_b);
      float d = length(p - center) / rad;
      float a = 1.0 - smoothstep(0.82, 1.0, d);             // soft-edged dot
      col = mix(col, s * (0.9 + 0.1 * (1.0 - d)), a);
    }
  }
  return col;
}

void main() {
  vec3 src = srcTex(v_uv).rgb;
  vec3 fx = u_kind == 0 ? vhs(v_uv) : u_kind == 1 ? sketch(v_uv) : u_kind == 2 ? dots(v_uv) : src;
  vec3 col = mix(src, fx, u_strength);
  if (u_gs > 0) {                                        // the new background stays unfiltered
    float a = keyAlpha(v_uv);
    vec3 bg = background(v_uv);
    if (u_wrap > 0.0 && a > 0.0) {                       // light wrap near the outline
      float ring = 0.0;
      vec2 r = vec2(0.012 * u_res.y / u_res.x, 0.012);
      for (int i = 0; i < 6; i++) {
        float an = float(i) * 1.0471976;
        ring += u_gs == 2 ? smoothstep(0.5 - u_soft, 0.5 + u_soft, pmask(v_uv + vec2(cos(an), sin(an)) * r))
                          : smoothstep(u_tol, u_tol + u_soft, distance(cbcr(texture(u_tex, v_uv + vec2(cos(an), sin(an)) * r).rgb), u_key));
      }
      float k = min(0.6, a * (1.0 - ring / 6.0) * 2.2 * u_wrap * 0.6);
      col = mix(col, bg, k);
    }
    col = mix(bg, col, a);
  }
  o = vec4(col, 1.0);
}`;

const VS_MASK = `#version 300 es
in vec2 a_pos;   // clip space
in vec2 a_uv;
out vec2 v_uv;
void main() { v_uv = a_uv; gl_Position = vec4(a_pos, 0.0, 1.0); }`;

const FS_MASK = `#version 300 es
precision mediump float;
uniform sampler2D u_mask;
uniform float u_alpha;
in vec2 v_uv;
out vec4 o;
void main() { vec4 c = texture(u_mask, v_uv); o = vec4(c.rgb * c.a, c.a) * u_alpha; }`;

function compile(gl, type, src) {
  const sh = gl.createShader(type);
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(sh);
    gl.deleteShader(sh);
    throw new Error(`Shader did not compile: ${log}`);
  }
  return sh;
}
function program(gl, vs, fs) {
  const p = gl.createProgram();
  const a = compile(gl, gl.VERTEX_SHADER, vs), b = compile(gl, gl.FRAGMENT_SHADER, fs);
  gl.attachShader(p, a); gl.attachShader(p, b);
  gl.linkProgram(p);
  gl.deleteShader(a); gl.deleteShader(b);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`Shader did not link: ${gl.getProgramInfoLog(p)}`);
  return p;
}
function makeTexture(gl) {
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return t;
}

/**
 * const gpu = new GpuFilters();           // gpu.ok === false → use the CPU path
 * gpu.setMask(canvasOrImage);             // once per mask (≤ 1024 px)
 * gpu.render(video, w, h, {kind, a, b, strength, time, faces, maskAlpha});
 * ctx2d.drawImage(gpu.canvas, 0, 0);      // in the same task as render()
 */
export class GpuFilters {
  constructor() {
    this.canvas = document.createElement('canvas');
    this.ok = false;
    this.lost = false;
    this.error = '';
    this._mask = null;           // {source, w, h}
    this.canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.lost = true; this.ok = false; });
    this.canvas.addEventListener('webglcontextrestored', () => { this.lost = false; this._init(); });
    this._init();
  }

  _init() {
    try {
      const gl = this.canvas.getContext('webgl2', {
        alpha: false, antialias: false, depth: false, stencil: false, premultipliedAlpha: true,
        preserveDrawingBuffer: false, powerPreference: 'high-performance', desynchronized: true,
      });
      if (!gl) throw new Error('WebGL 2 is not available');
      this.gl = gl;
      this.filterProg = program(gl, VS_FULL, FS_FILTER);
      this.maskProg = program(gl, VS_MASK, FS_MASK);
      this.u = {};
      for (const n of ['u_tex', 'u_res', 'u_time', 'u_a', 'u_b', 'u_strength', 'u_kind', 'u_gs', 'u_key', 'u_dom', 'u_tol', 'u_soft', 'u_spill',
        'u_bgMode', 'u_bgColor', 'u_bg', 'u_bgScale', 'u_bgOffset', 'u_pmask', 'u_wrap']) this.u[n] = gl.getUniformLocation(this.filterProg, n);
      this.um = { u_mask: gl.getUniformLocation(this.maskProg, 'u_mask'), u_alpha: gl.getUniformLocation(this.maskProg, 'u_alpha') };
      this.videoTex = makeTexture(gl);
      this.maskTex = makeTexture(gl);
      this.bgTex = makeTexture(gl);
      this.pmaskTex = makeTexture(gl);
      this.pmaskReady = false;
      // Wave M: mipmaps on the camera texture: clean downscaling and a cheap, smooth background blur
      gl.bindTexture(gl.TEXTURE_2D, this.videoTex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      this.bgW = 0; this.bgH = 0;
      this.texW = 0; this.texH = 0;
      this.emptyVao = gl.createVertexArray();
      this.maskVao = gl.createVertexArray();
      this.maskBuf = gl.createBuffer();
      gl.bindVertexArray(this.maskVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.maskBuf);
      gl.bufferData(gl.ARRAY_BUFFER, 4 * 4 * 6 * 4, gl.DYNAMIC_DRAW);   // up to 4 faces × 6 vertices × (x,y,u,v)
      const aPos = gl.getAttribLocation(this.maskProg, 'a_pos'), aUv = gl.getAttribLocation(this.maskProg, 'a_uv');
      gl.enableVertexAttribArray(aPos); gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 16, 0);
      gl.enableVertexAttribArray(aUv); gl.vertexAttribPointer(aUv, 2, gl.FLOAT, false, 16, 8);
      gl.bindVertexArray(null);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);         // texture row 0 = bottom, like GL
      if (this._mask) this._uploadMask();
      this.ok = true;
      this.error = '';
    } catch (err) {
      this.ok = false;
      this.error = String(err && err.message || err);
    }
  }

  /** Mask image (canvas, image or bitmap drawn into a canvas by the caller). */
  setMask(source) {
    if (!source) { this._mask = null; return; }
    this._mask = { source, w: source.width, h: source.height };
    if (this.ok) this._uploadMask();
  }
  /** Wave K: green screen picture or video frame (call each frame for a video). */
  setBackground(source) {
    if (!this.ok || !source) return;
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.bgTex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    this.bgW = source.videoWidth || source.width; this.bgH = source.videoHeight || source.height;
    gl.activeTexture(gl.TEXTURE0);
  }

  /** Wave M: person probabilities (Uint8Array size×size, 255 = person, rows top → bottom). */
  setPersonMask(mask, size) {
    if (!this.ok || !mask || !size) return;
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, this.pmaskTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, size, size, 0, gl.RED, gl.UNSIGNED_BYTE, mask);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.activeTexture(gl.TEXTURE0);
    this.pmaskReady = true;
  }

  get maskSize() { return this._mask ? { w: this._mask.w, h: this._mask.h } : null; }

  _uploadMask() {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.maskTex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this._mask.source);
  }

  /**
   * Draw one frame. source: <video> (or canvas/image) at least 2×2. w, h: output size.
   * opts.faces: [{cx, cy, eye, angle}] in output pixels; drawn only when a mask is set.
   */
  render(source, w, h, { kind = 'vhs', a = 0.5, b = 0.5, strength = 1, time = 0, faces = [], maskAlpha = 1, gs = null } = {}) {
    if (!this.ok || this.lost) return false;
    const gl = this.gl;
    if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
    gl.viewport(0, 0, w, h);
    // camera frame → texture (allocate on size change, then update in place)
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.videoTex);
    const sw = source.videoWidth || source.width, sh = source.videoHeight || source.height;
    if (sw !== this.texW || sh !== this.texH) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
      this.texW = sw; this.texH = sh;
    } else {
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, source);
    }
    gl.generateMipmap(gl.TEXTURE_2D);
    // filter pass
    gl.disable(gl.BLEND);
    gl.useProgram(this.filterProg);
    gl.uniform1i(this.u.u_tex, 0);
    gl.uniform2f(this.u.u_res, w, h);
    gl.uniform1f(this.u.u_time, time);
    gl.uniform1f(this.u.u_a, a);
    gl.uniform1f(this.u.u_b, b);
    gl.uniform1f(this.u.u_strength, strength);
    gl.uniform1i(this.u.u_kind, KIND_INDEX[kind] ?? 0);
    this._greenScreen(gs, w, h);
    gl.bindVertexArray(this.emptyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    // mask pass
    if (this._mask && faces && faces.length) {
      const n = Math.min(4, faces.length);
      const data = new Float32Array(n * 6 * 4);
      // texture uv: (0,1) = top-left of the PNG because of UNPACK_FLIP_Y
      const uvs = [[0, 1], [1, 1], [1, 0], [0, 0]];
      let k = 0;
      for (let f = 0; f < n; f++) {
        const q = maskQuad(faces[f], this._mask.w, this._mask.h);
        for (const i of [0, 1, 2, 0, 2, 3]) {
          data[k++] = (q[i][0] / w) * 2 - 1;
          data[k++] = 1 - (q[i][1] / h) * 2;
          data[k++] = uvs[i][0];
          data[k++] = uvs[i][1];
        }
      }
      gl.useProgram(this.maskProg);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.maskTex);
      gl.uniform1i(this.um.u_mask, 1);
      gl.uniform1f(this.um.u_alpha, maskAlpha);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);          // premultiplied in the shader
      gl.bindVertexArray(this.maskVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.maskBuf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, data);
      gl.drawArrays(gl.TRIANGLES, 0, n * 6);
      gl.disable(gl.BLEND);
    }
    gl.bindVertexArray(null);
    return true;
  }

  /** Uniforms for the colour-key green screen (see FS_FILTER). gs = null switches it off. */
  _greenScreen(gs, w, h) {
    const gl = this.gl, u = this.u;
    const person = gs && gs.key === 'person';
    if (person && !this.pmaskReady) gs = null;            // no mask yet: show the camera as it is
    gl.uniform1i(u.u_gs, !gs ? 0 : person ? 2 : 1);
    if (!gs) return;
    gl.uniform1f(u.u_wrap, gs.wrap || 0);
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, this.pmaskTex);
    gl.uniform1i(u.u_pmask, 3);
    gl.activeTexture(gl.TEXTURE0);
    const k = keyCbCr(gs.color);
    gl.uniform2f(u.u_key, k.cb, k.cr);
    gl.uniform1i(u.u_dom, k.dom);
    gl.uniform1f(u.u_tol, (8 + gs.tolerance * 70) / 255);
    gl.uniform1f(u.u_soft, person ? 0.06 + gs.softness * 0.3 : (2 + gs.softness * 50) / 255);
    gl.uniform1f(u.u_spill, gs.spill);
    const tex = gs.bg === 'image' || gs.bg === 'video';
    gl.uniform1i(u.u_bgMode, gs.bg === 'color' ? 1 : tex && this.bgW ? 2 : 0);
    const c = hexToRgb(gs.bgColor);
    gl.uniform3f(u.u_bgColor, c[0] / 255, c[1] / 255, c[2] / 255);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.bgTex);
    gl.uniform1i(u.u_bg, 2);
    const f = coverFit(this.bgW || 1, this.bgH || 1, w, h);
    gl.uniform2f(u.u_bgScale, f.scale[0], f.scale[1]);
    gl.uniform2f(u.u_bgOffset, f.offset[0], f.offset[1]);
    gl.activeTexture(gl.TEXTURE0);
  }

  dispose() {
    const gl = this.gl;
    if (!gl) return;
    for (const t of [this.videoTex, this.maskTex, this.bgTex, this.pmaskTex]) gl.deleteTexture(t);
    gl.deleteBuffer(this.maskBuf);
    gl.deleteVertexArray(this.maskVao);
    gl.deleteVertexArray(this.emptyVao);
    gl.deleteProgram(this.filterProg);
    gl.deleteProgram(this.maskProg);
    const ext = gl.getExtension('WEBGL_lose_context');
    if (ext) ext.loseContext();
    this.ok = false;
  }
}

/**
 * Read a user's mask file: PNG only, ≤ 2 MB, scaled to ≤ 1024 px into a canvas.
 * Resolves {canvas} or {error:'type'|'size'|'decode'}.
 */
export async function loadMaskFile(file) {
  if (!file || file.type !== 'image/png') return { error: 'type' };
  if (file.size > MASK_MAX_BYTES) return { error: 'size' };
  return loadMaskBlob(file);
}
export async function loadMaskBlob(blob) {
  try {
    const bmp = await createImageBitmap(blob);
    const s = Math.min(1, MASK_MAX_EDGE / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(bmp.width * s));
    c.height = Math.max(1, Math.round(bmp.height * s));
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    if (bmp.close) bmp.close();
    return { canvas: c };
  } catch (_) {
    return { error: 'decode' };
  }
}
