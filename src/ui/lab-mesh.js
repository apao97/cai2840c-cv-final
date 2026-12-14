// src/ui/lab-mesh.js — Lab › Face, hands & things (Waves M–O)
//
// Built into the Lab content by ui/lab-panel.js when `o.mesh` is given. Three rows:
//   1. "Detailed face tracking": MediaPipe Face Mesh (478 points, up to 3 faces), ~10 MB the first time.
//      When on, it also places Face sparkle and the Fast mode mask.
//   2. "Face effects": getLab().mesh {on, kinds[], strength} — cute stickers and glow effects, several at once.
//   3. "Hand powers": getLab().hands {on, kinds[], strength} — MediaPipe Hands, Live only.
//   4. "Things" (Wave O): getLab().objects {on, kinds[], strength} — NanoDet-Plus in the worker, Live and photos.
// The page owns the trackers through `api`:
//   api = { tracking() → {on, state, error}, setTracking(on), hands() → {state, error}, loadHands(),
//           context() → {live}, announce(text), objects() → {state, loaded, total}, loadObjects() }

import { MESH_CUTE, MESH_GLOW, MESH_LABELS, MESH_HINTS } from '../mesh-fx.js';
import { HAND_KINDS, HAND_LABELS, HAND_HINTS } from '../hand-fx.js';
import { OBJECT_KINDS, OBJECT_LABELS, OBJECT_HINTS } from '../object-fx.js';

const C = {
  group: 'Face, hands & things',
  track: 'Detailed face tracking',
  trackDesc: 'Follows 478 points on up to 3 faces, for steadier sparkle and masks and for face effects. Runs on this device; nothing is saved.',
  size: 'About 10 MB download, first time only',
  loading: 'Loading face tracking…',
  error: "Detailed face tracking couldn't start on this device. Face sparkle and masks keep the standard finder.",
  fx: 'Face effects',
  fxDesc: 'Cute stickers and glowing effects that follow your face. Turn on as many as you like.',
  cute: 'Cute', glow: 'Glow',
  hands: 'Hand powers',
  handsDesc: 'Superpowers that follow your hands in Live: orbs, lightning, drawing in the air and more.',
  handsSize: 'About 13 MB download, first time only',
  handsLoading: 'Loading hand tracking…',
  handsError: "Hand tracking couldn't start on this device.",
  handsPhoto: 'Hand powers work in Live. Photos you take keep them.',
  things: 'Things',
  thingsDesc: 'Effects on the things the camera recognises: cups, pets, snacks, phones and 70+ more. Found on this device; nothing is sent.',
  thingsSize: 'About 3.8 MB download, first time only',
  thingsLoading: 'Loading the object finder…',
  thingsError: "The object finder couldn't load. Check your connection and try again.",
  strength: 'Strength', strengthHelp: 'How strongly the effects show.',
  photoNote: 'On photos, face effects are placed once on each face found.',
};

export function createMeshRows({ h, getLab, onChange, api }) {
  const meshOf = () => getLab().mesh;
  const handsOf = () => getLab().hands;

  function checks(name, legend, groups, block, onToggle) {
    const fs = h('fieldset', { class: 'kind-chips kind-chips--multi', id: name },
      h('legend', { class: 'visually-hidden', text: legend }),
      ...groups.flatMap(([title, kinds, labels, hints, iconPrefix]) => [
        title ? h('p', { class: 'kind-chips__group', text: title }) : null,
        ...kinds.map((k) => h('div', { class: 'kind-chip' },
          h('input', { type: 'checkbox', name, id: `${name}-${k}`, value: k, 'aria-describedby': `${name}-${k}-hint` }),
          h('label', { for: `${name}-${k}` },
            h('span', { class: `kind-chip__icon kind-chip__icon--${iconPrefix}${k}`, 'aria-hidden': 'true' }),
            h('span', { class: 'kind-chip__name', text: labels[k] })),
          h('span', { class: 'visually-hidden', id: `${name}-${k}-hint`, text: hints[k] })))]).filter(Boolean));
    fs.addEventListener('change', (e) => {
      if (e.target.name !== name) return;
      const b = block();
      const set = new Set(b.kinds);
      if (e.target.checked) set.add(e.target.value); else set.delete(e.target.value);
      b.kinds = [...set];
      b.on = b.kinds.length > 0;
      onToggle(e.target.value, e.target.checked);
    });
    return fs;
  }
  function strengthField(id) {
    const out = h('output', { id: `${id}-out`, for: id, text: '80' });
    const input = h('input', { type: 'range', id, min: '0', max: '100', step: '1', value: '80', 'aria-describedby': `${id}-help` });
    return { input, out, node: h('div', { class: 'field' },
      h('div', { class: 'field__head' }, h('label', { for: id, text: C.strength }), out), input,
      h('p', { class: 'field__help', id: `${id}-help`, text: C.strengthHelp })) };
  }

  // ----- tracking row -----
  const tsw = h('input', { type: 'checkbox', class: 'switch', id: 'lab-facemesh', role: 'switch', 'aria-describedby': 'lab-facemesh-desc' });
  tsw.addEventListener('change', () => {
    api.setTracking(tsw.checked);
    if (!tsw.checked && meshOf().on) { meshOf().on = false; onChange(getLab(), 'mesh'); }
    api.announce(`${C.track} ${tsw.checked ? 'on' : 'off'}.`);
    render();
  });
  const size = h('p', { class: 'lab-row__note', id: 'lab-facemesh-size', text: C.size });
  const status = h('p', { class: 'lab-row__progress-text', id: 'lab-facemesh-status', role: 'status' });
  const error = h('p', { class: 'lab-row__error', id: 'lab-facemesh-error', role: 'alert', hidden: true, text: C.error });
  const trackRow = h('li', { class: 'lab-row', 'data-feature': 'facemesh' },
    h('div', { class: 'lab-row__head' }, h('label', { class: 'lab-row__name', for: 'lab-facemesh', text: C.track }), tsw),
    h('p', { class: 'lab-row__desc', id: 'lab-facemesh-desc', text: C.trackDesc }), size, status, error);

  // ----- face effects row -----
  const sw = h('input', { type: 'checkbox', class: 'switch', id: 'lab-mesh', role: 'switch', 'aria-describedby': 'lab-mesh-desc' });
  sw.addEventListener('change', () => {
    const m = meshOf();
    if (sw.checked && !m.kinds.length) m.kinds = ['hearts'];
    m.on = sw.checked;
    if (sw.checked) api.setTracking(true);
    onChange(getLab(), 'mesh');
    api.announce(`${C.fx} ${sw.checked ? 'on' : 'off'}.`);
    render();
  });
  const kinds = checks('mesh-kind', C.fx, [[C.cute, MESH_CUTE, MESH_LABELS, MESH_HINTS, 'mesh-'], [C.glow, MESH_GLOW, MESH_LABELS, MESH_HINTS, 'mesh-']], meshOf, (k, on) => {
    if (on) api.setTracking(true);
    onChange(getLab(), 'mesh');
    api.announce(`${MESH_LABELS[k]} ${on ? 'on' : 'off'}.`);
    render();
  });
  const mStr = strengthField('mesh-strength');
  mStr.input.addEventListener('input', () => { mStr.out.textContent = mStr.input.value; meshOf().strength = Number(mStr.input.value); onChange(getLab(), 'mesh'); });
  const photoNote = h('p', { class: 'lab-row__note', id: 'lab-mesh-photo-note', text: C.photoNote });
  const controls = h('div', { class: 'lab-row__controls', id: 'lab-mesh-controls', hidden: true }, kinds, mStr.node, photoNote);
  const fxRow = h('li', { class: 'lab-row', 'data-feature': 'mesh' },
    h('div', { class: 'lab-row__head' }, h('label', { class: 'lab-row__name', for: 'lab-mesh', text: C.fx }), sw),
    h('p', { class: 'lab-row__desc', id: 'lab-mesh-desc', text: C.fxDesc }), controls);

  // ----- hand powers row -----
  const hsw = h('input', { type: 'checkbox', class: 'switch', id: 'lab-hands', role: 'switch', 'aria-describedby': 'lab-hands-desc' });
  hsw.addEventListener('change', () => {
    const b = handsOf();
    if (hsw.checked && !b.kinds.length) b.kinds = ['orbs'];
    b.on = hsw.checked;
    if (hsw.checked) api.loadHands();
    onChange(getLab(), 'hands');
    api.announce(`${C.hands} ${hsw.checked ? 'on' : 'off'}.`);
    render();
  });
  const hkinds = checks('hand-kind', C.hands, [[null, HAND_KINDS, HAND_LABELS, HAND_HINTS, 'hand-']], handsOf, (k, on) => {
    if (on) api.loadHands();
    onChange(getLab(), 'hands');
    api.announce(`${HAND_LABELS[k]} ${on ? 'on' : 'off'}.`);
    render();
  });
  const hStr = strengthField('hands-strength');
  hStr.input.addEventListener('input', () => { hStr.out.textContent = hStr.input.value; handsOf().strength = Number(hStr.input.value); onChange(getLab(), 'hands'); });
  const hSize = h('p', { class: 'lab-row__note', id: 'lab-hands-size', text: C.handsSize });
  const hStatus = h('p', { class: 'lab-row__progress-text', id: 'lab-hands-status', role: 'status' });
  const hError = h('p', { class: 'lab-row__error', id: 'lab-hands-error', role: 'alert', hidden: true, text: C.handsError });
  const hNote = h('p', { class: 'lab-row__note', id: 'lab-hands-note', text: C.handsPhoto });
  const hControls = h('div', { class: 'lab-row__controls', id: 'lab-hands-controls', hidden: true }, hkinds, hStr.node, hNote);
  const handsRow = h('li', { class: 'lab-row', 'data-feature': 'hands' },
    h('div', { class: 'lab-row__head' }, h('label', { class: 'lab-row__name', for: 'lab-hands', text: C.hands }), hsw),
    h('p', { class: 'lab-row__desc', id: 'lab-hands-desc', text: C.handsDesc }), hSize, hStatus, hError, hControls);

  // ----- things row (Wave O) -----
  const objectsOf = () => getLab().objects;
  const osw = h('input', { type: 'checkbox', class: 'switch', id: 'lab-objects', role: 'switch', 'aria-describedby': 'lab-objects-desc' });
  osw.addEventListener('change', () => {
    const b = objectsOf();
    if (osw.checked && !b.kinds.length) b.kinds = ['labels'];
    b.on = osw.checked;
    if (osw.checked && api.loadObjects) api.loadObjects();
    onChange(getLab(), 'objects');
    api.announce(`${C.things} ${osw.checked ? 'on' : 'off'}.`);
    render();
  });
  const okinds = checks('object-kind', C.things, [[null, OBJECT_KINDS, OBJECT_LABELS, OBJECT_HINTS, 'object-']], objectsOf, (k, on) => {
    if (on && api.loadObjects) api.loadObjects();
    onChange(getLab(), 'objects');
    api.announce(`${OBJECT_LABELS[k]} ${on ? 'on' : 'off'}.`);
    render();
  });
  const oStr = strengthField('objects-strength');
  oStr.input.addEventListener('input', () => { oStr.out.textContent = oStr.input.value; objectsOf().strength = Number(oStr.input.value); onChange(getLab(), 'objects'); });
  const oSize = h('p', { class: 'lab-row__note', id: 'lab-objects-size', text: C.thingsSize });
  const oStatus = h('p', { class: 'lab-row__progress-text', id: 'lab-objects-status', role: 'status' });
  const oError = h('p', { class: 'lab-row__error', id: 'lab-objects-error', role: 'alert', hidden: true, text: C.thingsError });
  const oControls = h('div', { class: 'lab-row__controls', id: 'lab-objects-controls', hidden: true }, okinds, oStr.node);
  const objectsRow = h('li', { class: 'lab-row', 'data-feature': 'objects' },
    h('div', { class: 'lab-row__head' }, h('label', { class: 'lab-row__name', for: 'lab-objects', text: C.things }), osw),
    h('p', { class: 'lab-row__desc', id: 'lab-objects-desc', text: C.thingsDesc }), oSize, oStatus, oError, oControls);

  function syncChecks(root, kinds) {
    for (const input of root.querySelectorAll('input[type="checkbox"]')) input.checked = kinds.includes(input.value);
  }
  function render() {
    const m = meshOf(), b = handsOf(), t = api.tracking(), ht = api.hands(), live = !!api.context().live;
    tsw.checked = !!t.on;
    trackRow.classList.toggle('is-on', !!t.on);
    size.hidden = t.state === 'ready';
    status.textContent = t.on && t.state === 'loading' ? C.loading : '';
    status.hidden = !status.textContent;
    error.hidden = t.state !== 'error';
    sw.checked = !!m.on;
    fxRow.classList.toggle('is-on', !!m.on);
    controls.hidden = !m.on;
    syncChecks(kinds, m.kinds || []);
    mStr.input.value = String(m.strength); mStr.out.textContent = String(m.strength);
    mStr.input.setAttribute('aria-valuetext', `${m.strength} percent`);
    photoNote.hidden = live;
    hsw.checked = !!b.on;
    handsRow.classList.toggle('is-on', !!b.on);
    hControls.hidden = !b.on;
    syncChecks(hkinds, b.kinds || []);
    hStr.input.value = String(b.strength); hStr.out.textContent = String(b.strength);
    hStr.input.setAttribute('aria-valuetext', `${b.strength} percent`);
    hSize.hidden = ht.state === 'ready';
    hStatus.textContent = b.on && ht.state === 'loading' ? C.handsLoading : '';
    hStatus.hidden = !hStatus.textContent;
    hError.hidden = ht.state !== 'error';
    hNote.hidden = live;
    const o = objectsOf() || { on: false, kinds: [], strength: 90 };
    const om = api.objects ? api.objects() : { state: 'none' };
    osw.checked = !!o.on;
    objectsRow.classList.toggle('is-on', !!o.on);
    oControls.hidden = !o.on;
    syncChecks(okinds, o.kinds || []);
    oStr.input.value = String(o.strength); oStr.out.textContent = String(o.strength);
    oStr.input.setAttribute('aria-valuetext', `${o.strength} percent`);
    oSize.hidden = om.state === 'ready';
    oStatus.textContent = om.state === 'loading' ? `${C.thingsLoading} ${om.total ? Math.round((100 * om.loaded) / om.total) : 0}%` : '';
    oStatus.hidden = !oStatus.textContent;
    oError.hidden = om.state !== 'failed';
  }

  const groups = [
    h('section', { class: 'lab__group', 'aria-labelledby': 'lab-face-heading', id: 'lab-group-face' },
      h('h3', { class: 'lab__heading', id: 'lab-face-heading', text: C.group }),
      h('ul', { class: 'lab__rows' }, trackRow, fxRow, handsRow, objectsRow)),
  ];
  return { groups, render };
}
