// src/hand-track.js — hand tracking for the Powers effects (owner: web-platform-engineer, Wave N)
//
// MediaPipe Hands (npm @mediapipe/hands 0.4.1675469240, Apache-2.0, self-hosted under /vendor/,
// loaded only when a Power is turned on): 21 points per hand, up to 2 hands, on this device.
// Points are smoothed per hand with the One Euro filter (FaceTracks) and read as simple gestures:
// how open the hand is, pointing, pinching, fist. Nothing is saved or sent.
//
// Normalized coordinates: x, y in 0..1 of the frame.

import { MpTracker, FaceTracks } from './face-track.js';

export const HANDS_VERSION = '0.4.1675469240';
export const HANDS_BASE = `/vendor/mediapipe-hands-${HANDS_VERSION}/`;

// MediaPipe hand landmark ids
export const H = Object.freeze({ wrist: 0, thumbTip: 4, indexMcp: 5, indexPip: 6, indexTip: 8, middleMcp: 9, middlePip: 10, middleTip: 12,
  ringMcp: 13, ringPip: 14, ringTip: 16, pinkyMcp: 17, pinkyPip: 18, pinkyTip: 20 });
export const TIPS = Object.freeze([4, 8, 12, 16, 20]);

export class HandTracker extends MpTracker {
  constructor() {
    super({ base: HANDS_BASE, script: 'hands.js', global: 'Hands', field: 'multiHandLandmarks',
      options: { maxNumHands: 2, modelComplexity: 0, minDetectionConfidence: 0.6, minTrackingConfidence: 0.5 } });
  }
}

const P = (pts, i) => ({ x: pts[2 * i], y: pts[2 * i + 1] });
const d = (a, b, aspect) => Math.hypot(a.x - b.x, (a.y - b.y) / aspect);

/**
 * Gestures from 21 points (Float32Array x,y pairs; aspect = width / height of the frame).
 * open: tips' mean distance from the palm centre / palm size (wrist → middle knuckle): ≈ 0.4 fist … ≈ 1.2 wide open.
 */
export function gestures(pts, aspect = 1) {
  const wrist = P(pts, H.wrist);
  const palm = [0, 5, 9, 13, 17].map((i) => P(pts, i)).reduce((a, b) => ({ x: a.x + b.x / 5, y: a.y + b.y / 5 }), { x: 0, y: 0 });
  const size = Math.max(1e-4, d(wrist, P(pts, H.middleMcp), aspect));
  const open = TIPS.map((i) => d(P(pts, i), palm, aspect)).reduce((a, b) => a + b, 0) / 5 / size;
  const ext = (tip, pip) => d(P(pts, tip), wrist, aspect) > d(P(pts, pip), wrist, aspect) * 1.12;
  const index = ext(H.indexTip, H.indexPip);
  const middle = ext(H.middleTip, H.middlePip), ring = ext(H.ringTip, H.ringPip), pinky = ext(H.pinkyTip, H.pinkyPip);
  const pinch = d(P(pts, H.thumbTip), P(pts, H.indexTip), aspect) / size;
  return {
    palm, size, open,
    pointing: index && !middle && !ring && !pinky,
    pinching: pinch < 0.35,
    fist: !index && !middle && !ring && !pinky && open < 0.75,
    openPalm: index && middle && ring && pinky && open > 0.95,
  };
}

/** Raw MediaPipe hand (21 {x,y,z}) → a FaceTracks detection: palm centre, size and points. */
export function handDetection(landmarks, aspect = 1) {
  const pts = new Float32Array(42);
  for (let i = 0; i < 21; i++) { pts[2 * i] = landmarks[i].x; pts[2 * i + 1] = landmarks[i].y; }
  const g = gestures(pts, aspect);
  return { cx: g.palm.x, cy: g.palm.y, eye: g.size, angle: 0, points: pts };
}

/** Smoothed hands → hands with gestures (computed on the smoothed points). */
export function withGestures(tracked, aspect = 1) {
  return tracked.map((h) => ({ ...h, g: gestures(h.points, aspect) }));
}

export const newHandTracks = () => new FaceTracks({ maxFaces: 2, forgetMs: 350, minCutoff: 1.6, beta: 0.6 });
