// src/ui/lab-gs.js — Lab › Background › Green screen (Wave K)
//
// Built into the Lab content by ui/lab-panel.js when `o.gs` is given. Owns no state: it edits
// getLab().greenscreen and reports through onChange(lab, 'greenscreen'); the page (app.js) keeps
// the picture/video files and the person finder through `api`.
//
// api = {
//   context() → {live, fast},                          // Fast mode keys by colour only
//   media() → {image: name|'' , video: name|''},
//   chooseImage(file) → Promise<{ok}|{error}>, chooseVideo(file) → Promise<{ok}|{error}>,
//   models: {status(name), ensure(name), cancel(name)},
//   announce(text) }

const C = {
  group: 'Background',
  name: 'Green screen',
  desc: 'Swap what’s behind you for a blur, a colour, a picture or a video. Done on this device; nothing is uploaded.',
  keyLegend: 'Keying',
  keys: [
    { value: 'chroma', label: 'Colour key', hint: 'For a plain green or blue backdrop' },
    { value: 'person', label: 'Person cutout', hint: 'Finds you without a backdrop (6.2 MB person finder, first time only)' },
  ],
  keyColour: 'Backdrop colour',
  presets: [{ value: '#00b140', label: 'Green' }, { value: '#0047bb', label: 'Blue' }],
  custom: 'Custom backdrop colour',
  tolerance: 'Tolerance', toleranceHelp: 'Higher removes more shades of the backdrop',
  softness: 'Edge softness', softnessHelp: 'Softer edges around hair and outlines',
  spill: 'Spill removal', spillHelp: 'Removes the green or blue tint on your edges',
  wrap: 'Edge blend', wrapHelp: 'Lets the new background\'s light soften your outline so you blend in',
  bgLegend: 'New background',
  bgs: [
    { value: 'blur', label: 'Blur', hint: 'Your real background, blurred (with Person cutout)' },
    { value: 'color', label: 'Colour', hint: 'A flat colour' },
    { value: 'image', label: 'Picture', hint: 'A picture from your device' },
    { value: 'video', label: 'Video', hint: 'A looping video from your device, without sound' },
  ],
  bgColour: 'Background colour',
  chooseImage: 'Choose Picture…', chooseVideo: 'Choose Video…',
  current: (n) => `Using ${n}`,
  noImage: 'No picture chosen yet: the background colour shows until you choose one.',
  noVideo: 'No video chosen yet: the background colour shows until you choose one.',
  filterBg: 'Filters on the background too',
  filterBgHelp: 'Off keeps the new background exactly as it is.',
  fastNote: 'In Fast mode the background stays unfiltered.',
  finder: (l, t) => `Downloading the person finder… ${Math.round((100 * l) / (t || 1))} %`,
  errors: {
    imageType: 'That file isn’t a picture. Choose a JPEG, PNG or WebP.',
    imageSize: 'That picture is bigger than 15 MB. Choose a smaller one.',
    videoType: 'That file isn’t a video this browser can play. Choose an MP4 or WebM.',
    videoSize: 'That video is bigger than 60 MB. Choose a shorter one.',
    decode: 'That file couldn’t be opened. Try another one.',
    network: 'Couldn’t download the person finder. Check your connection, then try again.',
    engine: 'Person cutout couldn’t start on this device. Colour key still works.',
  },
};

export function createGreenScreenRows({ h, getLab, onChange, api }) {
  const gsOf = () => getLab().greenscreen;
  const changed = () => onChange(getLab(), 'greenscreen');

  function radios(name, legend, options, cls, onPick) {
    const fs = h('fieldset', { class: cls, id: name },
      h('legend', { class: 'visually-hidden', text: legend }),
      ...options.map((o) => h('div', { class: 'segmented__option' },
        h('input', { type: 'radio', name, id: `${name}-${o.value.replace('#', '')}`, value: o.value, 'aria-describedby': o.hint ? `${name}-${o.value}-hint` : null }),
        h('label', { for: `${name}-${o.value.replace('#', '')}`, text: o.label }),
        o.hint ? h('span', { class: 'visually-hidden', id: `${name}-${o.value}-hint`, text: o.hint }) : null)));
    fs.addEventListener('change', (e) => { if (e.target.name === name) onPick(e.target.value); });
    return fs;
  }
  function range(id, label, help, key) {
    const out = h('output', { id: `${id}-out`, for: id, text: '50' });
    const input = h('input', { type: 'range', id, min: '0', max: '100', step: '1', value: '50', 'aria-describedby': `${id}-help` });
    input.addEventListener('input', () => { out.textContent = input.value; gsOf()[key] = Number(input.value); changed(); });
    return { input, out, key, node: h('div', { class: 'field' },
      h('div', { class: 'field__head' }, h('label', { for: id, text: label }), out), input,
      h('p', { class: 'field__help', id: `${id}-help`, text: help })) };
  }
  function labelled(text, control) { return h('div', { class: 'field' }, h('p', { class: 'field__label', 'aria-hidden': 'true', text }), control); }

  // ----- switch -----
  const sw = h('input', { type: 'checkbox', class: 'switch', id: 'lab-gs', role: 'switch', 'aria-describedby': 'lab-gs-desc' });
  sw.addEventListener('change', async () => {
    const g = gsOf();
    g.on = sw.checked;
    error.hidden = true;
    api.announce(`${C.name} ${g.on ? 'on' : 'off'}.`);
    changed();
    render();
    if (g.on && g.key === 'person') ensureFinder();
  });

  // ----- keying -----
  const keySet = radios('gs-key', C.keyLegend, C.keys, 'segmented gs-key', (v) => {
    const g = gsOf();
    g.key = v;
    if (v === 'chroma' && g.bg === 'blur') g.bg = 'color';   // blur only makes sense with Person cutout
    changed(); render();
    if (v === 'person') ensureFinder();
  });
  const presets = radios('gs-preset', C.keyColour, C.presets, 'segmented gs-preset', (v) => {
    gsOf().color = v; colour.value = v; changed();
  });
  const colour = h('input', { type: 'color', id: 'gs-color', class: 'colour-input', value: '#00b140', 'aria-label': C.custom });
  colour.addEventListener('input', () => { gsOf().color = colour.value; changed(); syncPresets(); });
  const tol = range('gs-tolerance', C.tolerance, C.toleranceHelp, 'tolerance');
  const soft = range('gs-softness', C.softness, C.softnessHelp, 'softness');
  const spill = range('gs-spill', C.spill, C.spillHelp, 'spill');
  const chromaBox = h('div', { class: 'gs-chroma', id: 'gs-chroma' },
    labelled(C.keyColour, h('div', { class: 'controls__row' }, presets, colour)), tol.node, soft.node, spill.node);
  const wrap = range('gs-wrap', C.wrap, C.wrapHelp, 'wrap');           // Wave M: light wrap, both keys

  // ----- background -----
  const bgSet = radios('gs-bg', C.bgLegend, C.bgs, 'segmented gs-bg', (v) => { gsOf().bg = v; changed(); render(); });
  const bgColour = h('input', { type: 'color', id: 'gs-bg-colour-input', class: 'colour-input', value: '#2b6cff', 'aria-label': C.bgColour });
  bgColour.addEventListener('input', () => { gsOf().bgColor = bgColour.value; changed(); });
  const imageFile = h('input', { type: 'file', id: 'gs-image-file', accept: 'image/jpeg,image/png,image/webp', hidden: true });
  const videoFile = h('input', { type: 'file', id: 'gs-video-file', accept: 'video/mp4,video/webm,video/quicktime', hidden: true });
  const chooseImage = h('button', { type: 'button', class: 'btn', id: 'gs-choose-image', text: C.chooseImage });
  const chooseVideo = h('button', { type: 'button', class: 'btn', id: 'gs-choose-video', text: C.chooseVideo });
  const mediaNote = h('p', { class: 'lab-row__note', id: 'gs-media-note' });
  const colourBox = h('div', { class: 'controls__row', id: 'gs-bg-colour-box' }, h('label', { for: 'gs-bg-colour-input', text: C.bgColour }), bgColour);
  const imageBox = h('div', { class: 'controls__row', id: 'gs-image-box' }, chooseImage, imageFile);
  const videoBox = h('div', { class: 'controls__row', id: 'gs-video-box' }, chooseVideo, videoFile);
  chooseImage.addEventListener('click', () => imageFile.click());
  chooseVideo.addEventListener('click', () => videoFile.click());
  async function pick(input, fn, button, kind) {
    const f = input.files && input.files[0];
    input.value = '';
    if (!f) return;
    error.hidden = true;
    const r = await fn(f);
    if (r && r.error) showError(r.error);
    else { gsOf().bg = kind; changed(); api.announce(`Background set to ${f.name}.`); }
    render();
    button.focus();
  }
  imageFile.addEventListener('change', () => pick(imageFile, api.chooseImage, chooseImage, 'image'));
  videoFile.addEventListener('change', () => pick(videoFile, api.chooseVideo, chooseVideo, 'video'));

  const filterSw = h('input', { type: 'checkbox', class: 'switch', id: 'gs-filter-bg', role: 'switch', 'aria-describedby': 'gs-filter-bg-help' });
  filterSw.addEventListener('change', () => { gsOf().filterBg = filterSw.checked; changed(); });
  const filterRow = h('div', { class: 'field' },
    h('div', { class: 'lab-row__head' }, h('label', { class: 'lab-row__name', for: 'gs-filter-bg', text: C.filterBg }), filterSw),
    h('p', { class: 'field__help', id: 'gs-filter-bg-help', text: C.filterBgHelp }));

  const fastNote = h('p', { class: 'lab-row__note', id: 'gs-fast-note', text: C.fastNote, hidden: true });
  const meter = h('progress', { class: 'meter-progress', max: '100', value: '0' });
  const progText = h('p', { class: 'lab-row__progress-text' });
  const progress = h('div', { class: 'lab-row__progress', hidden: true }, meter, progText);
  const error = h('p', { class: 'lab-row__error', id: 'gs-error', role: 'alert', hidden: true });
  const controls = h('div', { class: 'lab-row__controls', id: 'lab-gs-controls', hidden: true },
    fastNote, labelled(C.keyLegend, keySet), chromaBox, wrap.node,
    labelled(C.bgLegend, bgSet), colourBox, imageBox, videoBox, mediaNote, filterRow);
  const row = h('li', { class: 'lab-row', 'data-feature': 'greenscreen' },
    h('div', { class: 'lab-row__head' }, h('label', { class: 'lab-row__name', for: 'lab-gs', text: C.name }), sw),
    h('p', { class: 'lab-row__desc', id: 'lab-gs-desc', text: C.desc }), progress, error, controls);

  function showError(code) { error.textContent = C.errors[code] || C.errors.decode; error.hidden = false; }

  async function ensureFinder() {
    try {
      await api.models.ensure('pphumanseg');
    } catch (err) {
      if (err && err.reason === 'cancelled') return;
      const g = gsOf();
      g.key = 'chroma';                                   // fall back to the colour key
      showError(err && err.reason === 'network' ? 'network' : 'engine');
      changed();
    }
    render();
  }

  function syncPresets() {
    const g = gsOf();
    for (const p of C.presets) {
      const r = document.getElementById(`gs-preset-${p.value.replace('#', '')}`);
      if (r) r.checked = g.color.toLowerCase() === p.value;
    }
  }
  const setRadio = (name, v) => { const r = document.getElementById(`${name}-${v}`); if (r) r.checked = true; };

  function render() {
    const g = gsOf();
    const ctx = api.context();
    sw.checked = !!g.on;
    row.classList.toggle('is-on', !!g.on);
    controls.hidden = !g.on;
    const st = api.models.status('pphumanseg');
    const busy = g.on && g.key === 'person' && st.state === 'loading';
    progress.hidden = !busy;
    if (busy) { meter.value = Math.round((100 * (st.loaded || 0)) / (st.total || 1)); progText.textContent = C.finder(st.loaded || 0, st.total); }
    setRadio('gs-key', g.key);
    chromaBox.hidden = g.key !== 'chroma';
    colour.value = g.color;
    syncPresets();
    for (const f of [tol, soft, spill, wrap]) { const v = g[f.key] == null ? 40 : g[f.key]; f.input.value = String(v); f.out.textContent = String(v); }
    const blurOpt = document.getElementById('gs-bg-blur');
    if (blurOpt) blurOpt.parentElement.hidden = g.key !== 'person';
    setRadio('gs-bg', g.key !== 'person' && g.bg === 'blur' ? 'color' : g.bg);
    bgColour.value = g.bgColor;
    colourBox.hidden = !(g.bg === 'color' || (g.bg === 'blur' && g.key !== 'person') || ((g.bg === 'image' || g.bg === 'video') && !(g.bg === 'image' ? api.media().image : api.media().video)));
    imageBox.hidden = g.bg !== 'image';
    videoBox.hidden = g.bg !== 'video';
    const media = api.media();
    mediaNote.hidden = !(g.bg === 'image' || g.bg === 'video');
    if (g.bg === 'image') mediaNote.textContent = media.image ? C.current(media.image) : C.noImage;
    if (g.bg === 'video') mediaNote.textContent = media.video ? C.current(media.video) : C.noVideo;
    filterSw.checked = g.filterBg !== false;
    fastNote.hidden = !(ctx.live && ctx.fast);
  }

  const groups = [
    h('section', { class: 'lab__group', 'aria-labelledby': 'lab-gs-heading' },
      h('h3', { class: 'lab__heading', id: 'lab-gs-heading', text: C.group }),
      h('ul', { class: 'lab__rows' }, row)),
  ];
  return { groups, render };
}
