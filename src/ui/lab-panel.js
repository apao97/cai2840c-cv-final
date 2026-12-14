// src/ui/lab-panel.js — the Lab (owner: web-platform-engineer)
// flows.md §7.3, §7.6, §7.14 · visual-spec §5d H.1, H.2, H.16 · H-contract §0, H-D8.
//
// One Lab content block (div.lab-content) that lives either in the wide-screen section
// (.lab-section, Studio side panel or the right-hand column in wide Live) or in the phone
// half sheet (dialog.lab-sheet). The "Lab · n" buttons open the sheet on phones.
// H1 rows: Looks › Living grain, X-ray. H2 rows (ui/lab-h2.js): Motion › Ghost trails; People › Person &
// background, Face sparkle — only when `o.models` is given. H3 rows (ui/lab-h3.js): Colour › Colour palette;
// Share › Recipes — only when `o.h3` is given.
//
// The panel never owns the scene: it reads `getLab()` and reports edits through `onChange(lab, what)`.

import { createH2Rows } from './lab-h2.js';
import { createH3Rows } from './lab-h3.js';
import { createFastRows } from './lab-fast.js';
import { createGreenScreenRows } from './lab-gs.js';
import { createMeshRows } from './lab-mesh.js';

const COPY = {
  looks: 'Looks',
  grain: {
    name: 'Living grain',
    desc: 'Grain, dots and scan lines move like real film. Shows in Live and videos.',
    photo: 'No change on a still photo.',
    noneUse: 'None of your filters use grain right now.',
    reducedMotion: "Adds constant flicker. You've asked your device for less motion.",
  },
  xray: {
    name: 'X-ray',
    desc: 'See the lines and light in your picture. For looking only, never saved.',
    legend: 'View',
    views: [{ value: 'edges', label: 'Edges' }, { value: 'luma', label: 'Brightness' }],
  },
};
export const XRAY_LABELS = { edges: 'Edges', luma: 'Brightness' };

function h(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k === 'text') n.textContent = v;
    else if (k in n && typeof v !== 'string') n[k] = v;
    else n.setAttribute(k, v === true ? '' : v);
  }
  n.append(...kids.filter(Boolean));
  return n;
}

/**
 * @param {object} o
 * @param {HTMLElement} o.section       .lab-section (wide screens) with .lab-section__toggle + .lab-section__body
 * @param {HTMLDialogElement} o.sheet   dialog.lab-sheet with .lab-sheet__body and #lab-sheet-title
 * @param {HTMLElement[]} o.buttons     .lab-button elements (phones)
 * @param {() => object} o.getLab       current lab blocks {grain, view, …}
 * @param {(lab:object, what:string) => void} o.onChange
 * @param {(text:string) => void} o.announce
 * @param {() => {photo:boolean, grainStyles:boolean}} o.context  still photo? any grain styles in use?
 * @param {() => boolean} o.isWide
 * @param {(open:boolean) => void} [o.onSectionToggle]   remember the section's open state
 * @param {() => void} [o.beforeSheetOpen]               e.g. close Adjust (never both open)
 * @param {object} [o.models]  finder API for H2 rows: {status(name), ensure(name), cancel(name)}
 * @param {object} [o.h3]      API for the H3 rows (Colour palette, Recipes): see ui/lab-h3.js
 * @param {object} [o.mesh]    API for the Face tracking rows (Wave M): see ui/lab-mesh.js
 * @param {object} [o.fast]    API for the Fast mode rows (GPU filters, PNG face mask): see ui/lab-fast.js
 */
export function createLabPanel(o) {
  const { section, sheet, buttons, getLab, onChange, announce, context, isWide } = o;
  const toggle = section.querySelector('.lab-section__toggle');
  const sectionBody = section.querySelector('.lab-section__body');
  const sheetBody = sheet.querySelector('.lab-sheet__body');
  const sheetTitle = sheet.querySelector('h2');
  const reduceMotion = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
  let lastXray = 'edges';
  let sheetTrigger = null;

  // ----- content -----
  const content = h('div', { class: 'lab-content' });

  // Living grain row
  const grainSwitch = h('input', { type: 'checkbox', class: 'switch', id: 'lab-grain', role: 'switch',
    'aria-describedby': 'lab-grain-desc lab-grain-note' });
  const grainNote = h('p', { class: 'lab-row__note', id: 'lab-grain-note', hidden: true });
  const grainRow = h('li', { class: 'lab-row', 'data-feature': 'grain' },
    h('div', { class: 'lab-row__head' },
      h('label', { class: 'lab-row__name', for: 'lab-grain', text: COPY.grain.name }),
      h('span', { class: 'lab-tag lab-tag--simplified', hidden: true, text: 'Simplified' }),
      grainSwitch),
    h('p', { class: 'lab-row__desc', id: 'lab-grain-desc', text: COPY.grain.desc }),
    grainNote);

  // X-ray row
  const xraySwitch = h('input', { type: 'checkbox', class: 'switch', id: 'lab-xray', role: 'switch',
    'aria-describedby': 'lab-xray-desc' });
  const xrayView = h('fieldset', { class: 'segmented xray-view', id: 'xray-view' },
    h('legend', { text: COPY.xray.legend }),
    ...COPY.xray.views.map((v) => h('div', { class: 'segmented__option' },
      h('input', { type: 'radio', name: 'xray-view', id: `xray-${v.value}`, value: v.value }),
      h('label', { for: `xray-${v.value}`, text: v.label }))));
  const xrayControls = h('div', { class: 'lab-row__controls', id: 'lab-xray-controls', hidden: true }, xrayView);
  const xrayRow = h('li', { class: 'lab-row', 'data-feature': 'xray' },
    h('div', { class: 'lab-row__head' },
      h('label', { class: 'lab-row__name', for: 'lab-xray', text: COPY.xray.name }),
      h('span', { class: 'lab-tag lab-tag--simplified', hidden: true, text: 'Simplified' }),
      xraySwitch),
    h('p', { class: 'lab-row__desc', id: 'lab-xray-desc', text: COPY.xray.desc }),
    xrayControls);

  content.append(h('section', { class: 'lab__group', 'aria-labelledby': 'lab-looks-heading' },
    h('h3', { class: 'lab__heading', id: 'lab-looks-heading', text: COPY.looks }),
    h('ul', { class: 'lab__rows' }, grainRow, xrayRow)));
  const h2 = o.models ? createH2Rows({ h, getLab, onChange, announce, context, models: o.models }) : null;
  if (h2) content.append(...h2.groups);
  const gsRows = o.gs ? createGreenScreenRows({ h, getLab: o.getLab, onChange: o.onChange, api: o.gs }) : null;   // Wave K
  if (gsRows) content.append(...gsRows.groups);
  const meshRows = o.mesh ? createMeshRows({ h, getLab: o.getLab, onChange: o.onChange, api: o.mesh }) : null;   // Wave M
  if (meshRows) content.append(...meshRows.groups);
  const h3 = o.h3 ? createH3Rows({ h, api: o.h3 }) : null;
  if (h3) content.append(...h3.groups);
  const fast = o.fast ? createFastRows({ h, api: o.fast }) : null;   // Wave I: first group
  if (fast) content.prepend(...fast.groups);

  // ----- events -----
  grainSwitch.addEventListener('change', () => {
    const lab = getLab();
    lab.grain.living = grainSwitch.checked;
    render();
    announce(`${COPY.grain.name} ${lab.grain.living ? 'on' : 'off'}.`);
    onChange(lab, 'grain');
  });
  xraySwitch.addEventListener('change', () => setXray(xraySwitch.checked ? lastXray : 'final'));
  xrayView.addEventListener('change', (e) => { if (e.target.name === 'xray-view') setXray(e.target.value, { quiet: true }); });

  /** Set the X-ray view ('final' = off). Also used by the stage badge's ✕. */
  function setXray(view, { quiet = false } = {}) {
    const lab = getLab();
    const before = lab.view;
    lab.view = view === 'edges' || view === 'luma' ? view : 'final';
    if (lab.view !== 'final') lastXray = lab.view;
    render();
    if (!quiet && (before === 'final') !== (lab.view === 'final')) announce(`${COPY.xray.name} ${lab.view === 'final' ? 'off' : 'on'}.`);
    onChange(lab, 'view');
  }

  // ----- render state -----
  function count() {
    const lab = getLab();
    return (lab.grain && lab.grain.living ? 1 : 0) + (lab.view && lab.view !== 'final' ? 1 : 0)
      + (lab.split && lab.split.on ? 1 : 0) + (lab.trails && lab.trails.on ? 1 : 0) + (lab.overlays && lab.overlays.on ? 1 : 0);
  }

  function render() {
    const lab = getLab();
    const ctx = context();
    // Living grain
    grainSwitch.checked = !!lab.grain.living;
    grainRow.classList.toggle('is-on', grainSwitch.checked);
    const notes = [];
    if (ctx.photo) notes.push(COPY.grain.photo);
    else if (!ctx.grainStyles) notes.push(COPY.grain.noneUse);
    if (reduceMotion.matches) notes.push(COPY.grain.reducedMotion);
    grainNote.textContent = notes.join(' ');
    grainNote.hidden = !notes.length;
    // X-ray
    const on = lab.view && lab.view !== 'final';
    xraySwitch.checked = on;
    xrayRow.classList.toggle('is-on', on);
    xrayControls.hidden = !on;
    const r = document.getElementById(`xray-${on ? lab.view : lastXray}`);
    if (r) r.checked = true;
    if (h2) h2.render();
    if (h3) h3.render();
    if (fast) fast.render();
    if (gsRows) gsRows.render();
    if (meshRows) meshRows.render();
    // Counts
    const n = count();
    for (const b of buttons) {
      const c = b.querySelector('.lab-button__count');
      c.textContent = `· ${n}`;
      c.hidden = n === 0;
      b.classList.toggle('lab-button--active', n > 0);
      b.setAttribute('aria-label', n ? `Lab, ${n} effect${n === 1 ? '' : 's'} on` : 'Lab, no effects on');
    }
    const sc = toggle.querySelector('.lab-button__count');
    if (sc) { sc.textContent = `· ${n}`; sc.hidden = n === 0; }
  }

  // ----- placement: section (wide) or sheet (phones) -----
  function place() {
    if (isWide()) {
      if (sheet.open) sheet.close();
      if (content.parentNode !== sectionBody) sectionBody.append(content);
    } else if (content.parentNode !== sheetBody) {
      sheetBody.append(content);
    }
    section.hidden = !isWide();
    for (const b of buttons) b.hidden = isWide();
  }

  toggle.addEventListener('click', () => {
    const open = toggle.getAttribute('aria-expanded') !== 'true';
    setSectionOpen(open);
    if (o.onSectionToggle) o.onSectionToggle(open);
  });
  function setSectionOpen(open) {
    toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    sectionBody.hidden = !open;
  }

  function openSheet(trigger) {
    if (isWide()) return;
    if (o.beforeSheetOpen) o.beforeSheetOpen();
    sheetTrigger = trigger || null;
    place();
    sheet.showModal();
    for (const b of buttons) b.setAttribute('aria-expanded', 'true');
    sheetTitle.focus();
  }
  function closeSheet() { if (sheet.open) sheet.close(); }
  sheet.addEventListener('close', () => {
    for (const b of buttons) b.setAttribute('aria-expanded', 'false');
    if (sheetTrigger && sheetTrigger.isConnected && !sheetTrigger.hidden) sheetTrigger.focus();
    sheetTrigger = null;
  });
  for (const b of buttons) b.addEventListener('click', () => openSheet(b));
  const done = sheet.querySelector('[data-act="lab-done"]');
  if (done) done.addEventListener('click', closeSheet);

  setSectionOpen(false);
  place();
  render();

  return { render, place, openSheet, closeSheet, setXray, setSectionOpen, content, h3 };
}
