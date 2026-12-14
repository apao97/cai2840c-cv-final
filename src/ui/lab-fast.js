// src/ui/lab-fast.js — Lab › Fast mode (Wave I): GPU filters for Live and the PNG face mask.
//
// Built into the Lab content by ui/lab-panel.js when `o.fast` is given, as the first group. Like the
// other rows it owns no state: it reads `api.get()` and reports every change through the api,
// which app.js implements (the GPU renderer, the face finder, IndexedDB, announcements).
//
// api = {
//   get() → {on, kind, a, b, strength, mask:{on, custom, name}},
//   supported: boolean,                // WebGL 2 available
//   context() → {live, recording},
//   changed(what),                     // 'on' | 'kind' | 'params' | 'mask'
//   chooseMask(file) → Promise<{ok} | {error}>, defaultMask() → Promise,
//   models: {status(name), ensure(name), cancel(name)},
//   announce(text) }

import { FAST_FILTERS } from '../gpu/gl-filters.js';

const C = {
  group: 'Fast mode',
  name: 'Fast GPU filters',
  desc: 'Smooth real-time filters drawn by your graphics chip. In Live they replace your filters and Lab effects.',
  noGpu: "Fast mode needs WebGL 2, which this browser doesn't have.",
  notLive: 'Works in Live.',
  gpuFailed: 'Fast mode stopped because the graphics chip was reset. Your usual filters are on. Reload the page to try again.',
  kindLegend: 'Fast filter',
  hints: { vhs: 'Tape wobble, glitches and dithered colour.', sketch: 'Pencil lines and shading.', dots: 'Round paint dots, like pointillism.', none: 'The camera picture as it is, for masks and green screen.' },
  strength: 'Strength',
  strengthHelp: 'How much of the filter shows over the camera picture.',
  sliderHelp: 'Higher = more.',
  mask: {
    name: 'Face mask',
    desc: 'Puts a PNG mask on each face in Live. Faces are found on this device and nothing is saved.',
    size: '0.2 MB download',
    choose: 'Choose PNG…',
    useDefault: 'Use Heart Shades',
    current: (n) => `Mask: ${n}`,
    help: 'Best with a transparent PNG whose eyes sit 40 % down, at 35 % and 65 % across. Up to 2 MB.',
    errors: {
      type: 'That file isn\'t a PNG. Choose a .png image.',
      size: 'That PNG is bigger than 2 MB. Choose a smaller one.',
      decode: "That PNG couldn't be opened. Try another file.",
      network: "Couldn't download the face finder. Check your connection, then turn it on again.",
      engine: "The face mask couldn't start on this device.",
    },
    progress: (l, t) => `Downloading face finder… ${Math.round((100 * l) / (t || 1))} %`,
  },
};

export function createFastRows({ h, api }) {
  function rangeField(id, label, help, onInput) {
    const out = h('output', { id: `${id}-out`, for: id, text: '50' });
    const input = h('input', { type: 'range', id, min: '0', max: '100', step: '1', value: '50', 'aria-describedby': `${id}-help` });
    input.addEventListener('input', () => { out.textContent = input.value; onInput(Number(input.value)); });
    const lab = h('label', { for: id, text: label });
    return { input, out, lab, node: h('div', { class: 'field' },
      h('div', { class: 'field__head' }, lab, out), input,
      h('p', { class: 'field__help', id: `${id}-help`, text: help })) };
  }

  // ----- the filter row -----
  const sw = h('input', { type: 'checkbox', class: 'switch', id: 'lab-fast', role: 'switch', 'aria-describedby': 'lab-fast-desc lab-fast-note' });
  const note = h('p', { class: 'lab-row__note', id: 'lab-fast-note', hidden: true });
  const kind = h('fieldset', { class: 'segmented fast-kind', id: 'fast-kind' },
    h('legend', { class: 'visually-hidden', text: C.kindLegend }),
    ...FAST_FILTERS.map((f) => h('div', { class: 'segmented__option' },
      h('input', { type: 'radio', name: 'fast-kind', id: `fast-kind-${f.id}`, value: f.id, 'aria-describedby': `fast-kind-${f.id}-hint` }),
      h('label', { for: `fast-kind-${f.id}`, text: f.label }),
      h('span', { class: 'visually-hidden', id: `fast-kind-${f.id}-hint`, text: C.hints[f.id] }))));
  const a = rangeField('fast-a', 'Glitch', C.sliderHelp, (v) => { api.get().a = v; api.changed('params'); });
  const b = rangeField('fast-b', 'Dither', C.sliderHelp, (v) => { api.get().b = v; api.changed('params'); });
  const str = rangeField('fast-strength', C.strength, C.strengthHelp, (v) => {
    str.input.setAttribute('aria-valuetext', `${v} percent`);
    api.get().strength = v; api.changed('params');
  });
  const controls = h('div', { class: 'lab-row__controls', id: 'lab-fast-controls', hidden: true }, kind, a.node, b.node, str.node);
  const row = h('li', { class: 'lab-row', 'data-feature': 'fast' },
    h('div', { class: 'lab-row__head' }, h('label', { class: 'lab-row__name', for: 'lab-fast', text: C.name }), sw),
    h('p', { class: 'lab-row__desc', id: 'lab-fast-desc', text: C.desc }), note, controls);

  sw.addEventListener('change', () => {
    api.get().on = sw.checked;
    api.announce(`${C.name} ${sw.checked ? 'on' : 'off'}.`);
    api.changed('on');
    render();
  });
  kind.addEventListener('change', (e) => {
    if (e.target.name !== 'fast-kind') return;
    api.get().kind = e.target.value;
    api.changed('kind');
    render();
  });

  // ----- the mask row -----
  const msw = h('input', { type: 'checkbox', class: 'switch', id: 'lab-fast-mask', role: 'switch', 'aria-describedby': 'lab-fast-mask-desc' });
  const size = h('span', { class: 'lab-size', text: C.mask.size });
  const meter = h('progress', { class: 'meter-progress', max: '100', value: '0' });
  const progText = h('p', { class: 'lab-row__progress-text' });
  const progress = h('div', { class: 'lab-row__progress', hidden: true }, meter, progText);
  const error = h('p', { class: 'lab-row__error', id: 'lab-fast-mask-error', role: 'alert', hidden: true });
  const file = h('input', { type: 'file', id: 'fast-mask-file', accept: 'image/png,.png', hidden: true });
  const choose = h('button', { type: 'button', class: 'btn', id: 'fast-mask-choose', text: C.mask.choose, 'aria-describedby': 'fast-mask-help' });
  const useDefault = h('button', { type: 'button', class: 'btn btn--plain', id: 'fast-mask-default', text: C.mask.useDefault, hidden: true });
  const current = h('p', { class: 'lab-row__note', id: 'fast-mask-current' });
  const mcontrols = h('div', { class: 'lab-row__controls', id: 'lab-fast-mask-controls', hidden: true },
    current, h('div', { class: 'controls__row' }, choose, useDefault, file),
    h('p', { class: 'field__help', id: 'fast-mask-help', text: C.mask.help }));
  const mrow = h('li', { class: 'lab-row', 'data-feature': 'fast-mask' },
    h('div', { class: 'lab-row__head' }, h('label', { class: 'lab-row__name', for: 'lab-fast-mask', text: C.mask.name }), msw),
    h('p', { class: 'lab-row__desc', id: 'lab-fast-mask-desc' }, document.createTextNode(C.mask.desc), ' ', size),
    progress, error, mcontrols);

  function showError(code) {
    error.textContent = C.mask.errors[code] || C.mask.errors.engine;
    error.hidden = false;
  }
  msw.addEventListener('change', async () => {
    const m = api.get().mask;
    error.hidden = true;
    m.on = msw.checked;
    if (!m.on) {
      if (api.models.status('yunet').state === 'loading') api.models.cancel('yunet');
      api.announce(`${C.mask.name} off.`);
      api.changed('mask');
      render();
      return;
    }
    api.announce(`${C.mask.name} on.`);
    api.changed('mask');
    render();
    try {
      await api.models.ensure('yunet');
    } catch (err) {
      if (err && err.reason === 'cancelled') return;
      m.on = false;
      showError(err && err.reason === 'network' ? 'network' : 'engine');
      api.changed('mask');
    }
    render();
  });
  choose.addEventListener('click', () => file.click());
  file.addEventListener('change', async () => {
    const f = file.files && file.files[0];
    file.value = '';
    if (!f) return;
    error.hidden = true;
    const r = await api.chooseMask(f);
    if (r && r.error) showError(r.error);
    else api.announce(`Mask set to ${f.name}.`);
    render();
    choose.focus();
  });
  useDefault.addEventListener('click', async () => {
    error.hidden = true;
    await api.defaultMask();
    api.announce('Mask set to Heart Shades.');
    render();
    choose.focus();
  });

  const setRadio = (name, value) => { const r = document.getElementById(`${name}-${value}`); if (r) r.checked = true; };

  function render() {
    const s = api.get();
    const ctx = api.context();
    sw.disabled = !api.supported || !!ctx.recording;      // no switching mid-clip: the frame size would change
    sw.checked = api.supported && s.on;
    row.classList.toggle('is-on', sw.checked);
    note.hidden = api.supported && ctx.live && !ctx.gpuFailed;
    note.textContent = !api.supported ? C.noGpu : ctx.gpuFailed ? C.gpuFailed : C.notLive;
    controls.hidden = !sw.checked;
    setRadio('fast-kind', s.kind);
    const f = FAST_FILTERS.find((x) => x.id === s.kind) || FAST_FILTERS[0];
    a.lab.textContent = f.sliders[0];
    b.lab.textContent = f.sliders[1];
    a.node.hidden = b.node.hidden = str.node.hidden = !!f.noSliders;   // Wave M: No filter has no sliders
    for (const [fld, v] of [[a, s.a], [b, s.b], [str, s.strength]]) { fld.input.value = String(v); fld.out.textContent = String(v); }
    str.input.setAttribute('aria-valuetext', `${s.strength} percent`);
    // mask
    mrow.hidden = !sw.checked;
    const st = api.models.status('yunet');
    msw.checked = !!s.mask.on;
    msw.disabled = !!ctx.recording && st.state !== 'ready' && !s.mask.on;
    mrow.classList.toggle('is-on', msw.checked);
    size.hidden = st.state === 'ready';
    const busy = s.mask.on && st.state === 'loading';
    progress.hidden = !busy;
    if (busy) {
      meter.value = Math.round((100 * (st.loaded || 0)) / (st.total || 1));
      progText.textContent = C.mask.progress(st.loaded || 0, st.total);
    }
    mcontrols.hidden = !s.mask.on || busy;
    current.textContent = C.mask.current(s.mask.custom ? (s.mask.name || 'your PNG') : 'Heart Shades');
    useDefault.hidden = !s.mask.custom;
  }

  const groups = [
    h('section', { class: 'lab__group', 'aria-labelledby': 'lab-fast-heading' },
      h('h3', { class: 'lab__heading', id: 'lab-fast-heading', text: C.group }),
      h('ul', { class: 'lab__rows' }, row, mrow)),
  ];
  return { groups, render };
}
