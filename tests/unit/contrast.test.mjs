// Contrast of Sable's tokens on glass composited over worst-case photos (qa-test-engineer).
// Reads the values from src/styles.css so the test fails if tokens drift.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../../src/styles.css', import.meta.url), 'utf8');
const rootBlock = css.slice(css.indexOf(':root {'), css.indexOf('/* ---------- 1b.'));
// First top-level rule whose selector list starts with :root[data-theme="dark"] (it may list more
// selectors, e.g. `:root[data-theme="dark"], #live {`), up to its closing brace.
const darkBlock = (() => {
  const m = /(^|\n):root\[data-theme="dark"\]\s*(,[^{]*)?\{/.exec(css);
  if (!m) throw new Error('dark token block not found in styles.css');
  const open = m.index + m[0].length;
  return css.slice(open, css.indexOf('}', open));
})();
const tok = (block, name) => {
  const m = block.match(new RegExp(`--${name}:\\s*([^;]+);`));
  if (!m) throw new Error('missing token ' + name);
  return m[1].trim();
};
const hex = (h) => { h = h.replace('#', ''); return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)); };
const rgba = (s) => { const m = s.match(/rgb\((\d+) (\d+) (\d+) \/ ([\d.]+)\)/); return { rgb: [m[1], m[2], m[3]].map(Number), a: Number(m[4]) }; };
const lin = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const L = (c) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
const ratio = (a, b) => { const x = L(a), y = L(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const over = ({ rgb, a }, bg) => rgb.map((c, i) => c * a + bg[i] * (1 - a));
const WHITE = [255, 255, 255], BLACK = [0, 0, 0];

for (const [theme, block] of [['light', rootBlock], ['dark', darkBlock]]) {
  test(`${theme}: text on glass ≥ 4.5:1 over white and black photos; focus ring ≥ 3:1`, () => {
    const glass = rgba(tok(block, 'glass-bg'));
    for (const bg of [WHITE, BLACK]) {
      const surface = over(glass, bg);
      for (const t of ['text', 'text-2']) {
        const r = ratio(hex(tok(block, t)), surface);
        assert.ok(r >= 4.5, `${theme} --${t} on glass over ${bg[0] ? 'white' : 'black'}: ${r.toFixed(2)}`);
      }
      const f = ratio(hex(tok(block, 'focus')), surface);
      assert.ok(f >= 3, `${theme} focus ring ${f.toFixed(2)}`);
    }
  });
}

test('button labels: white on accent and danger fills ≥ 4.5:1', () => {
  assert.ok(ratio(WHITE, hex(tok(rootBlock, 'accent'))) >= 4.5);
  assert.ok(ratio(WHITE, hex(tok(rootBlock, 'danger'))) >= 4.5);
});

test('fallbacks exist: no backdrop-filter, reduced transparency, reduced motion', () => {
  assert.match(css, /@supports not \(\(backdrop-filter/);
  assert.match(css, /prefers-reduced-transparency: reduce/);
  assert.match(css, /prefers-reduced-motion: reduce/);
  assert.match(css, /:focus-visible/);
});
