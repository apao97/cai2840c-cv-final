// src/ui/lab-h3.js — Lab rows for Wave H3: Colour › Colour palette (+ Looks that match), Share › Recipes
// flows.md §7.10, §7.11 · H-contract §3a, §3b, H-D5, H-D6.
//
// Built into the Lab content by ui/lab-panel.js when `o.h3` is given. Like the other rows it owns no
// scene: palette colours come in through setColors(); every action goes out through the `api`
// callbacks, which app.js implements (renders, IndexedDB, toasts, the S9 confirm dialog).
//
// api = {
//   palette: { changed({on, from}), copy(hex, button), applyLook(look) },
//   recipes: { list() → Promise<[{id,name,created,scene}]>, defaultName() → string,
//              save(name) → Promise<'ok'|'full'>, use(recipe), download(recipe), copyLink(recipe),
//              rename(recipe, name) → Promise, remove(recipe), importText(text), importFile(file) },
//   announce(text) }

import { matchLooks } from './palette.js';
import { getStyle } from '../style-catalog.js';

const C = {
  colour: 'Colour',
  share: 'Share',
  palette: {
    name: 'Colour palette',
    desc: 'See the main colours and try looks that match them.',
    from: 'Colours from',
    fromOptions: [{ value: 'photo', label: 'Photo' }, { value: 'result', label: 'Result' }],
    swatches: 'Main colours',
    swatchName: (hex, pct) => `Copy ${hex}, ${pct} percent of the picture`,
    finding: 'Finding colours…',
    looks: 'Looks that match',
    replaces: 'Replaces your filters.',
  },
  recipes: {
    name: 'Recipes',
    desc: 'Save your look and use it again or share it.',
    saveCurrent: 'Save Current Look',
    nameLabel: 'Recipe name',
    save: 'Save',
    cancel: 'Cancel',
    emptyName: 'Please enter a name.',
    full: 'You have 50 recipes, the most this app keeps. Delete one to save another.',
    mine: 'My recipes',
    none: 'No saved recipes yet.',
    use: 'Use',
    useName: (n) => `Use recipe ${n}`,
    more: 'More',
    moreName: (n) => `More for ${n}`,
    menu: ['Download File', 'Copy Link', 'Rename', 'Delete'],
    openFile: 'Open Recipe File',
    paste: 'Paste Recipe',
    pasteLabel: 'Recipe text',
    pasteUse: 'Use',
    saveName: 'Save Name',
  },
};

const labelsOf = (styles) => styles.map((id) => (getStyle(id) || { label: id }).label);

export function createH3Rows({ h, api }) {
  const pal = { on: false, from: 'photo', colors: [] };
  let recipesOpen = false;

  // ===================== Colour palette =====================
  const sw = h('input', { type: 'checkbox', class: 'switch', id: 'lab-palette', role: 'switch', 'aria-describedby': 'lab-palette-desc' });
  const from = h('fieldset', { class: 'segmented palette-from', id: 'palette-from' },
    h('legend', { class: 'sr-only', text: C.palette.from }),
    ...C.palette.fromOptions.map((o) => h('div', { class: 'segmented__option' },
      h('input', { type: 'radio', name: 'palette-from', id: `palette-from-${o.value}`, value: o.value, checked: o.value === 'photo' }),
      h('label', { for: `palette-from-${o.value}`, text: o.label }))));
  const swatches = h('ul', { class: 'palette', id: 'palette-swatches', 'aria-label': C.palette.swatches });
  const finding = h('p', { class: 'lab-row__note', id: 'palette-finding', text: C.palette.finding });
  const looksHeading = h('h4', { class: 'looks__heading', id: 'palette-looks-heading', text: C.palette.looks });
  const looks = h('ul', { class: 'looks__list', id: 'palette-looks', 'aria-labelledby': 'palette-looks-heading' });
  const looksNote = h('span', { class: 'sr-only', id: 'palette-looks-note', text: C.palette.replaces });
  const looksBox = h('section', { class: 'looks', 'aria-labelledby': 'palette-looks-heading', hidden: true }, looksHeading, looks, looksNote);
  const palControls = h('div', { class: 'lab-row__controls', id: 'lab-palette-controls', hidden: true }, from, finding, swatches, looksBox);
  const palRow = h('li', { class: 'lab-row', 'data-feature': 'palette' },
    h('div', { class: 'lab-row__head' }, h('label', { class: 'lab-row__name', for: 'lab-palette', text: C.palette.name }), sw),
    h('p', { class: 'lab-row__desc', id: 'lab-palette-desc', text: C.palette.desc }),
    palControls);

  sw.addEventListener('change', () => {
    pal.on = sw.checked;
    if (!pal.on) pal.colors = [];
    renderPalette();
    api.announce(`${C.palette.name} ${pal.on ? 'on' : 'off'}.`);
    api.palette.changed({ on: pal.on, from: pal.from });
  });
  from.addEventListener('change', (e) => {
    if (e.target.name !== 'palette-from') return;
    pal.from = e.target.value;
    api.palette.changed({ on: pal.on, from: pal.from });
  });

  function swatchButton(c) {
    const pct = Math.max(1, Math.round(c.share * 100));
    const b = h('button', { type: 'button', class: 'palette__swatch', 'data-hex': c.hex, 'aria-label': C.palette.swatchName(c.hex, pct) },
      h('span', { class: 'palette__chip', 'aria-hidden': 'true' }),
      h('span', { class: 'palette__hex', text: c.hex }),
      h('span', { class: 'icon-copy', 'aria-hidden': 'true' }),
      h('span', { class: 'palette__share', 'aria-hidden': 'true' }));
    b.style.setProperty('--c', c.hex);                                       // CSSOM: CSP-safe
    b.style.setProperty('--share', `${pct}%`);
    b.addEventListener('click', () => api.palette.copy(c.hex, b));
    return h('li', {}, b);
  }

  function lookButton(look) {
    const labels = labelsOf(look.styles);
    // Name = the visible text (WCAG 2.5.3 label in name); "Replaces your filters." is the description.
    const b = h('button', { type: 'button', class: 'look-card', 'data-look': look.id, 'aria-describedby': 'palette-looks-note' },
      h('span', { class: 'look-card__preview', 'aria-hidden': 'true' }),
      h('span', { class: 'look-card__name', text: look.name }),
      h('span', { class: 'look-card__hint', text: `${labels.join(' + ')} · ${look.hint}` }));
    pal.colors.slice(0, 3).forEach((c, i) => b.style.setProperty(`--c${i + 1}`, c.hex));
    b.addEventListener('click', () => api.palette.applyLook(look, b));
    return h('li', {}, b);
  }

  function renderPalette(rebuild = true) {
    sw.checked = pal.on;
    palRow.classList.toggle('is-on', pal.on);
    palControls.hidden = !pal.on;
    const r = document.getElementById(`palette-from-${pal.from}`);
    if (r) r.checked = true;
    finding.hidden = !pal.on || pal.colors.length > 0;
    if (!rebuild) return;
    // swatches: rebuild unless a swatch has focus (Live: frozen until focus leaves)
    const focused = swatches.contains(document.activeElement) || looks.contains(document.activeElement);
    if (focused) return;
    swatches.replaceChildren(...pal.colors.map(swatchButton));
    const ls = matchLooks(pal.colors);
    looks.replaceChildren(...ls.map(lookButton));
    looksBox.hidden = !ls.length;
  }

  /** New colours from a render (no announcement, never moves focus). */
  function setColors(colors) {
    if (!pal.on) return;
    const next = Array.isArray(colors) ? colors : [];
    const same = next.length === pal.colors.length && next.every((c, i) => c.hex === pal.colors[i].hex && c.share === pal.colors[i].share);
    if (same) return;
    pal.colors = next;
    renderPalette();
  }

  // ===================== Recipes =====================
  const recToggle = h('button', { type: 'button', class: 'lab-row__disclosure disclosure', id: 'lab-recipes', 'aria-expanded': 'false',
    'aria-controls': 'lab-recipes-body', 'aria-describedby': 'lab-recipes-desc' },
  h('span', { text: C.recipes.name }));

  // save form
  const saveBtn = h('button', { type: 'button', class: 'btn', id: 'recipe-save-current', text: C.recipes.saveCurrent });
  const nameInput = h('input', { type: 'text', class: 'text-input', id: 'recipe-name', maxlength: '120', autocomplete: 'off' });
  const saveErr = h('p', { class: 'field__error', id: 'recipe-save-error', role: 'alert', hidden: true });
  const saveForm = h('form', { class: 'recipe-save', id: 'recipe-save-form', hidden: true },
    h('label', { for: 'recipe-name', class: 'sr-only', text: C.recipes.nameLabel }), nameInput,
    h('button', { type: 'submit', class: 'btn btn--primary', text: C.recipes.save }),
    h('button', { type: 'button', class: 'btn btn--plain', 'data-act': 'cancel', text: C.recipes.cancel }),
    saveErr);

  // list
  const list = h('ul', { class: 'recipe-list', id: 'recipe-list', 'aria-labelledby': 'recipe-list-heading' });
  const empty = h('p', { class: 'recipe-empty', id: 'recipe-empty', text: C.recipes.none, hidden: true });

  // import
  const fileInput = h('input', { type: 'file', id: 'recipe-file', accept: '.json,.lenslab.json,application/json', hidden: true });
  const openBtn = h('button', { type: 'button', class: 'btn', id: 'recipe-open', text: C.recipes.openFile });
  const pasteBtn = h('button', { type: 'button', class: 'btn', id: 'recipe-paste', text: C.recipes.paste, 'aria-expanded': 'false', 'aria-controls': 'recipe-paste-form' });
  const pasteText = h('textarea', { class: 'text-area recipe-paste', id: 'recipe-paste-text', rows: '4', spellcheck: 'false' });
  const pasteForm = h('form', { class: 'recipe-save', id: 'recipe-paste-form', hidden: true },
    h('label', { for: 'recipe-paste-text', class: 'sr-only', text: C.recipes.pasteLabel }), pasteText,
    h('button', { type: 'submit', class: 'btn btn--primary', text: C.recipes.pasteUse }),
    h('button', { type: 'button', class: 'btn btn--plain', 'data-act': 'cancel', text: C.recipes.cancel }));

  const recBody = h('div', { class: 'lab-row__controls', id: 'lab-recipes-body', hidden: true },
    h('div', { class: 'controls__row' }, saveBtn), saveForm,
    h('h4', { class: 'looks__heading', id: 'recipe-list-heading', text: C.recipes.mine }), list, empty,
    h('div', { class: 'recipe-import' }, openBtn, pasteBtn, fileInput), pasteForm);
  const recRow = h('li', { class: 'lab-row lab-row--tool', 'data-feature': 'recipes' },
    h('div', { class: 'lab-row__head' }, recToggle),
    h('p', { class: 'lab-row__desc', id: 'lab-recipes-desc', text: C.recipes.desc }),
    recBody);

  recToggle.addEventListener('click', () => {
    recipesOpen = !recipesOpen;
    recToggle.setAttribute('aria-expanded', String(recipesOpen));
    recBody.hidden = !recipesOpen;
    if (recipesOpen) refreshRecipes();
  });

  saveBtn.addEventListener('click', () => {
    saveForm.hidden = false;
    saveErr.hidden = true;
    nameInput.value = api.recipes.defaultName();
    nameInput.focus();
    nameInput.select();
  });
  saveForm.querySelector('[data-act="cancel"]').addEventListener('click', () => { saveForm.hidden = true; saveBtn.focus(); });
  nameInput.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); saveForm.hidden = true; saveBtn.focus(); } });
  saveForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = nameInput.value.trim();
    if (!name) { saveErr.textContent = C.recipes.emptyName; saveErr.hidden = false; nameInput.focus(); return; }
    const res = await api.recipes.save(name);
    if (res === 'full') { saveErr.textContent = C.recipes.full; saveErr.hidden = false; return; }
    saveForm.hidden = true;
    await refreshRecipes();
    saveBtn.focus();
  });

  openBtn.addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', () => {
    const f = fileInput.files && fileInput.files[0];
    fileInput.value = '';
    if (f) api.recipes.importFile(f);
  });
  pasteBtn.addEventListener('click', () => {
    const open = pasteForm.hidden;
    pasteForm.hidden = !open;
    pasteBtn.setAttribute('aria-expanded', String(open));
    if (open) pasteText.focus();
  });
  pasteForm.querySelector('[data-act="cancel"]').addEventListener('click', () => { pasteForm.hidden = true; pasteBtn.setAttribute('aria-expanded', 'false'); pasteBtn.focus(); });
  pasteForm.addEventListener('submit', (e) => {
    e.preventDefault();
    if (pasteText.value.trim()) api.recipes.importText(pasteText.value);
  });

  let openMenu = null;            // {menu, more}
  function closeMenu({ focus = false } = {}) {
    if (!openMenu) return;
    const { menu, more } = openMenu;
    openMenu = null;
    if (menu.matches && menu.hasAttribute('popover')) { try { menu.hidePopover(); } catch (_) { /* already closed */ } }
    menu.hidden = true;
    more.setAttribute('aria-expanded', 'false');
    if (focus) more.focus();
  }
  document.addEventListener('click', (e) => {
    if (openMenu && !openMenu.menu.contains(e.target) && !openMenu.more.contains(e.target)) closeMenu();
  });

  /** Place the menu under More, right-aligned, inside the viewport (anchor positioning may be missing). */
  function placeMenu(menu, more) {
    const r = more.getBoundingClientRect();
    const w = Math.max(200, menu.offsetWidth || 200), hgt = menu.offsetHeight || 200;
    const left = Math.max(8, Math.min(innerWidth - w - 8, r.right - w));
    const below = r.bottom + 4 + hgt <= innerHeight - 8;
    menu.style.left = `${left}px`;
    menu.style.top = `${below ? r.bottom + 4 : Math.max(8, r.top - 4 - hgt)}px`;
  }

  function item(rec) {
    const nameEl = h('span', { class: 'recipe-row__name', text: rec.name });
    const sc = rec.scene || { layers: [] };
    const fx = ['split', 'trails', 'overlays'].filter((k) => sc[k] && sc[k].on).length + (sc.grain && sc.grain.living ? 1 : 0);
    const meta = h('span', { class: 'recipe-row__meta',
      text: `${labelsOf((sc.layers || []).map((l) => l.style)).join(' + ')}${fx ? ` · ${fx} effect${fx === 1 ? '' : 's'}` : ''}` });
    const use = h('button', { type: 'button', class: 'btn recipe-row__use', 'aria-label': C.recipes.useName(rec.name), text: C.recipes.use });
    const moreId = `recipe-menu-${rec.id}`;
    const more = h('button', { type: 'button', class: 'btn btn--plain recipe-row__more', 'aria-label': C.recipes.moreName(rec.name),
      'aria-haspopup': 'menu', 'aria-expanded': 'false', 'aria-controls': moreId }, h('span', { class: 'icon-more', 'aria-hidden': 'true' }));
    const menu = h('div', { class: 'menu', id: moreId, role: 'menu', 'aria-label': C.recipes.moreName(rec.name), hidden: true },
      ...C.recipes.menu.map((label, i) => h('button', { type: 'button', role: 'menuitem', class: `menu__item${i === 3 ? ' menu__item--destructive' : ''}`, 'data-i': String(i) },
        i === 3 ? h('span', { class: 'icon-trash', 'aria-hidden': 'true' }) : null, document.createTextNode(label))));
    const canPopover = typeof menu.showPopover === 'function';
    if (canPopover) menu.setAttribute('popover', 'manual');
    const li = h('li', { class: 'recipe-row', 'data-id': rec.id }, nameEl, meta, use, more, menu);
    use.addEventListener('click', () => api.recipes.use(rec));
    more.addEventListener('click', (e) => {
      e.stopPropagation();
      const wasOpen = openMenu && openMenu.menu === menu;
      closeMenu();
      if (wasOpen) return;
      menu.hidden = false;
      if (canPopover) menu.showPopover();
      placeMenu(menu, more);
      openMenu = { menu, more };
      more.setAttribute('aria-expanded', 'true');
      menu.querySelector('button').focus();
    });
    menu.addEventListener('keydown', (e) => {
      const items = [...menu.querySelectorAll('button')];
      const i = items.indexOf(document.activeElement);
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeMenu({ focus: true }); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); items[(i + 1) % items.length].focus(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); items[(i - 1 + items.length) % items.length].focus(); }
      else if (e.key === 'Home') { e.preventDefault(); items[0].focus(); }
      else if (e.key === 'End') { e.preventDefault(); items[items.length - 1].focus(); }
      else if (e.key === 'Tab') closeMenu();
    });
    menu.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-i]');
      if (!b) return;
      const i = Number(b.dataset.i);
      closeMenu({ focus: i < 2 });
      if (i === 0) api.recipes.download(rec);
      else if (i === 1) api.recipes.copyLink(rec);
      else if (i === 2) startRename(li, rec);
      else api.recipes.remove(rec);
    });
    return li;
  }

  function startRename(li, rec) {
    const input = h('input', { type: 'text', class: 'text-input', maxlength: '120', autocomplete: 'off', 'aria-label': C.recipes.nameLabel, value: rec.name });
    const form = h('form', { class: 'recipe-save recipe-save--rename' }, input,
      h('button', { type: 'submit', class: 'btn btn--primary', text: C.recipes.saveName }),
      h('button', { type: 'button', class: 'btn btn--plain', text: C.recipes.cancel }));
    li.replaceChildren(form);
    input.focus();
    input.select();
    const back = () => { refreshRecipes().then(() => { const b = list.querySelector(`[data-id="${CSS.escape(rec.id)}"] .recipe-row__more`); if (b) b.focus(); }); };
    form.querySelector('button[type="button"]').addEventListener('click', back);
    input.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); back(); } });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = input.value.trim();
      if (!name) { input.focus(); return; }
      await api.recipes.rename(rec, name);
      back();
    });
  }

  async function refreshRecipes() {
    if (!recipesOpen) return;
    closeMenu();
    let rs = [];
    try { rs = await api.recipes.list(); } catch (_) { rs = []; }
    list.replaceChildren(...rs.map(item));
    empty.hidden = rs.length > 0;
  }

  /** Paste form: clear after a successful import. */
  function clearPaste() { pasteText.value = ''; pasteForm.hidden = true; pasteBtn.setAttribute('aria-expanded', 'false'); }

  const groups = [
    h('section', { class: 'lab__group', 'aria-labelledby': 'lab-colour-heading' },
      h('h3', { class: 'lab__heading', id: 'lab-colour-heading', text: C.colour }),
      h('ul', { class: 'lab__rows' }, palRow)),
    h('section', { class: 'lab__group', 'aria-labelledby': 'lab-share-heading' },
      h('h3', { class: 'lab__heading', id: 'lab-share-heading', text: C.share }),
      h('ul', { class: 'lab__rows' }, recRow)),
  ];

  function render() { renderPalette(false); }

  return {
    groups, render, setColors, refreshRecipes, clearPaste,
    get palette() { return { on: pal.on, from: pal.from, colors: pal.colors.slice() }; },
  };
}
