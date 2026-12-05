// Minimal browser globals for running page modules under node:test (qa-test-engineer).
export class ImageDataShim {
  constructor(data, width, height) {
    if (typeof data === 'number') { height = width; width = data; data = new Uint8ClampedArray(width * height * 4); }
    if (data.length !== width * height * 4) throw new Error(`ImageData size mismatch ${data.length} vs ${width}x${height}`);
    this.data = data; this.width = width; this.height = height;
  }
}
export function installShims() {
  if (!globalThis.ImageData) globalThis.ImageData = ImageDataShim;
}
