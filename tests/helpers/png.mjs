// Make PNG fixtures in memory (no binary files in Git, no licences to worry about).
import { deflateSync } from 'node:zlib';

const T = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = T[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'ascii');
  data.copy(out, 8);
  out.writeUInt32BE(crc(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

/** RGB PNG; pixel(x, y) → [r, g, b]. Default: a synthetic "photo" with gradients, a face-like disc and stripes. */
export function makePng(width, height, pixel = scene(width, height)) {
  const raw = Buffer.alloc((width * 3 + 1) * height);
  let o = 0;
  for (let y = 0; y < height; y++) {
    raw[o++] = 0;
    for (let x = 0; x < width; x++) { const [r, g, b] = pixel(x, y); raw[o++] = r; raw[o++] = g; raw[o++] = b; }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 6 })), chunk('IEND', Buffer.alloc(0))]);
}

export function scene(w, h) {
  const cx = w * 0.5, cy = h * 0.45, r = Math.min(w, h) * 0.25;
  return (x, y) => {
    const d = Math.hypot(x - cx, y - cy);
    if (d < r) { const s = 200 - (d / r) * 80; return [s, s * 0.8, s * 0.7]; }
    if (Math.floor(x / (w / 16)) % 2 === 0 && y > h * 0.8) return [40, 40, 60];
    return [(x / w) * 120 + 60, (y / h) * 120 + 60, 180];
  };
}
