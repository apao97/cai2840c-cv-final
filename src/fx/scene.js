/* src/fx/scene.js — the Scene pipeline (owner: opencv-js-expert)
 *
 * Classic script, loaded ONLY inside the worker, LAST of the fx scripts (it looks the
 * others up at call time). Registers:
 *   self.renderScene(cv, imageData, scene, ctx) -> { imageData, extras? }
 *   self.FX.scene = { render, STAGES }
 *
 * scene (docs/architecture.md §3): { layers, split?, trails?, overlays?, grain?, view? }
 *   Missing blocks = off. The worker has already validated `layers` (and split.subject).
 * ctx: { sessionId, frameIndex, live, state }
 *   state = per-session object owned by the worker (reset on new photo, camera flip,
 *   Live exit, worker restart). Each stage keeps its own data under state.<stage>.
 *   Anything stored there with a .delete() method is deleted by the worker's disposeState.
 *
 * Pipeline order (architecture §3):
 *   segment -> per-region layer stacks -> composite -> trails -> overlays -> view
 * H1 implements: layer stack (with living-grain phase) -> view.
 * When a view ('edges' | 'luma') is applied, extras.final carries the final (pre-view)
 * ImageData: a separate buffer, safe to transfer alongside imageData.
 * H2 fills the marked hooks (split, trails, overlays); until then they are no-ops.
 */
(function (root) {
  'use strict';

  function copyOf(imageData) {
    return new ImageData(new Uint8ClampedArray(imageData.data), imageData.width, imageData.height);
  }

  /** Living grain (H-contract §1b): phase = frameIndex when scene.grain.living, else 0. */
  function phaseFor(scene, ctx) {
    if (!(scene.grain && scene.grain.living)) return 0;
    const n = Number(ctx && ctx.frameIndex);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  }

  /** Copy layers with params.phase set; never mutates the caller's scene. */
  function withPhase(layers, phase) {
    return (layers || []).map((l) => ({
      style: l.style,
      strength: l.strength,
      params: Object.assign({}, l && l.params, { phase }),
    }));
  }

  /** Run a 0..3 layer stack through styles.js (Polaroid rules live in applyStack). */
  function runStack(cv, imageData, layers) {
    if (typeof root.applyStack !== 'function') throw new Error('Styles are not loaded');
    return root.applyStack(cv, imageData, layers);
  }

  // ---------------------------------------------------------------------------------
  // H2 HOOKS — no-ops in H1.
  // Each H2 module registers `sceneStage` on its own namespace; scene.js finds it at
  // call time. Signatures (fixed now so H2 can build against them):
  //   FX.segment.sceneStage(cv, imageData, scene, ctx, runLayers, extras) -> ImageData | null
  //       Person & background: returns the composite of subject/background stacks, or
  //       null when it did not handle the frame (then the plain stack runs). runLayers
  //       (layers) -> ImageData applies a stack with the frame's grain phase.
  //       Sets extras.maskCoverage.
  //   FX.temporal.sceneStage(cv, imageData, scene, ctx, extras) -> ImageData
  //       Ghost trails over the stack result; may set extras.trail (H-D11).
  //   FX.face.sceneStage(cv, imageData, scene, ctx, extras) -> ImageData
  //       Face sparkle overlays; sets extras.faces.
  // ---------------------------------------------------------------------------------
  function hook(ns) {
    const mod = root.FX && root.FX[ns];
    return mod && typeof mod.sceneStage === 'function' ? mod.sceneStage : null;
  }

  /** Stage 1–3: segment -> per-region stacks -> composite. */
  function stageLayers(cv, imageData, scene, ctx, extras, phase) {
    const runLayers = (layers) => runStack(cv, imageData, withPhase(layers, phase));
    if (scene.split && scene.split.on) {
      const split = hook('segment');                  // H2 HOOK: Person & background
      if (split) {
        const out = split(cv, imageData, scene, ctx, runLayers, extras);
        if (out) return out;
      }
      // H1: split not available yet -> the whole frame gets the background stack.
    }
    return runLayers(scene.layers);
  }

  /** Stage 4: trails (Live / recording / shutter). */
  function stageTrails(cv, img, scene, ctx, extras) {
    if (!(scene.trails && scene.trails.on)) return img;
    const trails = hook('temporal');                  // H2 HOOK: Ghost trails
    return trails ? trails(cv, img, scene, ctx, extras) : img;
  }

  /** Stage 5: face-anchored overlays. */
  function stageOverlays(cv, img, scene, ctx, extras) {
    if (!(scene.overlays && scene.overlays.on)) return img;
    const overlays = hook('face');                    // H2 HOOK: Face sparkle
    return overlays ? overlays(cv, img, scene, ctx, extras) : img;
  }

  /** Stage 6: X-ray view (viewing aid only; the shutter/save path sends view 'final'). */
  function stageView(cv, img, scene) {
    const view = scene.view;
    if (view !== 'edges' && view !== 'luma') return img;
    const views = root.FX && root.FX.views;
    return views && typeof views.apply === 'function' ? views.apply(cv, img, view) : img;
  }

  const STAGES = ['segment', 'layers', 'composite', 'trails', 'overlays', 'view'];

  function render(cv, imageData, scene, ctx) {
    scene = scene || {};
    ctx = ctx || {};
    if (!ctx.state) ctx = Object.assign({}, ctx, { state: {} });
    const extras = {};
    const phase = phaseFor(scene, ctx);
    // Wave K: green screen. Keyed on the camera picture before anything else; the new background is
    // composited before the filters ("Filters on the background too") or right after them.
    const gsOn = scene.greenscreen && scene.greenscreen.on;
    const gsMod = gsOn && root.FX && root.FX.greenscreen;
    const gs = gsMod ? gsMod.prepare(cv, imageData, scene.greenscreen, ctx) : null;
    if (gsOn) extras.greenscreen = gs ? 'on' : 'waiting';
    const before = gs && scene.greenscreen.filterBg !== false;
    const source = before ? gsMod.composite(gs.fg, gs.alpha, gs.bg, gs) : gs ? gs.fg : imageData;
    let img = stageLayers(cv, source, scene, ctx, extras, phase);
    if (gs && !before) img = gsMod.composite(img, gs.alpha, gs.bg, gs);
    img = stageTrails(cv, img, scene, Object.assign({}, ctx, { input: imageData }), extras);
    img = stageOverlays(cv, img, scene, ctx, extras);
    if (img === imageData) img = copyOf(imageData);   // never hand back the input object
    const viewed = stageView(cv, img, scene);
    if (viewed !== img) {
      // An X-ray view was applied: also hand back the final (pre-view) image so Live
      // recordings and the shutter never contain the view (CP3 follow-up).
      extras.final = img;
      img = viewed;
    }
    // H3 palette (contract §3a): only when asked (scene.analyze.palette = 'photo' | 'result');
    // 'result' reads the final picture, never the X-ray view. Not part of saved scenes or recipes.
    const want = scene.analyze && scene.analyze.palette;
    const pal = root.FX && root.FX.palette;
    if ((want === 'photo' || want === 'result') && pal && typeof pal.extract === 'function') {
      try { extras.palette = pal.extract(cv, want === 'photo' ? imageData : (extras.final || img), 5); } catch (_) { /* no palette this time */ }
    }
    return Object.keys(extras).length ? { imageData: img, extras } : { imageData: img };
  }

  root.FX = root.FX || {};
  root.FX.scene = { render, STAGES, phaseFor };
  root.renderScene = render;
})(typeof self !== 'undefined' ? self : globalThis);
