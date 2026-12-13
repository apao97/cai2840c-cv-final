## HANDOFF — web-platform-engineer — CP3: G-01, G-03, H1 Looks (Scene, Draft, Lab, Compare, X-ray, renderScene)
Status: done, with one caveat. The app has no known failures, but 7 unit tests and 5 e2e tests assert behaviour that Wave H deliberately changed (H-D2, H-D4, the Draft group, `fetch-models.sh`), so QA needs to update them. Details under "How I checked it".

Files changed:
- `src/app.js`
- `index.html`
- `src/style-catalog.js` (Draft group)
- **new** `src/scene.js`, `src/ui/wipe.js`, `src/ui/lab-panel.js`
- `tests/e2e/live-video.spec.mjs`: removed only the G-01 `test.fail`, which QA allowed
- No other owner's files.

### Bugs
- **G-01 fixed.** "Undo" after "Video discarded" now reopens the review sheet even after Live has closed. The review sheet works outside Live; on close, focus goes to Go Live. The `test.fail` is removed and the test passes.
- **G-03 fixed in markup, differently from Sable's proposal.**
  - The pill's accessible name now comes from **one** visually hidden span, `span.visually-hidden.layer-pill__said` ("Glow, filter 2 of 2, strength 70 %"). The visible `.layer-pill__name` and `.layer-pill__strength` are `aria-hidden="true"`.
  - Why not Sable's fix (moving the text into `.layer-pill__name`): that changes the name span's text, and four QA assertions read it (`live-helpers.mjs:31`, `live-filters:179`, `wave-f:131/242`).
  - The name still comes from the content, with no `aria-label`, so it contains the visible words. axe has 0 violations.

### What I built (H1)
- **`src/scene.js` (new, pure module).** Exports:
  - Constants: `APP`, `SCENE_VERSION=1`, `VIEWS`, `TRAIL_KINDS`, `OVERLAY_KINDS`, `SIDES`, `GRAIN_STYLES`, `FEATURE_DEFAULTS`.
  - Defaults: `defaultLab()`, `defaultScene()`.
  - Params: `cleanParams(style, params)`, `emptyStyleParams()`, `migrateStyleParams(x)`. The last turns the flat Wave F/G shape into the per-side `{background, person}` shape (H-D4).
  - `normalizeLayers(layers, {side})`: unique styles, at most 3, Polaroid on top; Polaroid is dropped on the person side (H-D10).
  - `migrateScene(any, {styleParams})`: lenient. It accepts a Scene, `{layers}`, a gallery record, or the Wave G `{stack}`.
  - `buildScene(look, {stamp})` and `readScene(scene, styleParams)` convert between the UI look and a Scene.
  - Helpers: `withoutView`, `isPlainScene`, `countEffects`.
  - H3 recipes: `validateRecipe(input)` (strict; codes `badJson | newer | unknownStyle (+styles) | badValues`; drops unknown fields and `view`) and `serializeRecipe(scene, {name, created})`.
- **Settings:**
  - `scene` (minus view) and `styleParams` (per side) are new.
  - `stack` and `style` are still written for older code and tests.
  - `labOpen` holds the open state of the Lab section.
  - Restore prefers `scene`, then falls back to the old keys. X-ray always starts off.
- **Draft group:** `draft` after `retro` (Blueprint, Linework, Crosshatch, Stipple), noun "drawing", with Wren's hints and helper lines. `#style-group` and `#add-group` get `.segmented--4` and a Draft option.
  - Noun rule: all Sketch → sketch; Sketch/Draft with at least one Draft → drawing; anything else → photo; videos → video.
  - Drawings keep the paper stage (`.stage--photo` only for "photo").
- **Rendering:**
  - Every render builds a Scene (`currentScene()`).
  - If every Lab feature is off and the view is `final`, it uses `render`/`renderStack`. This is the identical output contract §0 promises, and QA's `trackRenders`/`settle()` still see it. Otherwise it uses `engine.renderScene(scene, img, {live, sessionId, frameIndex, …})` and reads `{imageData, extras}`.
- **Live sessions and frames:**
  - Each Live session, and each camera flip, gets a new `sessionId`. The old one is reset with `engine.resetSession`; Live exit resets it too.
  - `frameIndex` increments per Live frame. The shutter photo keeps its frame's `frameIndex`, and the Studio preview and save use it (H-contract §1b).
- **Living grain:** a Lab switch. Notes: "No change on a still photo.", "None of your filters use grain right now.", and the reduced-motion line.
- **X-ray:**
  - A Lab switch with View Edges · Brightness. It sets `scene.view`.
  - Stage badge "X-ray: Edges" with a ✕ ("Turn off X-ray"); `.is-xray` on `#stage`/`#live-stage`.
  - Shutter with X-ray on announces "Photo taken without X-ray.". During recording the badge adds "(not recorded)".
  - **Never saved, recorded or shared:** saves use `view:'final'` and `db.saveSketch({scene: withoutView(scene)})`; Edit Again and settings restore with X-ray off.
- **Compare (`src/ui/wipe.js`, H-D2):**
  - Replaces Hold to Compare in the Studio (`#compare`), in Live (`#live-compare`, a direct child of `#live`) and in the detail sheet (`#detail-compare`, with a wipe over `#detail-canvas` using the original and sketch `ImageBitmap`s).
  - The handle is a native range input: value = % of the width showing the original. Name "Compare: original on the left"; valuetext "{v} percent original" / "All result" / "All original". Arrows ±2, Page ±10, Home/End, Esc closes and returns focus to the button.
  - `--wipe` and `--wipe-x` (px = (w − 44)·v + 22) are set through CSSOM.
  - The composite is drawn on the display canvas from the last input and last result, with no extra render. It handles `object-fit: contain`, letterboxing, the mirrored front camera, and the larger Polaroid result (original centred).
- **Live result canvas:** Live now draws into an **off-screen result canvas** (`state.live.resultCanvas`), and the recorder and video thumbs use it. Compare and X-ray only touch the visible `#live-canvas`.
  - Limitation: the worker returns only the X-ray image when a view is on. So while recording with X-ray on, Live sends `view:'final'` and the display shows the final picture, unless the worker returns `extras.final`; the app already uses that when present. See Needs from.
- **Lab (`src/ui/lab-panel.js`):**
  - One content block. It goes in `.lab-section` on wide screens: Studio side panel below the filter controls, or in wide Live the right-hand column after the Adjust panel (H-D8). On phones it goes in `dialog.lab-sheet`, opened by the "Lab · n" buttons (`#studio-lab`; `#live-lab`, a direct child of `#live`).
  - The button's name is "Lab, n effects on" / "Lab, no effects on".
  - Adjust and the Lab sheet never stay open together. The sheet focuses its title; Esc or Done returns focus to the button.
  - H1 rows only (Looks › Living grain, X-ray). The H2/H3 rows are **omitted**, so there are no dead switches.
- **Stage badges:** `.stage-badges` in `#stage` and `#live-stage` (the container is **not** `aria-hidden`; plain badges are), at most 2, priority X-ray > recording note. "Videos record the result only." shows (and is announced) when Compare is on during recording.
- **Saves:** photo and video saves pass `scene` (minus view) to `db.saveSketch`; `layers` is still passed. The palette is not passed yet (that's H3). Edit Again uses `db.sceneOf(meta)`.
- **Detail subtitle** lists the Lab effects that were on (flows §7.15), e.g. "Blueprint drawing · Detail 50 · Grid 50 · Living grain · 12 Dec 2026".

### Exact DOM added or changed (for QA and Sable)
```html
<!-- Studio stage -->
<div class="stage [stage--photo] [is-xray] [is-comparing]" id="stage">
  <canvas id="preview-canvas" role="img" aria-label="Blueprint drawing preview[, X-ray Edges]"></canvas>
  <div class="stage-badges" id="stage-badges">                       <!-- ≤ 2; not aria-hidden -->
    <div class="stage-badge stage-badge--xray"><span>X-ray: <span class="stage-badge__view">Edges</span>[<span class="stage-badge__muted"> (not recorded)</span>]</span>
      <button type="button" class="stage-badge__close" aria-label="Turn off X-ray"><span class="icon-close" aria-hidden="true"></span></button></div>
    <div class="stage-badge" aria-hidden="true">Videos record the result only.</div>      <!-- Live, recording + Compare -->
  </div>
  <div class="wipe [is-edge-left|is-edge-right]" hidden style="--wipe: 50%; --wipe-x: 358px">   <!-- appended by wipe.js -->
    <span class="wipe__line"></span>
    <span class="wipe__tag wipe__tag--original" aria-hidden="true">Original</span>
    <span class="wipe__tag wipe__tag--result" aria-hidden="true">Result</span>
    <input type="range" class="wipe__handle" min="0" max="100" step="1" value="50" aria-label="Compare: original on the left" aria-valuetext="50 percent original">
  </div>
</div>
<!-- form#controls, after fieldset#layer-controls -->
<section class="lab-section controls__group" id="lab-section" aria-label="Lab" [hidden on phones]>
  <button type="button" class="lab-section__toggle" id="lab-section-toggle" aria-expanded="false" aria-controls="lab-section-body"><span>Lab</span><span class="lab-button__count" [hidden]>· 1</span></button>
  <div class="lab-section__body" id="lab-section-body" [hidden]><!-- div.lab-content (wide) --></div>
</section>
<button type="button" class="btn lab-button [lab-button--active]" id="studio-lab" aria-haspopup="dialog" aria-expanded="false" aria-label="Lab, 1 effect on" [hidden on wide]>
  <span class="icon-flask" aria-hidden="true"></span><span class="lab-button__text">Lab</span><span class="lab-button__count" [hidden]>· 1</span></button>
… <button type="button" class="btn compare-toggle" id="compare" aria-pressed="false"><span class="icon-compare" aria-hidden="true"></span><span class="compare-toggle__text">Compare</span></button>

<!-- Lab content (moves between #lab-section-body and the sheet body) -->
<div class="lab-content">
  <section class="lab__group" aria-labelledby="lab-looks-heading"><h3 class="lab__heading" id="lab-looks-heading">Looks</h3>
    <ul class="lab__rows">
      <li class="lab-row [is-on]" data-feature="grain">
        <div class="lab-row__head"><label class="lab-row__name" for="lab-grain">Living grain</label><span class="lab-tag lab-tag--simplified" hidden>Simplified</span>
          <input type="checkbox" class="switch" id="lab-grain" role="switch" aria-describedby="lab-grain-desc lab-grain-note"></div>
        <p class="lab-row__desc" id="lab-grain-desc">Grain, dots and scan lines move like real film. Shows in Live and videos.</p>
        <p class="lab-row__note" id="lab-grain-note" [hidden]>No change on a still photo. | None of your filters use grain right now. [+ reduced-motion line]</p></li>
      <li class="lab-row [is-on]" data-feature="xray">
        <div class="lab-row__head"><label class="lab-row__name" for="lab-xray">X-ray</label><span class="lab-tag lab-tag--simplified" hidden>Simplified</span>
          <input type="checkbox" class="switch" id="lab-xray" role="switch" aria-describedby="lab-xray-desc"></div>
        <p class="lab-row__desc" id="lab-xray-desc">See the lines and light in your picture. For looking only, never saved.</p>
        <div class="lab-row__controls" id="lab-xray-controls" [hidden]>
          <fieldset class="segmented xray-view" id="xray-view"><legend>View</legend>
            radios name="xray-view": #xray-edges "Edges" · #xray-luma "Brightness"</fieldset></div></li>
    </ul></section>
</div>
<dialog id="lab-sheet" class="sheet glass lab-sheet" aria-labelledby="lab-sheet-title">
  <div class="lab-sheet__header"><h2 class="sheet__title" id="lab-sheet-title" tabindex="-1">Lab</h2><button type="button" class="btn btn--plain" data-act="lab-done">Done</button></div>
  <div class="lab-sheet__body"><!-- div.lab-content (phones) --></div>
</dialog>

<!-- Live: direct children of #live in DOM (= tab) order -->
#live-stage (h2 heading, #locked-desc, video, canvas#live-canvas, div.stage-badges#live-badges, .live__message, .wipe)
→ button.live__exit#live-exit → button.compare-toggle#live-compare → button.shutter#shutter → fieldset.capture-mode
→ p#capture-unsupported → button.live__flip#live-flip → button.live__sound#live-sound → p.live__status → p.rec-timer
→ [div.layer-bar#layer-bar] → div.live__sheet#live-sheet ( [#picker-block] · div.live__adjust-panel#live-adjust-panel ([#layer-controls]) · [section#lab-section] )
→ button.live__adjust#live-adjust → button.lab-button#live-lab

<!-- Detail sheet -->
<div class="sheet__media" id="detail-media" style="position: relative"><img id="detail-img"><canvas id="detail-canvas" role="img" aria-label="Compare view" hidden></canvas><video id="detail-video" hidden></video><div class="wipe" hidden>…</div></div>
<button type="button" class="btn compare-toggle" id="detail-compare" aria-pressed="false"><span class="icon-compare"></span><span class="compare-toggle__text">Compare</span></button>

<!-- Pill (G-03) -->
<button class="layer-pill__select" data-act="select" aria-pressed>
  <span class="layer-pill__name" aria-hidden="true">Glow</span><span class="layer-pill__strength" aria-hidden="true">70 %</span>
  <span class="visually-hidden layer-pill__said">Glow, filter 2 of 2, strength 70 %</span></button>
```

### How I checked it
- `node --check` passes on app.js, scene.js, ui/wipe.js, ui/lab-panel.js, style-catalog.js, camera.js and recorder.js.
- **scene.js, Node smoke test:**
  - Wave G `{stack}` plus flat `styleParams` migrates, with Polaroid moved to the top.
  - `validateRecipe`: an unknown style gives `unknownStyle` and lists it; `v:2` gives `newer`; unknown fields and `view` are dropped.
- **Unit (`npm run -s test:unit`): 120 pass, 7 fail.** None of the failures come from my files:
  - `contracts.test.mjs:135`: the Netlify build command now also runs `fetch-models.sh` (netlify expert, Wave H).
  - `stack.test.mjs:37/42/54`, `worker.test.mjs:60`: the mock `cv` lacks `bilateralFilter`, which the new Draft styles in `styles.js` use (opencv-js-expert).
  - `styles.test.mjs:75/80`: they expect exactly 15 styles in 3 groups; Draft (contract §1a) brings it to 19 styles in 4 groups.
- **E2E** (`PW_CHANNEL=chrome PW_PORT=8091 OPENCV_STUB=1 npx playwright test --project=chromium --config playwright.config.mjs`): **57 pass, 5 fail.** Every failure is a deliberate Wave H change:
  1. `a11y-keyboard` "keyboard-only…" (line 20): holds Space on `#compare`. Hold to Compare is retired (H-D2); Compare is now a toggle that focuses `.wipe__handle`.
  2. wave-f "each style labels…" (151): assumes the last catalog style is Noir ("Grain"). Draft is last now (Stipple, "Dots").
  3. wave-f "per-style slider memory" (175): reads `settings.styleParams.vhs`. Slider memory is per side (H-D4): `styleParams.background.vhs`.
  4. wave-f "Polaroid…" (266): Space-hold Compare (H-D2). The wipe centres the original the same way.
  5. wave-f "screenshots" (369): focuses `#style-noir` after looping over the groups; the last group is now Draft.
  - All Live, video and filter tests pass, including G-01 without `test.fail`. A clean rerun of live-filters, live-video and live-a11y passed. The two live-filters tests that failed once did so at ~34 s each, which looked like load; they passed on the rerun.
- **Headless Chrome smoke test** (`/tmp/smoke/h1.mjs`, fake camera, OpenCV stub), no page errors:
  - Draft chips and labels ("Blueprint drawing").
  - Compare: handle focused, "50 percent original", End → "All original" with pixels changing, Esc closes and returns focus.
  - X-ray through `renderScene`: badge, `.is-xray`, Brightness, the ✕ turns it off, "X-ray on." announced.
  - Grain notes and the Lab count.
  - Photo save: scene without `view`, `grain.living` kept.
  - Live: new `sessionId`, Lab section in the right column, Compare, X-ray + recording badges ("X-ray: Brightness (not recorded)", "Videos record the result only."), `frameIndex` rising; the video saves its scene.
  - Detail: subtitle lists "Living grain"; Compare draws the canvas with a handle.
  - Edit Again restores grain, X-ray off, focus on the top pill.
  - Phone 390 px: section hidden, "Lab, 1 effect on" button, sheet opens with focus on its title, Esc returns focus to the button.
- **Not tested:** Firefox/Safari; real OpenCV (the stub only); X-ray output pixels (the stub `views.js` path); `captureStream` from an off-screen canvas in Safari; the axe run on the new Lab rows (the Studio axe test passed but doesn't open the Lab).
- No commands were denied. Nothing committed.

### Decisions made
- **Plain scenes use the old paths.** With every feature off and view `final`, render/renderStack gives the same pixels and keeps QA's render tracking working. Anything else uses `renderScene`. QA should also wrap `renderScene` in `trackRenders`.
- **Studio renders have no `sessionId`.** H1 has no per-session state for still photos; H2 (trails, segmentation) will add one per photo.
- **H2/H3 Lab rows omitted** rather than shown disabled.
- **Recording uses an off-screen result canvas.** It is the only way to keep Compare and X-ray out of recordings while the display shows them.
- **Settings keep `stack`/`style`** next to `scene`/`styleParams`, for compatibility. A tray test reads `settings.stack`.

### Needs from
- **qa-test-engineer:**
  - Update the 5 e2e tests above. Compare is now a toggle: press `#compare`, then use `.stage .wipe__handle` (End = all original); for Polaroid centring, open Compare at End and read the centre pixel. Last style/group is Draft. `styleParams.background.<id>`.
  - Update the 7 unit tests: 19 styles and 4 groups; mock `cv.bilateralFilter`; build command with `fetch-models.sh`.
  - Wrap `engine.renderScene` in `trackRenders`.
  - Add tests: X-ray badge and ✕, `scene` saved without `view`, recording from the result canvas (no X-ray in the clip), Lab sheet on phones, Draft noun "drawing", `scene.js` unit tests (migrate, validate).
- **opencv-js-expert:** in `fx/scene.js`, when `scene.view !== 'final'`, also return `extras.final` (the image before the view). Then Live can show X-ray while recording the final picture; app.js already uses it.
- **Sable:** check `#studio-lab` placement in the Studio panel on phones (it sits where the Lab section is on wide screens). Check `#detail-canvas` sizing (`max-height: 56vh` set via CSSOM) and the `.wipe` inside `.sheet__media`.

### Open questions for orchestrator
- none
