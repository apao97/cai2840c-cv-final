import { existsSync, statSync } from 'node:fs';
export default function globalSetup() {
  const f = new URL('../../vendor/opencv-4.13.0/opencv.js', import.meta.url);
  if (!existsSync(f) || statSync(f).size < 1_048_576) {
    throw new Error('vendor/opencv-4.13.0/opencv.js is missing. From the repo root run: sh scripts/fetch-opencv.sh');
  }
}
