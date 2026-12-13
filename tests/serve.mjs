// Tiny static server for local runs and Playwright (qa-test-engineer). No dependencies.
// Usage (from the repo root): node tests/serve.mjs [port]   → http://localhost:8080
// Serves the repo root with correct MIME types (incl. application/wasm) and applies the
// repo's Netlify `_headers` rules, so local runs see the same headers as the live site
// (including the page CSP). Never open the app from file://.
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const ROOT_PREFIX = ROOT.endsWith(sep) ? ROOT : ROOT + sep;
const PORT = Number(process.argv[2] || process.env.PORT || 8080);
// Test-only: OPENCV_STUB=1 serves tests/fixtures/opencv-stub.js in place of the real OpenCV.js.
const STUB = process.env.OPENCV_STUB === '1';
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.txt': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.wasm': 'application/wasm', '.md': 'text/plain; charset=utf-8', '.ico': 'image/x-icon',
};

// Parse _headers: a path line (no indent) followed by indented "Name: value" lines.
function escapeRe(s) { return s.replace(/[.+?^${}()|[\]\\]/g, '\\$&'); }
const RULES = [];
try {
  let cur = null;
  for (const line of (await readFile(join(ROOT, '_headers'), 'utf8')).split('\n')) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    if (!/^\s/.test(line)) {
      cur = { re: new RegExp('^' + escapeRe(line.trim()).replace(/\*/g, '.*') + '$'), headers: {} };
      RULES.push(cur);
    } else if (cur) {
      const i = line.indexOf(':');
      cur.headers[line.slice(0, i).trim()] = line.slice(i + 1).trim();
    }
  }
} catch { /* no _headers file: serve without extra headers */ }
const headersFor = (p) => Object.assign({}, ...RULES.filter((r) => r.re.test(p)).map((r) => r.headers));

createServer(async (req, res) => {
  try {
    const urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const path = urlPath.endsWith('/') ? urlPath + 'index.html' : urlPath;
    let file = normalize(join(ROOT, path));
    if (STUB && path === '/vendor/opencv-4.13.0/opencv.js') file = join(ROOT, 'tests/fixtures/opencv-stub.js');
    if (!file.startsWith(ROOT_PREFIX)) { res.writeHead(403).end(); return; }
    const s = await stat(file);
    if (!s.isFile()) throw new Error('not a file');
    res.writeHead(200, {
      'Content-Type': TYPES[extname(file)] || 'application/octet-stream',
      'Cache-Control': 'public, max-age=0, must-revalidate',   // Netlify's default for app files
      ...headersFor(urlPath),
    });
    res.end(await readFile(file));
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found');
  }
}).listen(PORT, () => console.log(`Sketch Studio on http://localhost:${PORT}${STUB ? ' (OPENCV_STUB: fake OpenCV for wiring tests)' : ''}`));
