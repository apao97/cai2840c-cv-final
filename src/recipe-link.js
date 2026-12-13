// src/recipe-link.js — recipe share links and files (H-contract §3b, flows §7.11)
// Pure module (browser + node ≥ 18): no DOM, no IndexedDB.
//
// Link:  https://<site>/#r=<payload>
//   payload = 'z' + base64url(deflate-raw(json))   when CompressionStream is available
//           = 'j' + base64url(utf-8 json)          otherwise
// Links longer than MAX_LINK characters are refused (the UI offers the file instead).

import { validateRecipe, serializeRecipe } from './scene.js';

export const MAX_LINK = 2000;
export const MAX_FILE_BYTES = 100 * 1024;
export const FILE_SUFFIX = '.lenslab.json';

function toB64url(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function fromB64url(text) {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) throw new Error('bad base64url');
  const b64 = text.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((text.length + 3) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
async function pipe(bytes, stream) {
  const res = new Response(new Blob([bytes]).stream().pipeThrough(stream));
  return new Uint8Array(await res.arrayBuffer());
}
const canDeflate = () => typeof CompressionStream === 'function' && typeof DecompressionStream === 'function';

/** Payload for a recipe JSON string (without the '#r='). */
export async function encodePayload(json) {
  const bytes = new TextEncoder().encode(json);
  if (canDeflate()) {
    try { return 'z' + toB64url(await pipe(bytes, new CompressionStream('deflate-raw'))); } catch (_) { /* fall through */ }
  }
  return 'j' + toB64url(bytes);
}

/** JSON string from a payload. Throws Error('incomplete') when it can't be read. */
export async function decodePayload(payload) {
  try {
    const kind = payload[0];
    const bytes = fromB64url(payload.slice(1));
    if (kind === 'j') return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    if (kind === 'z' && canDeflate()) return new TextDecoder('utf-8', { fatal: true }).decode(await pipe(bytes, new DecompressionStream('deflate-raw')));
  } catch (_) { /* fall through */ }
  throw new Error('incomplete');
}

/**
 * Share link for a scene. Resolves {ok:true, url} or {ok:false, code:'tooLong', length}.
 * base = location.origin + location.pathname (no hash).
 */
export async function makeLink(scene, { name = '', base }) {
  const json = JSON.stringify(JSON.parse(serializeRecipe(scene, { name })));   // compact
  const url = `${base}#r=${await encodePayload(json)}`;
  return url.length > MAX_LINK ? { ok: false, code: 'tooLong', length: url.length } : { ok: true, url };
}

/** The payload in a location hash ('#r=…'), or null. */
export function payloadFromHash(hash) {
  const m = /^#r=(.+)$/.exec(hash || '');
  return m ? m[1] : null;
}

/**
 * Read a recipe from a link payload, file text or pasted text.
 * Resolves validateRecipe()'s result, with code 'incomplete' for an unreadable link and 'tooBig'
 * for text over 100 KB.
 */
export async function readRecipe({ payload, text }) {
  if (payload != null) {
    let json;
    try { json = await decodePayload(payload); } catch (_) { return { ok: false, code: 'incomplete' }; }
    const r = validateRecipe(json);
    return r.ok || r.code !== 'badJson' ? r : { ok: false, code: 'incomplete' };
  }
  if (typeof text !== 'string') return { ok: false, code: 'badJson' };
  if (new TextEncoder().encode(text).length > MAX_FILE_BYTES) return { ok: false, code: 'tooBig' };
  return validateRecipe(text);
}

/** File name for a recipe: "<name>.lenslab.json" with only safe characters. */
export function recipeFileName(name) {
  const base = String(name || 'LensLab recipe').replace(/[^\p{L}\p{N} ._-]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'LensLab recipe';
  return base + FILE_SUFFIX;
}

/** Error copy for a failed read (flows §7.11 table). */
export function recipeError(r) {
  switch (r && r.code) {
    case 'incomplete': return 'This recipe link is incomplete. Ask for the link again, or use the recipe file.';
    case 'unknownStyle': return `This recipe uses styles this version doesn't have: ${(r.styles || []).join(', ')}.`;
    case 'badValues': return "This recipe has settings this app can't use.";
    case 'newer': return 'This recipe was made with a newer version of LensLab Studio. Reload the page to update, then try again.';
    case 'tooBig': return 'That file is too big to be a recipe.';
    default: return "That isn't a LensLab recipe.";
  }
}
