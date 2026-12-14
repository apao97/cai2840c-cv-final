// src/ui/lab-mesh.js — Lab › Face tracking (Wave M)
//
// Built into the Lab content by ui/lab-panel.js when `o.mesh` is given. Two rows:
//   1. "Detailed face tracking": MediaPipe Face Mesh (478 points, up to 3 faces), a ~10 MB download
//      the first time. When on, it also places Face sparkle and the Fast mode mask.
//   2. "Face mesh effects": getLab().mesh {on, kind, strength}; turning it on turns tracking on.
// The page (app.js) owns the tracker through `api`:
//   api = { tracking() → {on, state:'idle'|'loading'|'ready'|'error', error}, setTracking(on),
//           context() → {live}, announce(text) }

import { MESH_KINDS, MESH_LABELS } from '../mesh-fx.js';

const C = {
  group: 'Face tracking',
  track: 'Detailed face tracking',
  trackDesc: 'Follows 478 points on up to 3 faces, for steadier sparkle and masks and for face mesh effects. Runs on this device; nothing is saved.',
  size: 'About 10 MB download, first time only',
  loading: 'Loading detailed face tracking…',
  error: "Detailed face tracking couldn't start on this device. Face sparkle and masks keep the standard finder.",
  fx: 'Face mesh effects',
  fxDesc: 'Effects drawn along your face that react when you open your mouth or blink.',
  kindLegend: 'Effect',
  hints: {
    paint: 'Glowing lines along your face, brows, eyes and lips; brighter when your mouth opens.',
    points: 'Your face as a cloud of twinkling points.',
    mouth: 'Open your mouth to throw sparks.',
    eyes: 'Glowing eyes; blink or wink to flash a star.',
  },
  strength: 'Strength', strengthHelp: 'How strongly the effect shows.',
  photoNote: 'On photos the effect is placed once on each face found.',
};

export function createMeshRows({ h, getLab, onChange, api }) {
  const meshOf = () => getLab().mesh;
  const changed = () => onChange(getLab(), 'mesh');

  // ----- tracking row -----
  const tsw = h('input', { type: 'checkbox', class: 'switch', id: 'lab-facemesh', role: 'switch', 'aria-describedby': 'lab-facemesh-desc' });
  tsw.addEventListener('change', () => {
    api.setTracking(tsw.checked);
    if (!tsw.checked && meshOf().on) { meshOf().on = false; changed(); }
    api.announce(`${C.track} ${tsw.checked ? 'on' : 'off'}.`);
    render();
  });
  const size = h('p', { class: 'lab-row__note', id: 'lab-facemesh-size', text: C.size });
  const status = h('p', { class: 'lab-row__progress-text', id: 'lab-facemesh-status', role: 'status' });
  const error = h('p', { class: 'lab-row__error', id: 'lab-facemesh-error', role: 'alert', hidden: true, text: C.error });
  const trackRow = h('li', { class: 'lab-row', 'data-feature': 'facemesh' },
    h('div', { class: 'lab-row__head' }, h('label', { class: 'lab-row__name', for: 'lab-facemesh', text: C.track }), tsw),
    h('p', { class: 'lab-row__desc', id: 'lab-facemesh-desc', text: C.trackDesc }), size, status, error);

  // ----- effects row -----
  const sw = h('input', { type: 'checkbox', class: 'switch', id: 'lab-mesh', role: 'switch', 'aria-describedby': 'lab-mesh-desc' });
  sw.addEventListener('change', () => {
    meshOf().on = sw.checked;
    if (sw.checked) api.setTracking(true);
    changed();
    api.announce(`${C.fx} ${sw.checked ? 'on' : 'off'}.`);
    render();
  });
  const kinds = h('fieldset', { class: 'kind-chips', id: 'mesh-kind' },
    h('legend', { class: 'visually-hidden', text: C.kindLegend }),
    ...MESH_KINDS.map((k) => h('div', { class: 'kind-chip' },
      h('input', { type: 'radio', name: 'mesh-kind', id: `mesh-kind-${k}`, value: k, 'aria-describedby': `mesh-kind-${k}-hint` }),
      h('label', { for: `mesh-kind-${k}` },
        h('span', { class: `kind-chip__icon kind-chip__icon--mesh-${k}`, 'aria-hidden': 'true' }),
        h('span', { class: 'kind-chip__name', text: MESH_LABELS[k] })),
      h('span', { class: 'visually-hidden', id: `mesh-kind-${k}-hint`, text: C.hints[k] }))));
  kinds.addEventListener('change', (e) => {
    if (e.target.name !== 'mesh-kind') return;
    meshOf().kind = e.target.value;
    hint.textContent = C.hints[e.target.value];
    changed();
  });
  const hint = h('p', { class: 'field__help', id: 'mesh-kind-help' });
  const photoNote = h('p', { class: 'lab-row__note', id: 'lab-mesh-photo-note', text: C.photoNote });
  const out = h('output', { id: 'mesh-strength-out', for: 'mesh-strength', text: '80' });
  const strength = h('input', { type: 'range', id: 'mesh-strength', min: '0', max: '100', step: '1', value: '80', 'aria-describedby': 'mesh-strength-help' });
  strength.addEventListener('input', () => { out.textContent = strength.value; meshOf().strength = Number(strength.value); changed(); });
  const controls = h('div', { class: 'lab-row__controls', id: 'lab-mesh-controls', hidden: true },
    kinds, hint,
    h('div', { class: 'field' },
      h('div', { class: 'field__head' }, h('label', { for: 'mesh-strength', text: C.strength }), out), strength,
      h('p', { class: 'field__help', id: 'mesh-strength-help', text: C.strengthHelp })),
    photoNote);
  const fxRow = h('li', { class: 'lab-row', 'data-feature': 'mesh' },
    h('div', { class: 'lab-row__head' }, h('label', { class: 'lab-row__name', for: 'lab-mesh', text: C.fx }), sw),
    h('p', { class: 'lab-row__desc', id: 'lab-mesh-desc', text: C.fxDesc }), controls);

  function render() {
    const m = meshOf();
    const t = api.tracking();
    tsw.checked = !!t.on;
    trackRow.classList.toggle('is-on', !!t.on);
    size.hidden = t.state === 'ready';
    status.textContent = t.on && t.state === 'loading' ? C.loading : '';
    status.hidden = !status.textContent;
    error.hidden = t.state !== 'error';
    sw.checked = !!m.on;
    fxRow.classList.toggle('is-on', !!m.on);
    controls.hidden = !m.on;
    const r = document.getElementById(`mesh-kind-${m.kind}`);
    if (r) r.checked = true;
    hint.textContent = C.hints[m.kind] || '';
    strength.value = String(m.strength);
    out.textContent = String(m.strength);
    strength.setAttribute('aria-valuetext', `${m.strength} percent`);
    photoNote.hidden = !!api.context().live;
  }

  const groups = [
    h('section', { class: 'lab__group', 'aria-labelledby': 'lab-face-heading', id: 'lab-group-face' },
      h('h3', { class: 'lab__heading', id: 'lab-face-heading', text: C.group }),
      h('ul', { class: 'lab__rows' }, trackRow, fxRow)),
  ];
  return { groups, render };
}
