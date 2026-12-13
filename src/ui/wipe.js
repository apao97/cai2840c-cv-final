// src/ui/wipe.js — Compare split-wipe (owner: web-platform-engineer)
// H-contract §1c, H-D2 (replaces Hold to Compare), flows.md §7.5, visual-spec §5d H.5 / H.17.
//
// Main thread only, no OpenCV. Left of the curtain = the input (photo or camera frame), right = the
// current result. Both are drawn onto the DISPLAY canvas from the last input + last result, so no
// extra render is needed. It never touches saved output or recordings: callers record/save from
// the result, never from the display canvas.
//
// DOM (inserted into `stage`, which must be a positioned box):
//   div.wipe[hidden] (--wipe: v%, --wipe-x: px) [.is-edge-left|.is-edge-right]
//     span.wipe__line
//     span.wipe__tag.wipe__tag--original (aria-hidden) "Original"
//     span.wipe__tag.wipe__tag--result   (aria-hidden) "Result"
//     input.wipe__handle[type=range] min 0 max 100 value 50  aria-label "Compare: original on the left"
// The value is the share of the width that shows the original (0 = all result, 100 = all original).

const THUMB = 44;                     // grip size in px (Sable H.5: x = (w − 44)·v + 22)

export function valueText(v) {
  if (v <= 0) return 'All result';
  if (v >= 100) return 'All original';
  return `${v} percent original`;
}

/**
 * @param {object} o
 * @param {HTMLElement} o.stage          positioned element the curtain covers
 * @param {HTMLCanvasElement} o.canvas   display canvas the composite is drawn on
 * @param {() => boolean} [o.mirrored]   true when the canvas is shown mirrored (front camera)
 * @param {() => void} o.redraw          called when the split moves (caller re-composes)
 * @param {(open:boolean) => void} [o.onClose]  Esc on the handle
 * @param {boolean} [o.fitImage]  cover only the picture inside the canvas, not the letterbox around it (H1-02)
 */
export function createWipe({ stage, canvas, mirrored = () => false, redraw, onClose, fitImage = false }) {
  const root = document.createElement('div');
  root.className = 'wipe';
  root.hidden = true;
  const line = document.createElement('span');
  line.className = 'wipe__line';
  const tagO = document.createElement('span');
  tagO.className = 'wipe__tag wipe__tag--original';
  tagO.setAttribute('aria-hidden', 'true');
  tagO.textContent = 'Original';
  const tagR = document.createElement('span');
  tagR.className = 'wipe__tag wipe__tag--result';
  tagR.setAttribute('aria-hidden', 'true');
  tagR.textContent = 'Result';
  const handle = document.createElement('input');
  handle.type = 'range';
  handle.className = 'wipe__handle';
  handle.min = '0';
  handle.max = '100';
  handle.step = '1';
  handle.value = '50';
  handle.setAttribute('aria-label', 'Compare: original on the left');
  root.append(line, tagO, tagR, handle);
  stage.append(root);

  let value = 50;
  let open = false;

  /** fitImage: put the curtain box exactly over the drawn picture (object-fit: contain), in stage px. */
  function fit() {
    const cw = canvas.width, ch = canvas.height;
    const r = canvas.getBoundingClientRect(), sr = stage.getBoundingClientRect();
    if (!cw || !ch || !r.width || !r.height) { root.style.inset = '0'; return; }
    const s = Math.min(r.width / cw, r.height / ch);
    const w = cw * s, h = ch * s;
    const left = r.left - sr.left - stage.clientLeft + (r.width - w) / 2;
    const top = r.top - sr.top - stage.clientTop + (r.height - h) / 2;
    root.style.inset = 'auto';
    root.style.left = `${left}px`; root.style.top = `${top}px`;
    root.style.width = `${w}px`; root.style.height = `${h}px`;
  }

  function place() {
    if (fitImage) fit();
    const w = fitImage ? root.getBoundingClientRect().width : stage.clientWidth;
    root.style.setProperty('--wipe', `${value}%`);
    root.style.setProperty('--wipe-x', `${Math.round((w - THUMB) * value / 100 + THUMB / 2)}px`);
    root.classList.toggle('is-edge-left', value < 12);      // original almost hidden → hide its tag
    root.classList.toggle('is-edge-right', value > 88);     // result almost hidden → hide its tag
    handle.setAttribute('aria-valuetext', valueText(value));
  }

  function set(v, { notify = true } = {}) {
    value = Math.max(0, Math.min(100, Math.round(Number(v)) || 0));
    if (String(value) !== handle.value) handle.value = String(value);
    place();
    if (notify && open) redraw();
  }

  handle.addEventListener('input', () => set(handle.value));
  handle.addEventListener('keydown', (e) => {
    const step = { ArrowLeft: -2, ArrowDown: -2, ArrowRight: 2, ArrowUp: 2, PageDown: -10, PageUp: 10 }[e.key];
    if (step != null) { e.preventDefault(); set(value + step); return; }
    if (e.key === 'Home') { e.preventDefault(); set(0); return; }
    if (e.key === 'End') { e.preventDefault(); set(100); return; }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (onClose) onClose(); }
  });
  if (typeof ResizeObserver === 'function') {
    new ResizeObserver(() => { if (open) { place(); redraw(); } }).observe(stage);
  }

  /** Canvas x (in canvas pixels) under the curtain line, and whether the original is on the canvas's left. */
  function split() {
    const cw = canvas.width;
    const ch = canvas.height;
    const sr = (fitImage ? root : stage).getBoundingClientRect();
    const r = canvas.getBoundingClientRect();
    if (!cw || !ch || !r.width || !r.height) return { x: Math.round(cw * value / 100), flip: mirrored() };
    const s = Math.min(r.width / cw, r.height / ch);                  // object-fit: contain (or plain)
    const left = r.left + (r.width - cw * s) / 2;
    const lineX = sr.left + (sr.width - THUMB) * value / 100 + THUMB / 2;
    let x = (lineX - left) / s;
    x = Math.max(0, Math.min(cw, Math.round(x)));
    return mirrored() ? { x: cw - x, flip: true } : { x, flip: false };
  }

  /** Draw part of an ImageData / drawable (centred in the canvas) clipped to canvas columns [x0, x1). */
  function drawPart(ctx, src, x0, x1) {
    const cw = canvas.width;
    const ch = canvas.height;
    const sw = src.width;
    const sh = src.height;
    const ox = Math.round((cw - sw) / 2);
    const oy = Math.round((ch - sh) / 2);
    const a = Math.max(x0, ox);
    const b = Math.min(x1, ox + sw);
    if (b <= a) return;
    if (typeof ImageData !== 'undefined' && src instanceof ImageData) {
      ctx.putImageData(src, ox, oy, a - ox, 0, b - a, sh);
    } else {
      ctx.drawImage(src, a - ox, 0, b - a, sh, a, oy, b - a, sh);
    }
  }

  /**
   * Compose onto the display canvas. `result` decides the canvas size; `input` is centred in it
   * (Polaroid results are larger than their input). Closed → the result only.
   */
  function compose(result, input) {
    if (!result) return;
    if (canvas.width !== result.width || canvas.height !== result.height) {
      canvas.width = result.width;
      canvas.height = result.height;
    }
    const ctx = canvas.getContext('2d');
    if (!open || !input) {
      if (result instanceof ImageData) ctx.putImageData(result, 0, 0);
      else { ctx.clearRect(0, 0, canvas.width, canvas.height); ctx.drawImage(result, 0, 0); }
      return;
    }
    const { x, flip } = split();
    const cw = canvas.width;
    // Original on the screen's left: canvas [0, x) normally, [x, cw) when the display is mirrored.
    const [o0, o1] = flip ? [x, cw] : [0, x];
    const [r0, r1] = flip ? [0, x] : [x, cw];
    ctx.clearRect(o0, 0, o1 - o0, canvas.height);
    drawPart(ctx, result, r0, r1);
    drawPart(ctx, input, o0, o1);
  }

  return {
    get open() { return open; },
    get value() { return value; },
    handle,
    root,
    compose,
    set,
    /** Show at 50 % and focus the handle (flows §7.5). */
    show({ focus = true } = {}) {
      open = true;
      root.hidden = false;
      stage.classList.add('is-comparing');
      set(50, { notify: false });
      redraw();
      if (focus) handle.focus({ preventScroll: true });
    },
    hide() {
      if (!open) return;
      open = false;
      root.hidden = true;
      stage.classList.remove('is-comparing');
      redraw();
    },
  };
}
