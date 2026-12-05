// src/image-input.js — decode, downscale and encode images on the page (owner: web-platform-engineer)
//
// No OpenCV here: only canvas work. Sizes follow the contract:
//   working/saved image ≤ 2048 px long edge, live preview ≤ 800 px, thumb ≈ 320 px.

export const MAX_SAVE_EDGE = 2048;
export const MAX_PREVIEW_EDGE = 800;
export const THUMB_EDGE = 320;

export const MESSAGES = {
  notImage: "That file isn't a photo we can open. Try a JPEG or PNG.",
};

function decodeError(cause) {
  const err = new Error(MESSAGES.notImage);
  err.name = 'DecodeError';
  err.cause = cause;
  return err;
}

/** Scale factor so the long edge is at most maxEdge (never upscales). */
export function fitScale(width, height, maxEdge) {
  const long = Math.max(width, height);
  return long > maxEdge ? maxEdge / long : 1;
}

export function makeCanvas(width, height) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(width));
  c.height = Math.max(1, Math.round(height));
  return c;
}

/** Draw any drawable (ImageBitmap, <img>, <video>, <canvas>) scaled to fit maxEdge. */
export function drawScaled(source, srcWidth, srcHeight, maxEdge) {
  const s = fitScale(srcWidth, srcHeight, maxEdge);
  const c = makeCanvas(srcWidth * s, srcHeight * s);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, c.width, c.height);
  return c;
}

export function canvasImageData(canvas) {
  return canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, canvas.width, canvas.height);
}

export function imageDataToCanvas(imageData) {
  const c = makeCanvas(imageData.width, imageData.height);
  c.getContext('2d').putImageData(imageData, 0, 0);
  return c;
}

/** Decode a File/Blob to something drawable. Uses createImageBitmap, falls back to <img>. */
export async function decodeImage(blob) {
  if (!blob || (blob.type && !blob.type.startsWith('image/'))) throw decodeError();
  if (typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(blob, { imageOrientation: 'from-image' });
      return { source: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close() };
    } catch (_) { /* fall back to <img> (older Safari, unusual formats) */ }
  }
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    if (!img.naturalWidth) throw new Error('empty image');
    return { source: img, width: img.naturalWidth, height: img.naturalHeight, close: () => {} };
  } catch (e) {
    throw decodeError(e);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Prepare a photo for the studio from a File/Blob or a canvas (camera capture).
 * @returns {{fullCanvas: HTMLCanvasElement, preview: ImageData, width:number, height:number,
 *            originalWidth:number, originalHeight:number, resized:boolean}}
 */
export async function loadPhoto(input) {
  let decoded;
  if (input instanceof HTMLCanvasElement) {
    decoded = { source: input, width: input.width, height: input.height, close: () => {} };
  } else {
    decoded = await decodeImage(input);
  }
  try {
    const { source, width, height } = decoded;
    if (!width || !height) throw decodeError();
    const fullCanvas = drawScaled(source, width, height, MAX_SAVE_EDGE);
    const previewCanvas = drawScaled(fullCanvas, fullCanvas.width, fullCanvas.height, MAX_PREVIEW_EDGE);
    return {
      fullCanvas,
      preview: canvasImageData(previewCanvas),
      width: fullCanvas.width,
      height: fullCanvas.height,
      originalWidth: width,
      originalHeight: height,
      resized: fullCanvas.width !== width || fullCanvas.height !== height,
    };
  } finally {
    decoded.close();
  }
}

/** canvas.toBlob as a promise (async encoding; never toDataURL). */
export function toBlob(canvas, type, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not encode the image.'))), type, quality);
  });
}

export function thumbCanvas(canvas, edge = THUMB_EDGE) {
  return drawScaled(canvas, canvas.width, canvas.height, edge);
}
