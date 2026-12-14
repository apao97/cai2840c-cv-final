// Static contract checks between modules (qa-test-engineer).
// These encode CLAUDE.md "Shared contracts" and the Build checklist items that can be
// verified without a browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';

const root = new URL('../../', import.meta.url);
const read = (p) => readFileSync(new URL(p, root), 'utf8');
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
const SRC = readdirSync(new URL('src/', root)).filter((f) => f.endsWith('.js'));

test('all contract files exist', () => {
  for (const f of ['index.html', 'src/app.js', 'src/camera.js', 'src/image-input.js', 'src/engine.js',
    'src/sketch.worker.js', 'src/styles.js', 'src/db.js', 'src/styles.css', 'netlify.toml', '_headers',
    'scripts/fetch-opencv.sh', 'docs/design/flows.md', 'docs/design/visual-spec.md', '.gitignore']) {
    assert.ok(existsSync(new URL(f, root)), f);
  }
});

test('no OpenCV on the main thread: page modules never touch cv.* or load opencv.js', () => {
  for (const f of SRC.filter((f) => !['sketch.worker.js', 'styles.js'].includes(f))) {
    const code = strip(read('src/' + f));
    assert.doesNotMatch(code, /\bcv\.[A-Za-z_]/, `${f} uses cv.*`);
    assert.doesNotMatch(code, /opencv\.js/, `${f} references opencv.js`);
  }
  assert.doesNotMatch(read('index.html'), /<script[^>]*opencv|vendor\/opencv/i, 'index.html must not load OpenCV');
});

test('worker/styles never use DOM-only cv.imread / cv.imshow', () => {
  for (const f of ['src/sketch.worker.js', 'src/styles.js']) {
    assert.doesNotMatch(strip(read(f)), /cv\.(imread|imshow)\b/, f);
  }
});

test('worker loads the pinned OpenCV path, defines Module first, never awaits cv', () => {
  const w = strip(read('src/sketch.worker.js'));
  assert.match(w, /OPENCV_VERSION = '4\.13\.0'/);
  assert.match(w, /'\/vendor\/opencv-' \+ OPENCV_VERSION \+ '\/opencv\.js'/);
  assert.ok(w.indexOf('self.Module =') < w.indexOf('importScripts(OPENCV_URL)'), 'Module before importScripts');
  assert.match(w, /importScripts\('\/src\/styles\.js'\)/);
  assert.doesNotMatch(w, /await\s+(self\.)?cv\b/);
  for (const t of ["type: 'ready'", "type: 'fatal'", "type: 'result'", "type: 'error'"]) assert.ok(w.includes(t), t);
  assert.match(w, /msg\.type !== 'render'/);
  assert.match(w, /\[out\.data\.buffer\]/, 'result buffer is transferred');
});

test('styles.js: every new cv.* / cv.matFrom* / cv.Mat.ones / cv.Mat.zeros is tracked', () => {
  const s = strip(read('src/styles.js'));
  const allocs = s.match(/(new cv\.\w+\([^)]*\)|cv\.matFrom\w+\([^)]*\)|cv\.Mat\.(ones|zeros)\([^)]*\))/g) || [];
  assert.ok(allocs.length > 5);
  for (const a of allocs) {
    const i = s.indexOf(a);
    assert.match(s.slice(Math.max(0, i - 8), i), /track\($/, `untracked allocation: ${a}`);
  }
  assert.match(s, /finally\s*{[\s\S]*?\.delete\(\)/, 'deletes in finally');
  assert.match(s, /root\.STYLES = \{ pencil, ink, charcoal \}/);
  // Wave F: the 12 new ids are added with Object.assign (F-contract §1).
  const extra = s.slice(s.indexOf('Object.assign(root.STYLES'));
  for (const id of ['digicam', 'flash', 'webcam', 'glow', 'glitch', 'crossprocess', 'polaroid', 'sepia', 'vhs', 'pixel', 'halftone', 'noir']) {
    assert.match(extra.slice(0, 400), new RegExp(`\\b${id}\\b`), `Object.assign adds ${id}`);
  }
  assert.doesNotMatch(s, /cv\.(imread|imshow|randn|randu)\b|Math\.random/);
});

test('engine.js exposes the contract API and a 15 s watchdog / 30 s ready timeout', async () => {
  const e = read('src/engine.js');
  assert.match(e, /export class SketchEngine/);
  assert.match(e, /RENDER_TIMEOUT_MS = 15000/);
  assert.match(e, /READY_TIMEOUT_MS = 30000/);
  for (const m of ['render(style, params, imageData', 'restart()', 'this.ready =', '.terminate()']) assert.ok(e.includes(m), m);
  assert.match(e, /type: 'render', id: job\.id, style: job\.style, params: job\.params, imageData: job\.imageData/);
});

test('db.js exports every contract function; v1 schema; one tx per save', () => {
  const d = read('src/db.js');
  for (const fn of ['saveSketch', 'listSketches', 'getImage', 'renameSketch', 'deleteSketch', 'getSettings',
    'setSetting', 'exportAll', 'storageInfo', 'requestPersistence', 'resetAll']) {
    assert.match(d, new RegExp(`export (async )?function\\*? ?${fn}\\(`), fn);
  }
  assert.match(d, /DB_NAME = 'sketch-studio'/);
  assert.match(d, /DB_VERSION = 1/);
  const save = d.slice(d.indexOf('export async function saveSketch'), d.indexOf('export async function listSketches'));
  assert.equal((save.match(/withTx\(/g) || []).length, 1, 'saveSketch opens exactly one transaction');
  assert.match(save, /\['sketches', 'images', 'history'\], 'readwrite'/);
  assert.match(d, /onblocked/); assert.match(d, /onversionchange/); assert.match(d, /VersionError/);
});

test('app.js: Blobs are created before saveSketch; sliders 0–100 default 50; debounced', () => {
  const a = read('src/app.js');
  const save = a.slice(a.indexOf('async function saveCurrent'), a.indexOf('async function maybeRequestPersistence'));
  assert.ok(save.indexOf("toBlob(p.fullCanvas, 'image/jpeg', 0.9)") < save.indexOf('db.saveSketch('));
  assert.ok(save.includes("toBlob(sketchCanvas, 'image/png')"));
  assert.match(a, /DEBOUNCE_MS = 120/);
  const html = read('index.html');
  for (const id of ['detail', 'contrast']) {
    assert.match(html, new RegExp(`id="${id}"[^>]*min="0" max="100" step="1" value="50"`), id);
  }
  assert.doesNotMatch(a, /toDataURL/);
});

test('image sizes: save ≤ 2048, preview ≤ 800, thumb 320', () => {
  const i = read('src/image-input.js');
  assert.match(i, /MAX_SAVE_EDGE = 2048/);
  assert.match(i, /MAX_PREVIEW_EDGE = 800/);
  assert.match(i, /THUMB_EDGE = 320/);
});

test('no third-party runtime requests: no absolute http(s) URLs in shipped files', () => {
  const files = ['index.html', 'src/styles.css', ...SRC.map((f) => 'src/' + f)];
  for (const f of files) {
    const urls = strip(read(f)).match(/https?:\/\/[^\s'"`)]+/g) || [];
    assert.deepEqual(urls.filter((u) => !u.startsWith('http://www.w3.org/2000/svg')), [], f);
  }
});

test('index.html: module script, stylesheet, no inline scripts or style attributes (CSP)', () => {
  const html = read('index.html');
  assert.match(html, /<script type="module" src="\/src\/app\.js"><\/script>/);
  assert.match(html, /<link rel="stylesheet" href="\/src\/styles\.css">/);
  assert.equal((html.match(/<script(?![^>]*src=)/g) || []).length, 0, 'no inline <script>');
  assert.doesNotMatch(html, /\sstyle="/);
  assert.doesNotMatch(html, /\son[a-z]+="/, 'no inline event handlers');
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(new Set(ids).size, ids.length, 'ids are unique');
  const used = [...read('src/app.js').matchAll(/\$\('([^']+)'\)/g)].map((m) => m[1]);
  for (const id of used) assert.ok(ids.includes(id), `app.js uses missing #${id}`);
});

test('Repair panel has restart, storage, export and reset', () => {
  const html = read('index.html');
  for (const id of ['repair-restart', 'repair-usage', 'repair-export', 'repair-reset']) assert.match(html, new RegExp(`id="${id}"`));
});

test('Netlify config: publish ".", fetch script build, pinned version; headers per contract', () => {
  const toml = read('netlify.toml').replace(/#.*$/gm, '');
  assert.match(toml, /publish = "\."/);
  // Wave H (H-contract §2a): the build also fetches the two ONNX models.
  // Wave M: and MediaPipe Face Mesh from the npm registry (SHA-512 checked).
  assert.match(toml, /command = "sh scripts\/fetch-opencv\.sh && sh scripts\/fetch-models\.sh && sh scripts\/fetch-mediapipe\.sh"/);
  assert.equal((read('scripts/fetch-mediapipe.sh').match(/"[A-Za-z0-9+\/]{86}=="/g) || []).length, 2, 'two SHA-512 pins');
  assert.match(toml, /OPENCV_VERSION = "4\.13\.0"/);
  assert.doesNotMatch(toml, /functions|edge_functions/);
  const h = read('_headers');
  assert.match(h, /\/vendor\/\*\n\s+Cache-Control: public, max-age=31536000, immutable/);
  assert.match(h, /\/\*\.wasm\n\s+Content-Type: application\/wasm/);
  assert.match(h, /Permissions-Policy: camera=\(self\)/);
  assert.doesNotMatch(h, /Cross-Origin-(Opener|Embedder)-Policy/);
  const sh = read('scripts/fetch-opencv.sh');
  assert.match(sh, /https:\/\/docs\.opencv\.org\/\$\{OPENCV_VERSION\}\/opencv\.js/);
  assert.match(sh, /MIN_BYTES=1048576/);
  assert.match(read('.gitignore'), /^vendor\/$/m);
});
