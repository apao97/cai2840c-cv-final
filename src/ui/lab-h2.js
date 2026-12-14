// src/ui/lab-h2.js — Lab rows for Wave H2: Ghost trails, Person & background, Face sparkle
// flows.md §7.3, §7.4, §7.7–7.9 · H-contract §2, H-D3, H-D7, H-D11 · visual-spec H.2, H.3, H.8, H.9.
//
// Built into the Lab content by ui/lab-panel.js. Like the panel, it never owns the scene: it edits
// the lab object from getLab() and reports with onChange(lab, what). Finders (models) are handled
// through `models`: { status(name) -> {state:'none'|'loading'|'ready'|'failed', loaded, total, reason},
//                     ensure(name) -> Promise, cancel(name) }.

const MB = (n) => (n / 1e6).toFixed(1);

export const H2_COPY = {
  motion: 'Motion',
  people: 'People',
  trails: {
    name: 'Ghost trails',
    desc: 'Moving things leave a trail. Works in Live, videos and Live photos.',
    disabled: 'Works in Live.',
    captured: 'Trail captured in Live.',
    setInLive: 'Set in Live',
    reducedMotion: 'Adds a lot of movement on screen',
    kindLegend: 'Trail kind',
    kinds: [
      { value: 'ghost', label: 'Ghost', hint: 'See-through copies follow you' },
      { value: 'neon', label: 'Neon', hint: 'Colour shows which way you move' },
      { value: 'sketch', label: 'Pencil', hint: 'Motion drawn as pencil strokes' },
    ],
    length: 'Trail length', lengthHelp: 'How long trails stay',
    strength: 'Strength', strengthHelp: 'How bright the trails are',
    strengthText: (v) => `Trail strength ${v} percent`,
  },
  split: {
    name: 'Person & background',
    desc: 'Give the person and the background different filters.',
    on: 'Person & background on. Person filters start as a copy. Choose Person or Background to edit.',
    off: 'Person & background off.',
    feather: 'Edge softness', featherHelp: 'Softer blend around the person',
    bgLegend: 'Background',
    bgs: [
      { value: 'none', label: 'Keep', hint: 'Background keeps its own filters' },
      { value: 'dim', label: 'Dim', hint: 'Darker background, person stays bright' },
      { value: 'mono', label: 'Mono', hint: 'Black-and-white background' },
      { value: 'scan', label: 'Scan lines', hint: 'Dim background with cool scanlines and a faint grid' },
    ],
    size: '(6.2 MB download, first time only)',
    finder: 'person finder',
  },
  face: {
    name: 'Face sparkle',
    desc: 'Sparkles, stickers, frames and sci-fi marks that follow faces.',
    privacy: 'Faces are found on this device only. Nothing is sent anywhere, and no face data is saved.',
    kindLegend: 'Sparkle kind',
    kinds: [
      { value: 'starburst', label: 'Sparkles', hint: 'Y2K star twinkles', group: 'Retro & Y2K' },
      { value: 'pixel', label: 'Pixel hearts', hint: '8-bit hearts above you' },
      { value: 'frame', label: 'Chrome frame', hint: 'Shiny retro frame' },
      { value: 'spotlight', label: 'Spotlight', hint: 'Soft light on your face' },
      { value: 'wings', label: 'Stars & wings', hint: 'A turning star and wing shapes that tilt with you' },
      { value: 'badges', label: 'Badge stickers', hint: 'Outlined star, hexagon and arc stickers' },
      { value: 'viewfinder', label: 'Viewfinder', hint: 'Corner marks, a status dot and a time counter' },
      { value: 'streak', label: 'Light streaks', hint: 'Bloom and flare streaks on bright spots' },
      { value: 'target', label: 'Target brackets', hint: 'Corner ticks, rings and crosshairs around faces', group: 'Sci-fi' },
      { value: 'meters', label: 'Status meters', hint: 'Bar meters and short labels at the edges' },
      { value: 'scan', label: 'Scan grid', hint: 'Scanlines and contour lines over faces' },
      { value: 'visor', label: 'Visor bar', hint: 'A metal band across the brow' },
    ],
    trailsTip: 'With Ghost trails on too, little sparks trail behind you in Live.',
    strength: 'Strength', strengthHelp: 'How strong the effect is',
    strengthText: (v) => `Sparkle strength ${v} percent`,
    size: '(0.2 MB download, first time only)',
    finder: 'face finder',
  },
  dl: {
    progress: (finder, l, t) => `Downloading the ${finder}… ${MB(l)} of ${MB(t)} MB`,
    start: (finder) => `Downloading the ${finder}.`,
    ready: (feature) => `${feature} is ready.`,
    cancel: 'Download cancelled.',
    fail: (finder) => `Couldn't download the ${finder}. Check your connection, then turn it on again.`,
    startFail: (feature) => `${feature} couldn't start on this device.`,
    lockedRecording: 'Download it before recording',
  },
};

const MODEL_FOR = { split: 'pphumanseg', overlays: 'yunet' };

export function createH2Rows({ h, getLab, onChange, announce, context, models }) {
  const C = H2_COPY;
  const reduceMotion = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };

  function rangeField(id, label, help, value, onInput) {
    const out = h('output', { id: `${id}-out`, for: id, text: String(value) });
    const input = h('input', { type: 'range', id, min: '0', max: '100', step: '1', value: String(value),
      'aria-describedby': `${id}-help` });
    input.addEventListener('input', () => { out.textContent = input.value; onInput(Number(input.value), input); });
    return { input, out, node: h('div', { class: 'field' },
      h('div', { class: 'field__head' }, h('label', { for: id, text: label }), out),
      input,
      h('p', { class: 'field__help', id: `${id}-help`, text: help })) };
  }

  function radioSet(name, legend, options, cls, onPick) {
    const fs = h('fieldset', { class: cls, id: name },
      h('legend', { class: 'visually-hidden', text: legend }),
      ...options.flatMap((o) => [o.group ? h('p', { class: 'kind-chips__group', text: o.group }) : null, h('div', { class: cls.includes('kind-chips') ? 'kind-chip' : 'segmented__option' },
        h('input', { type: 'radio', name, id: `${name}-${o.value}`, value: o.value,
          'aria-describedby': `${name}-${o.value}-hint` }),
        h('label', { for: `${name}-${o.value}` },
          cls.includes('kind-chips') ? h('span', { class: `kind-chip__icon kind-chip__icon--${o.value}`, 'aria-hidden': 'true' }) : null,
          h('span', { class: cls.includes('kind-chips') ? 'kind-chip__name' : '', text: o.label })),
        h('span', { class: 'visually-hidden', id: `${name}-${o.value}-hint`, text: o.hint }))]).filter(Boolean));
    fs.addEventListener('change', (e) => { if (e.target.name === name) onPick(e.target.value); });
    return fs;
  }

  function row(feature, name, desc, extra) {
    const sw = h('input', { type: 'checkbox', class: 'switch', id: `lab-${feature}`, role: 'switch',
      'aria-describedby': `lab-${feature}-desc lab-${feature}-note` });
    const size = extra.size ? h('span', { class: 'lab-size', text: extra.size }) : null;
    const descP = h('p', { class: 'lab-row__desc', id: `lab-${feature}-desc` }, document.createTextNode(desc), size ? ' ' : null, size);
    const note = h('p', { class: 'lab-row__note', id: `lab-${feature}-note`, hidden: true });
    const meter = h('progress', { class: 'meter-progress', max: '100', value: '0' });
    const progText = h('p', { class: 'lab-row__progress-text' });
    const progress = h('div', { class: 'lab-row__progress', hidden: true }, meter, progText);
    const error = h('p', { class: 'lab-row__error', role: 'status', hidden: true });
    const controls = h('div', { class: 'lab-row__controls', id: `lab-${feature}-controls`, hidden: true }, ...extra.controls);
    const li = h('li', { class: 'lab-row', 'data-feature': feature },
      h('div', { class: 'lab-row__head' },
        h('label', { class: 'lab-row__name', for: `lab-${feature}`, text: name }),
        h('span', { class: 'lab-tag lab-tag--simplified', hidden: true, text: 'Simplified' }),
        sw),
      descP, note, progress, error, controls);
    return { li, sw, note, progress, meter, progText, error, controls, size, descP };
  }

  // ----- Ghost trails -----
  const trailKind = radioSet('trail-kind', C.trails.kindLegend, C.trails.kinds, 'segmented trail-kind', (v) => {
    const lab = getLab(); lab.trails.kind = v; onChange(lab, 'trails');
  });
  const trailLen = rangeField('trail-length', C.trails.length, C.trails.lengthHelp, 60, (v) => {
    const lab = getLab(); lab.trails.decay = v; onChange(lab, 'trails');
  });
  const trailStr = rangeField('trail-strength', C.trails.strength, C.trails.strengthHelp, 70, (v, input) => {
    input.setAttribute('aria-valuetext', C.trails.strengthText(v));
    const lab = getLab(); lab.trails.strength = v; onChange(lab, 'trails');
  });
  const trails = row('trails', C.trails.name, C.trails.desc, { controls: [trailKind, trailLen.node, trailStr.node] });

  // ----- Person & background -----
  const feather = rangeField('split-feather', C.split.feather, C.split.featherHelp, 50, (v) => {
    const lab = getLab(); lab.split.feather = v; onChange(lab, 'split');
  });
  const splitBg = radioSet('split-bg', C.split.bgLegend, C.split.bgs, 'segmented split-bg', (v) => {
    const lab = getLab(); lab.split.bg = v; onChange(lab, 'split');
  });
  const splitBgField = h('div', { class: 'field' }, h('p', { class: 'field__label', 'aria-hidden': 'true', text: C.split.bgLegend }), splitBg);
  const split = row('split', C.split.name, C.split.desc, { size: C.split.size, controls: [feather.node, splitBgField] });

  // ----- Face sparkle -----
  const faceKind = radioSet('face-kind', C.face.kindLegend, C.face.kinds, 'kind-chips', (v) => {
    const lab = getLab(); lab.overlays.kind = v; onChange(lab, 'overlays');
  });
  const faceStr = rangeField('face-strength', C.face.strength, C.face.strengthHelp, 80, (v, input) => {
    input.setAttribute('aria-valuetext', C.face.strengthText(v));
    const lab = getLab(); lab.overlays.strength = v; onChange(lab, 'overlays');
  });
  const face = row('overlays', C.face.name, C.face.desc, {
    size: C.face.size, controls: [h('p', { class: 'lab-row__note', text: C.face.privacy }), faceKind, faceStr.node,
      h('p', { class: 'field__help', id: 'face-trails-tip', text: C.face.trailsTip })],
  });

  const FEATURES = { split: { r: split, copy: C.split }, overlays: { r: face, copy: C.face } };

  // ----- switches -----
  trails.sw.addEventListener('change', () => {
    const lab = getLab();
    lab.trails.on = trails.sw.checked;
    announce(`${C.trails.name} ${lab.trails.on ? 'on' : 'off'}.`);
    onChange(lab, 'trails');
  });

  function featureSwitch(feature) {
    const { r, copy } = FEATURES[feature];
    r.sw.addEventListener('change', () => {
      const lab = getLab();
      const on = r.sw.checked;
      lab[feature].on = on;
      r.error.hidden = true;
      if (!on) {
        if (models.status(MODEL_FOR[feature]).state === 'loading') { models.cancel(MODEL_FOR[feature]); announce(C.dl.cancel); }
        announce(feature === 'split' ? C.split.off : `${copy.name} off.`);
        onChange(lab, feature);
        return;
      }
      const st = models.status(MODEL_FOR[feature]);
      if (st.state !== 'ready') announce(C.dl.start(copy.finder));
      else announce(feature === 'split' ? C.split.on : `${copy.name} on.`);
      onChange(lab, feature);
      if (st.state === 'ready') return;
      models.ensure(MODEL_FOR[feature]).then(() => {
        announce(C.dl.ready(copy.name));
        onChange(getLab(), feature);                       // render again now that the finder works
      }).catch((err) => {
        if (err && err.reason === 'cancelled') return;
        const l = getLab();
        l[feature].on = false;
        r.error.textContent = err && err.reason === 'network' ? C.dl.fail(copy.finder) : C.dl.startFail(copy.name);
        r.error.hidden = false;
        announce(r.error.textContent);
        onChange(l, feature);
      });
    });
  }
  featureSwitch('split');
  featureSwitch('overlays');

  const groups = [
    h('section', { class: 'lab__group', 'aria-labelledby': 'lab-motion-heading' },
      h('h3', { class: 'lab__heading', id: 'lab-motion-heading', text: C.motion }),
      h('ul', { class: 'lab__rows' }, trails.li)),
    h('section', { class: 'lab__group', 'aria-labelledby': 'lab-people-heading' },
      h('h3', { class: 'lab__heading', id: 'lab-people-heading', text: C.people }),
      h('ul', { class: 'lab__rows' }, split.li, face.li)),
  ];

  function setRadio(name, value) {
    const r = document.getElementById(`${name}-${value}`);
    if (r) r.checked = true;
  }

  function render() {
    const lab = getLab();
    const ctx = context();
    // Trails
    const uploaded = !!ctx.photo && !ctx.capturedTrail;
    trails.sw.disabled = uploaded;
    trails.li.classList.toggle('is-disabled', uploaded);
    trails.sw.checked = !uploaded && !!lab.trails.on;
    trails.li.classList.toggle('is-on', trails.sw.checked);
    const tNotes = [];
    if (uploaded) tNotes.push(C.trails.disabled);
    else if (ctx.capturedTrail) tNotes.push(C.trails.captured);
    if (reduceMotion.matches && !uploaded) tNotes.push(C.trails.reducedMotion);
    trails.note.textContent = tNotes.join(' ');
    trails.note.hidden = !tNotes.length;
    trails.controls.hidden = !trails.sw.checked;
    setRadio('trail-kind', lab.trails.kind);
    trailLen.input.value = String(lab.trails.decay); trailLen.out.textContent = String(lab.trails.decay);
    trailStr.input.value = String(lab.trails.strength); trailStr.out.textContent = String(lab.trails.strength);
    trailStr.input.setAttribute('aria-valuetext', C.trails.strengthText(lab.trails.strength));
    const locked = !!ctx.capturedTrail;                      // H-D11: kind and length were set in Live
    for (const el of trailKind.querySelectorAll('input')) el.disabled = locked;
    trailLen.input.disabled = locked;
    if (locked) { trailKind.setAttribute('aria-description', C.trails.setInLive); trailLen.input.setAttribute('aria-description', C.trails.setInLive); }
    else { trailKind.removeAttribute('aria-description'); trailLen.input.removeAttribute('aria-description'); }

    // Model features
    for (const feature of ['split', 'overlays']) {
      const { r } = FEATURES[feature];
      const st = models.status(MODEL_FOR[feature]);
      const on = !!lab[feature].on;
      r.sw.checked = on;
      r.li.classList.toggle('is-on', on);
      const lockedRec = !!ctx.recording && st.state !== 'ready' && !on;
      r.sw.disabled = lockedRec;
      if (lockedRec) r.sw.setAttribute('aria-description', C.dl.lockedRecording); else r.sw.removeAttribute('aria-description');
      if (r.size) r.size.hidden = st.state === 'ready';
      const busy = on && st.state === 'loading';
      r.li.classList.toggle('is-busy', busy);
      r.progress.hidden = !busy;
      if (busy) {
        const total = st.total || 1;
        r.meter.value = Math.round((100 * (st.loaded || 0)) / total);
        r.progText.textContent = C.dl.progress(FEATURES[feature].copy.finder, st.loaded || 0, total);
      }
      r.li.classList.toggle('has-error', !r.error.hidden);
      r.controls.hidden = !on || busy;
    }
    feather.input.value = String(lab.split.feather); feather.out.textContent = String(lab.split.feather);
    setRadio('split-bg', lab.split.bg || 'none');
    setRadio('face-kind', lab.overlays.kind);
    faceStr.input.value = String(lab.overlays.strength); faceStr.out.textContent = String(lab.overlays.strength);
    faceStr.input.setAttribute('aria-valuetext', C.face.strengthText(lab.overlays.strength));
  }

  return { groups, render };
}
